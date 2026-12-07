import { z } from "zod";
import { addDays, weekdayIndex } from "./calendar.ts";
import { estimateAdaptiveTdee, KCAL_PER_KG, type AdaptiveTdee } from "./goals.ts";
import { dateSchema } from "./nutrition.ts";

/*
 * Insights ("Zusammenhänge"): intake and weight side by side over whole weeks – weekly averages,
 * the maintenance level the data show, the balance the goals assumed against the scale, and the
 * intake per weekday.
 */

/** Periods to choose from, in weeks (the current week counts as one). */
export const INSIGHT_WEEKS = [8, 26, 52] as const;
export type InsightWeeks = (typeof INSIGHT_WEEKS)[number];

export const insightsQuerySchema = z.object({
  weeks: z.enum(["8", "26", "52"]).default("8").transform((w) => Number(w) as InsightWeeks),
  /** The client's current day: it is still open and left out. */
  today: dateSchema,
});

/** Per user: the budget category counted as cash (null = one named "Bargeld"/"Cash"). */
export const insightSettingsSchema = z.object({ cashCategoryId: z.string().min(1).max(64).nullable() });
export type InsightSettings = z.infer<typeof insightSettingsSchema>;

/** Expected and measured weight change further apart than this (kg) is pointed out. */
export const BALANCE_MISMATCH_KG = 1.5;
/** A week's average this much above the maintenance level counts as "above". */
export const ABOVE_MAINTENANCE_KCAL = 150;

export interface InsightWeekDto {
  /** Monday of the week. */
  start: string;
  /** Average kcal of the logged days, null without any. */
  intakeAverage: number | null;
  loggedDays: number;
  /** Last weighing of the week (kg). */
  weight: number | null;
}

export interface InsightsDto {
  weeks: InsightWeeks;
  /** First day (a Monday) and last day of the intake (the day before today); weighings count up to today. */
  from: string;
  to: string;
  intake: { average: number | null; loggedDays: number; target: number | null };
  weight: { start: { date: string; kg: number } | null; end: { date: string; kg: number } | null; change: number | null };
  /** Expenditure from intake and weight trend over the whole period. */
  maintenance: AdaptiveTdee;
  /**
   * What the goals' expenditure made of the logged days (kg, from intake − expenditure) against
   * the scale's change; null when no logged day had a computed expenditure.
   */
  balance: { days: number; expectedKg: number; measuredKg: number | null } | null;
  weekList: InsightWeekDto[];
  /** Monday (0) to Sunday (6). */
  weekdays: { weekday: number; average: number | null; days: number }[];
  activity: ActivityInsight;
  foodCost: FoodCostInsight;
  cash: CashInsight;
  fuel: FuelInsight;
}

/** Steps and active kcal per week against the weight's change in that week. */
export interface ActivityInsight {
  weeks: { start: string; steps: number | null; activeKcal: number | null; weightChange: number | null }[];
  /**
   * Weeks above and below the median of the weekly steps: the average weight change per week in
   * each half (kg); null with fewer than 4 weeks having steps and a weight change.
   */
  split: { medianSteps: number; above: number; below: number } | null;
}

/** What the logged food cost per 1,000 kcal (only kcal with a price count). */
export interface FoodCostInsight {
  weeks: { start: string; centsPer1000: number | null; coverage: number | null }[];
  centsPer1000: number | null;
  /** Share of the logged kcal that had a price. */
  coverage: number | null;
}

/** Cash withdrawals (bookings in the cash category) against the days over the target. */
export interface CashInsight {
  /** The category counted as cash (chosen, or one named "Bargeld"/"Cash"); null = none found. `name` null = the preset's. */
  category: { id: string; name: string | null; preset: string | null } | null;
  weeks: { start: string; withdrawn: number; overDays: number; loggedDays: number }[];
  /** Average days over the target in weeks with and without a withdrawal (null without such weeks). */
  withWithdrawal: number | null;
  without: number | null;
}

/** Fuel and charging cost per 100 km per vehicle. */
export interface FuelInsight {
  vehicles: {
    id: string;
    name: string;
    km: number | null;
    cost: number;
    centsPer100Km: number | null;
    months: { month: string; km: number | null; cost: number; centsPer100Km: number | null }[];
  }[];
}

/** Inputs of the cards beyond intake and weight. */
export interface InsightExtras {
  /** Daily device values per local day. */
  activity: { date: string; steps: number | null; activeKcal: number | null }[];
  /** Per logged day: cost of the entries with a price and their kcal. */
  foodCost: { date: string; cents: number; pricedKcal: number; kcal: number }[];
  cash: { category: CashInsight["category"]; withdrawals: { date: string; cents: number }[] };
  vehicles: { id: string; name: string; points: { date: string; km: number }[]; fuel: { date: string; amount: number }[] }[];
}

