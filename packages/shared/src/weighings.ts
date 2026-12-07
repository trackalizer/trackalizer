import type { MeasurementDto } from "./schemas.ts";

/** One weighing: all values measured at the same moment. */
export interface Weighing {
  at: string;
  items: MeasurementDto[];
}

/** A calendar month of weighings (local time), newest first. */
export interface WeighingMonth {
  /** "YYYY-MM" of the local month */
  month: string;
  weighings: Weighing[];
  /** Mean body weight of the month (null if no weighing has a weight) */
  avgWeight: number | null;
}

/** Measurements grouped by their moment (one weighing), keeping the input order (newest first). */
export function groupByMoment(rows: MeasurementDto[]): Weighing[] {
  const byAt = new Map<string, Weighing>();
  for (const r of rows) {
    const g = byAt.get(r.measuredAt);
    if (g) g.items.push(r);
    else byAt.set(r.measuredAt, { at: r.measuredAt, items: [r] });
  }
  return [...byAt.values()];
}

/** Local "YYYY-MM" of a timestamp. */
export function localMonth(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Weighings (newest first) split into local calendar months, with the month's mean weight. */
export function groupByMonth(weighings: Weighing[]): WeighingMonth[] {
  const months: WeighingMonth[] = [];
  for (const w of weighings) {
    const month = localMonth(w.at);
    const last = months.at(-1);
    if (last?.month === month) last.weighings.push(w);
    else months.push({ month, weighings: [w], avgWeight: null });
  }
  for (const m of months) {
    const weights = m.weighings.flatMap((w) => w.items.filter((i) => i.metric === "body.weight").map((i) => i.value));
    m.avgWeight = weights.length ? weights.reduce((a, b) => a + b, 0) / weights.length : null;
  }
  return months;
}
