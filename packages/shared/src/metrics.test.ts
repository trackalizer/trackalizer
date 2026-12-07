import { describe, expect, it } from "vitest";
import { isZoneMetric, zoneMinutes } from "./metrics.ts";

describe("activity zones", () => {
  it("sums the segments per zone until the next sample and the day's end", () => {
    const samples = [
      { zone: "SEDENTARY", timestamp: "2026-11-07T07:00" },
      { zone: "SLEEP", timestamp: "2026-11-07T00:00:00" },
      { zone: "LIGHT", timestamp: "2026-11-07T08:30:00" },
      { zone: "SEDENTARY", timestamp: "2026-11-07T09:00:00" },
      { zone: "VIGOROUS", timestamp: "2026-11-07T23:50:00" },
    ];
    expect(zoneMinutes(samples, "2026-11-08T00:00:00")).toEqual({
      "activity.zone_rest": 420,
      "activity.zone_sedentary": 90 + 890,
      "activity.zone_light": 30,
      "activity.zone_vigorous": 10,
    });
  });

  it("skips unknown zones and empty input", () => {
    expect(zoneMinutes([{ zone: "NON_WEAR", timestamp: "2026-11-07T00:00" }], "2026-11-07T01:00")).toEqual({});
    expect(zoneMinutes([], "2026-11-07T01:00")).toEqual({});
  });

  it("knows the zone metrics", () => {
    expect(isZoneMetric("activity.zone_light")).toBe(true);
    expect(isZoneMetric("activity.steps")).toBe(false);
  });
});
