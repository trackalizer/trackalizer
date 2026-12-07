import { dataSource, foodEntry, measurement, nutritionGoal, type Db } from "@trackalizer/db";
import {
  ACTIVE_AVERAGE_DAYS,
  ACTIVE_AVERAGE_MIN_DAYS,
  ADAPTIVE_DAYS,
  calculateTargets,
  estimateAdaptiveTdee,
  type AdaptiveTdee,
  goalSettingsSchema,
  saveGoalsSchema,
  type GoalSettings,
  type GoalsDto,
  splitWeek,
  weekdayIndex,
  type WeekStatusDto,
  type TargetsDto, type ActiveCountBasis } from "@trackalizer/shared";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { loadProfile } from "./profile.ts";

/**
 * Goal settings valid on `date` ("YYYY-MM-DD"). Days before the first goal use the first one,
 * so the history logged before setting a goal can be rated as well.
 */
function loadGoal(db: Db, userId: string, date: string): (GoalSettings & { validFrom: string }) | null {
  const row =
    db
      .select()
      .from(nutritionGoal)
      .where(and(eq(nutritionGoal.userId, userId), lte(nutritionGoal.validFrom, date)))
      .orderBy(desc(nutritionGoal.validFrom))
      .get() ??
    db.select().from(nutritionGoal).where(eq(nutritionGoal.userId, userId)).orderBy(asc(nutritionGoal.validFrom)).get();
  if (!row) return null;
  const parsed = goalSettingsSchema.safeParse(row.settings);
  return parsed.success ? { ...parsed.data, validFrom: row.validFrom } : null;
}

type MetricKey = "body.weight" | "body.fat_percentage";

/** Latest value measured up to the end of `date` (server time zone), or overall without date. */
function latest(db: Db, userId: string, metric: MetricKey, date?: string) {
  return (
    db
      .select({ value: measurement.value, measuredAt: measurement.measuredAt })
      .from(measurement)
      .where(
        and(
          eq(measurement.userId, userId),
          eq(measurement.metric, metric),
          date ? lte(measurement.measuredAt, new Date(`${date}T23:59:59.999`)) : undefined,
        ),
      )
      .orderBy(desc(measurement.measuredAt))
      .get() ?? null
  );
}

