import { z } from "zod";
import { holidayConfigSchema, type HolidayConfig, type HolidayKey } from "./holidays.ts";

/*
 * Calendar: own events, birthdays and anniversaries from the contacts, subscribed calendars (ICS).
 *
 * Times are local wall-clock times in the event's time zone: all-day events use "YYYY-MM-DD"
 * (end inclusive), timed events "YYYY-MM-DDTHH:mm". Repetitions are expanded on these local
 * values, so a weekly 09:00 stays at 09:00 across daylight saving changes.
 */

export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const RECURRENCE_FREQS = ["daily", "weekly", "monthly", "yearly"] as const;
export type RecurrenceFreq = (typeof RECURRENCE_FREQS)[number];
/** Week of the month for monthly repetitions on a weekday: first to fourth, −1 = last. */
export const SET_POSITIONS = [1, 2, 3, 4, -1] as const;
export type SetPosition = (typeof SET_POSITIONS)[number];

/** Colours a calendar can have; web and app map them to the same hex values. */
export const CALENDAR_COLORS = {
  teal: "#0d9488",
  blue: "#2563eb",
  violet: "#7c3aed",
  rose: "#e11d48",
  amber: "#d97706",
  green: "#16a34a",
  brown: "#92400e",
  stone: "#57534e",
} as const;
export type CalendarColor = keyof typeof CALENDAR_COLORS;
const COLOR_KEYS = Object.keys(CALENDAR_COLORS) as [CalendarColor, ...CalendarColor[]];

/** Icons a calendar can show next to its events (web and app map them to Material icons). */
export const CALENDAR_ICONS = [
  "trash",
  "bio",
  "paper",
  "recycling",
  "glass",
  "garden",
  "bulky",
  "hazard",
  "event",
  "work",
  "school",
  "sport",
  "medical",
  "pet",
  "car",
  "home",
  "party",
  "travel",
] as const;
export type CalendarIcon = (typeof CALENDAR_ICONS)[number];

/** Icon for a waste collection by its name ("Restmüll", "Blaue Tonne", "Gelber Sack" …). */
export function wasteIcon(title: string): CalendarIcon {
  const t = title.toLocaleLowerCase();
  if (/bio|kompost|organic|food waste/.test(t)) return "bio";
  if (/papier|pappe|karton|blaue|altpapier|paper|cardboard/.test(t)) return "paper";
  if (/gelb|wertstoff|verpack|plastik|recycl|yellow|packaging/.test(t)) return "recycling";
  if (/glas|glass/.test(t)) return "glass";
  if (/grün|garten|baum|häcksel|laub|garden|green|tree/.test(t)) return "garden";
  if (/sperr|bulky/.test(t)) return "bulky";
  if (/schadstoff|problem|hazard|giftig/.test(t)) return "hazard";
  return "trash";
}

export const CALENDAR_KINDS = ["local", "birthdays", "subscription", "waste", "vehicles", "inventory", "holidays"] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Days since 1970-01-01 of a "YYYY-MM-DD" string. */
export function dayNumber(day: string): number {
  return Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000);
}

/** "YYYY-MM-DD" of a day number. */
export function dayFromNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  return dayFromNumber(dayNumber(day) + days);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(day: string): number {
  return (dayNumber(day) + 3) % 7; // 1970-01-01 was a Thursday
}

export function isValidDay(day: string): boolean {
  return DAY_RE.test(day) && dayFromNumber(dayNumber(day)) === day;
}

function isValidDateTime(value: string): boolean {
  if (!DATETIME_RE.test(value) || !isValidDay(value.slice(0, 10))) return false;
  return +value.slice(11, 13) < 24 && +value.slice(14, 16) < 60;
}

export function isValidTimeZone(tz: string): boolean {
  return canonicalZone(tz) !== null;
}

/**
 * Canonical zone name by lower-case spelling. Intl ignores letter case, so each zone costs one
 * entry however it is written; bounded (a few hundred zones and aliases exist), oldest dropped.
 */
const zoneNames = new Map<string, string>();
const MAX_ZONE_NAMES = 1024;

