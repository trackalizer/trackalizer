import { addDays, isValidTimeZone, localDateTime, SET_POSITIONS, weekdayIndex, WEEKDAYS, zonedInstant, type Recurrence, type SetPosition, type Weekday } from "@trackalizer/shared";

/*
 * iCalendar (RFC 5545): reading subscribed calendars and writing the feed for phone calendar apps.
 * Reading covers what calendar exports usually contain: single and repeating VEVENTs (RRULE with
 * FREQ, INTERVAL, simple BYDAY, monthly on the n-th/last weekday, UNTIL, COUNT), EXDATE and changed occurrences (RECURRENCE-ID).
 * Repetition rules beyond that keep only the first occurrence.
 */

/** Events read from one calendar at most (series, single ones and changed occurrences together). */
export const MAX_ICS_EVENTS = 20_000;
/** Excluded dates kept per series. */
export const MAX_ICS_EXDATES = 2_000;

export interface IcsEvent {
  uid: string;
  title: string;
  location: string;
  notes: string;
  allDay: boolean;
  /** Local values in the target zone ("YYYY-MM-DD" or "YYYY-MM-DDTHH:mm"; all-day end inclusive). */
  start: string;
  end: string;
  recurrence: Recurrence | null;
  exdates: string[];
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Unfolded content lines split into name, parameters and value. */
function parseLines(text: string): Prop[] {
  const lines = text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out: Prop[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    // The value starts at the first colon outside a quoted parameter value
    let quoted = false;
    let colon = -1;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (line[i] === ":" && !quoted) {
        colon = i;
        break;
      }
    }
    if (colon < 0) continue;
    const [name, ...rawParams] = line.slice(0, colon).split(";");
    const params: Record<string, string> = {};
    for (const p of rawParams) {
      const eq = p.indexOf("=");
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
    }
    out.push({ name: name!.toUpperCase(), params, value: line.slice(colon + 1) });
  }
  return out;
}

function unescapeText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

/**
 * A DATE or DATE-TIME value as local value in `timeZone` (floating times stay as they are).
 * `zoneValid` says whether the TZID was already checked (callers converting many values of one
 * property check it once).
 */
function toLocal(prop: Prop, timeZone: string, zoneValid?: boolean): { value: string; allDay: boolean } | null {
  const v = prop.value.trim();
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (date || prop.params.VALUE === "DATE") {
    const d = date ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    return d ? { value: `${d[1]}-${d[2]}-${d[3]}`, allDay: true } : null;
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const wall = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  if (m[7]) return { value: localDateTime(new Date(`${wall}:00Z`), timeZone), allDay: false };
  const tzid = prop.params.TZID;
  if (tzid && tzid !== timeZone && (zoneValid ?? isValidTimeZone(tzid))) {
    return { value: localDateTime(zonedInstant(wall, tzid), timeZone), allDay: false };
  }
  return { value: wall, allDay: false };
}

/** RRULE → Recurrence, or null when it uses parts we cannot repeat faithfully. */
function parseRule(value: string, timeZone: string): Recurrence | null {
  const parts = Object.fromEntries(value.split(";").map((p) => p.split("=") as [string, string]));
  const freq = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" }[parts.FREQ ?? ""] as Recurrence["freq"] | undefined;
  if (!freq) return null;
  const supported = new Set(["FREQ", "INTERVAL", "BYDAY", "BYSETPOS", "UNTIL", "COUNT", "WKST"]);
  if (Object.keys(parts).some((k) => !supported.has(k))) return null;
  let byDay: Weekday[] = [];
  let setPos: number | null = null;
  if (freq === "monthly" && parts.BYDAY) {
    // "1SU" (first Sunday), "-1FR" (last Friday), or "SU" with BYSETPOS=1; the weekday is the start's
    const m = /^([+-]?\d)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(parts.BYDAY);
    const pos = m?.[1] ? parseInt(m[1], 10) : parts.BYSETPOS ? parseInt(parts.BYSETPOS, 10) : NaN;
    if (!m || !SET_POSITIONS.includes(pos as SetPosition)) return null;
    setPos = pos;
  } else if (parts.BYSETPOS) return null;
  else if (parts.BYDAY) {
    if (freq !== "weekly") return null;
    byDay = parts.BYDAY.split(",") as Weekday[];
    if (byDay.some((d) => !WEEKDAYS.includes(d))) return null;
  }
  let until: string | null = null;
  if (parts.UNTIL) {
    const u = toLocal({ name: "UNTIL", params: {}, value: parts.UNTIL }, timeZone);
    if (!u) return null;
    until = u.value.slice(0, 10);
  }
  const interval = parts.INTERVAL ? Math.min(999, Math.max(1, parseInt(parts.INTERVAL, 10) || 1)) : 1;
  const count = parts.COUNT ? Math.min(999, Math.max(1, parseInt(parts.COUNT, 10) || 1)) : null;
  return { freq, interval, byDay, ...(setPos ? { setPos } : {}), until, count };
}

/** Duration "P1D", "PT1H30M" … in minutes. */
function parseDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m) return null;
  const minutes = (+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 1440 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0);
  return m[1] === "-" ? -minutes : minutes;
}

