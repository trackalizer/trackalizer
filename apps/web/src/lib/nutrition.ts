import { NUTRIENTS, type Meal, type NutrientKey } from "@trackalizer/shared";

/** Local calendar day as "YYYY-MM-DD". */
export function toDateString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const today = () => toDateString(new Date());

/** The meal that fits the time of day (for "log food" from the overview). */
export function mealNow(): Meal {
  const h = new Date().getHours();
  return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 21 ? "dinner" : "snacks";
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return toDateString(new Date(y, m - 1, d + days));
}

/** Parses "12,5" or "12.5"; empty or invalid input gives null. */
export function parseDecimal(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const precisionOf = new Map<NutrientKey, number>(NUTRIENTS.map((n) => [n.key, n.precision]));
const unitOf = new Map<NutrientKey, string>(NUTRIENTS.map((n) => [n.key, n.unit]));

/** Formats a nutrient value with its unit, "–" when unknown. */
export function formatNutrient(locale: string, key: NutrientKey, value: number | null, withUnit = true): string {
  if (value === null) return "–";
  const precision = precisionOf.get(key) ?? 1;
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: precision }).format(value);
  return withUnit ? `${text} ${unitOf.get(key)}` : text;
}

/** Amount without thousands separator, so it can be put back into an input ("1000", not "1.000"). */
export function formatAmount(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false }).format(value);
}

const parse = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

/** Monday of the week containing `date`. */
export function startOfWeek(date: string): string {
  const d = parse(date);
  return addDays(date, -((d.getDay() + 6) % 7));
}

/** ISO 8601 week number. */
export function isoWeek(date: string): number {
  const d = parse(date);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Thursday of this week
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const d = parse(startOfMonth(date));
  return toDateString(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/** Same day in another month, clamped to that month's length. */
export function addMonths(date: string, months: number): string {
  const d = parse(date);
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), last));
  return toDateString(target);
}

export const toLocalDate = parse;
