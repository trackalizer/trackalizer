import { describe, expect, it } from "vitest";
import { breakdownByMeal } from "./breakdown.ts";
import type { Meal, Nutrients } from "./nutrition.ts";

const n = (protein: number | null, energyKcal = 100): Nutrients => ({
  energyKcal,
  fat: null,
  saturatedFat: null,
  carbs: null,
  sugar: null,
  fiber: null,
  protein,
  salt: null,
});
const e = (id: string, meal: Meal, protein: number | null) => ({ id, meal, nutrients: n(protein) });

describe("breakdownByMeal", () => {
  const entries = [e("tea", "breakfast", null), e("chicken", "lunch", 46), e("egg", "breakfast", 12), e("rice", "lunch", 4), e("oats", "breakfast", 16)];

  it("lists meals with entries in meal order, entries by contribution, unknown last", () => {
    const rows = breakdownByMeal(entries, "protein", 140);
    expect(rows.map((r) => r.meal)).toEqual(["breakfast", "lunch"]);
    expect(rows[0]!.entries.map((x) => x.entry.id)).toEqual(["oats", "egg", "tea"]);
    expect(rows[0]!.value).toBe(28);
    expect(rows[0]!.share).toBeCloseTo(0.2);
    expect(rows[1]!.share).toBeCloseTo(50 / 140);
  });

  it("refers shares to the day's total without a target", () => {
    const rows = breakdownByMeal(entries, "protein", null);
    expect(rows[0]!.share).toBeCloseTo(28 / 78);
    expect(rows[1]!.share).toBeCloseTo(50 / 78);
  });

  it("has no share when nothing is known and there is no target", () => {
    expect(breakdownByMeal([e("tea", "drinks", null)], "protein", null)[0]!.share).toBeNull();
  });
});
