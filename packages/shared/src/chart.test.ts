import { describe, expect, it } from "vitest";
import { metricSeries, metricsWithData, niceScale, rangeStart } from "./chart.ts";
import type { MeasurementDto } from "./schemas.ts";

const row = (metric: MeasurementDto["metric"], value: number, measuredAt: string, id = measuredAt): MeasurementDto => ({
  id,
  metric,
  value,
  unit: "kg",
  measuredAt,
  source: null,
  note: null,
});

describe("chart helpers", () => {
  it("counts ranges back from now in local calendar months", () => {
    const now = new Date(2026, 10, 8, 10, 0);
    expect(rangeStart("1m", now)).toEqual(new Date(2026, 9, 8, 10, 0));
    expect(rangeStart("3m", now)).toEqual(new Date(2026, 7, 8, 10, 0));
    expect(rangeStart("1y", now)).toEqual(new Date(2025, 10, 8, 10, 0));
    expect(rangeStart("all", now)).toBeNull();
  });

  it("picks one metric since a start, oldest first", () => {
    const rows = [
      row("body.weight", 92.3, "2026-11-08T08:57:00Z"),
      row("body.fat_percentage", 29, "2026-11-08T08:57:00Z", "fat"),
      row("body.weight", 91.9, "2026-11-01T08:47:00Z"),
      row("body.weight", 95, "2026-01-01T08:00:00Z"),
    ];
    expect(metricSeries(rows, "body.weight", new Date("2026-10-01T00:00:00Z")).map((p) => p.v)).toEqual([91.9, 92.3]);
    expect(metricSeries(rows, "body.weight", null)).toHaveLength(3);
    expect(metricsWithData(rows, ["body.weight", "body.muscle_mass", "body.fat_percentage"])).toEqual([
      "body.weight",
      "body.fat_percentage",
    ]);
  });

  it("finds round axis bounds", () => {
    expect(niceScale([91.9, 92.3])).toEqual({ min: 91.9, max: 92.3, ticks: [91.9, 92, 92.1, 92.2, 92.3] });
    expect(niceScale([84.2, 99.4])).toEqual({ min: 80, max: 100, ticks: [80, 85, 90, 95, 100] });
    const flat = niceScale([16]);
    expect(flat.min).toBeLessThan(16);
    expect(flat.max).toBeGreaterThan(16);
    expect(niceScale([])).toEqual({ min: 0, max: 1, ticks: [0, 1] });
  });
});
