import { food, foodEntry, foodFavorite, manualPrice, receipt, receiptLine, recipeIngredient, stockItem, user, type Db } from "@trackalizer/db";
import {
  createFoodSchema,
  foodPackageSchema,
  NUTRIENT_KEYS,
  searchFoodsQuerySchema,
  type FoodDto,
  type FoodSource,
  type FoodUnit,
  type Nutrients,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, isNull, max, ne, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import { requireUser } from "../middleware.ts";
import { OffUnavailableError, type OffProduct, type OpenFoodFacts } from "../openfoodfacts.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

type FoodRow = typeof food.$inferSelect;

export function nutrientsOf(row: Pick<FoodRow, (typeof NUTRIENT_KEYS)[number]>): Nutrients {
  return Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, row[k]])) as Nutrients;
}

function foodToDto(row: FoodRow, favorites: Set<string>, userId: string, owners: Map<string, string>): FoodDto {
  return {
    id: row.id,
    source: row.source as FoodSource,
    name: row.name,
    brand: row.brand,
    barcode: row.barcode,
    unit: row.unit as FoodUnit,
    nutrients: nutrientsOf(row),
    servings: row.servings,
    packageAmount: row.packageAmount,
    favorite: favorites.has(row.id),
    mine: row.userId === userId,
    ownerName: row.userId && row.userId !== userId ? (owners.get(row.userId) ?? null) : null,
  };
}

function favoriteIds(db: Db, userId: string): Set<string> {
  return new Set(
    db
      .select({ id: foodFavorite.foodId })
      .from(foodFavorite)
      .where(eq(foodFavorite.userId, userId))
      .all()
      .map((r) => r.id),
  );
}

/** DTOs for the current user (favourite flag, whether it is theirs, who created a shared one). */
export function foodDtos(db: Db, userId: string, rows: FoodRow[]): FoodDto[] {
  const favorites = favoriteIds(db, userId);
  const others = [...new Set(rows.flatMap((r) => (r.userId && r.userId !== userId ? [r.userId] : [])))];
  const owners = new Map(
    others.length ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, others)).all().map((u) => [u.id, u.name]) : [],
  );
  return rows.map((r) => foodToDto(r, favorites, userId, owners));
}

/**
 * Foods a user may see: their own (foods and recipes), the own foods of the other accounts
 * (shared in the household; only their creator edits them) and the cached Open Food Facts
 * products. Recipes stay private.
 */
export const visibleTo = (userId: string) => or(eq(food.userId, userId), isNull(food.userId), eq(food.source, "own"));

/** Order: the user's own foods, then those of other accounts, then cached products. */
const mineFirst = (userId: string) => sql`case when ${food.userId} = ${userId} then 0 when ${food.userId} is null then 2 else 1 end`;

/** Stores products from Open Food Facts in the local cache (insert or refresh). */
function cacheProducts(db: Db, products: OffProduct[]): FoodRow[] {
  return products.map((p) => {
    const values = {
      name: p.name,
      brand: p.brand,
      barcode: p.code,
      ...p.nutrients,
      servings: p.servings,
      updatedAt: new Date(),
    };
    return db
      .insert(food)
      .values({ source: "off", externalId: p.code, ...values, unit: p.unit, packageAmount: p.packageAmount })
      // A package entered by a user stays when Open Food Facts knows none; so does a known unit
      // when this answer (a search hit without quantity) does not tell it
      .onConflictDoUpdate({
        target: [food.source, food.externalId],
        set: { ...values, unit: p.unitKnown ? p.unit : sql`${food.unit}`, packageAmount: p.packageAmount ?? sql`${food.packageAmount}` },
      })
      .returning()
      .get();
  });
}

