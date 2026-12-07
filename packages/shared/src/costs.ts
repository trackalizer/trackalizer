import { averaged, exactPerUnit } from "./receipts.ts";

/** What the logged food of a day (or a meal) cost, from the prices of the scanned receipts. */
export interface CostDto {
  /** Sum of the entries with a price, in cents. */
  cents: number;
  /** Share (0–1) of the kcal – or of the entries, without kcal – that have a price. */
  coverage: number;
}

interface Purchase {
  date: string;
  shopName: string;
  price: number;
  quantity: number;
  weighed: boolean;
  amount: number | null;
}

/**
 * Cents per 100 g/ml (unrounded) of a food on a day: the average of its purchases up to that day (the
 * usual 90-day window, see `priceStats`); before its first purchase the price of that first
 * day's purchases. `purchases` newest first; null without purchases or known amounts.
 */
export function priceAt(purchases: Purchase[], unit: string, date: string): number | null {
  const before = purchases.filter((p) => p.date <= date);
  if (before.length) return exactPerUnit(averaged(before, date), unit);
  const first = purchases.at(-1);
  return first ? exactPerUnit(purchases.filter((p) => p.date === first.date), unit) : null;
}

/** Cents for an amount (g/ml) at a price per 100 g/ml. */
export const costOf = (per100: number, amount: number) => (per100 * amount) / 100;

/**
 * Price per 100 g of a recipe from its ingredients: the priced ones over the whole weight
 * (cooked weight, else the sum of the ingredients). Ingredients without a price – salt, spices –
 * count as nothing; null when none has a price.
 */
export function recipePricePer100(ingredients: { per100: number | null; amount: number }[], cookedWeight: number | null): number | null {
  const priced = ingredients.filter((i) => i.per100 !== null);
  if (!priced.length) return null;
  const weight = cookedWeight ?? ingredients.reduce((a, i) => a + i.amount, 0);
  if (weight <= 0) return null;
  return (priced.reduce((a, i) => a + costOf(i.per100!, i.amount), 0) / weight) * 100;
}

/** Cost of entries; null when none has a price. */
export function sumCosts(entries: { cost: number | null; energyKcal: number | null }[]): CostDto | null {
  const priced = entries.filter((e) => e.cost !== null);
  if (!priced.length) return null;
  const kcal = (xs: typeof entries) => xs.reduce((a, e) => a + (e.energyKcal ?? 0), 0);
  const total = kcal(entries);
  return {
    cents: Math.round(priced.reduce((a, e) => a + e.cost!, 0)),
    coverage: round2(total > 0 ? kcal(priced) / total : priced.length / entries.length),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Costs of a period: total and average over the days with a cost, coverage weighted by kcal. */
export interface PeriodCostDto {
  cents: number;
  /** Days with a cost. */
  days: number;
  /** Cents per day with a cost. */
  average: number;
  coverage: number;
}

export function periodCost(days: { cost: CostDto | null; energyKcal: number }[]): PeriodCostDto | null {
  const withCost = days.filter((d) => d.cost);
  if (!withCost.length) return null;
  const cents = withCost.reduce((a, d) => a + d.cost!.cents, 0);
  const kcal = withCost.reduce((a, d) => a + d.energyKcal, 0);
  return {
    cents,
    days: withCost.length,
    average: Math.round(cents / withCost.length),
    coverage: round2(
      kcal > 0
        ? withCost.reduce((a, d) => a + d.cost!.coverage * d.energyKcal, 0) / kcal
        : withCost.reduce((a, d) => a + d.cost!.coverage, 0) / withCost.length,
    ),
  };
}

/** Cost of a recipe as shown on its page. */
export interface RecipeCostDto {
  /** All ingredients with a price, in cents. */
  total: number;
  perServing: number;
  per100: number;
  /** Ingredients (food ids) without a price, counted as nothing. */
  unpriced: string[];
}
