import { addDays, CALENDAR_COLORS, describeReminder, weekdayIndex, type CalendarColor, type CalendarDto, type CalendarIcon, type OccurrenceDto } from "@trackalizer/shared";
import { router } from "expo-router";
import type { IconName } from "../components/ui.tsx";
import type { Messages } from "../i18n/de.ts";

/** Query keys under "calendar", so one invalidation refreshes lists and scheduled reminders. */
export const CALENDAR_QUERY = ["calendar"] as const;

export const weekStart = (day: string) => addDays(day, -weekdayIndex(day));
export const monthStart = (day: string) => `${day.slice(0, 8)}01`;

/** The 42 days (6 weeks from Monday) of a month grid. */
export function monthGrid(day: string): string[] {
  const first = weekStart(monthStart(day));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

export function shiftMonth(day: string, steps: number): string {
  const d = new Date(`${monthStart(day)}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + steps);
  return d.toISOString().slice(0, 10);
}

export const colorHex = (c: CalendarColor) => CALENDAR_COLORS[c];
export const onDay = (o: OccurrenceDto, day: string) => o.start.slice(0, 10) <= day && o.end.slice(0, 10) >= day;
export const timeOf = (value: string) => value.slice(11, 16);
export const dayDate = (day: string) => new Date(`${day}T12:00:00`);

export function calendarName(t: Messages, c: Pick<CalendarDto, "kind" | "name">): string {
  if (c.name) return c.name;
  return c.kind === "birthdays" ? t.calendar.birthdaysCalendar : c.kind === "vehicles" ? t.calendar.vehiclesCalendar : c.kind === "inventory" ? t.calendar.inventoryCalendar : c.kind === "holidays" ? t.calendar.holidaysCalendar : t.calendar.ownCalendar;
}

export function occurrenceTitle(t: Messages, o: OccurrenceDto): string {
  if (o.kind === "birthday") return t.calendar.birthdayOf(o.title, o.years);
  if (o.kind === "anniversary") return t.calendar.anniversaryOf(o.label ?? "", o.title, o.years);
  if (o.kind === "vehicle") return `${o.title} · ${o.label ?? ""}`;
  if (o.kind === "inventory") {
    if (o.inventoryKind === "warranty") return t.calendar.warrantyEnds(o.label ?? o.title);
    if (o.inventoryKind === "guarantee") return t.calendar.guaranteeEnds(o.label ?? o.title);
    return `${o.title} · ${o.label ?? ""}`;
  }
  if (o.kind === "holiday" && o.holiday) return t.calendar.holidayName(o.holiday);
  return o.title;
}

/** Short title next to an icon: birthdays show the name (and age), the cake says the rest. */
export function occurrenceShortTitle(t: Messages, o: OccurrenceDto): string {
  if (o.kind === "birthday") return o.years !== null ? `${o.title} (${o.years})` : o.title;
  return occurrenceTitle(t, o);
}

/** Material icon per calendar icon key (same choice as the web). */
export const CALENDAR_ICON_NAMES: Record<CalendarIcon, IconName> = {
  trash: "delete",
  bio: "compost",
  paper: "description",
  recycling: "recycling",
  glass: "wine-bar",
  garden: "yard",
  bulky: "chair",
  hazard: "warning",
  event: "event",
  work: "work",
  school: "school",
  sport: "fitness-center",
  medical: "medical-services",
  pet: "pets",
  car: "directions-car",
  home: "home",
  party: "celebration",
  travel: "flight",
};

/** Icon of an occurrence: cake for birthdays, heart for anniversaries, else the calendar's (or waste type's). */
export function occurrenceIcon(o: OccurrenceDto): IconName | null {
  if (o.kind === "birthday") return "cake";
  if (o.kind === "anniversary") return "favorite-border";
  return o.icon ? CALENDAR_ICON_NAMES[o.icon] : null;
}

export function reminderText(t: Messages, minutes: number, allDay: boolean): string {
  const d = describeReminder(minutes, allDay);
  if ("minutes" in d) return t.calendar.reminderBefore(d.minutes);
  return t.calendar.reminderAllDay(d.days, d.time);
}

export const REMINDER_PRESETS = {
  timed: [0, 5, 10, 15, 30, 60, 120, 1440],
  allDay: [-540, -420, 300, 900, 2340, 9540],
};

/** "Today", "Tomorrow" or a short date, relative to `reference` (a local day). */
export function relativeDay(t: Messages, locale: string, day: string, reference: string): string {
  if (day === reference) return t.calendar.today;
  if (day === addDays(reference, 1)) return t.calendar.tomorrow;
  return dayDate(day).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}

/** When an occurrence is, relative to a local day: "Tomorrow", "Today, 18:00", "Fri, 14 Nov". */
export function occurrenceWhen(t: Messages, locale: string, o: OccurrenceDto, reference: string): string {
  const day = o.start.slice(0, 10) < reference ? reference : o.start.slice(0, 10);
  const label = relativeDay(t, locale, day, reference);
  return o.allDay ? label : `${label}, ${timeOf(o.start)}`;
}

/** Opens an occurrence: own events in the editor, everything else as a read-only view. */
export function openOccurrence(o: OccurrenceDto) {
  router.push({ pathname: "/event", params: { occurrence: JSON.stringify(o) } });
}
