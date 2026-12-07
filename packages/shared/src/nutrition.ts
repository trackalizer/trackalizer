import type { CostDto } from "./costs.ts";
import { z } from "zod";
import type { TargetsDto, WeekStatusDto } from "./goals.ts";

/**
 * Nutrients tracked per food, as on the German/EU nutrition label. Foods store them per 100 g
 * (or 100 ml), diary entries store the totals for the eaten amount.
 */
export const NUTRIENTS = [
  { key: "energyKcal", unit: "kcal", precision: 0 },
  { key: "fat", unit: "g", precision: 1 },
  { key: "saturatedFat", unit: "g", precision: 1 },
  { key: "carbs", unit: "g", precision: 1 },
  { key: "sugar", unit: "g", precision: 1 },
  { key: "fiber", unit: "g", precision: 1 },
  { key: "protein", unit: "g", precision: 1 },
  { key: "salt", unit: "g", precision: 2 },
] as const;

export type NutrientKey = (typeof NUTRIENTS)[number]["key"];

export const NUTRIENT_KEYS = NUTRIENTS.map((n) => n.key) as [NutrientKey, ...NutrientKey[]];

/** Nutrient values; `null` means unknown (not the same as 0). */
export type Nutrients = Record<NutrientKey, number | null>;

export const MEALS = ["breakfast", "lunch", "dinner", "snacks", "drinks"] as const;
export type Meal = (typeof MEALS)[number];

export const FOOD_UNITS = ["g", "ml"] as const;
export type FoodUnit = (typeof FOOD_UNITS)[number];

/** "off" = cached from Open Food Facts, "own" = created by the user, "recipe" = computed from ingredients. */
export type FoodSource = "off" | "own" | "recipe";

/** Scales nutrients given per 100 g/ml to `amount` g/ml. Unknown values stay unknown. */
export function scaleNutrients(per100: Nutrients, amount: number): Nutrients {
  const out = {} as Nutrients;
  for (const key of NUTRIENT_KEYS) {
    const v = per100[key];
    out[key] = v === null ? null : (v * amount) / 100;
  }
  return out;
}

/** Sums nutrients; a sum is unknown only if every part is unknown. Nothing sums up to 0. */
export function sumNutrients(items: Nutrients[]): Nutrients {
  const out = {} as Nutrients;
  for (const key of NUTRIENT_KEYS) {
    const known = items.map((i) => i[key]).filter((v): v is number => v !== null);
    out[key] = known.length || !items.length ? known.reduce((a, b) => a + b, 0) : null;
  }
  return out;
}

/** Calendar day in the user's time zone, "YYYY-MM-DD". */
export const dateSchema = z.iso.date();

const nutrientValue = z.number().finite().min(0).max(10000).nullable();

export const nutrientsSchema = z.object(
  Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, nutrientValue])) as Record<NutrientKey, typeof nutrientValue>,
);

export const servingSchema = z.object({
  /** e.g. "1 Scheibe"; null for an unnamed portion from Open Food Facts. */
  label: z.string().trim().min(1).max(60).nullable(),
  /** Amount of one serving in the food's unit. */
  amount: z.number().positive().max(10000),
});

export type Serving = z.infer<typeof servingSchema>;

/**
 * What an amount can be given in besides g/ml: the food's servings, then its package (a bread
 * roll of 80 g, a can of 500 ml) unless a serving already has that size.
 */
export function servingChoices(food: { servings: Serving[]; packageAmount: number | null }, packLabel: string): Serving[] {
  const pack = food.packageAmount;
  if (!pack || pack <= 0 || food.servings.some((s) => Math.abs(s.amount - pack) < 0.01)) return food.servings;
  return [...food.servings, { label: packLabel, amount: pack }];
}

export const createFoodSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(200).nullable().default(null),
  barcode: z
    .string()
    .regex(/^\d{8,14}$/, "invalid_barcode")
    .nullable()
    .default(null),
  unit: z.enum(FOOD_UNITS).default("g"),
  /** Per 100 g or 100 ml; energy is required, the rest may be unknown. */
  nutrients: nutrientsSchema.extend({ energyKcal: z.number().finite().min(0).max(1000) }),
  servings: z.array(servingSchema).max(10).default([]),
  /** Size of one package as bought, in `unit`; undefined keeps the stored one. */
  packageAmount: z.number().positive().max(1_000_000).nullable().optional(),
});

export type CreateFoodInput = z.input<typeof createFoodSchema>;

