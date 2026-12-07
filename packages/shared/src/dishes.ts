import { z } from "zod";
import {
  dateSchema,
  ENTRY_KINDS,
  FOOD_UNITS,
  MEALS,
  NUTRIENT_KEYS,
  nutrientsSchema,
  scaleNutrients,
  type EntryKind,
  type FoodDto,
  type FoodUnit,
  type Nutrients,
} from "./nutrition.ts";

/**
 * A dish is a saved set of diary entries (e.g. a döner from an AI estimate, or yoghurt with
 * fruit). Logging it adds the parts again as single entries, scaled by a factor.
 */
export const DISH_FACTOR_MAX = 10;

/** Price paid for a dish in cents (factor 1); null = none. */
const dishPriceSchema = z.number().int().min(0).max(1_000_000).nullable();

/** Saves diary entries of the user as a dish. */
export const createDishSchema = z.object({
  name: z.string().trim().min(1).max(100),
  entryIds: z.array(z.string().min(1)).min(1).max(100),
});
export type CreateDishInput = z.input<typeof createDishSchema>;

export const renameDishSchema = z.object({ name: z.string().trim().min(1).max(100) });
export type RenameDishInput = z.input<typeof renameDishSchema>;

/** Copies a dish (also one of another account) as a new own dish with this name. */
export const copyDishSchema = renameDishSchema;
export type CopyDishInput = RenameDishInput;

/** A part as edited in the dish editor; totals are for `amount`. */
export const dishItemSchema = z.object({
  kind: z.enum(ENTRY_KINDS),
  foodId: z.string().min(1).nullable(),
  name: z.string().trim().min(1).max(200),
  brand: z.string().max(200).nullable(),
  amount: z.number().positive().max(10000),
  unit: z.enum(FOOD_UNITS),
  servingLabel: z.string().max(60).nullable(),
  servingCount: z.number().positive().max(100).nullable(),
  nutrients: nutrientsSchema.extend({ energyKcal: z.number().finite().min(0).max(10000) }),
});

/** Replaces name and parts of a dish (the editor saves everything at once). */
export const updateDishSchema = z.object({
  name: z.string().trim().min(1).max(100),
  price: dishPriceSchema.default(null),
  items: z.array(dishItemSchema).min(1).max(100),
});
export type UpdateDishInput = z.input<typeof updateDishSchema>;

/** Logs a dish into a day and meal; `factor` scales all parts (0.5 = half, 2 = double). */
export const logDishSchema = z.object({
  date: dateSchema,
  meal: z.enum(MEALS),
  factor: z.number().positive().max(DISH_FACTOR_MAX).default(1),
});
export type LogDishInput = z.input<typeof logDishSchema>;

export const dishQuerySchema = z.object({ q: z.string().trim().max(100).default("") });

export interface DishItemDto {
  kind: EntryKind;
  foodId: string | null;
  name: string;
  brand: string | null;
  amount: number;
  unit: FoodUnit;
  servingLabel: string | null;
  servingCount: number | null;
  nutrients: Nutrients;
}

export interface DishDto {
  id: string;
  name: string;
  items: DishItemDto[];
  /** Sum of the parts for factor 1. */
  totals: Nutrients;
  /** Price paid in cents for factor 1 (e.g. a döner bought); null = none. */
  price: number | null;
  createdAt: string;
  /** Created by the current user (only then it can be changed or deleted). */
  mine: boolean;
  /** Who created a dish of another account (dishes are shared with everyone); null for own ones. */
  ownerName: string | null;
}

/** A meal's list for display: single entries and dish groups, in the order of their first entry. */
export type MealRow<E> = { kind: "entry"; entry: E } | { kind: "group"; id: string; name: string; entries: E[] };

export function groupEntries<E extends { groupId: string | null; groupName: string | null }>(entries: E[]): MealRow<E>[] {
  const rows: MealRow<E>[] = [];
  const groups = new Map<string, { kind: "group"; id: string; name: string; entries: E[] }>();
  for (const entry of entries) {
    if (!entry.groupId) {
      rows.push({ kind: "entry", entry });
      continue;
    }
    let group = groups.get(entry.groupId);
    if (!group) {
      group = { kind: "group", id: entry.groupId, name: entry.groupName ?? "", entries: [] };
      groups.set(entry.groupId, group);
      rows.push(group);
    }
    group.entries.push(entry);
  }
  return rows;
}

const round = (n: Nutrients): Nutrients =>
  Object.fromEntries(
    NUTRIENT_KEYS.map((k) => [k, n[k] === null ? null : Number(n[k]!.toFixed(k === "energyKcal" ? 0 : 2))]),
  ) as Nutrients;

/**
 * The value a part is sized by in the editor: amount in g/ml for a food, kcal for quick entries
 * and estimates (which have no real amount).
 */
export function dishItemSize(item: DishItemDto): number {
  return item.kind === "food" ? item.amount : (item.nutrients.energyKcal ?? 0);
}

/** Resizes a part to a new amount (food) or kcal (others); all values scale with it. */
export function resizeDishItem(item: DishItemDto, size: number): DishItemDto {
  const old = dishItemSize(item);
  if (old <= 0) return { ...item, nutrients: { ...item.nutrients, energyKcal: item.kind === "food" ? item.nutrients.energyKcal : size } };
  const f = size / old;
  return {
    ...item,
    amount: item.kind === "food" ? size : item.amount,
    servingCount: item.servingCount === null ? null : Number((item.servingCount * f).toFixed(2)),
    nutrients: round(scaleNutrients(item.nutrients, f * 100)),
  };
}

/** A new part from a food (amount in its unit; default the first serving or 100). */
export function dishItemFromFood(food: FoodDto, amount = food.servings[0]?.amount ?? 100): DishItemDto {
  return {
    kind: "food",
    foodId: food.id,
    name: food.name,
    brand: food.brand,
    amount,
    unit: food.unit,
    servingLabel: null,
    servingCount: null,
    nutrients: round(scaleNutrients(food.nutrients, amount)),
  };
}

/** A new part without food: name and kcal only. */
export function quickDishItem(name: string, kcal: number): DishItemDto {
  const nutrients = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as Nutrients;
  return { kind: "quick", foodId: null, name, brand: null, amount: 1, unit: "g", servingLabel: null, servingCount: null, nutrients: { ...nutrients, energyKcal: kcal } };
}

/**
 * Spreads a price (cents) over the parts of a dish by their kcal – evenly when none has kcal – so
 * the meal's cost and the share of kcal with a price stay right. Parts get 0.1 cents; the last one
 * takes the rest, so the parts add up to the price.
 */
export function spreadPrice(price: number, kcal: (number | null)[]): number[] {
  if (!kcal.length) return [];
  const weights = kcal.map((k) => Math.max(0, k ?? 0));
  const total = weights.reduce((a, b) => a + b, 0);
  const shares = total > 0 ? weights.map((w) => w / total) : weights.map(() => 1 / weights.length);
  const parts = shares.map((s) => Math.round(price * s * 10) / 10);
  const rest = parts.slice(0, -1).reduce((a, b) => a + b, 0);
  parts[parts.length - 1] = Math.round((price - rest) * 10) / 10;
  return parts;
}
