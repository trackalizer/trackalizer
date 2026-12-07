import { z } from "zod";
import type { RecipeCostDto } from "./costs.ts";
import { NUTRIENT_KEYS, scaleNutrients, sumNutrients, type FoodDto, type Nutrients } from "./nutrition.ts";

export const recipeInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  /** Number of servings the recipe makes. */
  servings: z.number().positive().max(100),
  /** Weight after cooking in g; null = sum of the ingredients. */
  cookedWeight: z.number().positive().max(100000).nullable().default(null),
  ingredients: z
    .array(z.object({ foodId: z.string().min(1), amount: z.number().positive().max(100000) }))
    .min(1)
    .max(60),
});

export type RecipeInput = z.input<typeof recipeInputSchema>;

export interface RecipeIngredientDto {
  food: FoodDto;
  amount: number;
  /** Cents for this amount at today's price; null without one. */
  cost: number | null;
}

export interface RecipeDto {
  /** The recipe as food (nutrients per 100 g, one serving). */
  food: FoodDto;
  servings: number;
  cookedWeight: number | null;
  ingredients: RecipeIngredientDto[];
  /** From the prices of the user's receipts; null when no ingredient has one. */
  cost: RecipeCostDto | null;
}

export interface RecipeTotals {
  /** Sum of the ingredient amounts (ml counted as g). */
  rawWeight: number;
  /** Cooked weight if given, otherwise the raw weight. */
  weight: number;
  total: Nutrients;
  per100: Nutrients;
  perServing: Nutrients;
  /** Weight of one serving in g. */
  servingAmount: number;
}

/**
 * Nutrients of a recipe from its ingredients. Cooking changes the weight (water evaporates or is
 * absorbed), not the nutrients: per 100 g therefore refers to the cooked weight when given.
 */
export function calculateRecipe(
  ingredients: { nutrients: Nutrients; amount: number }[],
  servings: number,
  cookedWeight: number | null,
): RecipeTotals {
  const total = sumNutrients(ingredients.map((i) => scaleNutrients(i.nutrients, i.amount)));
  const rawWeight = ingredients.reduce((sum, i) => sum + i.amount, 0);
  const weight = cookedWeight ?? rawWeight;
  const per = (factor: number) =>
    Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, total[k] === null ? null : total[k]! * factor])) as Nutrients;
  return {
    rawWeight,
    weight,
    total,
    per100: per(weight > 0 ? 100 / weight : 0),
    perServing: per(1 / servings),
    servingAmount: weight / servings,
  };
}
