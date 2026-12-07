import type { VehicleReminderDto } from "@trackalizer/shared";
import type { Messages } from "../../i18n/de.ts";
import { dayDate } from "../../lib/calendar.ts";

export const VEHICLES_QUERY = ["vehicles"] as const;

export const kmText = (locale: string, km: number) => `${new Intl.NumberFormat(locale).format(km)} km`;
export const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
/** Whole km from an input ("12.345" or "12345"), else null. */
export const intOrNull = (s: string) => {
  const v = s.trim().replace(/[.\s]/g, "");
  return /^\d+$/.test(v) ? Number(v) : null;
};

/** "HU am 31.3.2027 · 58.000 km", "HU ist fällig" … */
export function reminderText(t: Messages, locale: string, r: VehicleReminderDto): string {
  const k = t.vehicles;
  const head = !r.due ? k.dueUnknown(r.title, r.dueKm !== null ? kmText(locale, r.dueKm) : "") : r.overdue ? k.overdue(r.title) : k.dueOn(r.title, dateText(locale, r.due));
  return r.due && r.dueKm !== null ? `${head} · ${kmText(locale, r.dueKm)}` : head;
}