export interface InsightDayInput {
  date: string;
  kcal: number;
  /** The goals' expenditure that day (automatic goals), else null. */
  expenditure: number | null;
  /** The goals' energy target that day, else null. */
  target: number | null;
}

const EMPTY_EXTRAS: InsightExtras = { activity: [], foodCost: [], cash: { category: null, withdrawals: [] }, vehicles: [] };
/** A day this much above its target counts as "over" (as in the diary's rating). */
const OVER_SHARE = 1.1;

/** Monday of the week `day` lies in. */
export const weekStart = (day: string) => addDays(day, -weekdayIndex(day));

/** First and last day of the period: whole weeks up to the current one, today left out. */
export function insightsRange(weeks: InsightWeeks, today: string): { from: string; to: string } {
  return { from: addDays(weekStart(today), -7 * (weeks - 1)), to: addDays(today, -1) };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const average = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);

/**
 * Insights from the logged days (only days with entries) inside `insightsRange` and the
 * weighings from its first day up to today (`at` in ms, `date` its local day).
 */
export function computeInsights(
  weeks: InsightWeeks,
  today: string,
  days: InsightDayInput[],
  weighings: { date: string; at: number; kg: number }[],
  extras: InsightExtras = EMPTY_EXTRAS,
): InsightsDto {
  const { from, to } = insightsRange(weeks, today);
  const logged = days.filter((d) => d.date >= from && d.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  // Today's weighing counts (only the intake of today is still open)
  const scale = weighings.filter((w) => w.date >= from && w.date <= today).sort((a, b) => a.at - b.at);

  const weekList: InsightWeekDto[] = [];
  for (let start = from; start <= to; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const inWeek = logged.filter((d) => d.date >= start && d.date <= end);
    const last = scale.filter((w) => w.date >= start && w.date <= end).at(-1);
    weekList.push({ start, intakeAverage: average(inWeek.map((d) => d.kcal)), loggedDays: inWeek.length, weight: last ? last.kg : null });
  }

  const weekdays = Array.from({ length: 7 }, (_, weekday) => {
    const values = logged.filter((d) => weekdayIndex(d.date) === weekday).map((d) => d.kcal);
    return { weekday, average: average(values), days: values.length };
  });

  const first = scale[0];
  const last = scale.at(-1);
  const measuredKg = first && last && last !== first ? round1(last.kg - first.kg) : null;
  const withExpenditure = logged.filter((d) => d.expenditure !== null);
  const balance = withExpenditure.length
    ? {
        days: withExpenditure.length,
        expectedKg: round1(withExpenditure.reduce((a, d) => a + d.kcal - d.expenditure!, 0) / KCAL_PER_KG),
        measuredKg,
      }
    : null;
  const targets = logged.flatMap((d) => (d.target !== null ? [d.target] : []));

  return {
    weeks,
    from,
    to,
    intake: { average: average(logged.map((d) => d.kcal)), loggedDays: logged.length, target: average(targets) },
    weight: {
      start: first ? { date: first.date, kg: first.kg } : null,
      end: last ? { date: last.date, kg: last.kg } : null,
      change: measuredKg,
    },
    maintenance: estimateAdaptiveTdee(
      { from, to },
      logged.map((d) => d.kcal),
      scale.map((w) => ({ at: w.at, kg: w.kg })),
    ),
    balance,
    weekList,
    weekdays,
    activity: activityInsight(weekList, extras.activity),
    foodCost: foodCostInsight(weekList, extras.foodCost),
    cash: cashInsight(weekList, logged, extras.cash),
    fuel: fuelInsight(from, to, extras.vehicles),
  };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const inWeek = (start: string, date: string) => date >= start && date <= addDays(start, 6);

function activityInsight(weekList: InsightWeekDto[], daily: InsightExtras["activity"]): ActivityInsight {
  const weeks = weekList.map((w, i) => {
    const days = daily.filter((d) => inWeek(w.start, d.date));
    const steps = days.flatMap((d) => (d.steps !== null ? [d.steps] : []));
    const active = days.flatMap((d) => (d.activeKcal !== null ? [d.activeKcal] : []));
    const prev = weekList[i - 1]?.weight ?? null;
    return { start: w.start, steps: average(steps), activeKcal: average(active), weightChange: prev !== null && w.weight !== null ? round1(w.weight - prev) : null };
  });
  const both = weeks.filter((w) => w.steps !== null && w.weightChange !== null);
  if (both.length < 4) return { weeks, split: null };
  const sorted = both.map((w) => w.steps!).sort((a, b) => a - b);
  const medianSteps = sorted[Math.floor(sorted.length / 2)]!;
  const mean = (list: typeof both) => Math.round((sum(list.map((w) => w.weightChange!)) / list.length) * 100) / 100;
  const above = both.filter((w) => w.steps! >= medianSteps);
  const below = both.filter((w) => w.steps! < medianSteps);
  return { weeks, split: below.length && above.length ? { medianSteps, above: mean(above), below: mean(below) } : null };
}

function foodCostInsight(weekList: InsightWeekDto[], days: InsightExtras["foodCost"]): FoodCostInsight {
  const per1000 = (list: InsightExtras["foodCost"]) => {
    const priced = sum(list.map((d) => d.pricedKcal));
    const all = sum(list.map((d) => d.kcal));
    return {
      centsPer1000: priced > 0 ? Math.round((sum(list.map((d) => d.cents)) / priced) * 1000) : null,
      coverage: all > 0 ? Math.round((priced / all) * 100) / 100 : null,
    };
  };
  return { weeks: weekList.map((w) => ({ start: w.start, ...per1000(days.filter((d) => inWeek(w.start, d.date))) })), ...per1000(days) };
}

function cashInsight(weekList: InsightWeekDto[], logged: InsightDayInput[], cash: InsightExtras["cash"]): CashInsight {
  const weeks = weekList.map((w) => {
    const days = logged.filter((d) => inWeek(w.start, d.date));
    return {
      start: w.start,
      withdrawn: sum(cash.withdrawals.filter((x) => inWeek(w.start, x.date)).map((x) => x.cents)),
      overDays: days.filter((d) => d.target !== null && d.kcal > d.target * OVER_SHARE).length,
      loggedDays: days.length,
    };
  });
  const counted = weeks.filter((w) => w.loggedDays > 0);
  const mean = (list: typeof counted) => (list.length ? Math.round((sum(list.map((w) => w.overDays)) / list.length) * 10) / 10 : null);
  return {
    category: cash.category,
    weeks,
    withWithdrawal: cash.category ? mean(counted.filter((w) => w.withdrawn > 0)) : null,
    without: cash.category ? mean(counted.filter((w) => w.withdrawn === 0)) : null,
  };
}

/** km driven between two days from odometer points: highest km up to `to` − highest km before `from` (or the lowest in the span). */
function kmBetween(points: { date: string; km: number }[], from: string, to: string): number | null {
  const before = points.filter((p) => p.date < from).map((p) => p.km);
  const span = points.filter((p) => p.date >= from && p.date <= to).map((p) => p.km);
  if (!span.length) return null;
  const start = before.length ? Math.max(...before) : Math.min(...span);
  const end = Math.max(...span);
  return end > start ? end - start : null;
}

function fuelInsight(from: string, to: string, vehicles: InsightExtras["vehicles"]): FuelInsight {
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) months.push(m);
  const per100 = (cost: number, km: number | null) => (km ? Math.round((cost / km) * 100) : null);
  return {
    vehicles: vehicles
      .map((v) => {
        const cost = sum(v.fuel.filter((f) => f.date >= from && f.date <= to).map((f) => f.amount));
        const km = kmBetween(v.points, from, to);
        return {
          id: v.id,
          name: v.name,
          km,
          cost,
          centsPer100Km: per100(cost, km),
          months: months.map((month) => {
            const mFrom = `${month}-01` < from ? from : `${month}-01`;
            const mTo = addDays(`${addDays(`${month}-28`, 7).slice(0, 7)}-01`, -1);
            const mCost = sum(v.fuel.filter((f) => f.date >= mFrom && f.date <= (mTo < to ? mTo : to)).map((f) => f.amount));
            const mKm = kmBetween(v.points, mFrom, mTo < to ? mTo : to);
            return { month, km: mKm, cost: mCost, centsPer100Km: per100(mCost, mKm) };
          }),
        };
      })
      .filter((v) => v.cost > 0 || v.km !== null),
  };
}

/** Whether the goals' expenditure and the scale disagree by more than `BALANCE_MISMATCH_KG`. */
export function balanceMismatch(balance: InsightsDto["balance"]): boolean {
  return !!balance && balance.measuredKg !== null && Math.abs(balance.expectedKg - balance.measuredKg) >= BALANCE_MISMATCH_KG;
}
