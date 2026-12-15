import { calendar, calendarEvent, contact, user, userSetting, type Db } from "@trackalizer/db";
import {
  addDays,
  contactDateOccurrences,
  contactName,
  expandOccurrences,
  localDateTime,
  occurrenceEnd,
  zonedInstant,
  type CalendarColor,
  type CalendarIcon,
  wasteIcon,
  type CalendarDto,
  type CalendarKind,
  type EventDto,
  type OccurrenceDto,
  type ReminderDto,
  type WasteConfig,
  holidayName,
  holidaysBetween,
  type HolidayConfig,
} from "@trackalizer/shared";
import { and, count, eq, gte, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { parseIcs, writeIcs, type FeedEvent } from "./ics.ts";
import { OutboundError, safeFetch } from "./network.ts";
import { WasteClient, WasteError } from "./waste.ts";
import { serverToday } from "./routes/goals.ts";
import { outcomeOf, writeJobRun } from "./jobLog.ts";
import { hasVehicles, openVehicleReminders } from "./vehicles.ts";
import { hasInventory, inventoryDues } from "./inventory.ts";

type CalendarRow = typeof calendar.$inferSelect;
type EventRow = typeof calendarEvent.$inferSelect;
type ContactRow = typeof contact.$inferSelect;

export const FEED_KEY = "calendarFeed";
/** Synced calendars are refreshed after this long (checked hourly). */
const SYNC_AGE_MS = 12 * 3600_000;
const CHECK_INTERVAL_MS = 3600_000;
const MAX_ICS_BYTES = 5 * 1024 * 1024;

export class CalendarError extends Error {}

export function isSynced(kind: string): boolean {
  return kind === "subscription" || kind === "waste";
}

/** Number of events and of all-day events per calendar. */
export interface EventCount {
  events: number;
  allDay: number;
}

export function toCalendarDto(row: CalendarRow, count: EventCount = { events: 0, allDay: 0 }): CalendarDto {
  return {
    id: row.id,
    kind: row.kind as CalendarKind,
    name: row.name,
    color: row.color as CalendarColor,
    icon: (row.icon as CalendarIcon | null) ?? null,
    reminders: row.reminders,
    visible: row.visible,
    inFeed: row.inFeed,
    timeZone: row.timeZone,
    url: row.url,
    waste: row.kind === "waste" ? (row.config as unknown as WasteConfig) : null,
    holidays: row.kind === "holidays" ? (row.config as unknown as HolidayConfig) : null,
    lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    syncError: row.syncError,
    events: count.events,
    allDay: row.kind === "birthdays" || row.kind === "waste" || row.kind === "vehicles" || row.kind === "inventory" || row.kind === "holidays" || (count.events > 0 && count.allDay * 2 >= count.events),
  };
}

export function toEventDto(row: EventRow, kind: string): EventDto {
  return {
    id: row.id,
    calendarId: row.calendarId,
    title: row.title,
    location: row.location,
    notes: row.notes,
    allDay: row.allDay,
    start: row.start,
    end: row.end,
    timeZone: row.timeZone,
    recurrence: row.recurrence ?? null,
    exdates: row.exdates,
    reminders: row.reminders,
    readOnly: isSynced(kind),
  };
}

/** The user's calendars; the birthdays calendar is created on first use. */
export function listCalendars(db: Db, userId: string, timeZone: string): CalendarRow[] {
  let rows = db.select().from(calendar).where(eq(calendar.userId, userId)).all();
  if (!rows.some((c) => c.kind === "birthdays")) {
    // Birthdays: reminder at 09:00 on the day
    db.insert(calendar).values({ userId, kind: "birthdays", name: "", color: "rose", reminders: [-540], timeZone }).run();
    if (!rows.some((c) => c.kind === "local")) {
      db.insert(calendar).values({ userId, kind: "local", name: "", color: "teal", reminders: [], timeZone }).run();
    }
    rows = db.select().from(calendar).where(eq(calendar.userId, userId)).all();
  }
  // Vehicles: created with the first vehicle; reminders 7 days before and on the day, at 09:00
  if (!rows.some((c) => c.kind === "vehicles") && hasVehicles(db, userId)) {
    db.insert(calendar).values({ userId, kind: "vehicles", name: "", color: "amber", icon: "car", reminders: [7 * 1440 - 540, -540], timeZone }).run();
    rows = db.select().from(calendar).where(eq(calendar.userId, userId)).all();
  }
  // Inventory: created with the first item; reminder a week before at 09:00
  if (!rows.some((c) => c.kind === "inventory") && hasInventory(db, userId)) {
    db.insert(calendar).values({ userId, kind: "inventory", name: "", color: "brown", icon: "home", reminders: [7 * 1440 - 540], timeZone }).run();
    rows = db.select().from(calendar).where(eq(calendar.userId, userId)).all();
  }
  const order: Record<string, number> = { local: 0, birthdays: 1, vehicles: 2, inventory: 3, holidays: 4, subscription: 5, waste: 6 };
  return rows.sort((a, b) => order[a.kind]! - order[b.kind]! || a.createdAt.getTime() - b.createdAt.getTime());
}

export function eventCounts(db: Db, userId: string): Map<string, EventCount> {
  const rows = db
    .select({ calendarId: calendarEvent.calendarId, n: count(), allDay: sql<number>`sum(${calendarEvent.allDay})` })
    .from(calendarEvent)
    .where(eq(calendarEvent.userId, userId))
    .groupBy(calendarEvent.calendarId)
    .all();
  return new Map(rows.map((r) => [r.calendarId, { events: r.n, allDay: Number(r.allDay ?? 0) }]));
}

function contactOccurrences(c: ContactRow, cal: CalendarRow, from: string, to: string): OccurrenceDto[] {
  const name = contactName(c);
  const out: OccurrenceDto[] = [];
  const add = (kind: "birthday" | "anniversary", date: string, label: string | null, i: number) => {
    for (const o of contactDateOccurrences(date, from, to)) {
      out.push({
        key: `${c.id}|${kind}${i}|${o.day}`,
        kind,
        calendarId: cal.id,
        color: cal.color as CalendarColor,
        icon: null,
        eventId: null,
        contactId: c.id,
        title: name,
        label,
        years: o.years,
        location: "",
        allDay: true,
        start: o.day,
        end: o.day,
        recurring: true,
        readOnly: true,
      });
    }
  };
  if (c.birthday) add("birthday", c.birthday, null, 0);
  c.dates.forEach((d, i) => add("anniversary", d.date, d.label, i));
  return out;
}

/**
 * Occurrences of the user's events and contact dates on the days `from`…`to`, sorted by start.
 * `onlyVisible`: leave out calendars switched off in the view.
 */
export function listOccurrences(db: Db, userId: string, from: string, to: string, calendars: CalendarRow[], onlyVisible = true): OccurrenceDto[] {
  const byId = new Map(calendars.filter((c) => !onlyVisible || c.visible).map((c) => [c.id, c]));
  const out: OccurrenceDto[] = [];
  // Single events overlapping the range, and all repeating ones (their series may reach in)
  const rows = db
    .select()
    .from(calendarEvent)
    .where(
      and(
        eq(calendarEvent.userId, userId),
        or(isNotNull(calendarEvent.recurrence), and(lte(calendarEvent.start, `${to}T99`), gte(calendarEvent.end, from))),
      ),
    )
    .all();
  for (const e of rows) {
    const cal = byId.get(e.calendarId);
    if (!cal) continue;
    for (const start of expandOccurrences(e, from, to)) {
      out.push({
        key: `${e.id}|${start}`,
        kind: "event",
        calendarId: cal.id,
        color: cal.color as CalendarColor,
        icon: (cal.icon as CalendarIcon | null) ?? (cal.kind === "waste" ? wasteIcon(e.title) : null),
        eventId: e.id,
        contactId: null,
        title: e.title,
        label: null,
        years: null,
        location: e.location,
        allDay: e.allDay,
        start,
        end: occurrenceEnd(e, start),
        recurring: e.recurrence !== null,
        readOnly: isSynced(cal.kind),
      });
    }
  }
  const birthdays = [...byId.values()].find((c) => c.kind === "birthdays");
  if (birthdays) {
    const contacts = db.select().from(contact).where(eq(contact.userId, userId)).all();
    for (const c of contacts) out.push(...contactOccurrences(c, birthdays, from, to));
  }
  const vehicles = [...byId.values()].find((c) => c.kind === "vehicles");
  if (vehicles) {
    for (const { reminder: r, vehicle: v } of openVehicleReminders(db, userId, serverToday())) {
      if (r.due! < from || r.due! > to) continue;
      out.push({
        key: `${r.id}|${r.due}`,
        kind: "vehicle",
        calendarId: vehicles.id,
        color: vehicles.color as CalendarColor,
        icon: (vehicles.icon as CalendarIcon | null) ?? "car",
        eventId: null,
        contactId: null,
        vehicleId: v.id,
        title: r.title,
        label: v.name,
        years: null,
        location: "",
        allDay: true,
        start: r.due!,
        end: r.due!,
        recurring: false,
        readOnly: true,
      });
    }
  }
  const inventory = [...byId.values()].find((c) => c.kind === "inventory");
  if (inventory) {
    for (const d of inventoryDues(db, userId, serverToday())) {
      if (d.day < from || d.day > to) continue;
      out.push({
        key: `${d.key}|${d.day}`,
        kind: "inventory",
        calendarId: inventory.id,
        color: inventory.color as CalendarColor,
        icon: (inventory.icon as CalendarIcon | null) ?? "home",
        eventId: null,
        contactId: null,
        inventoryId: d.itemId,
        inventoryKind: d.kind,
        title: d.kind === "task" ? d.title : d.itemName,
        label: d.itemName,
        years: null,
        location: "",
        allDay: true,
        start: d.day,
        end: d.day,
        recurring: false,
        readOnly: true,
      });
    }
  }
  for (const cal of byId.values()) {
    if (cal.kind !== "holidays") continue;
    for (const h of holidaysBetween(cal.config as unknown as HolidayConfig, from, to)) {
      out.push({
        key: `${cal.id}|${h.key}|${h.day}`,
        kind: "holiday",
        calendarId: cal.id,
        color: cal.color as CalendarColor,
        icon: (cal.icon as CalendarIcon | null) ?? null,
        eventId: null,
        contactId: null,
        holiday: h.key,
        title: holidayName(h.key, "de"),
        label: null,
        years: null,
        location: "",
        allDay: true,
        start: h.day,
        end: h.day,
        recurring: true,
        readOnly: true,
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
}

/** Reminders due between two instants: every occurrence × its reminders (own or the calendar's). */
export function listReminders(db: Db, userId: string, from: Date, to: Date, calendars: CalendarRow[]): ReminderDto[] {
  const byId = new Map(calendars.map((c) => [c.id, c]));
  // Reminders reach up to 60 days before and one day after a start; days in UTC ±1 for the zones
  const fromDay = addDays(from.toISOString().slice(0, 10), -2);
  const toDay = addDays(to.toISOString().slice(0, 10), 62);
  const own = new Map(
    db
      .select({ id: calendarEvent.id, reminders: calendarEvent.reminders, timeZone: calendarEvent.timeZone })
      .from(calendarEvent)
      .where(eq(calendarEvent.userId, userId))
      .all()
      .map((e) => [e.id, e]),
  );
  const out: ReminderDto[] = [];
  for (const o of listOccurrences(db, userId, fromDay, toDay, calendars)) {
    const cal = byId.get(o.calendarId)!;
    const event = o.eventId ? own.get(o.eventId) : undefined;
    const reminders = event?.reminders ?? cal.reminders;
    const start = zonedInstant(o.start, event?.timeZone ?? cal.timeZone).getTime();
    for (const m of reminders) {
      const at = start - m * 60_000;
      if (at >= from.getTime() && at < to.getTime()) out.push({ key: `${o.key}|${m}`, at: new Date(at).toISOString(), occurrence: o });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ---------------------------------------------------------------------------------------------
// Feed for phone calendar apps

const FEED_TEXT = {
  de: {
    name: "Trackalizer",
    birthday: (n: string) => `Geburtstag ${n}`,
    anniversary: (l: string, n: string) => `${l}: ${n}`,
    warranty: (n: string) => `Gewährleistung endet: ${n}`,
    guarantee: (n: string) => `Garantie endet: ${n}`,
  },
  en: {
    name: "Trackalizer",
    birthday: (n: string) => `${n}'s birthday`,
    anniversary: (l: string, n: string) => `${l}: ${n}`,
    warranty: (n: string) => `Legal warranty ends: ${n}`,
    guarantee: (n: string) => `Guarantee ends: ${n}`,
  },
};

/** The user whose feed token this is, or null. */
export function feedUser(db: Db, token: string): string | null {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  // A disabled account's feed stops, like its sessions and tokens
  const rows = db
    .select({ userId: userSetting.userId, value: userSetting.value })
    .from(userSetting)
    .innerJoin(user, eq(user.id, userSetting.userId))
    .where(and(eq(userSetting.key, FEED_KEY), eq(user.banned, false)))
    .all();
  return rows.find((r) => (r.value as { token?: string }).token === token)?.userId ?? null;
}

/** ICS of all calendars marked for the feed: events with their rules, contact dates as yearly events. */
export function buildFeed(db: Db, userId: string, lang: "de" | "en"): string {
  const t = FEED_TEXT[lang];
  const calendars = db.select().from(calendar).where(eq(calendar.userId, userId)).all();
  const included = new Map(calendars.filter((c) => c.inFeed).map((c) => [c.id, c]));
  const events: FeedEvent[] = [];
  const ids = [...included.keys()];
  const rows = ids.length ? db.select().from(calendarEvent).where(inArray(calendarEvent.calendarId, ids)).all() : [];
  for (const e of rows) {
    const cal = included.get(e.calendarId)!;
    events.push({
      uid: `${e.id}@trackalizer`,
      title: e.title,
      location: e.location,
      notes: e.notes,
      allDay: e.allDay,
      start: e.start,
      end: e.end,
      timeZone: e.timeZone,
      recurrence: e.recurrence ?? null,
      exdates: e.exdates,
      reminders: e.reminders ?? cal.reminders,
      updatedAt: e.updatedAt,
    });
  }
  const birthdays = calendars.find((c) => c.kind === "birthdays" && c.inFeed);
  if (birthdays) {
    for (const c of db.select().from(contact).where(eq(contact.userId, userId)).all()) {
      const name = contactName(c);
      const dates = [
        ...(c.birthday ? [{ title: t.birthday(name), date: c.birthday, key: "birthday" }] : []),
        ...c.dates.map((d, i) => ({ title: t.anniversary(d.label, name), date: d.date, key: `date${i}` })),
      ];
      for (const d of dates) {
        // Without a year: anchored in a leap year so 29 February works
        const start = d.date.startsWith("--") ? `2000${d.date.slice(1)}` : d.date;
        events.push({
          uid: `${c.id}-${d.key}@trackalizer`,
          title: d.title,
          allDay: true,
          start,
          end: start,
          timeZone: birthdays.timeZone,
          recurrence: { freq: "yearly", interval: 1, byDay: [], until: null, count: null },
          exdates: [],
          reminders: birthdays.reminders,
          updatedAt: c.updatedAt,
        });
      }
    }
  }
  const vehicles = calendars.find((c) => c.kind === "vehicles" && c.inFeed);
  if (vehicles) {
    for (const { reminder: r, vehicle: v } of openVehicleReminders(db, userId, serverToday())) {
      events.push({
        uid: `${r.id}@trackalizer`,
        title: `${r.title} · ${v.name}`,
        location: "",
        notes: r.notes,
        allDay: true,
        start: r.due!,
        end: r.due!,
        timeZone: vehicles.timeZone,
        recurrence: null,
        exdates: [],
        reminders: vehicles.reminders,
        updatedAt: new Date(`${r.due}T00:00:00Z`),
      });
    }
  }
  const inventory = calendars.find((c) => c.kind === "inventory" && c.inFeed);
  if (inventory) {
    for (const d of inventoryDues(db, userId, serverToday())) {
      events.push({
        uid: `${d.key}@trackalizer`,
        title: d.kind === "task" ? `${d.title} · ${d.itemName}` : t[d.kind](d.itemName),
        location: "",
        notes: d.note,
        allDay: true,
        start: d.day,
        end: d.day,
        timeZone: inventory.timeZone,
        recurrence: null,
        exdates: [],
        reminders: inventory.reminders,
        updatedAt: new Date(`${d.day}T00:00:00Z`),
      });
    }
  }
  // Holidays: last year to three years ahead, one event per day
  const today = serverToday();
  const span = { from: `${+today.slice(0, 4) - 1}-01-01`, to: `${+today.slice(0, 4) + 3}-12-31` };
  for (const cal of calendars) {
    if (cal.kind !== "holidays" || !cal.inFeed) continue;
    for (const h of holidaysBetween(cal.config as unknown as HolidayConfig, span.from, span.to)) {
      events.push({
        uid: `${cal.id}-${h.key}-${h.day}@trackalizer`,
        title: holidayName(h.key, lang),
        allDay: true,
        start: h.day,
        end: h.day,
        timeZone: cal.timeZone,
        recurrence: null,
        exdates: [],
        reminders: cal.reminders,
        updatedAt: cal.createdAt,
      });
    }
  }
  return writeIcs(t.name, events);
}

// ---------------------------------------------------------------------------------------------
// Syncing subscriptions and waste calendars

interface SyncedEvent {
  uid: string;
  title: string;
  location: string;
  notes: string;
  allDay: boolean;
  start: string;
  end: string;
  recurrence: EventRow["recurrence"];
  exdates: string[];
}

export class CalendarService {
  #db: Db;
  /** Injected in tests; otherwise ICS requests use a connection pinned to the checked address. */
  #fetch: typeof fetch | undefined;
  #waste: WasteClient;
  #timer: ReturnType<typeof setInterval> | null = null;
  #running = new Set<string>();

  constructor(db: Db, fetchImpl?: typeof fetch) {
    this.#db = db;
    this.#fetch = fetchImpl;
    this.#waste = new WasteClient(fetchImpl ?? fetch);
  }

  get waste(): WasteClient {
    return this.#waste;
  }

  /**
   * Fetches an ICS address; local addresses only for admins (no probing of the home network),
   * link-local addresses for nobody (`safeFetch`: checked per redirect, connection pinned).
   */
  async #fetchIcs(url: string, allowLocal: boolean): Promise<string> {
    let res: Response;
    try {
      res = await safeFetch(
        url.replace(/^webcal:/, "https:"),
        { headers: { accept: "text/calendar, */*" }, signal: AbortSignal.timeout(30_000) },
        { allow: allowLocal ? "local" : "public", maxBytes: MAX_ICS_BYTES, fetch: this.#fetch },
      );
    } catch (err) {
      if (err instanceof OutboundError && err.code === "address_not_allowed") throw new CalendarError("calendar_address_not_allowed");
      throw new CalendarError("calendar_unreachable");
    }
    if (!res.ok) throw new CalendarError("calendar_unreachable");
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > MAX_ICS_BYTES) throw new CalendarError("calendar_too_large");
    // Read as a stream: safeFetch ends the body once it passes MAX_ICS_BYTES
    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      throw new CalendarError(err instanceof OutboundError && err.code === "too_large" ? "calendar_too_large" : "calendar_unreachable");
    }
    if (!text.includes("BEGIN:VCALENDAR")) throw new CalendarError("calendar_not_ics");
    return text;
  }

  async #load(cal: CalendarRow): Promise<{ events: SyncedEvent[]; keepBefore: string | null }> {
    if (cal.kind === "subscription") {
      const owner = this.#db.select({ role: user.role }).from(user).where(eq(user.id, cal.userId)).get();
      const text = await this.#fetchIcs(cal.url!, owner?.role === "admin");
      return { events: parseIcs(text, cal.timeZone), keepBefore: null };
    }
    const config = cal.config as unknown as WasteConfig;
    const year = +localDateTime(new Date(), cal.timeZone).slice(0, 4);
    try {
      const collections = await this.#waste.collections(config, year);
      return {
        events: collections.map((c) => ({ uid: c.uid, title: c.title, location: "", notes: "", allDay: true, start: c.day, end: c.day, recurrence: null, exdates: [] })),
        // Past years are not returned any more; keep their dates
        keepBefore: `${year}-01-01`,
      };
    } catch (e) {
      throw e instanceof WasteError ? new CalendarError(e.message) : e;
    }
  }

  /** Fetches a synced calendar and replaces its events (matched by UID, so ids stay stable). */
  async sync(calendarId: string): Promise<CalendarRow> {
    const cal = this.#db.select().from(calendar).where(eq(calendar.id, calendarId)).get();
    if (!cal || !isSynced(cal.kind)) throw new CalendarError("not_found");
    if (this.#running.has(cal.id)) return cal;
    this.#running.add(cal.id);
    try {
      const { events, keepBefore } = await this.#load(cal);
      const now = new Date();
      this.#db.transaction((tx) => {
        const existing = tx.select({ id: calendarEvent.id, uid: calendarEvent.uid, start: calendarEvent.start }).from(calendarEvent).where(eq(calendarEvent.calendarId, cal.id)).all();
        const byUid = new Map(existing.map((e) => [e.uid, e]));
        const seen = new Set<string>();
        for (const e of events) {
          if (seen.has(e.uid)) continue;
          seen.add(e.uid);
          const values = { title: e.title, location: e.location, notes: e.notes, allDay: e.allDay, start: e.start, end: e.end, timeZone: cal.timeZone, recurrence: e.recurrence, exdates: e.exdates };
          const old = byUid.get(e.uid);
          if (old) tx.update(calendarEvent).set(values).where(eq(calendarEvent.id, old.id)).run();
          else tx.insert(calendarEvent).values({ ...values, userId: cal.userId, calendarId: cal.id, uid: e.uid }).run();
        }
        const gone = existing.filter((e) => !seen.has(e.uid!) && !(keepBefore && e.start < keepBefore)).map((e) => e.id);
        for (let i = 0; i < gone.length; i += 500) tx.delete(calendarEvent).where(inArray(calendarEvent.id, gone.slice(i, i + 500))).run();
        tx.update(calendar).set({ lastSyncAt: now, syncError: null }).where(eq(calendar.id, cal.id)).run();
      });
    } catch (e) {
      const code = e instanceof CalendarError ? e.message : "calendar_unreachable";
      if (!(e instanceof CalendarError)) console.warn(`Calendar sync failed: ${(e as Error).message}`);
      this.#db.update(calendar).set({ lastSyncAt: new Date(), syncError: code }).where(eq(calendar.id, cal.id)).run();
    } finally {
      this.#running.delete(cal.id);
    }
    return this.#db.select().from(calendar).where(eq(calendar.id, cal.id)).get()!;
  }

  /** Refreshes synced calendars older than the sync age. */
  async syncDue(): Promise<void> {
    const due = Date.now() - SYNC_AGE_MS;
    const rows = this.#db.select().from(calendar).where(inArray(calendar.kind, ["subscription", "waste"])).all();
    const startedAt = new Date();
    const failed: { calendar: string; error: string }[] = [];
    let synced = 0;
    for (const c of rows) {
      if (c.lastSyncAt && c.lastSyncAt.getTime() >= due) continue;
      synced++;
      const after = await this.sync(c.id);
      if (after.syncError) failed.push({ calendar: c.name, error: after.syncError });
    }
    if (synced) {
      writeJobRun(this.#db, {
        job: "calendar",
        startedAt,
        outcome: outcomeOf(synced, failed.length),
        message: failed.length ? failed.map((f) => `${f.calendar}: ${f.error}`).join("; ") : `${synced} calendar(s) synced`,
        details: { synced, failed },
      });
    }
  }

  start(): void {
    this.stop();
    void this.syncDue();
    this.#timer = setInterval(() => void this.syncDue(), CHECK_INTERVAL_MS);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}
