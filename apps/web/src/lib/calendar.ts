import { addDays, CALENDAR_COLORS, describeReminder, weekdayIndex, type CalendarColor, type CalendarDto, type CalendarIcon, type OccurrenceDto } from "@trackalizer/shared";
import type { IconName } from "../components/Icon.tsx";
import type { Messages } from "../i18n/de.ts";

export type CalendarView = "month" | "week" | "agenda";

/** Monday of the week a day is in. */
export const weekStart = (day: string) => addDays(day, -weekdayIndex(day));

/** First day of the month a day is in. */
export const monthStart = (day: string) => `${day.slice(0, 8)}01`;

/** The 42 days (6 weeks from Monday) of a month grid. */
export function monthGrid(day: string): string[] {
  const first = weekStart(monthStart(day));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/** Moves the cursor by one view period. */
export function shift(day: string, view: CalendarView, steps: number): string {
  if (view === "week") return addDays(day, 7 * steps);
  if (view === "agenda") return addDays(day, 30 * steps);
  const d = new Date(`${monthStart(day)}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + steps);
  return d.toISOString().slice(0, 10);
}

/** Days `from`…`to` loaded for a view. */
export function viewRange(day: string, view: CalendarView): { from: string; to: string } {
  if (view === "month") {
    const grid = monthGrid(day);
    return { from: grid[0]!, to: grid[41]! };
  }
  if (view === "week") return { from: weekStart(day), to: addDays(weekStart(day), 6) };
  return { from: day, to: addDays(day, 59) };
}

export const colorHex = (c: CalendarColor) => CALENDAR_COLORS[c];

/** Whether an occurrence touches a day. */
export const onDay = (o: OccurrenceDto, day: string) => o.start.slice(0, 10) <= day && o.end.slice(0, 10) >= day;

/** "HH:mm" of a local value. */
export const timeOf = (value: string) => value.slice(11, 16);

/** Date of a local "YYYY-MM-DD" for formatting (noon, so no zone shifts the day). */
export const dayDate = (day: string) => new Date(`${day}T12:00:00`);

/** Name to show for a calendar (built-in ones have an empty name). */
export function calendarName(t: Messages, c: Pick<CalendarDto, "kind" | "name">): string {
  if (c.name) return c.name;
  return c.kind === "birthdays" ? t.calendar.birthdaysCalendar : c.kind === "vehicles" ? t.calendar.vehiclesCalendar : c.kind === "inventory" ? t.calendar.inventoryCalendar : c.kind === "holidays" ? t.calendar.holidaysCalendar : t.calendar.ownCalendar;
}

/** Title of an occurrence (birthdays and anniversaries are worded by the UI). */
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

/** Material icon per calendar icon key. */
export const CALENDAR_ICON_NAMES: Record<CalendarIcon, IconName> = {
  trash: "delete",
  bio: "compost",
  paper: "description",
  recycling: "recycling",
  glass: "wine_bar",
  garden: "yard",
  bulky: "chair",
  hazard: "warning",
  event: "event",
  work: "work",
  school: "school",
  sport: "fitness_center",
  medical: "medical_services",
  pet: "pets",
  car: "directions_car",
  home: "home",
  party: "celebration",
  travel: "flight",
};

/** Icon of an occurrence: cake for birthdays, heart for anniversaries, else the calendar's (or waste type's). */
export function occurrenceIcon(o: OccurrenceDto): IconName | null {
  if (o.kind === "birthday") return "cake";
  if (o.kind === "anniversary") return "favorite";
  return o.icon ? CALENDAR_ICON_NAMES[o.icon] : null;
}

/** Text of a reminder offset. */
export function reminderText(t: Messages, minutes: number, allDay: boolean): string {
  const d = describeReminder(minutes, allDay);
  if ("minutes" in d) return t.calendar.reminderBefore(d.minutes);
  return t.calendar.reminderAllDay(d.days, d.time);
}

/** Choices offered when adding a reminder. */
export const REMINDER_PRESETS = {
  timed: [0, 5, 10, 15, 30, 60, 120, 1440, 2880],
  allDay: [-540, -420, 300, 900, 2340, 9540],
};
