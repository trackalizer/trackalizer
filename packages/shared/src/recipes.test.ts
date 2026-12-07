import { describe, expect, it } from "vitest";
import type { Nutrients } from "./nutrition.ts";
import { calculateRecipe, recipeInputSchema } from "./recipes.ts";

const n = (energyKcal: number, protein: number, fiber: number | null = null): Nutrients => ({
  energyKcal,
  protein,
  fiber,
  fat: 0,
  saturatedFat: null,
  carbs: 0,
  sugar: null,
  salt: null,
});

describe("calculateRecipe", () => {
  const ingredients = [
    { nutrients: n(350, 12, 3), amount: 200 }, // pasta: 700 kcal, 24 g protein
    { nutrients: n(20, 1), amount: 400 }, // tomatoes: 80 kcal, 4 g protein
  ];

  it("sums the ingredients and splits into servings", () => {
    const r = calculateRecipe(ingredients, 2, null);
    expect(r.rawWeight).toBe(600);
    expect(r.total).toMatchObject({ energyKcal: 780, protein: 28, fiber: 6 });
    expect(r.perServing).toMatchObject({ energyKcal: 390, protein: 14 });
    expect(r.servingAmount).toBe(300);
    expect(r.per100.energyKcal).toBeCloseTo(130);
  });

  it("refers per 100 g to the cooked weight", () => {
    const r = calculateRecipe(ingredients, 4, 1000);
    expect(r.per100.energyKcal).toBeCloseTo(78);
    expect(r.servingAmount).toBe(250);
    expect(r.perServing.energyKcal).toBe(195);
  });

  it("needs at least one ingredient", () => {
    expect(recipeInputSchema.safeParse({ name: "X", servings: 1, ingredients: [] }).success).toBe(false);
  });
});
