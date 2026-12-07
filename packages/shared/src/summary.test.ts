import { describe, expect, it } from "vitest";
import { classifyDay, periodStats, summaryQuerySchema, type DaySummaryDto } from "./summary.ts";

const day = (date: string, kcal: number, target: number | null, tdee: number | null = null): DaySummaryDto => {
  const logged = kcal > 0;
  return {
    date,
    entries: logged ? 3 : 0,
    totals: { energyKcal: kcal, protein: 100, carbs: 200, fat: 60 },
    targets: target === null ? null : { energyKcal: target, protein: 150, carbs: 220, fat: 70 },
    tdee,
    status: classifyDay(kcal, target, logged),
    cost: logged ? { cents: 500, coverage: 0.5 } : null,
  };
};

describe("classifyDay", () => {
  it("rates against ±10 % of the target", () => {
    expect(classifyDay(2200, 2000, true)).toBe("within");
    expect(classifyDay(1800, 2000, true)).toBe("within");
    expect(classifyDay(2201, 2000, true)).toBe("over");
    expect(classifyDay(1799, 2000, true)).toBe("under");
  });

  it("keeps unlogged days and days without goal apart", () => {
    expect(classifyDay(0, 2000, false)).toBe("none");
    expect(classifyDay(1500, null, true)).toBe("no_target");
    expect(classifyDay(500, 2000, true, true)).toBe("open");
  });
});

describe("periodStats", () => {
  it("averages over logged days only and sums the energy balance", () => {
    const stats = periodStats(
      [
        day("2026-11-02", 2000, 2000, 2500),
        day("2026-11-03", 2500, 2000, 2500),
        day("2026-11-04", 0, 2000, 2500),
        day("2026-11-05", 1500, null),
      ],
      { start: 90, end: 89.4 },
    );
    expect(stats).toMatchObject({ loggedDays: 3, ratedDays: 2, withinDays: 1, overDays: 1, underDays: 0 });
    expect(stats.average?.energyKcal).toBe(2000);
    expect(stats.averageTarget?.energyKcal).toBe(2000);
    // only days with known expenditure: (2000 − 2500) + (2500 − 2500)
    expect(stats.energyBalance).toBe(-500);
    expect(stats.energyBalanceKg).toBe(-0.06);
    expect(stats.weight).toEqual({ start: 90, end: 89.4, change: -0.6 });
    expect(stats.cost).toEqual({ cents: 1500, days: 3, average: 500, coverage: 0.5 });
  });

  it("has no averages without logged days", () => {
    const stats = periodStats([day("2026-11-02", 0, 2000)], null);
    expect(stats).toMatchObject({ loggedDays: 0, average: null, energyBalance: null, weight: null, cost: null });
  });
});

describe("summaryQuerySchema", () => {
  it("accepts up to two months", () => {
    expect(summaryQuerySchema.safeParse({ from: "2026-11-01", to: "2026-11-30" }).success).toBe(true);
    expect(summaryQuerySchema.safeParse({ from: "2026-11-30", to: "2026-11-01" }).success).toBe(false);
    expect(summaryQuerySchema.safeParse({ from: "2026-01-01", to: "2026-12-31" }).success).toBe(false);
  });
});
