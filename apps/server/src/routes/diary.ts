import { food, foodEntry, type Db } from "@trackalizer/db";
import {
  classifyDay,
  copyEntriesSchema,
  createEntrySchema,
  quickEntrySchema,
  periodStats,
  summaryQuerySchema,
  diaryQuerySchema,
  NUTRIENT_KEYS,
  scaleNutrients,
  sumCosts,
  sumNutrients,
  updateEntrySchema,
  type DiaryDayDto,
  type DaySummaryDto,
  type DiaryEntryDto,
  type EntryKind,
  type FoodUnit,
  type Meal,
  type Nutrients,
} from "@trackalizer/shared";
import { and, asc, between, count, eq, inArray, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { Hono } from "hono";
import { entryCost, foodPricer } from "../costs.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { nutrientsOf, visibleTo } from "./foods.ts";
import { targetsFor, weekStatus, weightRange } from "./goals.ts";

type EntryRow = typeof foodEntry.$inferSelect;

/** Rounds totals for storage: whole kcal, 0.01 g for the rest. */
export function rounded(n: Nutrients): Nutrients {
  return Object.fromEntries(
    NUTRIENT_KEYS.map((k) => [k, n[k] === null ? null : Number(n[k]!.toFixed(k === "energyKcal" ? 0 : 2))]),
  ) as Nutrients;
}

export function toDto(row: EntryRow): DiaryEntryDto {
  return {
    id: row.id,
    date: row.date,
    meal: row.meal as Meal,
    kind: row.kind as EntryKind,
    foodId: row.foodId,
    name: row.name,
    brand: row.brand,
    amount: row.amount,
    unit: row.unit as FoodUnit,
    servingLabel: row.servingLabel,
    servingCount: row.servingCount,
    groupId: row.groupId,
    groupName: row.groupName,
    nutrients: nutrientsOf(row),
    cost: null,
  };
}

/** Entries with their cost from the user's receipts. */
export function withCosts(db: Db, userId: string, rows: EntryRow[]): DiaryEntryDto[] {
  const price = foodPricer(db, userId, rows.flatMap((r) => (r.kind === "food" && r.foodId ? [r.foodId] : [])));
  return rows.map((r) => ({ ...toDto(r), cost: entryCost(price, r) }));
}

export const diaryRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", zodValidator("query", diaryQuerySchema), async (c) => {
    const { date, today } = c.req.valid("query");
    const rows = c
      .get("db")
      .select()
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, c.get("user")!.id), eq(foodEntry.date, date)))
      .orderBy(asc(foodEntry.createdAt), sql`rowid`)
      .all();
    const entries = withCosts(c.get("db"), c.get("user")!.id, rows);
    const day: DiaryDayDto = {
      date,
      entries,
      totals: rounded(sumNutrients(entries.map((e) => e.nutrients))),
      cost: sumCosts(entries.map((e) => ({ cost: e.cost, energyKcal: e.nutrients.energyKcal }))),
      targets: targetsFor(c.get("db"), c.get("user")!.id, date, today),
      week: weekStatus(c.get("db"), c.get("user")!.id, date, today),
    };
    return c.json(day);
  })
  // Per-day totals, targets and rating for a period (week/month view) plus statistics.
  .get("/summary", zodValidator("query", summaryQuerySchema), async (c) => {
    const { from, to, today } = c.req.valid("query");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const sum = (col: SQLiteColumn) => sql<number>`coalesce(sum(${col}), 0)`;
    const rows = db
      .select({
        date: foodEntry.date,
        entries: count(),
        energyKcal: sum(foodEntry.energyKcal),
        protein: sum(foodEntry.protein),
        carbs: sum(foodEntry.carbs),
        fat: sum(foodEntry.fat),
      })
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, userId), between(foodEntry.date, from, to)))
      .groupBy(foodEntry.date)
      .all();
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const costRows = db
      .select({ date: foodEntry.date, kind: foodEntry.kind, foodId: foodEntry.foodId, amount: foodEntry.amount, price: foodEntry.price, energyKcal: foodEntry.energyKcal })
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, userId), between(foodEntry.date, from, to)))
      .all();
    const price = foodPricer(db, userId, costRows.flatMap((r) => (r.kind === "food" && r.foodId ? [r.foodId] : [])));
    const costInputs = new Map<string, { cost: number | null; energyKcal: number | null }[]>();
    for (const r of costRows) {
      if (!costInputs.has(r.date)) costInputs.set(r.date, []);
      costInputs.get(r.date)!.push({ cost: entryCost(price, r), energyKcal: r.energyKcal });
    }

    const days: DaySummaryDto[] = [];
    for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10);
      const row = byDate.get(date);
      const totals = {
        energyKcal: Math.round(row?.energyKcal ?? 0),
        protein: Math.round(row?.protein ?? 0),
        carbs: Math.round(row?.carbs ?? 0),
        fat: Math.round(row?.fat ?? 0),
      };
      const t = targetsFor(db, userId, date, today);
      const targets = t.status === "ok" ? t.targets : null;
      days.push({
        date,
        entries: row?.entries ?? 0,
        totals,
        targets,
        tdee: t.status === "ok" && t.mode === "auto" ? t.calculation.tdee : null,
        status: classifyDay(totals.energyKcal, targets?.energyKcal ?? null, (row?.entries ?? 0) > 0, !!today && date >= today),
        cost: sumCosts(costInputs.get(date) ?? []),
      });
    }
    return c.json({ from, to, days, stats: periodStats(days, weightRange(db, userId, from, to)) });
  })
  .post("/", zodValidator("json", createEntrySchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const item = db
      .select()
      .from(food)
      .where(and(eq(food.id, input.foodId), visibleTo(userId)))
      .get();
    if (!item) return c.json({ error: "not_found" }, 404);
    const row = db
      .insert(foodEntry)
      .values({
        userId,
        date: input.date,
        meal: input.meal,
        foodId: item.id,
        name: item.name,
        brand: item.brand,
        amount: input.amount,
        unit: item.unit,
        servingLabel: input.servingLabel,
        servingCount: input.servingCount,
        ...rounded(scaleNutrients(nutrientsOf(item), input.amount)),
      })
      .returning()
      .get();
    return c.json(withCosts(db, userId, [row])[0], 201);
  })
  // Entry without food: the nutrients are given directly.
  .post("/quick", zodValidator("json", quickEntrySchema), async (c) => {
    const input = c.req.valid("json");
    const row = c
      .get("db")
      .insert(foodEntry)
      .values({
        userId: c.get("user")!.id,
        date: input.date,
        meal: input.meal,
        kind: input.kind,
        name: input.name,
        amount: 1,
        unit: "g",
        ...rounded(input.nutrients),
      })
      .returning()
      .get();
    return c.json(toDto(row), 201);
  })
  // Copies entries with their values (e.g. yesterday's breakfast) to another day and meal.
  .post("/copy", zodValidator("json", copyEntriesSchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const sources = db
      .select()
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, userId), inArray(foodEntry.id, input.entryIds)))
      .orderBy(asc(foodEntry.createdAt), sql`rowid`)
      .all();
    if (!sources.length) return c.json({ error: "not_found" }, 404);
    // Copied dish parts form a new group of their own.
    const groups = new Map<string, string>();
    const newGroup = (id: string | null) => {
      if (!id) return null;
      if (!groups.has(id)) groups.set(id, crypto.randomUUID());
      return groups.get(id)!;
    };
    const rows = db
      .insert(foodEntry)
      .values(
        sources.map(({ id: _id, createdAt: _created, sourceId: _source, externalId: _external, ...rest }) => ({
          ...rest,
          groupId: newGroup(rest.groupId),
          date: input.date,
          meal: input.meal,
        })),
      )
      .returning()
      .all();
    return c.json(withCosts(db, userId, rows), 201);
  })
  .patch("/:id", zodValidator("json", updateEntrySchema), async (c) => {
    const input = c.req.valid("json");
    const db = c.get("db");
    const where = and(eq(foodEntry.id, c.req.param("id")), eq(foodEntry.userId, c.get("user")!.id));
    const existing = db.select().from(foodEntry).where(where).get();
    if (!existing) return c.json({ error: "not_found" }, 404);

    if (existing.kind !== "food") {
      // Quick entries and estimates: name and nutrients are edited directly.
      const { name, nutrients, meal } = input;
      const row = db
        .update(foodEntry)
        .set({ meal, name, ...(nutrients ? rounded(nutrients) : {}) })
        .where(where)
        .returning()
        .get();
      return c.json(withCosts(db, c.get("user")!.id, [row!])[0]);
    }
    if (input.name !== undefined || input.nutrients !== undefined) return c.json({ error: "invalid_input" }, 400);

    // A new amount scales the stored totals, independent of later changes to the food.
    const amount = input.amount ?? existing.amount;
    const totals = rounded(scaleNutrients(nutrientsOf(existing), (amount / existing.amount) * 100));
    // A price paid scales with the amount too.
    const price = existing.price === null ? null : Math.round(((existing.price * amount) / existing.amount) * 10) / 10;
    const row = db
      .update(foodEntry)
      .set({ ...input, amount, price, ...totals })
      .where(where)
      .returning()
      .get();
    return c.json(withCosts(db, c.get("user")!.id, [row!])[0]);
  })
  // Deletes all entries of a dish group (the header in the meal list).
  .delete("/groups/:groupId", async (c) => {
    const deleted = c
      .get("db")
      .delete(foodEntry)
      .where(and(eq(foodEntry.groupId, c.req.param("groupId")), eq(foodEntry.userId, c.get("user")!.id)))
      .returning({ id: foodEntry.id })
      .all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  .delete("/:id", async (c) => {
    const deleted = c
      .get("db")
      .delete(foodEntry)
      .where(and(eq(foodEntry.id, c.req.param("id")), eq(foodEntry.userId, c.get("user")!.id)))
      .returning({ id: foodEntry.id })
      .all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