function addMinutes(value: string, minutes: number): string {
  const at = new Date(`${value}:00Z`).getTime() + minutes * 60_000;
  return new Date(at).toISOString().slice(0, 16);
}

/** Events of an ICS file, times converted to `timeZone`. */
export function parseIcs(text: string, timeZone: string): IcsEvent[] {
  const props = parseLines(text);
  const events: IcsEvent[] = [];
  const overrides: { uid: string; recurrenceId: string; event: IcsEvent }[] = [];
  let current: Prop[] | null = null;
  let depth = 0; // nested components (VALARM) inside a VEVENT
  for (const p of props) {
    if (p.name === "BEGIN" && p.value.toUpperCase() === "VEVENT") {
      current = [];
      depth = 0;
    } else if (current && p.name === "BEGIN") depth++;
    else if (current && p.name === "END" && p.value.toUpperCase() !== "VEVENT") depth--;
    else if (current && p.name === "END") {
      // Beyond the limit, further events are left out
      const parsed = events.length + overrides.length < MAX_ICS_EVENTS ? buildEvent(current, timeZone, events.length + overrides.length) : null;
      if (parsed) {
        if (parsed.recurrenceId) overrides.push({ uid: parsed.event.uid, recurrenceId: parsed.recurrenceId, event: parsed.event });
        else events.push(parsed.event);
      }
      current = null;
    } else if (current && depth === 0) current.push(p);
  }
  // A changed occurrence: left out of its series, kept as an event of its own (series by UID,
  // their excluded dates as sets – linear in the number of overrides)
  const series = new Map<string, { event: IcsEvent; exdates: Set<string> }>();
  for (const e of events) if (!series.has(e.uid)) series.set(e.uid, { event: e, exdates: new Set(e.exdates) });
  for (const o of overrides) {
    const s = series.get(o.uid);
    if (s && s.exdates.size < MAX_ICS_EXDATES && !s.exdates.has(o.recurrenceId)) {
      s.exdates.add(o.recurrenceId);
      s.event.exdates.push(o.recurrenceId);
    }
    events.push({ ...o.event, uid: `${o.uid}#${o.recurrenceId}` });
  }
  return events;
}

function buildEvent(props: Prop[], timeZone: string, index: number): { event: IcsEvent; recurrenceId: string | null } | null {
  const get = (name: string) => props.find((p) => p.name === name);
  const dtstart = get("DTSTART");
  if (!dtstart) return null;
  if ((get("STATUS")?.value ?? "").toUpperCase() === "CANCELLED") return null;
  const start = toLocal(dtstart, timeZone);
  if (!start) return null;
  let end = start.value;
  const dtend = get("DTEND");
  const duration = get("DURATION");
  if (dtend) {
    const e = toLocal(dtend, timeZone);
    if (e) end = start.allDay ? addDays(e.value.slice(0, 10), -1) : e.value;
  } else if (duration) {
    const minutes = parseDuration(duration.value);
    if (minutes !== null) end = start.allDay ? addDays(start.value, Math.max(0, Math.ceil(minutes / 1440) - 1)) : addMinutes(start.value, minutes);
  }
  if (end < start.value) end = start.value;
  const rrule = get("RRULE");
  const recurrence = rrule ? parseRule(rrule.value, timeZone) : null;
  const exdates: string[] = [];
  for (const p of props.filter((x) => x.name === "EXDATE")) {
    const zoneValid = p.params.TZID ? isValidTimeZone(p.params.TZID) : false;
    // Walks the list value by value and stops at the limit, also across several EXDATE lines
    for (let from = 0; from <= p.value.length && exdates.length < MAX_ICS_EXDATES; ) {
      const comma = p.value.indexOf(",", from);
      const to = comma < 0 ? p.value.length : comma;
      const local = toLocal({ ...p, value: p.value.slice(from, to) }, timeZone, zoneValid);
      if (local) exdates.push(start.allDay ? local.value.slice(0, 10) : local.value);
      from = to + 1;
    }
  }
  const recurrenceIdProp = get("RECURRENCE-ID");
  const recurrenceId = recurrenceIdProp ? toLocal(recurrenceIdProp, timeZone)?.value ?? null : null;
  const text = (name: string) => unescapeText(get(name)?.value ?? "").trim();
  return {
    event: {
      uid: get("UID")?.value.trim() || `no-uid-${index}-${start.value}`,
      title: (text("SUMMARY") || "–").slice(0, 200),
      location: text("LOCATION").slice(0, 300),
      notes: text("DESCRIPTION").slice(0, 5000),
      allDay: start.allDay,
      start: start.value,
      end,
      recurrence,
      exdates,
    },
    recurrenceId,
  };
}

