import { describe, expect, it } from "vitest";
import type { MeasurementDto } from "./schemas.ts";
import { groupByMonth, groupByMoment } from "./weighings.ts";

const m = (measuredAt: string, metric: MeasurementDto["metric"], value: number) =>
  ({ id: `${measuredAt}-${metric}`, metric, value, unit: "", measuredAt, note: null, source: null }) as MeasurementDto;

// Local noon, so the month never depends on the test machine's time zone
const at = (date: string) => new Date(`${date}T12:00:00`).toISOString();

describe("weighings", () => {
  const rows = [
    m(at("2026-10-31"), "body.weight", 90),
    m(at("2026-10-31"), "body.fat_percentage", 28),
    m(at("2026-10-07"), "body.weight", 92),
    m(at("2026-09-20"), "body.fat_percentage", 29),
    m(at("2026-08-02"), "body.weight", 95),
  ];

  it("groups values of one moment into a weighing, newest first", () => {
    const w = groupByMoment(rows);
    expect(w.map((x) => x.items.length)).toEqual([2, 1, 1, 1]);
    expect(w[0]!.at).toBe(at("2026-10-31"));
  });

  it("splits weighings into months with the mean weight", () => {
    const months = groupByMonth(groupByMoment(rows));
    expect(months.map((x) => [x.month, x.weighings.length, x.avgWeight])).toEqual([
      ["2026-10", 2, 91],
      ["2026-09", 1, null],
      ["2026-08", 1, 95],
    ]);
  });
});
