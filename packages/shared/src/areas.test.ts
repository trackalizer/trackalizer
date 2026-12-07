import { describe, expect, it } from "vitest";
import { areaSettingsSchema, completeAreaSettings } from "./areas.ts";

describe("area settings", () => {
  it("defaults to all areas on, the first three pinned", () => {
    expect(completeAreaSettings(undefined)).toEqual([
      { area: "nutrition", enabled: true, pinned: true },
      { area: "body", enabled: true, pinned: true },
      { area: "activity", enabled: true, pinned: true },
      { area: "calendar", enabled: true, pinned: false },
      { area: "contacts", enabled: true, pinned: false },
      { area: "ledgers", enabled: true, pinned: false },
      { area: "shopping", enabled: true, pinned: false },
      { area: "vehicles", enabled: true, pinned: false },
      { area: "inventory", enabled: true, pinned: false },
      { area: "budget", enabled: true, pinned: false },
      { area: "insights", enabled: true, pinned: false },
    ]);
  });

  it("keeps the stored order and appends missing areas", () => {
    expect(completeAreaSettings([{ area: "body", enabled: false, pinned: false }])).toEqual([
      { area: "body", enabled: false, pinned: false },
      { area: "nutrition", enabled: true, pinned: true },
      { area: "activity", enabled: true, pinned: true },
      { area: "calendar", enabled: true, pinned: false },
      { area: "contacts", enabled: true, pinned: false },
      { area: "ledgers", enabled: true, pinned: false },
      { area: "shopping", enabled: true, pinned: false },
      { area: "vehicles", enabled: true, pinned: false },
      { area: "inventory", enabled: true, pinned: false },
      { area: "budget", enabled: true, pinned: false },
      { area: "insights", enabled: true, pinned: false },
    ]);
  });

  it("adds a new area to an older setting without pinning more than allowed", () => {
    const stored = [
      { area: "nutrition", enabled: true, pinned: true },
      { area: "body", enabled: true, pinned: true },
    ];
    expect(completeAreaSettings(stored).at(2)).toEqual({ area: "activity", enabled: true, pinned: true });
  });

  it("never pins a disabled area and ignores invalid input", () => {
    expect(completeAreaSettings([{ area: "nutrition", enabled: false, pinned: true }])[0]).toEqual({
      area: "nutrition",
      enabled: false,
      pinned: false,
    });
    expect(completeAreaSettings([{ area: "unknown", enabled: true, pinned: true }])).toHaveLength(11);
  });

  it("rejects duplicates", () => {
    const dup = [
      { area: "body", enabled: true, pinned: true },
      { area: "body", enabled: true, pinned: false },
    ];
    expect(areaSettingsSchema.safeParse(dup).success).toBe(false);
  });
});
