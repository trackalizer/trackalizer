import { getMetric, type MeasurementDto } from "@trackalizer/shared";
import { formatFixed } from "./format.ts";

export const MEASUREMENTS_QUERY = ["measurements"] as const;

/** Value with unit and exactly the metric's decimals, e.g. "92,3 kg", "29,0 %", "3,37 kg". */
export function formatMeasurement(locale: string, m: Pick<MeasurementDto, "metric" | "value">): string {
  const def = getMetric(m.metric);
  const value = formatFixed(locale, m.value, def?.precision ?? 1);
  return def?.unit ? `${value} ${def.unit}` : value;
}
