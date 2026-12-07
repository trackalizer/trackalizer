import { z } from "zod";
import { addDays, isValidDay } from "./calendar.ts";
import type { FoodUnit } from "./nutrition.ts";
import { priceBase, type PriceStatsDto, type ProductUnit } from "./receipts.ts";

/** Stock: foods and products kept at home, counted in packs. */

/** `daily`: the fixed daily use, booked automatically (one move per stretch of days). */
export const STOCK_MOVE_KINDS = ["count", "receipt", "take", "use", "daily"] as const;
export type StockMoveKind = (typeof STOCK_MOVE_KINDS)[number];

const day = z.string().refine(isValidDay, { message: "invalid_date" });
const packs = z.number().min(0).max(100_000);

/** Keep a food or product in stock, with the packs there are now (initial count). */
export const stockCreateSchema = z
  .object({
    foodId: z.string().min(1).nullable().default(null),
    productId: z.string().min(1).nullable().default(null),
    quantity: packs.default(0),
    date: day,
  })
  .refine((v) => !!v.foodId !== !!v.productId, { message: "invalid_input" });
export type StockCreateInput = z.input<typeof stockCreateSchema>;

/**
 * Minimum (null = none), the name used on the shopping list (empty = the item's name), the fixed
 * daily use in packs (null = measured from the history) and how many days before the stock runs
 * out it goes on the shopping list (null = no reminder). Left out: unchanged (older apps).
 */
export const stockSettingsSchema = z.object({
  minQuantity: packs.nullable(),
  listName: z.string().trim().max(100).default(""),
  dailyUse: z.number().positive().max(1000).nullable().optional(),
  reorderDays: z.number().int().min(1).max(365).nullable().optional(),
});
export type StockSettingsInput = z.input<typeof stockSettingsSchema>;

/** Counted again: the packs there are now. */
export const stockCountSchema = z.object({ quantity: packs, date: day });
export type StockCountInput = z.input<typeof stockCountSchema>;

/**
 * Packs taken out: for a person (`ledgerId`, booked as a purchase on their ledger at the average
 * price, or at `amount` cents) or used up oneself.
 */
export const stockTakeSchema = z.object({
  count: z.number().positive().max(10_000),
  date: day,
  ledgerId: z.string().min(1).nullable().default(null),
  amount: z.number().int().min(1).max(10_000_000).nullable().default(null),
  /** Booking text (the client words it in the UI language); empty: "2 × H-Milch". */
  description: z.string().trim().max(300).default(""),
});
export type StockTakeInput = z.input<typeof stockTakeSchema>;

export interface StockItemDto {
  id: string;
  kind: "food" | "product";
  targetId: string;
  name: string;
  brand: string | null;
  unit: FoodUnit | ProductUnit;
  packageAmount: number | null;
  quantity: number;
  /** Below this many packs the item goes on the shopping list; null = no minimum. */
  minQuantity: number | null;
  /** Name on the shopping list, null = `name`. */
  listName: string | null;
  /** Average price of one pack in cents, null when unknown. */
  packPrice: number | null;
  /** Fixed daily use in packs, booked automatically every day; null = measured. */
  dailyUse: number | null;
  /** Days before running out at which the item goes on the shopping list; null = no reminder. */
  reorderDays: number | null;
  /** Use per day in packs: the fixed one, else measured from the history; null = not enough data. */
  usePerDay: number | null;
  useSource: "fixed" | "measured" | null;
  /** Whole days the stock lasts at that use (0 = empty), and the day it runs out. */
  daysLeft: number | null;
  runsOut: string | null;
}

/** Whether the stock is below its minimum or due to be reordered. */
export const stockReorderDue = (item: Pick<StockItemDto, "daysLeft" | "reorderDays">) =>
  item.reorderDays !== null && item.daysLeft !== null && item.daysLeft <= item.reorderDays;

