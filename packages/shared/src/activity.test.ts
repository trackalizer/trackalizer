import { describe, expect, it } from "vitest";
import { zoneDays } from "./activity.ts";
import type { MeasurementDto } from "./schemas.ts";

const v = (date: string, metric: MeasurementDto["metric"], value: number) =>
  ({ id: `${date}-${metric}`, metric, value, unit: "min", measuredAt: `${date}T12:00:00.000Z`, source: "Polar", note: null }) as MeasurementDto;

describe("zoneDays", () => {
  it("collects the zone minutes per day, newest first, and ignores other metrics", () => {
    const days = zoneDays([
      v("2026-11-06", "activity.zone_rest", 600),
      v("2026-11-07", "activity.zone_rest", 654),
      v("2026-11-07", "activity.zone_sedentary", 380),
      v("2026-11-07", "activity.steps", 14316),
    ]);
    expect(days.map((d) => d.date)).toEqual(["2026-11-07", "2026-11-06"]);
    expect(days[0]).toMatchObject({ total: 1034, minutes: { "activity.zone_rest": 654, "activity.zone_sedentary": 380, "activity.zone_light": 0 } });
  });

  it("limits the number of days", () => {
    expect(zoneDays([v("2026-11-06", "activity.zone_rest", 1), v("2026-11-07", "activity.zone_rest", 1)], 1)).toHaveLength(1);
  });
});
