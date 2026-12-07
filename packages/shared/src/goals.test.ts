import { describe, expect, it } from "vitest";
import { ageOn, calculateTargets, estimateAdaptiveTdee, harrisBenedict, katchMcArdle, mifflinStJeor, saveGoalsSchema, splitWeek, type Profile } from "./goals.ts";

const profile: Profile = { sex: "male", birthDate: "1980-06-15", heightCm: 180, activityLevel: "moderate", bmrFormula: "mifflin_st_jeor" };
const auto = { mode: "auto", direction: "lose", ratePerWeek: 0.5, proteinPerKg: 1.8, fatPercent: 30 } as const;

describe("goal calculation", () => {
  it("computes the age on a given day", () => {
    expect(ageOn("1980-06-15", "2026-06-14")).toBe(45);
    expect(ageOn("1980-06-15", "2026-06-15")).toBe(46);
  });

  it("uses Mifflin-St Jeor", () => {
    expect(mifflinStJeor("male", 90, 180, 46)).toBe(1800);
    expect(mifflinStJeor("female", 90, 180, 46)).toBe(1634);
  });

  it("offers Harris-Benedict and Katch-McArdle", () => {
    expect(Math.round(harrisBenedict("male", 90, 180, 46))).toBe(1897);
    expect(katchMcArdle(90, 20)).toBeCloseTo(1925.2);
    const katch = { ...profile, bmrFormula: "katch_mcardle" } as const;
    expect(calculateTargets(katch, auto, 90, "2026-11-07", 20).calculation).toMatchObject({ bmr: 1925, bodyFatPercent: 20 });
    expect(() => calculateTargets(katch, auto, 90, "2026-11-07")).toThrow();
  });

  it("derives kcal and macros from TDEE and weekly rate", () => {
    const { targets, calculation } = calculateTargets(profile, auto, 90, "2026-11-07");
    expect(calculation).toMatchObject({ age: 46, bmr: 1800, tdee: 2790, adjustment: -550, effectiveAdjustment: -550, limitedToBmr: false, maxRatePerWeek: null });
    expect(targets.energyKcal).toBe(2240);
    expect(targets.protein).toBe(162);
    expect(targets.fat).toBe(75);
    // the rest goes to carbs: (2240 - 162*4 - 75*9) / 4
    expect(targets.carbs).toBe(229);
  });

  it("never goes below the BMR", () => {
    const sedentary = { ...profile, activityLevel: "sedentary" } as const;
    const { targets, calculation } = calculateTargets(sedentary, { ...auto, ratePerWeek: 1.5 }, 90, "2026-11-07");
    expect(calculation.limitedToBmr).toBe(true);
    expect(targets.energyKcal).toBe(1800);
    // what is left of the 1.5 kg/week: target − TDEE, and the pace that would still fit
    expect(calculation.effectiveAdjustment).toBe(1800 - calculation.tdee);
    expect(calculation.maxRatePerWeek).toBeCloseTo(((calculation.tdee - calculation.bmr) * 7) / 7700, 1);
  });

  it("uses an own lower limit instead of the BMR and flags targets below the BMR", () => {
    const sedentary = { ...profile, activityLevel: "sedentary" } as const;
    const own = calculateTargets(sedentary, { ...auto, ratePerWeek: 0.5, minKcal: 1500 }, 90, "2026-11-07");
    // TDEE 1.2 × BMR minus 550: below the BMR, above the own limit
    expect(own.calculation).toMatchObject({ lowerLimit: 1500, lowerLimitIsBmr: false, limited: false, limitedToBmr: false, belowBmr: true });
    expect(own.targets.energyKcal).toBe(Math.round((own.calculation.tdee - 550) / 10) * 10);
    const capped = calculateTargets(sedentary, { ...auto, ratePerWeek: 1.5, minKcal: 1500 }, 90, "2026-11-07");
    expect(capped.targets.energyKcal).toBe(1500);
    expect(capped.calculation).toMatchObject({ limited: true, limitedToBmr: false, belowBmr: true });
    expect(capped.calculation.maxRatePerWeek).toBeCloseTo(((capped.calculation.tdee - 1500) * 7) / 7700, 1);
    // without an own limit the BMR applies as before
    expect(calculateTargets(sedentary, { ...auto, ratePerWeek: 1.5 }, 90, "2026-11-07").calculation).toMatchObject({
      lowerLimitIsBmr: true,
      limited: true,
      limitedToBmr: true,
      belowBmr: false,
    });
  });

  it("ignores the rate when maintaining", () => {
    const { calculation } = calculateTargets(profile, { ...auto, direction: "maintain" }, 90, "2026-11-07");
    expect(calculation.adjustment).toBe(0);
  });

  it("validates manual goals", () => {
    const manual = { mode: "manual", energyKcal: 2000, protein: 150, carbs: 200, fat: 70 };
    expect(saveGoalsSchema.safeParse({ validFrom: "2026-11-07", goal: manual }).success).toBe(true);
    expect(saveGoalsSchema.safeParse({ validFrom: "2026-11-07", goal: { ...manual, energyKcal: 100 } }).success).toBe(false);
  });

  it("uses measured active calories with their share instead of the factor", () => {
    const measured = { ...auto, direction: "maintain" as const, activity: "measured" as const, activeShare: 75 };
    const base = calculateTargets(profile, { ...measured, activity: "factor" }, 90, "2026-11-07").calculation;
    const { calculation } = calculateTargets(profile, measured, 90, "2026-11-07", null, { kcal: 1290, basis: "average" });
    expect(calculation.active).toEqual({ counted: 968, measured: 1290, share: 75, basis: "average" });
    expect(calculation.tdee).toBe(base.bmr + 968);
    expect(calculation.activeMissing).toBe(false);
    // without values the factor applies and the UI says so
    const fallback = calculateTargets(profile, measured, 90, "2026-11-07").calculation;
    expect(fallback).toMatchObject({ active: null, activeMissing: true, tdee: base.tdee });
  });

  describe("adaptive TDEE", () => {
    const window = { from: "2026-10-12", to: "2026-11-08" };
    const day = (n: number) => Date.UTC(2026, 9, 12 + n, 8);
    // 20 logged days at 2400 kcal, weighings losing 0.5 kg per week
    const intake = Array.from({ length: 20 }, () => 2400);
    const weighings = [0, 7, 14, 21].map((n) => ({ at: day(n), kg: 92 - (0.5 * n) / 7 }));

    it("estimates from the average intake and the weight trend", () => {
      const est = estimateAdaptiveTdee(window, intake, weighings);
      // 0.5 kg/week less = 550 kcal/day deficit → 2400 + 550
      expect(est).toEqual({ status: "ok", ...window, tdee: 2950, intakeAverage: 2400, loggedDays: 20, weighings: 4, weightChangePerWeek: -0.5 });
    });

    it("lets single water swings count less than first against last", () => {
      // last weighing 1 kg up after a salty evening: the line rises far less than 1 kg
      const swing = weighings.map((w, i) => (i === 3 ? { ...w, kg: w.kg + 1 } : w));
      const est = estimateAdaptiveTdee(window, intake, swing);
      expect(est.status === "ok" && est.weightChangePerWeek).toBeCloseTo(-0.2, 2);
    });

    it("needs 14 logged days and 3 weighings over 14 days", () => {
      expect(estimateAdaptiveTdee(window, intake.slice(0, 13), weighings)).toMatchObject({ status: "missing", reason: "few_days", loggedDays: 13 });
      expect(estimateAdaptiveTdee(window, intake, weighings.slice(0, 2))).toMatchObject({ status: "missing", reason: "few_weighings" });
      expect(estimateAdaptiveTdee(window, intake, weighings.slice(0, 3).map((w, i) => ({ ...w, at: day(i * 5) })))).toMatchObject({
        status: "missing",
        reason: "few_weighings",
      });
    });

    it("replaces the factor in the targets, falls back when missing or implausible", () => {
      const adaptive = { ...auto, activity: "adaptive" as const };
      const est = estimateAdaptiveTdee(window, intake, weighings);
      const { calculation, targets } = calculateTargets(profile, adaptive, 92, "2026-11-09", null, null, est);
      expect(calculation.tdee).toBe(2950);
      expect(calculation.adaptive).toEqual(est);
      expect(targets.energyKcal).toBe(2400);
      const factor = calculateTargets(profile, { ...auto, activity: "factor" }, 92, "2026-11-09").calculation;
      // too few days: the factor applies, the reason is passed on
      const few = estimateAdaptiveTdee(window, intake.slice(0, 5), weighings);
      expect(calculateTargets(profile, adaptive, 92, "2026-11-09", null, null, few).calculation).toMatchObject({ tdee: factor.tdee, adaptive: few });
      // half-logged days give an estimate below the BMR: not used
      const low = estimateAdaptiveTdee(window, intake.map(() => 900), weighings.map((w) => ({ ...w, kg: 92 })));
      expect(calculateTargets(profile, adaptive, 92, "2026-11-09", null, null, low).calculation).toMatchObject({
        tdee: factor.tdee,
        adaptive: { status: "missing", reason: "implausible", loggedDays: 20 },
      });
      // with another source the estimate is not part of the calculation
      expect(factor.adaptive).toBeNull();
    });
  });
});