/** Whether the stock is below its minimum. */
export const stockLow = (item: Pick<StockItemDto, "quantity" | "minQuantity">) => item.minQuantity !== null && item.quantity < item.minQuantity;

export interface StockMoveDto {
  id: string;
  kind: StockMoveKind;
  date: string;
  change: number;
  receiptId: string | null;
  ledgerEntryId: string | null;
}

export interface StockDetailDto extends StockItemDto {
  /** Newest first. */
  moves: StockMoveDto[];
}

export interface StockTakeDto {
  item: StockItemDto;
  /** Put on the shopping list because the stock fell below its minimum. */
  listed: boolean;
  /** The booking for the person, if any. */
  entryId: string | null;
  amount: number | null;
}

/** Price of one pack: the average per pack, else per unit × package. */
export function packPrice(stats: Pick<PriceStatsDto, "perPack" | "perUnit"> | null, unit: string, packageAmount: number | null): number | null {
  if (!stats) return null;
  if (stats.perPack !== null) return stats.perPack;
  return stats.perUnit !== null && packageAmount ? Math.round((stats.perUnit * packageAmount) / priceBase(unit)) : null;
}

/** Booking text for packs taken for a person: "2 × H-Milch", optionally with a prefix ("Vorrat: …"). */
export const stockTakeText = (count: number, name: string, prefix?: string) =>
  `${prefix ? `${prefix}: ` : ""}${Number(count.toFixed(2))} × ${name}`.slice(0, 300);

/** Days from `from` to `to` (YYYY-MM-DD), negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** History window for the measured use, and the span it needs at least. */
export const USE_WINDOW_DAYS = 90;
export const USE_MIN_DAYS = 14;

export interface StockOutlook {
  usePerDay: number | null;
  useSource: "fixed" | "measured" | null;
  daysLeft: number | null;
  runsOut: string | null;
}

/**
 * How fast the stock goes and how long it lasts. The fixed daily use wins; else the use is
 * measured over the last 90 days: everything that left the stock (taken, used up, daily use, counts
 * that came out lower), divided by the days since the window start or the first move. Additions are
 * left out – a count that came out higher is usually a refill bought without a receipt. It needs 14
 * days.
 */
export function stockOutlook(
  item: { quantity: number; dailyUse: number | null },
  moves: { kind: string; date: string; change: number }[],
  today: string,
): StockOutlook {
  let usePerDay: number | null = null;
  let useSource: StockOutlook["useSource"] = null;
  if (item.dailyUse) {
    usePerDay = item.dailyUse;
    useSource = "fixed";
  } else {
    const past = moves.filter((m) => m.date <= today).sort((a, b) => a.date.localeCompare(b.date));
    const first = past[0];
    if (first) {
      const start = addDays(today, -USE_WINDOW_DAYS);
      const from = first.date > start ? first.date : start;
      const span = daysBetween(from, today);
      const used = -past.reduce((a, m) => (m.date < from || m.change >= 0 ? a : a + m.change), 0);
      if (span >= USE_MIN_DAYS && used > 0) {
        usePerDay = used / span;
        useSource = "measured";
      }
    }
  }
  if (usePerDay === null) return { usePerDay, useSource, daysLeft: null, runsOut: null };
  const daysLeft = item.quantity <= 0 ? 0 : Math.floor(item.quantity / usePerDay + 1e-9);
  return { usePerDay: Number(usePerDay.toFixed(4)), useSource, daysLeft, runsOut: addDays(today, daysLeft) };
}

/**
 * The daily use as entered: per unit of the package when its size is known ("300 g a day" of a
 * 12 kg bag), else in packs. `toPacks` converts back.
 */
export const dailyUseInUnit = (item: Pick<StockItemDto, "packageAmount">, packsPerDay: number) =>
  item.packageAmount ? packsPerDay * item.packageAmount : packsPerDay;
export const dailyUseToPacks = (item: Pick<StockItemDto, "packageAmount">, value: number) => (item.packageAmount ? value / item.packageAmount : value);
