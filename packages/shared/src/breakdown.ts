import { MEALS, type Meal, type Nutrients } from "./nutrition.ts";

/** The nutrients the day view breaks down by meal and entry. */
export const BREAKDOWN_KEYS = ["energyKcal", "protein", "carbs", "fat"] as const;
export type BreakdownKey = (typeof BREAKDOWN_KEYS)[number];

export interface BreakdownEntry<E> {
  entry: E;
  /** null when the entry does not know this nutrient. */
  value: number | null;
}

export interface MealBreakdown<E> {
  meal: Meal;
  value: number;
  /** Share of the day's target, or of the day's total when there is no target; null if neither is above 0. */
  share: number | null;
  /** Largest contribution first, unknown values last. */
  entries: BreakdownEntry<E>[];
}

/**
 * Where a nutrient of the day comes from: the meals that have entries, in meal order, each with
 * its entries sorted by contribution. Shares refer to the target ("how much of the budget"),
 * without a target to what was eaten.
 */
export function breakdownByMeal<E extends { meal: Meal; nutrients: Nutrients }>(
  entries: E[],
  key: BreakdownKey,
  target: number | null,
): MealBreakdown<E>[] {
  const total = entries.reduce((s, e) => s + (e.nutrients[key] ?? 0), 0);
  const base = target && target > 0 ? target : total > 0 ? total : null;
  return MEALS.flatMap((meal) => {
    const items = entries.filter((e) => e.meal === meal);
    if (!items.length) return [];
    const value = items.reduce((s, e) => s + (e.nutrients[key] ?? 0), 0);
    const sorted = items
      .map((entry) => ({ entry, value: entry.nutrients[key] }))
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    return [{ meal, value, share: base ? value / base : null, entries: sorted }];
  });
}
