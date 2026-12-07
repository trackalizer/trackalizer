import { dish, dishItem, food, foodEntry, user, type Db } from "@trackalizer/db";
import {
  copyDishSchema,
  createDishSchema,
  dishQuerySchema,
  logDishSchema,
  renameDishSchema,
  updateDishSchema,
  scaleNutrients,
  spreadPrice,
  sumNutrients,
  type DishDto,
  type EntryKind,
  type FoodUnit,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { rounded, withCosts } from "./diary.ts";
import { nutrientsOf, visibleTo } from "./foods.ts";

type DishRow = typeof dish.$inferSelect;
type ItemRow = typeof dishItem.$inferSelect;

function toDto(row: DishRow, items: ItemRow[], userId: string, owners: Map<string, string>): DishDto {
  const parts = items.map((i) => ({
    kind: i.kind as EntryKind,
    foodId: i.foodId,
    name: i.name,
    brand: i.brand,
    amount: i.amount,
    unit: i.unit as FoodUnit,
    servingLabel: i.servingLabel,
    servingCount: i.servingCount,
    nutrients: nutrientsOf(i),
  }));
  return {
    id: row.id,
    name: row.name,
    items: parts,
    totals: rounded(sumNutrients(parts.map((p) => p.nutrients))),
    price: row.price,
    createdAt: row.createdAt.toISOString(),
    mine: row.userId === userId,
    ownerName: row.userId === userId ? null : (owners.get(row.userId) ?? null),
  };
}

/** Names of the accounts that created dishes of others. */
function ownerNames(db: Db, userId: string, rows: DishRow[]): Map<string, string> {
  const others = [...new Set(rows.flatMap((r) => (r.userId !== userId ? [r.userId] : [])))];
  if (!others.length) return new Map();
  return new Map(db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, others)).all().map((u) => [u.id, u.name]));
}

/**
 * All dishes – they are shared in the household (cooked once, everyone logs it with their own
 * factor); the user's own first, each newest first, optionally filtered by name.
 */