/** Value for a day; before the first measurement the earliest one is a better guess than nothing. */
function valueOn(db: Db, userId: string, metric: MetricKey, date: string): number | null {
  const row =
    latest(db, userId, metric, date) ??
    db
      .select({ value: measurement.value })
      .from(measurement)
      .where(and(eq(measurement.userId, userId), eq(measurement.metric, metric)))
      .orderBy(asc(measurement.measuredAt))
      .get();
  return row?.value ?? null;
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Measured active calories per day ("YYYY-MM-DD" → kcal). Connectors store them with the
 * externalId "activity.active_energy:<date>"; when several sources have a day, Polar wins (it
 * measures the whole day), otherwise the highest value.
 */
function activeByDay(db: Db, userId: string, dates: string[]): Map<string, number> {
  const rows = db
    .select({ externalId: measurement.externalId, value: measurement.value, connector: dataSource.connector })
    .from(measurement)
    .leftJoin(dataSource, eq(dataSource.id, measurement.sourceId))
    .where(
      and(
        eq(measurement.userId, userId),
        eq(measurement.metric, "activity.active_energy"),
        inArray(
          measurement.externalId,
          dates.map((d) => `activity.active_energy:${d}`),
        ),
      ),
    )
    .all();
  const best = new Map<string, { value: number; polar: boolean }>();
  for (const r of rows) {
    const date = r.externalId!.slice(-10);
    const polar = r.connector === "polar";
    const current = best.get(date);
    if (!current || (polar && !current.polar) || (polar === current.polar && r.value > current.value)) best.set(date, { value: r.value, polar });
  }
  return new Map([...best].map(([d, v]) => [d, v.value]));
}

/** Average of the last 7 full days before `date` (null with fewer than 3 days with values). */
export function activeAverage(db: Db, userId: string, date: string): { kcal: number; days: number } | null {
  const dates = Array.from({ length: ACTIVE_AVERAGE_DAYS }, (_, i) => addDays(date, -(i + 1)));
  const values = [...activeByDay(db, userId, dates).values()];
  if (values.length < ACTIVE_AVERAGE_MIN_DAYS) return null;
  return { kcal: Math.round(values.reduce((a, b) => a + b, 0) / values.length), days: values.length };
}

/**
 * Active calories that count for `date`: the day's own value once it is over (before `today`).
 * Today the average of the 7 full days before, or what was measured so far if that is more – a
 * big training raises today's target right away, a quiet day only lowers it once it is over.
 * Later days and days without a value: the average.
 */
function measuredActive(db: Db, userId: string, date: string, today: string): ActiveBasis | null {
  const own = date <= today ? activeByDay(db, userId, [date]).get(date) : undefined;
  if (date < today && own !== undefined) return { kcal: own, basis: "day" };
  const average = activeAverage(db, userId, date < today ? date : today);
  if (date === today && own !== undefined && own > (average?.kcal ?? 0)) return { kcal: own, basis: "today" };
  return average && { kcal: average.kcal, basis: "average" };
}

type ActiveBasis = { kcal: number; basis: ActiveCountBasis };

/**
 * Adaptive TDEE for `date`: from intake and weight trend of the 84 full days before it – for
 * days after `today` the 84 days before today (like the active average).
 */
export function adaptiveTdee(db: Db, userId: string, date: string, today: string): AdaptiveTdee {
  const end = date <= today ? date : today;
  const from = addDays(end, -ADAPTIVE_DAYS);
  const to = addDays(end, -1);
  const intake = db
    .select({ kcal: sql<number>`sum(coalesce(${foodEntry.energyKcal}, 0))` })
    .from(foodEntry)
    .where(and(eq(foodEntry.userId, userId), gte(foodEntry.date, from), lte(foodEntry.date, to)))
    .groupBy(foodEntry.date)
    .all()
    .map((r) => r.kcal);
  const weighings = db
    .select({ value: measurement.value, measuredAt: measurement.measuredAt })
    .from(measurement)
    .where(
      and(
        eq(measurement.userId, userId),
        eq(measurement.metric, "body.weight"),
        gte(measurement.measuredAt, new Date(`${from}T00:00:00`)),
        lte(measurement.measuredAt, new Date(`${to}T23:59:59.999`)),
      ),
    )
    .all()
    .map((r) => ({ at: r.measuredAt.getTime(), kg: r.value }));
  return estimateAdaptiveTdee({ from, to }, intake, weighings);
}

/** Today in the server's time zone; clients send their own "today" where it matters. */
export const serverToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Daily targets for a day: manual values, or computed from profile, goal and the measurements then. */
export function targetsFor(db: Db, userId: string, date: string, today = serverToday()): TargetsDto {
  const goal = loadGoal(db, userId, date);
  if (!goal) return { status: "missing", reason: "no_goal" };
  if (goal.mode === "manual") {
    const { energyKcal, protein, carbs, fat } = goal;
    const targets = { energyKcal, protein, carbs, fat };
    if (!goal.weekendExtra) return { status: "ok", mode: "manual", targets, split: null };
    return { status: "ok", mode: "manual", ...splitWeek(targets, date, goal.weekendExtra) };
  }
  const profile = loadProfile(db, userId);
  if (!profile) return { status: "missing", reason: "no_profile" };
  const weight = valueOn(db, userId, "body.weight", date);
  if (weight === null) return { status: "missing", reason: "no_weight" };
  const bodyFat = profile.bmrFormula === "katch_mcardle" ? valueOn(db, userId, "body.fat_percentage", date) : null;
  if (profile.bmrFormula === "katch_mcardle" && bodyFat === null) return { status: "missing", reason: "no_body_fat" };
  const active = goal.activity === "measured" ? measuredActive(db, userId, date, today) : null;
  const adaptive = goal.activity === "adaptive" ? adaptiveTdee(db, userId, date, today) : null;
  const result = calculateTargets(profile, goal, weight, date, bodyFat, active, adaptive);
  if (!goal.weekendExtra) return { status: "ok", mode: "auto", ...result, split: null };
  return { status: "ok", mode: "auto", calculation: result.calculation, ...splitWeek(result.targets, date, goal.weekendExtra, result.calculation.bmr) };
}

/**
 * The week (Monday to Sunday) of `date` against its target: the seven daily targets, what was
 * eaten on the days before `date`, and the day's budget so the week ends on its target. Null when
 * a day of the week has no targets.
 */
export function weekStatus(db: Db, userId: string, date: string, today = serverToday()): WeekStatusDto | null {
  const from = addDays(date, -weekdayIndex(date));
  const to = addDays(from, 6);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const targets = days.map((d) => targetsFor(db, userId, d, today));
  if (targets.some((t) => t.status !== "ok")) return null;
  const kcal = targets.map((t) => (t.status === "ok" ? t.targets.energyKcal : 0));
  const eaten = new Map(
    db
      .select({ date: foodEntry.date, kcal: sql<number>`coalesce(sum(${foodEntry.energyKcal}), 0)` })
      .from(foodEntry)
      .where(and(eq(foodEntry.userId, userId), gte(foodEntry.date, from), lte(foodEntry.date, to)))
      .groupBy(foodEntry.date)
      .all()
      .map((r) => [r.date, Math.round(r.kcal)]),
  );
  const index = days.indexOf(date);
  const target = kcal.reduce((a, b) => a + b, 0);
  const eatenBefore = days.slice(0, index).reduce((a, d) => a + (eaten.get(d) ?? 0), 0);
  const plannedBefore = kcal.slice(0, index).reduce((a, b) => a + b, 0);
  const later = kcal.slice(index + 1).reduce((a, b) => a + b, 0);
  return { from, to, target, eatenBefore, plannedBefore, budget: target - eatenBefore - later };
}

/** First and last weight measured between the start of `from` and the end of `to`. */
export function weightRange(db: Db, userId: string, from: string, to: string) {
  const where = and(
    eq(measurement.userId, userId),
    eq(measurement.metric, "body.weight"),
    gte(measurement.measuredAt, new Date(`${from}T00:00:00`)),
    lte(measurement.measuredAt, new Date(`${to}T23:59:59.999`)),
  );
  const first = db.select({ value: measurement.value }).from(measurement).where(where).orderBy(asc(measurement.measuredAt)).get();
  const last = db.select({ value: measurement.value }).from(measurement).where(where).orderBy(desc(measurement.measuredAt)).get();
  return first && last ? { start: first.value, end: last.value } : null;
}

const toDto = (row: { value: number; measuredAt: Date } | null) =>
  row && { value: row.value, measuredAt: row.measuredAt.toISOString() };

export const goalRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", async (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const today = c.req.query("date");
    const date = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
    const dto: GoalsDto = {
      profile: loadProfile(db, userId),
      goal: loadGoal(db, userId, date),
      latestWeight: toDto(latest(db, userId, "body.weight")),
      latestBodyFat: toDto(latest(db, userId, "body.fat_percentage")),
      activeAverage: activeAverage(db, userId, date),
      adaptive: adaptiveTdee(db, userId, date, date),
    };
    return c.json(dto);
  })
  // A second save on the same day replaces that day's goal.
  .put("/", zodValidator("json", saveGoalsSchema), async (c) => {
    const { validFrom, goal } = c.req.valid("json");
    const db = c.get("db");
    const userId = c.get("user")!.id;
    if (goal.mode === "auto" && !loadProfile(db, userId)) {
      return c.json({ error: "missing_profile" }, 400);
    }
    db.insert(nutritionGoal)
      .values({ userId, validFrom, settings: goal })
      .onConflictDoUpdate({ target: [nutritionGoal.userId, nutritionGoal.validFrom], set: { settings: goal } })
      .run();
    return c.json({ ok: true, targets: targetsFor(db, userId, validFrom, validFrom) });
  });
