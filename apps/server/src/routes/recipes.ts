import { food, recipe, recipeIngredient, type Db } from "@trackalizer/db";
import { calculateRecipe, costOf, NUTRIENT_KEYS, recipePricePer100, recipeInputSchema, type Nutrients, type RecipeDto } from "@trackalizer/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import { foodPricer } from "../costs.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { foodDtos, nutrientsOf, visibleTo } from "./foods.ts";

type RecipeInput = z.output<typeof recipeInputSchema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const round = (n: Nutrients): Nutrients =>
  Object.fromEntries(
    NUTRIENT_KEYS.map((k) => [k, n[k] === null ? null : Number(n[k]!.toFixed(k === "energyKcal" ? 0 : 2))]),
  ) as Nutrients;

/** Recipe of the user (as food row). */
const ownRecipe = (id: string, userId: string) =>
  and(eq(food.id, id), eq(food.userId, userId), eq(food.source, "recipe"));

function loadRecipe(db: Db, userId: string, id: string): RecipeDto | null {
  const row = db.select().from(food).where(ownRecipe(id, userId)).get();
  const details = row && db.select().from(recipe).where(eq(recipe.foodId, id)).get();
  if (!row || !details) return null;
  const items = db
    .select()
    .from(recipeIngredient)
    .where(eq(recipeIngredient.recipeId, id))
    .orderBy(asc(recipeIngredient.position))
    .all();
  const foods = items.length ? db.select().from(food).where(inArray(food.id, items.map((i) => i.foodId))).all() : [];
  const dtos = new Map(foodDtos(db, userId, foods).map((f) => [f.id, f]));
  const price = foodPricer(db, userId, items.map((i) => i.foodId));
  const today = new Date().toISOString().slice(0, 10);
  const ingredients = items.flatMap((i) => {
    if (!dtos.has(i.foodId)) return [];
    const per100 = price(i.foodId, today);
    return [{ food: dtos.get(i.foodId)!, amount: i.amount, cost: per100 === null ? null : Math.round(costOf(per100, i.amount) * 10) / 10 }];
  });
  const per100 = recipePricePer100(ingredients.map((i) => ({ per100: price(i.food.id, today), amount: i.amount })), details.cookedWeight);
  const total = ingredients.reduce((a, i) => a + (i.cost ?? 0), 0);
  return {
    food: foodDtos(db, userId, [row])[0]!,
    servings: details.servings,
    cookedWeight: details.cookedWeight,
    ingredients,
    cost:
      per100 === null
        ? null
        : {
            total: Math.round(total),
            perServing: Math.round(total / details.servings),
            per100: Math.round(per100),
            unpriced: ingredients.filter((i) => i.cost === null).map((i) => i.food.id),
          },
  };
}

/**
 * Validates the ingredients (visible foods, no recipes – no nesting, so no cycles) and computes
 * the food columns. Returns an error code instead when an ingredient is not allowed.
 */
function recipeValues(db: Db, userId: string, input: RecipeInput) {
  const ids = [...new Set(input.ingredients.map((i) => i.foodId))];
  const foods = db.select().from(food).where(and(inArray(food.id, ids), visibleTo(userId))).all();
  const byId = new Map(foods.map((f) => [f.id, f]));
  if (ids.some((id) => !byId.has(id) || byId.get(id)!.source === "recipe")) return { error: "invalid_ingredient" as const };

  const totals = calculateRecipe(
    input.ingredients.map((i) => ({ nutrients: nutrientsOf(byId.get(i.foodId)!), amount: i.amount })),
    input.servings,
    input.cookedWeight,
  );
  return {
    food: {
      name: input.name,
      brand: null,
      barcode: null,
      unit: "g",
      ...round(totals.per100),
      servings: [{ label: null, amount: Math.round(totals.servingAmount * 10) / 10 }],
      updatedAt: new Date(),
    },
  };
}

function saveIngredients(db: Tx, recipeId: string, input: RecipeInput) {
  db.delete(recipeIngredient).where(eq(recipeIngredient.recipeId, recipeId)).run();
  db.insert(recipeIngredient)
    .values(input.ingredients.map((i, position) => ({ recipeId, foodId: i.foodId, amount: i.amount, position })))
    .run();
}

export const recipeRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/:id", async (c) => {
    const dto = loadRecipe(c.get("db"), c.get("user")!.id, c.req.param("id"));
    return dto ? c.json(dto) : c.json({ error: "not_found" }, 404);
  })
  .post("/", zodValidator("json", recipeInputSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const values = recipeValues(db, userId, input);
    if ("error" in values) return c.json({ error: values.error }, 400);
    const id = db.transaction((tx) => {
      const row = tx
        .insert(food)
        .values({ userId, source: "recipe", ...values.food })
        .returning({ id: food.id })
        .get();
      tx.insert(recipe).values({ foodId: row.id, servings: input.servings, cookedWeight: input.cookedWeight }).run();
      saveIngredients(tx, row.id, input);
      return row.id;
    });
    return c.json(loadRecipe(db, userId, id), 201);
  })
  // Changes apply to new diary entries; logged entries keep their values.
  .put("/:id", zodValidator("json", recipeInputSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const id = c.req.param("id");
    if (!db.select({ id: food.id }).from(food).where(ownRecipe(id, userId)).get()) {
      return c.json({ error: "not_found" }, 404);
    }
    const values = recipeValues(db, userId, input);
    if ("error" in values) return c.json({ error: values.error }, 400);
    db.transaction((tx) => {
      tx.update(food).set(values.food).where(eq(food.id, id)).run();
      tx.update(recipe).set({ servings: input.servings, cookedWeight: input.cookedWeight }).where(eq(recipe.foodId, id)).run();
      saveIngredients(tx, id, input);
    });
    return c.json(loadRecipe(db, userId, id));
  })
  .delete("/:id", async (c) => {
    const deleted = c
      .get("db")
      .delete(food)
      .where(ownRecipe(c.req.param("id"), c.get("user")!.id))
      .returning({ id: food.id })
      .all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
