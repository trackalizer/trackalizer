import { NUTRIENTS, type Meal, type NutrientKey } from "@trackalizer/shared";

/** Meal that fits the time of day (log food from the overview or a shared photo). */
export function mealNow(): Meal {
  const h = new Date().getHours();
  return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 21 ? "dinner" : "snacks";
}

/** Today in local time as YYYY-MM-DD. */
export function today(): string {
  return toIsoDate(new Date());
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

/** Monday of the week of `date`. */
export function startOfWeek(date: string): string {
  return addDays(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
}

/** ISO 8601 week number. */
export function isoWeek(date: string): number {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Thursday of this week
  const firstThursday = new Date(d.getFullYear(), 0, 4, 12);
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const d = new Date(`${startOfMonth(date)}T12:00:00`);
  return toIsoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
}

/** Same day in another month, clamped to that month's length. */
export function addMonths(date: string, months: number): string {
  const d = new Date(`${date}T12:00:00`);
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, 12);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0, 12).getDate();
  target.setDate(Math.min(d.getDate(), last));
  return toIsoDate(target);
}

/** Decimal input with comma or point; null if empty or invalid. */
export function parseDecimal(input: string): number | null {
  const v = Number(input.trim().replace(",", "."));
  return input.trim() && Number.isFinite(v) ? v : null;
}

export function formatAmount(locale: string, v: number, digits = 1): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits, useGrouping: false }).format(v);
}

/** Display with exactly `digits` decimals, as scale apps show it ("29,0", "1.834"). */
export function formatFixed(locale: string, v: number, digits: number): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

/** "523 kcal", "12,5 g"; "–" when unknown. */
export function formatNutrient(locale: string, key: NutrientKey, v: number | null, withUnit = true): string {
  if (v === null) return "–";
  const n = NUTRIENTS.find((x) => x.key === key)!;
  const digits = key === "energyKcal" ? 0 : 1;
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(v);
  return withUnit ? `${text} ${n.unit}` : text;
}
