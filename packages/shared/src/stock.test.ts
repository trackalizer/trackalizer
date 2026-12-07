import { describe, expect, it } from "vitest";
import { daysBetween, dailyUseInUnit, dailyUseToPacks, stockOutlook, stockReorderDue } from "./stock.ts";

describe("stock outlook", () => {
  it("uses the fixed daily use first", () => {
    expect(stockOutlook({ quantity: 0.5, dailyUse: 0.025 }, [], "2026-11-12")).toEqual({ usePerDay: 0.025, useSource: "fixed", daysLeft: 20, runsOut: "2026-12-02" });
    expect(stockOutlook({ quantity: -1, dailyUse: 0.025 }, [], "2026-11-12")).toMatchObject({ daysLeft: 0, runsOut: "2026-11-12" });
  });

  it("measures the use from what left the stock", () => {
    const moves = [
      { kind: "count", date: "2026-10-13", change: 10 },
      { kind: "use", date: "2026-10-20", change: -2 },
      { kind: "receipt", date: "2026-10-25", change: 6 },
      { kind: "take", date: "2026-11-01", change: -3 },
      { kind: "count", date: "2026-11-05", change: -1 },
      { kind: "count", date: "2026-11-08", change: 2 },
    ];
    // 6 packs in 30 days
    expect(stockOutlook({ quantity: 9, dailyUse: null }, moves, "2026-11-12")).toEqual({ usePerDay: 0.2, useSource: "measured", daysLeft: 45, runsOut: "2026-12-27" });
    // Fewer than 14 days of history, or nothing used: unknown
    expect(stockOutlook({ quantity: 9, dailyUse: null }, moves, "2026-10-20").usePerDay).toBeNull();
    expect(stockOutlook({ quantity: 9, dailyUse: null }, [moves[0]!], "2026-11-12").usePerDay).toBeNull();
  });

  it("measures only the last 90 days", () => {
    const moves = [
      { kind: "count", date: "2026-01-01", change: 50 },
      { kind: "use", date: "2026-03-01", change: -40 },
      { kind: "use", date: "2026-11-01", change: -9 },
    ];
    expect(stockOutlook({ quantity: 1, dailyUse: null }, moves, "2026-11-12").usePerDay).toBe(0.1);
  });

  it("knows reorder due, days and units", () => {
    expect(stockReorderDue({ daysLeft: 7, reorderDays: 7 })).toBe(true);
    expect(stockReorderDue({ daysLeft: 8, reorderDays: 7 })).toBe(false);
    expect(stockReorderDue({ daysLeft: null, reorderDays: 7 })).toBe(false);
    expect(daysBetween("2026-10-25", "2026-11-01")).toBe(7);
    expect(dailyUseInUnit({ packageAmount: 12000 }, 0.025)).toBe(300);
    expect(dailyUseToPacks({ packageAmount: 12000 }, 300)).toBe(0.025);
    expect(dailyUseToPacks({ packageAmount: null }, 0.5)).toBe(0.5);
  });
});
