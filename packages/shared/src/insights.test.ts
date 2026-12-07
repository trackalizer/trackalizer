import { describe, expect, it } from "vitest";
import { addDays } from "./calendar.ts";
import { balanceMismatch, computeInsights, insightsQuerySchema, insightsRange, weekStart } from "./insights.ts";

const at = (day: string) => Date.parse(`${day}T08:00:00Z`);

describe("insights", () => {
  it("covers whole weeks up to yesterday", () => {
    expect(weekStart("2026-11-15")).toBe("2026-11-09"); // Sunday → Monday
    expect(insightsRange(8, "2026-11-15")).toEqual({ from: "2026-09-21", to: "2026-11-14" });
    expect(insightsRange(8, "2026-11-16")).toEqual({ from: "2026-09-28", to: "2026-11-15" });
    expect(insightsQuerySchema.parse({ today: "2026-11-15" }).weeks).toBe(8);
    expect(insightsQuerySchema.safeParse({ weeks: "10", today: "2026-11-15" }).success).toBe(false);
  });

  it("averages weeks and weekdays, finds the maintenance level and the balance", () => {
    const today = "2026-11-15";
    const { from } = insightsRange(8, today);
    // 2,000 kcal on weekdays, 2,600 on Saturdays; the goals assumed 2,800 a day
    const days = [];
    for (let d = from; d < today; d = addDays(d, 1)) {
      const saturday = new Date(`${d}T12:00:00Z`).getUTCDay() === 6;
      days.push({ date: d, kcal: saturday ? 2600 : 2000, expenditure: 2800, target: 2250 });
    }
    // Weight rises 0.1 kg a week, weighed on Sundays
    const weighings = Array.from({ length: 8 }, (_, i) => {
      const date = addDays(from, 6 + 7 * i);
      return { date, at: at(date), kg: 90 + 0.1 * i };
    }).filter((w) => w.date < today);
    const r = computeInsights(8, today, days, weighings);
    expect(r.weekList).toHaveLength(8);
    expect(r.weekList[0]).toMatchObject({ start: "2026-09-21", intakeAverage: 2086, loggedDays: 7, weight: 90 });
    expect(r.weekList.at(-1)).toMatchObject({ start: "2026-11-09", loggedDays: 6, weight: null });
    expect(r.weekdays[5]).toEqual({ weekday: 5, average: 2600, days: 8 });
    expect(r.weekdays[0]!.average).toBe(2000);
    expect(r.intake).toEqual({ average: 2087, loggedDays: 55, target: 2250 });
    expect(r.weight).toMatchObject({ start: { kg: 90 }, end: { kg: 90.6 }, change: 0.6 });
    // 0.1 kg a week more at ~2,087 kcal: maintenance ≈ 2,087 − 110
    expect(r.maintenance).toMatchObject({ status: "ok", weightChangePerWeek: 0.1 });
    if (r.maintenance.status === "ok") expect(r.maintenance.tdee).toBeGreaterThan(1950);
    // The goals' 2,800 would have meant about −5.1 kg
    expect(r.balance).toEqual({ days: 55, expectedKg: -5.1, measuredKg: 0.6 });
    expect(balanceMismatch(r.balance)).toBe(true);
    expect(balanceMismatch({ days: 10, expectedKg: -0.5, measuredKg: 0.4 })).toBe(false);
  });

  it("handles a period without data", () => {
    const r = computeInsights(8, "2026-11-15", [], []);
    expect(r.intake).toEqual({ average: null, loggedDays: 0, target: null });
    expect(r.weight.change).toBeNull();
    expect(r.balance).toBeNull();
    expect(r.maintenance).toMatchObject({ status: "missing", reason: "few_days" });
    expect(r.weekdays.every((d) => d.average === null)).toBe(true);
  });

  it("counts today's weighing, but not today's intake", () => {
    const r = computeInsights(
      8,
      "2026-11-15",
      [{ date: "2026-11-15", kcal: 900, expenditure: null, target: null }],
      [
        { date: "2026-11-08", at: at("2026-11-08"), kg: 92.3 },
        { date: "2026-11-15", at: at("2026-11-15"), kg: 91.1 },
      ],
    );
    expect(r.intake.loggedDays).toBe(0);
    expect(r.weight).toMatchObject({ end: { date: "2026-11-15", kg: 91.1 }, change: -1.2 });
    expect(r.weekList.at(-1)).toMatchObject({ start: "2026-11-09", weight: 91.1 });
  });

  it("compares activity, food cost, cash and fuel by week", () => {
    const today = "2026-11-16";
    const { from } = insightsRange(8, today); // 2026-09-28 … 2026-11-15
    const days = [];
    for (let d = from; d < today; d = addDays(d, 1)) {
      // Fridays and Saturdays over the target in the weeks with cash
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      const week = Math.floor((Date.parse(d) - Date.parse(from)) / (7 * 86_400_000));
      days.push({ date: d, kcal: week % 2 === 0 && (wd === 5 || wd === 6) ? 2600 : 1800, expenditure: null, target: 1810 });
    }
    // Weight falls in the weeks with many steps (odd weeks), rises in the others
    const weighings = Array.from({ length: 8 }, (_, i) => addDays(from, 6 + 7 * i)).map((date, i) => ({ date, at: at(date), kg: 92 + (i % 2 === 0 ? 0 : -0.3) }));
    const activity = [];
    for (let d = from; d < today; d = addDays(d, 1)) {
      const week = Math.floor((Date.parse(d) - Date.parse(from)) / (7 * 86_400_000));
      activity.push({ date: d, steps: week % 2 === 1 ? 15000 : 9000, activeKcal: 600 });
    }
    const r = computeInsights(8, today, days, weighings, {
      activity,
      foodCost: [
        { date: "2026-11-10", cents: 450, pricedKcal: 1500, kcal: 1800 },
        { date: "2026-11-11", cents: 300, pricedKcal: 1000, kcal: 2000 },
      ],
      cash: {
        category: { id: "cash", name: "Bargeld", preset: null },
        withdrawals: [0, 2, 4, 6].map((w) => ({ date: addDays(from, 7 * w + 4), cents: 5000 })),
      },
      vehicles: [
        {
          id: "v1",
          name: "Touran",
          points: [
            { date: "2026-09-01", km: 74000 },
            { date: "2026-10-15", km: 74400 },
            { date: "2026-11-14", km: 74700 },
          ],
          fuel: [
            { date: "2026-10-15", amount: 4500 },
            { date: "2026-11-14", amount: 3600 },
          ],
        },
      ],
    });
    expect(r.activity.weeks[1]).toMatchObject({ steps: 15000, activeKcal: 600, weightChange: -0.3 });
    expect(r.activity.split).toEqual({ medianSteps: 15000, above: -0.3, below: 0.3 });
    expect(r.foodCost).toMatchObject({ centsPer1000: 300, coverage: 0.66 });
    expect(r.cash.weeks[0]).toMatchObject({ withdrawn: 5000, overDays: 2, loggedDays: 7 });
    expect(r.cash).toMatchObject({ withWithdrawal: 2, without: 0 });
    // 700 km since September's reading, 81 € → 11.57 € per 100 km
    expect(r.fuel.vehicles[0]).toMatchObject({ km: 700, cost: 8100, centsPer100Km: 1157 });
    expect(r.fuel.vehicles[0]!.months.map((m) => m.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(r.fuel.vehicles[0]!.months[1]).toMatchObject({ km: 400, cost: 4500, centsPer100Km: 1125 });
  });
});