/** Lists shown without a search term. */
export const FOOD_LISTS = ["recent", "favorites", "own", "recipes"] as const;
export type FoodList = (typeof FOOD_LISTS)[number];

export const searchFoodsQuerySchema = z.object({
  /** Empty: the list given by `list` (default: foods recently used in the diary). */
  q: z.string().trim().max(100).default(""),
  list: z.enum(FOOD_LISTS).default("recent"),
  /** UI language, used to pick the product name from Open Food Facts. */
  lang: z.enum(["de", "en"]).default("de"),
});

export const createEntrySchema = z.object({
  date: dateSchema,
  meal: z.enum(MEALS),
  foodId: z.string().min(1),
  /** Eaten amount in the food's unit (g or ml). */
  amount: z.number().positive().max(10000),
  /** Set when the amount was entered as servings, for display ("2 × 1 Scheibe"). */
  servingLabel: z.string().max(60).nullable().default(null),
  servingCount: z.number().positive().max(100).nullable().default(null),
});

export type CreateEntryInput = z.input<typeof createEntrySchema>;

export const ENTRY_KINDS = ["food", "quick", "estimate"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** Energy is required; for a quick entry the other values may stay unknown. */
const entryNutrientsSchema = nutrientsSchema.extend({ energyKcal: z.number().finite().min(0).max(10000) });

/** Entry without food: name and nutrients directly (also AI estimates after review). */
export const quickEntrySchema = z.object({
  date: dateSchema,
  meal: z.enum(MEALS),
  name: z.string().trim().min(1).max(200),
  nutrients: entryNutrientsSchema,
  kind: z.enum(["quick", "estimate"]).default("quick"),
});

export type QuickEntryInput = z.input<typeof quickEntrySchema>;

export const updateEntrySchema = z
  .object({
    meal: z.enum(MEALS),
    amount: z.number().positive().max(10000),
    servingLabel: z.string().max(60).nullable(),
    servingCount: z.number().positive().max(100).nullable(),
    /** Only for quick entries and estimates. */
    name: z.string().trim().min(1).max(200),
    nutrients: entryNutrientsSchema,
  })
  .partial();

/** Copies entries (e.g. yesterday's breakfast) to a day and meal. */
export const copyEntriesSchema = z.object({
  entryIds: z.array(z.string().min(1)).min(1).max(100),
  date: dateSchema,
  meal: z.enum(MEALS),
});

export type CopyEntriesInput = z.infer<typeof copyEntriesSchema>;

export type UpdateEntryInput = z.infer<typeof updateEntrySchema>;

export const diaryQuerySchema = z.object({
  date: dateSchema,
  /** The client's current day: decides whether measured activity of the day itself counts. */
  today: dateSchema.optional(),
});

export interface FoodDto {
  id: string;
  source: FoodSource;
  name: string;
  brand: string | null;
  barcode: string | null;
  unit: FoodUnit;
  /** Per 100 g or 100 ml. */
  nutrients: Nutrients;
  servings: Serving[];
  /** Size of one package as bought, in `unit` (receipts); null = unknown. */
  packageAmount: number | null;
  /** Marked as favourite by the current user. */
  favorite: boolean;
  /** Created by the current user (only then it can be edited or deleted). */
  mine: boolean;
  /** Who created an own food of another account (shared with everyone); null otherwise. */
  ownerName: string | null;
}

export interface DiaryEntryDto {
  id: string;
  date: string;
  meal: Meal;
  kind: EntryKind;
  foodId: string | null;
  /** Name and brand at the time of entry; the food may change or disappear later. */
  name: string;
  brand: string | null;
  amount: number;
  unit: FoodUnit;
  servingLabel: string | null;
  servingCount: number | null;
  /** Set when the entry belongs to a logged dish: entries of one group are shown together. */
  groupId: string | null;
  groupName: string | null;
  /** Totals for this entry. */
  nutrients: Nutrients;
  /** Cents, from the prices of the user's receipts; null without a price (and for quick entries). */
  cost: number | null;
}

export interface DiaryDayDto {
  date: string;
  entries: DiaryEntryDto[];
  totals: Nutrients;
  /** Cost of the entries with a price; null when none has one. */
  cost: CostDto | null;
  /** Daily targets valid for this day, or why there are none. */
  targets: TargetsDto;
  /** The day's week against its target (null when a day of the week has no targets). */
  week?: WeekStatusDto | null;
}