export function listDishes(db: Db, userId: string, q = ""): DishDto[] {
  const where = q ? sql`lower(${dish.name}) like ${`%${q.toLowerCase()}%`}` : undefined;
  const rows = db
    .select()
    .from(dish)
    .where(where)
    .orderBy(sql`${dish.userId} <> ${userId}`, desc(dish.createdAt), desc(sql`rowid`))
    .all();
  if (!rows.length) return [];
  const items = db
    .select()
    .from(dishItem)
    .where(
      inArray(
        dishItem.dishId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(dishItem.position))
    .all();
  const owners = ownerNames(db, userId, rows);
  return rows.map((r) =>
    toDto(
      r,
      items.filter((i) => i.dishId === r.id),
      userId,
      owners,
    ),
  );
}

/** A dish (any account's – all are shared); changing it is checked against its owner separately. */
function loadDish(db: Db, userId: string, id: string): DishDto | null {
  const row = db.select().from(dish).where(eq(dish.id, id)).get();
  if (!row) return null;
  const items = db.select().from(dishItem).where(eq(dishItem.dishId, id)).orderBy(asc(dishItem.position)).all();
  return toDto(row, items, userId, ownerNames(db, userId, [row]));
}

export const dishRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", zodValidator("query", dishQuerySchema), (c) =>
    c.json(listDishes(c.get("db"), c.get("user")!.id, c.req.valid("query").q)),
  )
  .get("/:id", (c) => {
    const found = loadDish(c.get("db"), c.get("user")!.id, c.req.param("id"));
    return found ? c.json(found) : c.json({ error: "not_found" }, 404);
  })
  // Saves diary entries as a dish; the parts are copies, so the dish stays when entries change.
  .post("/", zodValidator("json", createDishSchema), (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const entries = db
      .select()
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, userId), inArray(foodEntry.id, input.entryIds)))
      .orderBy(asc(foodEntry.createdAt), sql`rowid`)
      .all();
    if (entries.length !== new Set(input.entryIds).size) return c.json({ error: "not_found" }, 404);
    // Entries with a price paid (e.g. from another dish) give the dish their sum as its price.
    const paid = entries.filter((e) => e.price !== null);
    const price = paid.length ? Math.round(paid.reduce((a, e) => a + e.price!, 0)) : null;
    const id = db.transaction((tx) => {
      const row = tx.insert(dish).values({ userId, name: input.name, price }).returning().get();
      // The saved entries are shown as this dish in the diary from now on.
      tx.update(foodEntry)
        .set({ groupId: crypto.randomUUID(), groupName: input.name })
        .where(and(eq(foodEntry.userId, userId), inArray(foodEntry.id, input.entryIds)))
        .run();
      tx.insert(dishItem)
        .values(
          entries.map((e, position) => ({
            dishId: row.id,
            position,
            kind: e.kind,
            foodId: e.foodId,
            name: e.name,
            brand: e.brand,
            amount: e.amount,
            unit: e.unit,
            servingLabel: e.servingLabel,
            servingCount: e.servingCount,
            ...nutrientsOf(e),
          })),
        )
        .run();
      return row.id;
    });
    return c.json(loadDish(db, userId, id), 201);
  })
  // Copies any dish (all are shared) as a new own one, e.g. to swap a part; the copy is independent.
  .post("/:id/copy", zodValidator("json", copyDishSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const source = db.select({ id: dish.id, price: dish.price }).from(dish).where(eq(dish.id, c.req.param("id"))).get();
    if (!source) return c.json({ error: "not_found" }, 404);
    const items = db.select().from(dishItem).where(eq(dishItem.dishId, source.id)).orderBy(asc(dishItem.position)).all();
    const id = db.transaction((tx) => {
      const row = tx.insert(dish).values({ userId, name: c.req.valid("json").name, price: source.price }).returning().get();
      tx.insert(dishItem)
        .values(items.map(({ id: _id, dishId: _dish, ...item }) => ({ ...item, dishId: row.id })))
        .run();
      return row.id;
    });
    return c.json(loadDish(db, userId, id), 201);
  })
  .patch("/:id", zodValidator("json", renameDishSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const updated = db
      .update(dish)
      .set({ name: c.req.valid("json").name })
      .where(and(eq(dish.id, c.req.param("id")), eq(dish.userId, userId)))
      .returning({ id: dish.id })
      .all();
    return updated.length ? c.json(loadDish(db, userId, c.req.param("id"))) : c.json({ error: "not_found" }, 404);
  })
  // Editor: replaces name and all parts.
  .put("/:id", zodValidator("json", updateDishSchema), (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const id = c.req.param("id");
    const existing = db.select({ id: dish.id }).from(dish).where(and(eq(dish.id, id), eq(dish.userId, userId))).get();
    if (!existing) return c.json({ error: "not_found" }, 404);
    const foodIds = [...new Set(input.items.flatMap((i) => (i.kind === "food" && i.foodId ? [i.foodId] : [])))];
    const known = foodIds.length
      ? db.select({ id: food.id }).from(food).where(and(inArray(food.id, foodIds), visibleTo(userId))).all().length
      : 0;
    if (known !== foodIds.length) return c.json({ error: "not_found" }, 404);
    db.transaction((tx) => {
      tx.update(dish).set({ name: input.name, price: input.price }).where(eq(dish.id, id)).run();
      tx.delete(dishItem).where(eq(dishItem.dishId, id)).run();
      tx.insert(dishItem)
        .values(
          input.items.map(({ nutrients, ...item }, position) => ({
            ...item,
            dishId: id,
            position,
            // A part without food keeps no food link, a food part needs one.
            foodId: item.kind === "food" ? item.foodId : null,
            ...rounded(nutrients),
          })),
        )
        .run();
    });
    return c.json(loadDish(db, userId, id));
  })
  .delete("/:id", (c) => {
    const deleted = c
      .get("db")
      .delete(dish)
      .where(and(eq(dish.id, c.req.param("id")), eq(dish.userId, c.get("user")!.id)))
      .returning({ id: dish.id })
      .all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // Adds the parts as single diary entries; the factor scales amounts, servings and totals.
  .post("/:id/log", zodValidator("json", logDishSchema), (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const found = loadDish(db, userId, c.req.param("id"));
    if (!found) return c.json({ error: "not_found" }, 404);
    const f = input.factor;
    const groupId = crypto.randomUUID();
    // A price paid is spread over the parts by kcal, so it counts in the meal's and day's cost.
    const prices = found.price === null ? null : spreadPrice(found.price * f, found.items.map((i) => i.nutrients.energyKcal));
    const rows = db
      .insert(foodEntry)
      .values(
        found.items.map((i, index) => ({
          userId,
          date: input.date,
          meal: input.meal,
          kind: i.kind,
          foodId: i.foodId,
          name: i.name,
          brand: i.brand,
          // Entries without food keep their placeholder amount; only their values scale.
          amount: i.kind === "food" ? Number((i.amount * f).toFixed(2)) : i.amount,
          unit: i.unit,
          servingLabel: i.servingLabel,
          servingCount: i.servingCount === null ? null : Number((i.servingCount * f).toFixed(2)),
          groupId,
          groupName: found.name,
          price: prices?.[index] ?? null,
          ...rounded(scaleNutrients(i.nutrients, f * 100)),
        })),
      )
      .returning()
      .all();
    return c.json(withCosts(db, userId, rows), 201);
  });