/**
 * The canonical name of a time zone in any spelling ("europe/berlin" → "Europe/Berlin"), or null
 * when Intl does not know it (not cached). Resolving a new name builds a formatter that is not kept.
 */
function canonicalZone(tz: string): string | null {
  const key = tz.toLowerCase();
  const known = zoneNames.get(key);
  if (known) return known;
  let canonical: string;
  try {
    canonical = new Intl.DateTimeFormat("en", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
  if (zoneNames.size >= MAX_ZONE_NAMES) zoneNames.delete(zoneNames.keys().next().value!);
  zoneNames.set(key, canonical);
  return canonical;
}

/** Minutes since midnight of a local value (0 for all-day). */
function minuteOfDay(value: string): number {
  return value.length > 10 ? +value.slice(11, 13) * 60 + +value.slice(14, 16) : 0;
}

/** Minutes between two local values, counted on the wall clock. */
export function localMinutesBetween(a: string, b: string): number {
  return (dayNumber(b.slice(0, 10)) - dayNumber(a.slice(0, 10))) * 1440 + minuteOfDay(b) - minuteOfDay(a);
}

/** A local value moved by some minutes on the wall clock (keeps the all-day form for whole days). */
export function addLocalMinutes(value: string, minutes: number): string {
  if (value.length === 10) return addDays(value, Math.floor(minutes / 1440));
  const total = dayNumber(value.slice(0, 10)) * 1440 + minuteOfDay(value) + minutes;
  const day = dayFromNumber(Math.floor(total / 1440));
  const m = ((total % 1440) + 1440) % 1440;
  return `${day}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * One formatter per canonical time zone: building one costs far more than using it. Bounded
 * (there are a few hundred real zones); the oldest is dropped when it is full.
 */
const zoneFormats = new Map<string, Intl.DateTimeFormat>();
const MAX_ZONE_FORMATS = 64;

/** Number of time zone formatters kept (for tests). */
export function timeZoneCacheSize(): number {
  return zoneFormats.size;
}

/** Offset of a time zone at an instant, in minutes east of UTC. */
function zoneOffset(at: number, timeZone: string): number {
  const zone = canonicalZone(timeZone);
  if (!zone) throw new RangeError(`Invalid time zone specified: ${timeZone}`);
  let format = zoneFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    if (zoneFormats.size >= MAX_ZONE_FORMATS) zoneFormats.delete(zoneFormats.keys().next().value!);
    zoneFormats.set(zone, format);
  }
  const parts = format.formatToParts(new Date(at));
  const get = (type: string) => +parts.find((p) => p.type === type)!.value;
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60_000);
}

/** Instant of a local value ("YYYY-MM-DD" = midnight) in a time zone. */
export function zonedInstant(value: string, timeZone: string): Date {
  const day = value.slice(0, 10);
  const wall = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + minuteOfDay(value) * 60_000;
  // Two passes settle the offset also right after a daylight saving change
  let at = wall - zoneOffset(wall, timeZone) * 60_000;
  at = wall - zoneOffset(at, timeZone) * 60_000;
  return new Date(at);
}

/** Local "YYYY-MM-DDTHH:mm" of an instant in a time zone. */
export function localDateTime(at: Date, timeZone: string): string {
  const shifted = new Date(at.getTime() + zoneOffset(at.getTime(), timeZone) * 60_000);
  return shifted.toISOString().slice(0, 16);
}

// ---------------------------------------------------------------------------------------------
// Input schemas

const localDay = z.string().refine(isValidDay, { message: "invalid_date" });
const timeZoneSchema = z.string().min(1).max(64).refine(isValidTimeZone, { message: "invalid_time_zone" });

export const recurrenceSchema = z.object({
  freq: z.enum(RECURRENCE_FREQS),
  interval: z.number().int().min(1).max(999).default(1),
  /** Weekly only: the weekdays; empty = the weekday of the start. */
  byDay: z.array(z.enum(WEEKDAYS)).max(7).default([]),
  /**
   * Monthly only: on the start's weekday in this week of the month (1–4, −1 = last; e.g. the
   * first Sunday) instead of on the start's day of the month. Missing = by day of the month.
   */
  setPos: z
    .number()
    .int()
    .refine((n) => SET_POSITIONS.includes(n as SetPosition), { message: "invalid_input" })
    .nullable()
    .optional(),
  /** Last day (inclusive) on which an occurrence may start. */
  until: localDay.nullable().default(null),
  /** Number of occurrences (including the first). */
  count: z.number().int().min(1).max(999).nullable().default(null),
});
export type Recurrence = z.infer<typeof recurrenceSchema>;

/**
 * Reminders as minutes before the start; all-day events start at 00:00, so −540 is 09:00 on the
 * day and 300 is 19:00 the evening before.
 */
export const remindersSchema = z
  .array(z.number().int().min(-1440).max(60 * 1440))
  .max(5)
  .transform((r) => [...new Set(r)].sort((a, b) => b - a));

export const eventInputSchema = z
  .object({
    calendarId: z.string().min(1),
    title: z.string().trim().min(1).max(200),
    location: z.string().trim().max(300).default(""),
    notes: z.string().max(5000).default(""),
    allDay: z.boolean(),
    start: z.string(),
    end: z.string(),
    timeZone: timeZoneSchema,
    recurrence: recurrenceSchema.nullable().default(null),
    /** null = the calendar's default reminders. */
    reminders: remindersSchema.nullable().default(null),
    /**
     * When editing one occurrence of a repeating event: its original start. The occurrence is cut
     * out of the series and saved as an event of its own.
     */
    occurrence: z.string().optional(),
  })
  .superRefine((e, ctx) => {
    const valid = e.allDay ? isValidDay : isValidDateTime;
    if (!valid(e.start)) ctx.addIssue({ code: "custom", path: ["start"], message: "invalid_date" });
    else if (!valid(e.end)) ctx.addIssue({ code: "custom", path: ["end"], message: "invalid_date" });
    else if (e.end < e.start) ctx.addIssue({ code: "custom", path: ["end"], message: "end_before_start" });
    if (e.recurrence?.until && e.recurrence.until < e.start.slice(0, 10)) {
      ctx.addIssue({ code: "custom", path: ["recurrence", "until"], message: "end_before_start" });
    }
  });
export type EventInput = z.input<typeof eventInputSchema>;

/** Several new events at once (dates read from an image). */
export const eventBatchSchema = z.array(eventInputSchema).min(1).max(500);

export const calendarInputSchema = z.object({
  /** Empty for the built-in calendars: the UI shows their default name. */
  name: z.string().trim().max(100),
  color: z.enum(COLOR_KEYS),
  /** null = none (waste calendars pick one per waste type). */
  icon: z.enum(CALENDAR_ICONS).nullable().default(null),
  reminders: remindersSchema.default([]),
  visible: z.boolean().default(true),
  /** Part of the ICS feed for the phone's calendar app. */
  inFeed: z.boolean().default(true),
});
export type CalendarInput = z.input<typeof calendarInputSchema>;

/** One entry picked (or typed) in a waste provider's directory. */
export const wastePathEntrySchema = z.object({ id: z.string().trim().min(1).max(300), name: z.string().max(200) });
export type WastePathEntry = z.infer<typeof wastePathEntrySchema>;

/**
 * Waste collection dates: provider (`adk`, or platform and instance such as `awido:awv-nordschwaben`)
 * and the address picked in its directory, one entry per step (place, street, house number …).
 */
export const wasteConfigSchema = z.object({
  provider: z.string().trim().min(1).max(100),
  path: z.array(wastePathEntrySchema).min(1).max(6),
  /** Address as shown (street, number, place). */
  address: z.string().max(300),
});
export type WasteConfig = z.infer<typeof wasteConfigSchema>;

/** Asks a provider for the next step after the entries picked so far. */
export const wasteNextSchema = z.object({
  provider: z.string().trim().min(1).max(100),
  path: z.array(z.string().trim().min(1).max(300)).max(6),
});

export const createCalendarSchema = calendarInputSchema
  .extend({
    kind: z.enum(["local", "subscription", "waste", "holidays"]),
    /** Subscription: http(s) address of an ICS file. */
    url: z.url({ protocol: /^https?$/ }).max(2000).nullable().default(null),
    waste: wasteConfigSchema.nullable().default(null),
    /** Holidays: country and state. */
    holidays: holidayConfigSchema.nullable().default(null),
    /** Zone the synced times are shown in and dates are generated for. */
    timeZone: timeZoneSchema,
  })
  .refine((c) => c.name, { path: ["name"], message: "required" })
  .refine((c) => c.kind !== "subscription" || c.url, { path: ["url"], message: "required" })
  .refine((c) => c.kind !== "waste" || c.waste, { path: ["waste"], message: "required" })
  .refine((c) => c.kind !== "holidays" || c.holidays, { path: ["holidays"], message: "required" });
export type CreateCalendarInput = z.input<typeof createCalendarSchema>;

export const occurrencesQuerySchema = z
  .object({ from: localDay, to: localDay })
  .refine((q) => q.to >= q.from && dayNumber(q.to) - dayNumber(q.from) <= 400, { message: "invalid_range" });

export const remindersQuerySchema = z.object({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

// ---------------------------------------------------------------------------------------------
// DTOs

export interface CalendarDto {
  id: string;
  kind: CalendarKind;
  name: string;
  color: CalendarColor;
  icon: CalendarIcon | null;
  reminders: number[];
  visible: boolean;
  inFeed: boolean;
  timeZone: string;
  /** Subscription only. */
  url: string | null;
  /** Waste only. */
  waste: WasteConfig | null;
  /** Holidays only: country and state. */
  holidays: HolidayConfig | null;
  lastSyncAt: string | null;
  /** Error code of the last failed sync. */
  syncError: string | null;
  /** Number of stored events (subscriptions, own calendars). */
  events: number;
  /** Its events are (mostly) all-day – reminders read "the evening before at 19:00" rather than "5 h before". */
  allDay: boolean;
}

export interface EventDto {
  id: string;
  calendarId: string;
  title: string;
  location: string;
  notes: string;
  allDay: boolean;
  start: string;
  end: string;
  timeZone: string;
  recurrence: Recurrence | null;
  /** Starts of left-out occurrences. */
  exdates: string[];
  reminders: number[] | null;
  /** Events of subscribed calendars cannot be changed. */
  readOnly: boolean;
}

export type OccurrenceKind = "event" | "birthday" | "anniversary" | "vehicle" | "inventory" | "holiday";

/** One occurrence of an event (or a contact's birthday) in a requested range. */
export interface OccurrenceDto {
  /** Unique per occurrence: event or contact id plus start. */
  key: string;
  kind: OccurrenceKind;
  calendarId: string;
  color: CalendarColor;
  /** The calendar's icon, or for waste calendars the one of the waste type; null = none. */
  icon: CalendarIcon | null;
  /** Event id (kind "event"). */
  eventId: string | null;
  /** Contact id (birthdays, anniversaries). */
  contactId: string | null;
  /** Vehicle id (kind "vehicle": a reminder such as the HU; `title` is the reminder, `label` the vehicle). */
  vehicleId?: string | null;
  /** Inventory item id (kind "inventory": `title` is the task, or the item's name when its cover ends; `label` the item). */
  inventoryId?: string | null;
  /** Kind "inventory": a maintenance task, or the end of the legal warranty or the guarantee. */
  inventoryKind?: "task" | "warranty" | "guarantee" | null;
  /** Kind "holiday": which one; `title` is its German name, the UI words it in its language. */
  holiday?: HolidayKey | null;
  /** Event title or the contact's name. */
  title: string;
  /** Anniversary: its label (e.g. "Wedding"). */
  label: string | null;
  /** Birthdays and anniversaries with a known year: how many years. */
  years: number | null;
  location: string;
  allDay: boolean;
  start: string;
  end: string;
  recurring: boolean;
  readOnly: boolean;
}

/** A reminder due in the requested range (the app schedules them as notifications). */
export interface ReminderDto {
  /** Stable per occurrence and reminder, used to replace scheduled notifications. */
  key: string;
  at: string;
  occurrence: OccurrenceDto;
}

/** A waste provider: a district or town on one of the supported platforms. */
export interface WasteProviderDto {
  id: string;
  name: string;
}

export const WASTE_STEP_KINDS = ["place", "district", "street", "houseNumber", "area"] as const;
export type WasteStepKind = (typeof WASTE_STEP_KINDS)[number];

/** Next step in a provider's directory. */
export interface WasteNextDto {
  /** null = nothing more to pick. */
  step: {
    kind: WasteStepKind;
    /** Entries to pick from; null = free text (e.g. the house number). */
    options: WastePathEntry[] | null;
    /** Picking this step completes the address. */
    final: boolean;
  } | null;
  /** The entries so far already make a complete address (the step is optional). */
  complete: boolean;
}

export interface CalendarFeedDto {
  /** Address for the phone's calendar app, or null when the feed is off. */
  url: string | null;
}

// ---------------------------------------------------------------------------------------------
// Repetitions

export interface RepeatingItem {
  start: string;
  end: string;
  recurrence: Recurrence | null;
  exdates?: string[];
}

/** Iterations at most per expansion (guards against huge ranges with daily events). */
const MAX_STEPS = 50_000;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Day of the month of the `pos`-th (−1 = last) weekday `weekday` (0 = Monday) in a month. */
export function nthWeekdayOfMonth(year: number, month: number, weekday: number, pos: number): number {
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const first = 1 + ((weekday - firstWeekday + 7) % 7);
  if (pos > 0) return first + 7 * (pos - 1);
  const days = daysInMonth(year, month);
  return first + 7 * Math.floor((days - first) / 7);
}

/**
 * Choices for a monthly repetition from a start day: null = by its day of the month, its week of
 * the month (1–4, only up to the 28th) and −1 when it is the month's last such weekday. A current
 * position the start does not give is kept, so saving does not change it silently.
 */
export function monthlyPositions(startDay: string, current: number | null = null): (number | null)[] {
  const dom = +startDay.slice(8, 10);
  const options: (number | null)[] = [null];
  if (dom <= 28) options.push(Math.ceil(dom / 7));
  if (dom + 7 > daysInMonth(+startDay.slice(0, 4), +startDay.slice(5, 7))) options.push(-1);
  if (current !== null && !options.includes(current)) options.push(current);
  return options;
}

/**
 * Starts (local values) of all occurrences that overlap the days `from`…`to` (inclusive).
 * `leapFallback`: a yearly 29 February falls on 28 February in other years (birthdays) instead of
 * being left out.
 */
export function expandOccurrences(item: RepeatingItem, from: string, to: string, leapFallback = false): string[] {
  const startDay = item.start.slice(0, 10);
  const time = item.start.slice(10);
  // An occurrence overlaps when it starts on/before `to` and ends on/after `from`
  const spanDays = dayNumber(item.end.slice(0, 10)) - dayNumber(startDay);
  const firstStart = dayNumber(from) - spanDays;
  const lastStart = dayNumber(to);
  const exdates = new Set(item.exdates ?? []);
  const out: string[] = [];
  const r = item.recurrence;
  if (!r) {
    const d = dayNumber(startDay);
    if (d >= firstStart && d <= lastStart && !exdates.has(item.start)) out.push(item.start);
    return out;
  }
  const until = r.until ? dayNumber(r.until) : Infinity;
  let count = 0;
  const emit = (d: number): boolean => {
    // false = stop
    if (d > until || d > lastStart || (r.count !== null && count >= r.count)) return false;
    count++;
    const value = dayFromNumber(d) + time;
    if (d >= firstStart && !exdates.has(value)) out.push(value);
    return true;
  };
  const start = dayNumber(startDay);
  // Without a count, whole periods before the range can be skipped
  const skip = (periodDays: number) => (r.count === null ? Math.max(0, Math.floor((firstStart - start) / periodDays) - 1) : 0);

  if (r.freq === "daily") {
    for (let k = skip(r.interval), steps = 0; steps < MAX_STEPS; k++, steps++) {
      if (!emit(start + k * r.interval)) break;
    }
  } else if (r.freq === "weekly") {
    const days = (r.byDay.length ? r.byDay.map((w) => WEEKDAYS.indexOf(w)) : [weekdayIndex(startDay)]).sort();
    const weekStart = start - weekdayIndex(startDay);
    outer: for (let k = skip(7 * r.interval), steps = 0; steps < MAX_STEPS; k++, steps++) {
      for (const w of days) {
        const d = weekStart + k * 7 * r.interval + w;
        if (d < start) continue;
        if (!emit(d)) break outer;
      }
    }
  } else {
    const year = +startDay.slice(0, 4);
    const month = +startDay.slice(5, 7);
    const dom = +startDay.slice(8, 10);
    const months = r.freq === "monthly" ? r.interval : 12 * r.interval;
    for (let k = skip(months * 31), steps = 0; steps < MAX_STEPS; k++, steps++) {
      const m0 = month - 1 + k * months;
      const y = year + Math.floor(m0 / 12);
      const m = (m0 % 12) + 1;
      let dayOfMonth = dom;
      if (r.freq === "monthly" && r.setPos) dayOfMonth = nthWeekdayOfMonth(y, m, weekdayIndex(startDay), r.setPos);
      else if (dom > daysInMonth(y, m)) {
        if (leapFallback && r.freq === "yearly") dayOfMonth = daysInMonth(y, m);
        else {
          // Left out (e.g. 31st in a short month); still stop once past the range
          if (dayNumber(`${y}-${String(m).padStart(2, "0")}-01`) > Math.min(until, lastStart)) break;
          continue;
        }
      }
      const d = Math.round(Date.UTC(y, m - 1, dayOfMonth) / 86_400_000);
      // A weekday position can fall before the start in the start's own month
      if (d < start) continue;
      if (!emit(d)) break;
    }
  }
  return out;
}

/** End of an occurrence that starts at `start`, keeping the item's length. */
export function occurrenceEnd(item: RepeatingItem, start: string): string {
  return addLocalMinutes(start, localMinutesBetween(item.start, item.end));
}

// ---------------------------------------------------------------------------------------------
// Contacts' dates

/** Birthday or anniversary: "YYYY-MM-DD", or "--MM-DD" when the year is unknown (as in vCard). */
export function isValidContactDate(value: string): boolean {
  if (/^--\d{2}-\d{2}$/.test(value)) return isValidDay(`2000${value.slice(1)}`);
  return isValidDay(value);
}

/** Occurrences of a contact date in a range: the day and, with a known year, the years since. */
export function contactDateOccurrences(value: string, from: string, to: string): { day: string; years: number | null }[] {
  const year = value.startsWith("--") ? null : +value.slice(0, 4);
  // A yearly series from the first year of the range (or the birth year)
  const base = `${year ?? Math.max(1900, +from.slice(0, 4) - 1)}${value.slice(value.startsWith("--") ? 1 : 4)}`;
  if (year === null && !isValidDay(base)) {
    // --02-29 without a year: anchor in a leap year
    return contactDateOccurrences(`2000${value.slice(1)}`, from, to).map((o) => ({ day: o.day, years: null }));
  }
  const days = expandOccurrences({ start: base, end: base, recurrence: { freq: "yearly", interval: 1, byDay: [], until: null, count: null } }, from, to, true);
  return days.map((day) => ({ day, years: year === null ? null : +day.slice(0, 4) - year }));
}

/** Text of a reminder offset for lists; returns the parts, the UI words them. */
export function describeReminder(minutes: number, allDay: boolean): { days: number; time: string } | { minutes: number } {
  if (!allDay) return { minutes };
  // All-day: whole days before plus a time of day
  const days = Math.ceil(minutes / 1440) || 0;
  const m = days * 1440 - minutes;
  return { days, time: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` };
}

/** Minutes before the start of an all-day event for "`days` before at `time`". */
export function allDayReminder(days: number, time: string): number {
  return days * 1440 - (+time.slice(0, 2) * 60 + +time.slice(3, 5));
}
