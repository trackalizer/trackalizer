import { z } from "zod";
import { KCAL_PER_KG, type DailyTargets } from "./goals.ts";
import { dateSchema } from "./nutrition.ts";
import type { CostDto, PeriodCostDto } from "./costs.ts";
import { periodCost } from "./costs.ts";

/** A day counts as "within" when its kcal are within ±10 % of the target. */
export const RANGE_TOLERANCE = 0.1;

/**
 * "none" = nothing logged, "open" = logged but the day is not over yet (both not counted),
 * "no_target" = logged but no goal for that day, otherwise kcal compared with the target.
 */
export type DayStatus = "none" | "open" | "no_target" | "within" | "over" | "under";

export function classifyDay(energyKcal: number, target: number | null, logged: boolean, open = false): DayStatus {
  if (!logged) return "none";
  if (open) return "open";
  if (target === null || target <= 0) return "no_target";
  const ratio = energyKcal / target;
  if (ratio > 1 + RANGE_TOLERANCE) return "over";
  if (ratio < 1 - RANGE_TOLERANCE) return "under";
  return "within";
}

export const MAX_SUMMARY_DAYS = 62;

export const summaryQuerySchema = z
  .object({
    from: dateSchema,
    to: dateSchema,
    /** The client's current day: it and later days are still open and not rated. */
    today: dateSchema.optional(),
  })
  .refine((q) => q.from <= q.to, { message: "invalid_range" })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < MAX_SUMMARY_DAYS, { message: "invalid_range" });

export type MacroTotals = DailyTargets;

export interface DaySummaryDto {
  date: string;
  /** Number of diary entries; 0 = not logged. */
  entries: number;
  totals: MacroTotals;
  targets: DailyTargets | null;
  /** Estimated total expenditure that day (automatic goals only). */
  tdee: number | null;
  status: DayStatus;
  /** Cost of the day's entries with a price (see `DiaryDayDto.cost`). */
  cost: CostDto | null;
}

export interface PeriodStats {
  loggedDays: number;
  /** Logged days that had a target. */
  ratedDays: number;
  withinDays: number;
  overDays: number;
  underDays: number;
  /** Averages over logged days only – a forgotten day would distort them. */
  average: MacroTotals | null;
  averageTarget: MacroTotals | null;
  /** Sum of (intake − expenditure) over logged days with a known expenditure; negative = deficit. */
  energyBalance: number | null;
  /** The balance converted to body fat, kg. */
  energyBalanceKg: number | null;
  /** First and last weight measured in the period. */
  weight: { start: number; end: number; change: number } | null;
  /** Cost of the logged food over the days that have one. */
  cost: PeriodCostDto | null;
}

export interface PeriodSummaryDto {
  from: string;
  to: string;
  days: DaySummaryDto[];
  stats: PeriodStats;
}

const MACRO_KEYS = ["energyKcal", "protein", "carbs", "fat"] as const;

function average(items: MacroTotals[]): MacroTotals | null {
  if (!items.length) return null;
  const out = {} as MacroTotals;
  for (const k of MACRO_KEYS) out[k] = Math.round(items.reduce((sum, i) => sum + i[k], 0) / items.length);
  return out;
}

export function periodStats(days: DaySummaryDto[], weights: { start: number; end: number } | null): PeriodStats {
  const logged = days.filter((d) => d.status !== "none" && d.status !== "open");
  const rated = logged.filter((d) => d.targets !== null);
  const withTdee = logged.filter((d) => d.tdee !== null);
  const balance = withTdee.length ? withTdee.reduce((sum, d) => sum + d.totals.energyKcal - d.tdee!, 0) : null;
  return {
    loggedDays: logged.length,
    ratedDays: rated.length,
    withinDays: rated.filter((d) => d.status === "within").length,
    overDays: rated.filter((d) => d.status === "over").length,
    underDays: rated.filter((d) => d.status === "under").length,
    average: average(logged.map((d) => d.totals)),
    averageTarget: average(rated.map((d) => d.targets!)),
    energyBalance: balance === null ? null : Math.round(balance),
    energyBalanceKg: balance === null ? null : Math.round((balance / KCAL_PER_KG) * 100) / 100,
    weight: weights && {
      ...weights,
      change: Math.round((weights.end - weights.start) * 10) / 10,
    },
    cost: periodCost(logged.map((d) => ({ cost: d.cost, energyKcal: d.totals.energyKcal }))),
  };
}