// ---------------------------------------------------------------------------------------------
// Writing

export interface FeedEvent {
  uid: string;
  title: string;
  location?: string;
  notes?: string;
  allDay: boolean;
  start: string;
  end: string;
  timeZone: string;
  recurrence: Recurrence | null;
  exdates: string[];
  reminders: number[];
  updatedAt: Date;
}

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets are folded (continuation lines start with a space). */
function fold(line: string): string {
  const bytes = Buffer.from(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let rest = line;
  let limit = 75;
  while (Buffer.byteLength(rest) > limit) {
    let cut = Math.min(rest.length, limit);
    while (Buffer.byteLength(rest.slice(0, cut)) > limit) cut--;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    limit = 74;
  }
  parts.push(rest);
  return parts.join("\r\n ");
}

const icsDate = (day: string) => day.replace(/-/g, "");
const icsDateTime = (value: string) => `${value.slice(0, 10).replace(/-/g, "")}T${value.slice(11, 13)}${value.slice(14, 16)}00`;

function formatRule(r: Recurrence, start: string, allDay: boolean, timeZone: string): string {
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.byDay.length) parts.push(`BYDAY=${r.byDay.join(",")}`);
  if (r.freq === "monthly" && r.setPos) parts.push(`BYDAY=${r.setPos}${WEEKDAYS[weekdayIndex(start.slice(0, 10))]}`);
  if (r.count) parts.push(`COUNT=${r.count}`);
  else if (r.until) {
    // UNTIL must match DTSTART's type; for timed events the end of that day in UTC
    if (allDay) parts.push(`UNTIL=${icsDate(r.until)}`);
    else parts.push(`UNTIL=${new Date(new Date(`${r.until}T23:59:59Z`).getTime() - tzShift(r.until, timeZone)).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`);
  }
  return parts.join(";");
}

/** Offset of a zone at noon of a day, in ms (enough for UNTIL at the end of that day). */
function tzShift(day: string, timeZone: string): number {
  const noon = new Date(`${day}T12:00:00Z`);
  return new Date(`${localDateTime(noon, timeZone)}:00Z`).getTime() - noon.getTime();
}

export function writeIcs(name: string, events: FeedEvent[]): string {
  const now = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Trackalizer//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${escapeText(e.uid)}`, `DTSTAMP:${now}`);
    lines.push(`LAST-MODIFIED:${e.updatedAt.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(e.start)}`, `DTEND;VALUE=DATE:${icsDate(addDays(e.end, 1))}`);
    } else {
      lines.push(`DTSTART;TZID=${e.timeZone}:${icsDateTime(e.start)}`, `DTEND;TZID=${e.timeZone}:${icsDateTime(e.end)}`);
    }
    if (e.recurrence) lines.push(`RRULE:${formatRule(e.recurrence, e.start, e.allDay, e.timeZone)}`);
    for (const x of e.exdates) {
      lines.push(e.allDay ? `EXDATE;VALUE=DATE:${icsDate(x)}` : `EXDATE;TZID=${e.timeZone}:${icsDateTime(x)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.notes) lines.push(`DESCRIPTION:${escapeText(e.notes)}`);
    if (e.allDay) lines.push("TRANSP:TRANSPARENT");
    for (const m of e.reminders) {
      const trigger = m >= 0 ? `-PT${m}M` : `PT${-m}M`;
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:${trigger}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
