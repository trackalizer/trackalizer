import { food, recipe, recipeIngredient, type Db } from "@trackalizer/db";
import { costOf, priceAt, recipePricePer100 } from "@trackalizer/shared";
import { inArray } from "drizzle-orm";
import { purchases } from "./routes/receipts.ts";

/** Returns cents per 100 g/ml of a food on a day, or null. */
export type Pricer = (foodId: string, date: string) => number | null;

/**
 * Prices of foods from the user's receipts, per day: bought foods by their purchases, recipes
 * from their ingredients (recipes are not nested). Loads everything for `foodIds` at once.
 */
export function foodPricer(db: Db, me: string, foodIds: string[]): Pricer {
  const ids = [...new Set(foodIds)];
  if (!ids.length) return () => null;
  const units = new Map<string, string>();
  const recipeIds: string[] = [];
  for (const f of db.select({ id: food.id, unit: food.unit, source: food.source }).from(food).where(inArray(food.id, ids)).all()) {
    units.set(f.id, f.unit);
    if (f.source === "recipe") recipeIds.push(f.id);
  }
  const recipes = new Map<string, { cookedWeight: number | null; ingredients: { foodId: string; amount: number }[] }>();
  if (recipeIds.length) {
    for (const r of db.select().from(recipe).where(inArray(recipe.foodId, recipeIds)).all()) {
      recipes.set(r.foodId, { cookedWeight: r.cookedWeight, ingredients: [] });
    }
    for (const i of db.select().from(recipeIngredient).where(inArray(recipeIngredient.recipeId, recipeIds)).all()) {
      recipes.get(i.recipeId)?.ingredients.push({ foodId: i.foodId, amount: i.amount });
    }
    const ingredientIds = [...new Set([...recipes.values()].flatMap((r) => r.ingredients.map((i) => i.foodId)))].filter((id) => !units.has(id));
    if (ingredientIds.length) {
      for (const f of db.select({ id: food.id, unit: food.unit }).from(food).where(inArray(food.id, ingredientIds)).all()) units.set(f.id, f.unit);
    }
  }
  const bought = new Map(purchases(db, me, { foodIds: [...units.keys()] }).map((g) => [g.item.id, g.purchases]));

  const cache = new Map<string, number | null>();
  const bare = (foodId: string, date: string) => {
    const list = bought.get(foodId);
    return list ? priceAt(list, units.get(foodId) ?? "g", date) : null;
  };
  return (foodId, date) => {
    const key = `${foodId}|${date}`;
    if (!cache.has(key)) {
      const r = recipes.get(foodId);
      cache.set(
        key,
        r ? recipePricePer100(r.ingredients.map((i) => ({ per100: bare(i.foodId, date), amount: i.amount })), r.cookedWeight) : bare(foodId, date),
      );
    }
    return cache.get(key)!;
  };
}

/**
 * Cents of a diary entry: the price paid when it has one (a dish with a price), else food entries
 * from the receipts (amount in the food's unit).
 */
export function entryCost(
  price: Pricer,
  e: { kind: string; foodId: string | null; amount: number; date: string; price: number | null },
): number | null {
  if (e.price !== null) return e.price;
  if (e.kind !== "food" || !e.foodId) return null;
  const per100 = price(e.foodId, e.date);
  return per100 === null ? null : Math.round(costOf(per100, e.amount) * 10) / 10;
}
