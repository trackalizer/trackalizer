import { budgetAccount, budgetBooking, budgetCategory, foodEntry, measurement, userSetting, type Db } from "@trackalizer/db";
import {
  computeInsights,
  insightsQuerySchema,
  insightSettingsSchema,
  insightsRange,
  odometerPoints,
  type InsightDayInput,
  type InsightExtras,
} from "@trackalizer/shared";
import { and, between, count, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { entryCost, foodPricer } from "../costs.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { listVehicles, vehicleDetail } from "../vehicles.ts";
import { targetsFor } from "./goals.ts";

const SETTINGS_KEY = "insights";
/** A category with one of these names counts as cash until the user picks one. */
const CASH_NAMES = /^(bargeld|cash)$/i;

/** Local day ("YYYY-MM-DD") of a moment in the server's time zone, as the diary's days. */
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function loadSettings(db: Db, userId: string): { cashCategoryId: string | null } {
  const row = db.select().from(userSetting).where(and(eq(userSetting.userId, userId), eq(userSetting.key, SETTINGS_KEY))).get();
  const parsed = insightSettingsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : { cashCategoryId: null };
}

/** The cash category: the chosen one if it still exists, else one named "Bargeld"/"Cash". */
function cashCategory(db: Db, userId: string): { id: string; name: string | null; preset: string | null } | null {
  const categories = db.select({ id: budgetCategory.id, name: budgetCategory.name, preset: budgetCategory.preset }).from(budgetCategory).all();
  const chosen = loadSettings(db, userId).cashCategoryId;
  const hit = categories.find((c) => c.id === chosen) ?? categories.find((c) => c.name && CASH_NAMES.test(c.name.trim()));
  return hit ? { id: hit.id, name: hit.name, preset: hit.preset } : null;
}

/** Cash withdrawals (positive cents) from the user's accounts into the category or its subcategories. */
function withdrawals(db: Db, userId: string, categoryId: string, from: string, to: string) {
  const ids = [categoryId, ...db.select({ id: budgetCategory.id }).from(budgetCategory).where(eq(budgetCategory.parentId, categoryId)).all().map((c) => c.id)];
  return db
    .select({ date: budgetBooking.date, amount: budgetBooking.amount })
    .from(budgetBooking)
    .innerJoin(budgetAccount, eq(budgetBooking.accountId, budgetAccount.id))
    .where(and(eq(budgetAccount.userId, userId), inArray(budgetBooking.categoryId, ids), lt(budgetBooking.amount, 0), between(budgetBooking.date, from, to)))
    .all()
    .map((b) => ({ date: b.date, cents: -b.amount }));
}

/** Steps and active kcal per local day. */
function dailyActivity(db: Db, userId: string, from: string, to: string): InsightExtras["activity"] {
  const rows = db
    .select({ metric: measurement.metric, value: measurement.value, measuredAt: measurement.measuredAt })
    .from(measurement)
    .where(
      and(
        eq(measurement.userId, userId),
        inArray(measurement.metric, ["activity.steps", "activity.active_energy"]),
        gte(measurement.measuredAt, new Date(`${from}T00:00:00`)),
        lte(measurement.measuredAt, new Date(`${to}T23:59:59.999`)),
      ),
    )
    .all();
  const byDay = new Map<string, { date: string; steps: number | null; activeKcal: number | null }>();
  for (const r of rows) {
    const date = localDay(r.measuredAt);
    const day = byDay.get(date) ?? { date, steps: null, activeKcal: null };
    // Several sources on one day: the highest value (as the activity area shows it)
    if (r.metric === "activity.steps") day.steps = Math.max(day.steps ?? 0, r.value);
    else day.activeKcal = Math.max(day.activeKcal ?? 0, r.value);
    byDay.set(date, day);
  }
  return [...byDay.values()];
}

/** Cost of the entries with a price and their kcal, per logged day. */
function foodCosts(db: Db, userId: string, from: string, to: string): InsightExtras["foodCost"] {
  const rows = db
    .select({ date: foodEntry.date, kind: foodEntry.kind, foodId: foodEntry.foodId, amount: foodEntry.amount, price: foodEntry.price, energyKcal: foodEntry.energyKcal })
    .from(foodEntry)
    .where(and(eq(foodEntry.userId, userId), between(foodEntry.date, from, to)))
    .all();
  const price = foodPricer(db, userId, rows.flatMap((r) => (r.kind === "food" && r.foodId ? [r.foodId] : [])));
  const byDay = new Map<string, { date: string; cents: number; pricedKcal: number; kcal: number }>();
  for (const r of rows) {
    const day = byDay.get(r.date) ?? { date: r.date, cents: 0, pricedKcal: 0, kcal: 0 };
    const kcal = r.energyKcal ?? 0;
    const cost = entryCost(price, r);
    day.kcal += kcal;
    if (cost !== null) {
      day.cents += cost;
      day.pricedKcal += kcal;
    }
    byDay.set(r.date, day);
  }
  return [...byDay.values()];
}

/** Odometer points and fuel/charging costs of the user's vehicles (archived ones too). */
function vehicleFuel(db: Db, userId: string, today: string): InsightExtras["vehicles"] {
  return listVehicles(db, userId, today).flatMap((v) => {
    const d = vehicleDetail(db, userId, v.id, today);
    if (!d) return [];
    const points = odometerPoints({
      readings: d.readings,
      costs: d.costs,
      trips: d.trips.map((t) => ({ date: t.date, startKm: t.startKm, endKm: t.endKm, cancelledAt: t.cancelledAt })),
    });
    return [{ id: v.id, name: v.name, points, fuel: d.costs.filter((c) => c.kind === "fuel" || c.kind === "charging").map((c) => ({ date: c.date, amount: c.amount })) }];
  });
}

/**
 * Insights over whole weeks (`?weeks=8|26|52&today=`): weekly intake and weight, the maintenance
 * level from the data, the goals' assumed balance against the scale, intake per weekday, and
 * activity, food cost, cash withdrawals and fuel cost per km. `PUT /settings` picks the cash
 * category.
 */
export const insightRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", zodValidator("query", insightsQuerySchema), (c) => {
    const { weeks, today } = c.req.valid("query");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const { from, to } = insightsRange(weeks, today);
    const rows = db
      .select({ date: foodEntry.date, entries: count(), kcal: sql<number>`coalesce(sum(${foodEntry.energyKcal}), 0)` })
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, userId), between(foodEntry.date, from, to)))
      .groupBy(foodEntry.date)
      .all();
    const days: InsightDayInput[] = rows
      .filter((r) => r.entries > 0)
      .map((r) => {
        const t = targetsFor(db, userId, r.date, today);
        return {
          date: r.date,
          kcal: Math.round(r.kcal),
          expenditure: t.status === "ok" && t.mode === "auto" ? t.calculation.tdee : null,
          target: t.status === "ok" ? t.targets.energyKcal : null,
        };
      });
    const weighings = db
      .select({ value: measurement.value, measuredAt: measurement.measuredAt })
      .from(measurement)
      .where(
        and(
          eq(measurement.userId, userId),
          eq(measurement.metric, "body.weight"),
          gte(measurement.measuredAt, new Date(`${from}T00:00:00`)),
          lte(measurement.measuredAt, new Date(`${today}T23:59:59.999`)),
        ),
      )
      .all()
      .map((r) => ({ date: localDay(r.measuredAt), at: r.measuredAt.getTime(), kg: r.value }));
    const category = cashCategory(db, userId);
    const extras: InsightExtras = {
      activity: dailyActivity(db, userId, from, to),
      foodCost: foodCosts(db, userId, from, to),
      cash: { category, withdrawals: category ? withdrawals(db, userId, category.id, from, to) : [] },
      vehicles: vehicleFuel(db, userId, today),
    };
    return c.json(computeInsights(weeks, today, days, weighings, extras));
  })
  .get("/settings", (c) => c.json(loadSettings(c.get("db"), c.get("user")!.id)))
  .put("/settings", zodValidator("json", insightSettingsSchema), (c) => {
    const value = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    if (value.cashCategoryId && !db.select({ id: budgetCategory.id }).from(budgetCategory).where(eq(budgetCategory.id, value.cashCategoryId)).get()) {
      return c.json({ error: "not_found" }, 404);
    }
    db.insert(userSetting)
      .values({ userId, key: SETTINGS_KEY, value })
      .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
      .run();
    return c.json(value);
  });