describe("weekend extra", () => {
  const targets = { energyKcal: 1810, protein: 165, carbs: 150, fat: 60 };

  it("moves kcal from the weekdays to the weekend, the week unchanged", () => {
    const week = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"].map((d) => splitWeek(targets, d, 400, 1810));
    expect(week.map((w) => w.targets.energyKcal)).toEqual([1650, 1650, 1650, 1650, 1650, 2210, 2210]);
    expect(week.reduce((a, w) => a + w.targets.energyKcal, 0)).toBe(7 * 1810);
    expect(week[5]!.split).toEqual({ average: 1810, extra: 400, weekend: true, belowBmr: false });
    // 1,650 is below 90 % of a 1,850 BMR, not of 1,810
    expect(week[0]!.split.belowBmr).toBe(false);
    expect(splitWeek(targets, "2026-11-09", 400, 1850).split.belowBmr).toBe(true);
    // Protein stays, carbs and fat follow the kcal left after it
    expect(week[0]!.targets.protein).toBe(165);
    expect(week[5]!.targets.carbs).toBeGreaterThan(150);
    expect(week[0]!.targets.fat).toBeLessThan(60);
  });

  it("is stored with the goal and defaults to none", () => {
    const goal = { mode: "manual", energyKcal: 2000, protein: 150, carbs: 200, fat: 70 };
    expect(saveGoalsSchema.parse({ validFrom: "2026-11-15", goal }).goal.weekendExtra).toBe(0);
    expect(saveGoalsSchema.safeParse({ validFrom: "2026-11-15", goal: { ...goal, weekendExtra: 1200 } }).success).toBe(false);
  });
});
