import { describe, expect, it } from "vitest";
import { easterSunday, holidayConfigSchema, holidaysBetween, holidaysOfYear } from "./holidays.ts";

describe("holidays", () => {
  it("computes Easter", () => {
    expect(["2024", "2025", "2026", "2027", "2038"].map((y) => easterSunday(+y))).toEqual(["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"]);
  });

  it("knows the German states' holidays", () => {
    const bw = holidaysOfYear({ country: "DE", region: "BW" }, 2026);
    expect(bw.map((h) => `${h.day} ${h.key}`)).toEqual([
      "2026-01-01 newYear",
      "2026-01-06 epiphany",
      "2026-04-03 goodFriday",
      "2026-04-06 easterMonday",
      "2026-05-01 labourDay",
      "2026-05-14 ascension",
      "2026-05-25 whitMonday",
      "2026-06-04 corpusChristi",
      "2026-10-03 germanUnity",
      "2026-11-01 allSaints",
      "2026-12-25 christmasDay",
      "2026-12-26 boxingDay",
    ]);
    const keys = (region: string, year = 2026) => holidaysOfYear({ country: "DE", region }, year).map((h) => h.key);
    expect(holidaysOfYear({ country: "DE", region: "SN" }, 2026).find((h) => h.key === "repentance")?.day).toBe("2026-11-18");
    expect(holidaysOfYear({ country: "DE", region: "SN" }, 2027).find((h) => h.key === "repentance")?.day).toBe("2027-11-17");
    expect(keys("BB")).toContain("easterSunday");
    expect(keys("HH")).toContain("reformation");
    expect(keys("HH", 2016)).not.toContain("reformation");
    expect(keys("BW", 2017)).toContain("reformation");
    expect(keys("BE")).toContain("womensDay");
    expect(keys("MV", 2022)).not.toContain("womensDay");
    expect(keys("TH")).toContain("childrensDay");
    expect(keys("SL")).toContain("assumption");
    expect(keys("BE")).toHaveLength(10);
  });

  it("knows Austria and filters ranges", () => {
    expect(holidaysOfYear({ country: "AT", region: null }, 2026)).toHaveLength(13);
    expect(holidaysBetween({ country: "DE", region: "BY" }, "2026-12-20", "2027-01-10").map((h) => h.day)).toEqual(["2026-12-25", "2026-12-26", "2027-01-01", "2027-01-06"]);
  });

  it("checks the region", () => {
    expect(holidayConfigSchema.safeParse({ country: "DE", region: "BW" }).success).toBe(true);
    expect(holidayConfigSchema.safeParse({ country: "DE", region: null }).success).toBe(false);
    expect(holidayConfigSchema.safeParse({ country: "AT", region: "BW" }).success).toBe(false);
    expect(holidayConfigSchema.safeParse({ country: "AT" }).success).toBe(true);
  });
});