/** Columns of an own food from the form input. */
function ownFoodValues(parsed: z.output<typeof createFoodSchema>) {
  return {
    name: parsed.name,
    brand: parsed.brand || null,
    barcode: parsed.barcode,
    unit: parsed.unit,
    ...parsed.nutrients,
    servings: parsed.servings,
    ...(parsed.packageAmount !== undefined ? { packageAmount: parsed.packageAmount } : {}),
  };
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Whether another account keeps the food in stock or has prices for it (by hand or from receipts), which deleting it would take away. */
function keptByOthers(db: Db, foodId: string, me: string): boolean {
  return (
    !!db.select({ id: stockItem.id }).from(stockItem).where(and(eq(stockItem.foodId, foodId), ne(stockItem.userId, me))).get() ||
    !!db.select({ id: manualPrice.id }).from(manualPrice).where(and(eq(manualPrice.foodId, foodId), ne(manualPrice.userId, me))).get() ||
    !!db
      .select({ id: receiptLine.id })
      .from(receiptLine)
      .innerJoin(receipt, eq(receipt.id, receiptLine.receiptId))
      .where(and(eq(receiptLine.foodId, foodId), ne(receipt.userId, me)))
      .get()
  );
}

/** Own food of the user (only those may be changed or deleted). */
const ownFood = (id: string, userId: string) => and(eq(food.id, id), eq(food.userId, userId), eq(food.source, "own"));

/** Rows by id, in the order of `ids`, limited to foods the user may see. */
function rowsInOrder(db: Db, userId: string, ids: string[]): FoodRow[] {
  if (!ids.length) return [];
  const rows = db.select().from(food).where(and(inArray(food.id, ids), visibleTo(userId))).all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

export function foodRoutes(off: OpenFoodFacts) {
  return (
    new Hono<AppEnv>()
      .use(requireUser)
      // Local search (own foods + cache). Without a query: the list asked for.
      .get("/", zodValidator("query", searchFoodsQuerySchema), async (c) => {
        const { q, list } = c.req.valid("query");
        const db = c.get("db");
        const userId = c.get("user")!.id;

        if (!q) {
          if (list === "favorites") {
            const ids = db
              .select({ id: foodFavorite.foodId })
              .from(foodFavorite)
              .innerJoin(food, eq(food.id, foodFavorite.foodId))
              .where(eq(foodFavorite.userId, userId))
              .orderBy(asc(food.name))
              .all()
              .map((r) => r.id);
            return c.json(foodDtos(db, userId, rowsInOrder(db, userId, ids)));
          }
          if (list === "own" || list === "recipes") {
            const rows = db
              .select()
              .from(food)
              // Own foods: also those of the other accounts (after the user's own); recipes: only the user's
              .where(list === "own" ? eq(food.source, "own") : and(eq(food.userId, userId), eq(food.source, "recipe")))
              .orderBy(list === "own" ? mineFirst(userId) : asc(food.name), asc(food.name))
              .all();
            return c.json(foodDtos(db, userId, rows));
          }
          const recent = db
            .select({ foodId: foodEntry.foodId, lastUsed: max(foodEntry.createdAt).as("last_used") })
            .from(foodEntry)
            .where(and(eq(foodEntry.userId, userId), sql`${foodEntry.foodId} is not null`))
            .groupBy(foodEntry.foodId)
            .orderBy(desc(sql`last_used`))
            .limit(20)
            .all();
          return c.json(foodDtos(db, userId, rowsInOrder(db, userId, recent.map((r) => r.foodId!))));
        }

        const pattern = `%${escapeLike(q)}%`;
        const rows = db
          .select()
          .from(food)
          .where(
            and(
              visibleTo(userId),
              or(
                sql`${food.name} like ${pattern} escape '\\'`,
                sql`${food.brand} like ${pattern} escape '\\'`,
                eq(food.barcode, q),
              ),
            ),
          )
          .orderBy(mineFirst(userId), asc(food.name))
          .limit(30)
          .all();
        return c.json(foodDtos(db, userId, rows));
      })
      // Search at Open Food Facts; results land in the local cache.
      .get("/off", zodValidator("query", searchFoodsQuerySchema), async (c) => {
        const { q, lang } = c.req.valid("query");
        if (q.length < 2) return c.json([]);
        try {
          const products = await off.search(q, lang);
          return c.json(foodDtos(c.get("db"), c.get("user")!.id, cacheProducts(c.get("db"), products)));
        } catch (err) {
          if (err instanceof OffUnavailableError) return c.json({ error: "off_unavailable" }, 502);
          throw err;
        }
      })
      // Barcode: own food or cached product first, then Open Food Facts.
      .get("/barcode/:code", zodValidator("query", searchFoodsQuerySchema), async (c) => {
        const code = c.req.param("code");
        if (!/^\d{8,14}$/.test(code)) return c.json({ error: "invalid_barcode" }, 400);
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const local = db
          .select()
          .from(food)
          .where(and(visibleTo(userId), eq(food.barcode, code)))
          .orderBy(mineFirst(userId))
          .get();
        if (local) return c.json(foodDtos(db, userId, [local])[0]);
        try {
          const product = await off.product(code, c.req.valid("query").lang);
          if (!product) return c.json({ error: "not_found" }, 404);
          return c.json(foodDtos(db, userId, cacheProducts(db, [product]))[0]);
        } catch (err) {
          if (err instanceof OffUnavailableError) return c.json({ error: "off_unavailable" }, 502);
          throw err;
        }
      })
      .post("/", zodValidator("json", createFoodSchema), async (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const row = db
          .insert(food)
          .values({ userId, source: "own", ...ownFoodValues(c.req.valid("json")) })
          .returning()
          .get();
        return c.json(foodDtos(db, userId, [row])[0], 201);
      })
      .get("/:id", async (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const row = db
          .select()
          .from(food)
          .where(and(eq(food.id, c.req.param("id")), visibleTo(userId)))
          .get();
        return row ? c.json(foodDtos(db, userId, [row])[0]) : c.json({ error: "not_found" }, 404);
      })
      // Own foods can be changed; diary entries keep the values they were logged with.
      .put("/:id", zodValidator("json", createFoodSchema), async (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const row = db
          .update(food)
          .set({ ...ownFoodValues(c.req.valid("json")), updatedAt: new Date() })
          .where(ownFood(c.req.param("id"), userId))
          .returning()
          .get();
        return row ? c.json(foodDtos(db, userId, [row])[0]) : c.json({ error: "not_found" }, 404);
      })
      .delete("/:id", async (c) => {
        const db = c.get("db");
        if (!db.select({ id: food.id }).from(food).where(ownFood(c.req.param("id"), c.get("user")!.id)).get()) {
          return c.json({ error: "not_found" }, 404);
        }
        // Recipes keep their ingredients; the food has to be removed from them first (also
        // recipes of other accounts, since own foods are shared).
        const usedIn = db
          .select({ id: recipeIngredient.recipeId })
          .from(recipeIngredient)
          .where(eq(recipeIngredient.foodId, c.req.param("id")))
          .get();
        if (usedIn || keptByOthers(db, c.req.param("id"), c.get("user")!.id)) return c.json({ error: "food_in_use" }, 409);
        const deleted = db
          .delete(food)
          .where(ownFood(c.req.param("id"), c.get("user")!.id))
          .returning({ id: food.id })
          .all();
        return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
      })
      // Package size: any food the user sees (also cached products), it only serves receipt prices
      .put("/:id/package", zodValidator("json", foodPackageSchema), async (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const row = db
          .update(food)
          .set({ packageAmount: c.req.valid("json").packageAmount })
          // Own foods of other accounts are visible but not theirs to change; cached products are nobody's
          .where(and(eq(food.id, c.req.param("id")), or(eq(food.userId, userId), isNull(food.userId))))
          .returning()
          .get();
        return row ? c.json(foodDtos(db, userId, [row])[0]) : c.json({ error: "not_found" }, 404);
      })
      .put("/:id/favorite", async (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const foodId = c.req.param("id");
        const visible = db.select({ id: food.id }).from(food).where(and(eq(food.id, foodId), visibleTo(userId))).get();
        if (!visible) return c.json({ error: "not_found" }, 404);
        db.insert(foodFavorite).values({ userId, foodId }).onConflictDoNothing().run();
        return c.body(null, 204);
      })
      .delete("/:id/favorite", async (c) => {
        c.get("db")
          .delete(foodFavorite)
          .where(and(eq(foodFavorite.userId, c.get("user")!.id), eq(foodFavorite.foodId, c.req.param("id"))))
          .run();
        return c.body(null, 204);
      })
  );
}
