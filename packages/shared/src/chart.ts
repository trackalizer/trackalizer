import type { MetricKey } from "./metrics.ts";
import type { MeasurementDto } from "./schemas.ts";

/** Time ranges of the history charts. */
export const CHART_RANGES = ["1m", "3m", "1y", "all"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

/** Start of a range counted back from `now`; null = everything. */
export function rangeStart(range: ChartRange, now = new Date()): Date | null {
  if (range === "all") return null;
  const d = new Date(now);
  if (range === "1m") d.setMonth(d.getMonth() - 1);
  else if (range === "3m") d.setMonth(d.getMonth() - 3);
  else d.setFullYear(d.getFullYear() - 1);
  return d;
}

export interface ChartPoint {
  /** Milliseconds since epoch. */
  t: number;
  v: number;
  id: string;
}

/** The values of one metric since `from`, oldest first. */
export function metricSeries(rows: MeasurementDto[], metric: MetricKey, from: Date | null): ChartPoint[] {
  const start = from?.getTime() ?? -Infinity;
  return rows
    .filter((r) => r.metric === metric)
    .map((r) => ({ t: Date.parse(r.measuredAt), v: r.value, id: r.id }))
    .filter((p) => p.t >= start)
    .sort((a, b) => a.t - b.t);
}

/** Metrics that have at least one value, in catalog order. */
export function metricsWithData(rows: MeasurementDto[], order: readonly MetricKey[]): MetricKey[] {
  const present = new Set(rows.map((r) => r.metric));
  return order.filter((m) => present.has(m));
}

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** Round axis bounds and about `count` evenly spaced ticks (1, 2, 2.5 or 5 × 10^n) around the values. */
export function niceScale(values: number[], count = 4): Scale {
  if (values.length === 0) return { min: 0, max: 1, ticks: [0, 1] };
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.02 || 1;
    lo -= pad;
    hi += pad;
  }
  const raw = (hi - lo) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((f) => f * magnitude >= raw) ?? 10) * magnitude;
  const round = (v: number) => Number(v.toFixed(10));
  const min = round(Math.floor(lo / step) * step);
  const max = round(Math.ceil(hi / step) * step);
  const ticks: number[] = [];
  // Rounded to avoid 92.30000000000001 from floating point steps
  for (let i = 0; min + i * step <= max + step / 2; i++) ticks.push(round(min + i * step));
  return { min, max, ticks };
}
