import { z } from "zod";
import { aiFileSchema } from "./ai.ts";
import { isValidDay } from "./calendar.ts";
import type { FoodUnit } from "./nutrition.ts";

/**
 * Receipts: scanned by the AI, then worked through line by line (each line assigned to a food,
 * a product or ignored) and marked done. Prices are integer cents.
 */

export const RECEIPT_LINE_STATES = ["open", "food", "product", "ignored"] as const;
export type ReceiptLineState = (typeof RECEIPT_LINE_STATES)[number];

/** Unit of a product's package and price; foods use g or ml. */
export const PRODUCT_UNITS = ["pcs", "g", "ml"] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

/** Purchases older than this many days no longer count for the average price. */
export const PRICE_AVERAGE_DAYS = 90;

const day = z.string().refine(isValidDay, { message: "invalid_date" });
const cents = z.number().int().min(-10_000_000).max(10_000_000);
const packageAmount = z.number().positive().max(1_000_000).nullable();

export const receiptScanSchema = z.object({
  file: aiFileSchema,
  lang: z.enum(["de", "en"]).default("de"),
  /** The client's day, used when the receipt shows no date. */
  today: day,
});
export type ReceiptScanInput = z.input<typeof receiptScanSchema>;

export const receiptUpdateSchema = z.object({
  shopName: z.string().trim().max(100),
  shopId: z.string().min(1).nullable(),
  date: day,
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  total: cents,
});
export type ReceiptUpdateInput = z.input<typeof receiptUpdateSchema>;

/** A line as edited; the assignment is checked by the server (food visible, product and ledger own). */
export const receiptLineInputSchema = z
  .object({
    text: z.string().trim().min(1).max(200),
    name: z.string().trim().max(200).default(""),
    quantity: z.number().positive().max(10_000).default(1),
    weighed: z.boolean().default(false),
    price: cents,
    deposit: cents.default(0),
    state: z.enum(RECEIPT_LINE_STATES).default("open"),
    foodId: z.string().min(1).nullable().default(null),
    productId: z.string().min(1).nullable().default(null),
    ledgerId: z.string().min(1).nullable().default(null),
  })
  .refine((l) => (l.state === "food") === !!l.foodId && (l.state === "product") === !!l.productId, { message: "invalid_input" });
export type ReceiptLineInput = z.input<typeof receiptLineInputSchema>;

export const receiptListQuerySchema = z.object({ status: z.enum(["open", "done"]).default("open") });

export const productInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(200).nullable().default(null),
  unit: z.enum(PRODUCT_UNITS).default("pcs"),
  packageAmount: packageAmount.default(null),
  /** Budget category of its receipt lines in a split bank booking; left out = unchanged. */
  budgetCategoryId: z.string().min(1).nullable().optional(),
});
export type ProductInput = z.input<typeof productInputSchema>;

export const foodPackageSchema = z.object({ packageAmount });

export const priceQuerySchema = z.object({
  foodId: z.string().min(1).optional(),
  productId: z.string().min(1).optional(),
  /** The client's day: the 90 days count back from it. */
  today: day.optional(),
});

/** A price entered by hand: for a food or a product, for a number of packs or an amount (g/ml/pieces). */
export const manualPriceInputSchema = z
  .object({
    foodId: z.string().min(1).nullable().default(null),
    productId: z.string().min(1).nullable().default(null),
    date: day,
    price: z.number().int().min(1).max(1_000_000),
    packs: z.number().positive().max(1000).nullable().default(null),
    amount: z.number().positive().max(100_000).nullable().default(null),
    note: z.string().trim().max(60).nullable().default(null),
  })
  .refine((v) => !v.foodId !== !v.productId, { message: "food or product", path: ["foodId"] })
  .refine((v) => (v.packs === null) !== (v.amount === null), { message: "packs or amount", path: ["packs"] });
export type ManualPriceInput = z.input<typeof manualPriceInputSchema>;

export interface ProductDto {
  id: string;
  name: string;
  brand: string | null;
  unit: ProductUnit;
  packageAmount: number | null;
  budgetCategoryId: string | null;
}

export interface ReceiptLineDto {
  id: string;
  text: string;
  name: string;
  quantity: number;
  weighed: boolean;
  price: number;
  deposit: number;
  /** "food"/"product" whose food or product was deleted count as "open". */
  state: ReceiptLineState;
  foodId: string | null;
  productId: string | null;
  /** What the line is assigned to, for display. */
  target: { name: string; brand: string | null; unit: FoodUnit | ProductUnit; packageAmount: number | null } | null;
  ledgerId: string | null;
  ledgerName: string | null;
  /** Matched shopping item (bought for the person). */
  shoppingItemId: string | null;
  /**
   * Other foods or products this printed text was assigned to before at the shop (one article
   * number for several flavours), most often used first; empty once the receipt is done.
   */
  suggestions: ReceiptSuggestionDto[];
}

export interface ReceiptSuggestionDto {
  state: "food" | "product";
  id: string;
  name: string;
  brand: string | null;
  unit: FoodUnit | ProductUnit;
  packageAmount: number | null;
}

export interface ReceiptSummaryDto {
  id: string;
  shopName: string;
  shopId: string | null;
  date: string;
  time: string | null;
  total: number;
  lines: number;
  openLines: number;
  done: boolean;
  /** The bank booking that paid it. */
  booking: ReceiptBookingDto | null;
}

export interface ReceiptBookingDto {
  id: string;
  accountId: string;
  accountName: string;
  date: string;
  amount: number;
  counterparty: string;
}

export interface ReceiptDto extends Omit<ReceiptSummaryDto, "lines" | "openLines"> {
  lines: ReceiptLineDto[];
}

/** Bookings made when a receipt was marked done. */
export interface ReceiptDoneDto {
  bookings: { ledgerId: string; ledgerName: string; amount: number; entryId: string }[];
}

/** Average price of a food or product (see `priceStats`). */
export interface PriceStatsDto {
  /** Cents per 100 g/ml, or per piece; null without known amounts. */
  perUnit: number | null;
  /** Cents per pack; null when all purchases were weighed. */
  perPack: number | null;
  /** Purchases the average is built from (the last 90 days, else the last one). */
  count: number;
  lastDate: string;
  lastShop: string;
}

export interface PriceItemDto {
  kind: "food" | "product";
  id: string;
  name: string;
  brand: string | null;
  unit: FoodUnit | ProductUnit;
  packageAmount: number | null;
  stats: PriceStatsDto;
}

export interface PurchaseDto {
  /** The receipt it was bought with; null for a price entered by hand. */
  receiptId: string | null;
  /** Set for a price entered by hand (then `shopName` is its note, `text` empty). */
  manualId: string | null;
  date: string;
  shopName: string;
  text: string;
  quantity: number;
  weighed: boolean;
  price: number;
  /** Bought amount in g/ml/pieces, null when the package is unknown. */
  amount: number | null;
}

export interface PriceHistoryDto extends PriceItemDto {
  /** Newest first. */
  purchases: PurchaseDto[];
}

/** Key to recognise a printed text again (case and spacing ignored). */
export const receiptTextKey = (text: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/** Key of a shop for remembered assignments: the shop, else the name read from the receipt. */
export const receiptShopKey = (shopId: string | null, shopName: string) => shopId ?? `name:${receiptTextKey(shopName)}`;

/**
 * Bought amount of a line in the unit of what it is assigned to: kg × 1000 for weighed lines
 * (g, or ml for liquids sold by weight – close enough), else packs × package; null when unknown.
 */
export function boughtAmount(line: { quantity: number; weighed: boolean }, target: { unit: string; packageAmount: number | null }): number | null {
  if (line.weighed) return target.unit === "pcs" ? null : line.quantity * 1000;
  return target.packageAmount ? line.quantity * target.packageAmount : null;
}

/** Per 100 g/ml, or per piece. */
export const priceBase = (unit: string) => (unit === "pcs" ? 1 : 100);

/**
 * Average price over the purchases of the last `days` days before `today` (total price / total
 * amount), else of the last purchase. `purchases` newest first; null when there are none.
 */
export function priceStats(
  purchases: { date: string; shopName: string; price: number; quantity: number; weighed: boolean; amount: number | null }[],
  unit: string,
  today: string,
  days = PRICE_AVERAGE_DAYS,
): PriceStatsDto | null {
  const last = purchases[0];
  if (!last) return null;
  const used = averaged(purchases, today, days);
  const packs = used.filter((p) => !p.weighed && p.quantity > 0);
  const sum = (xs: typeof used, f: (p: (typeof used)[number]) => number) => xs.reduce((a, p) => a + f(p), 0);
  const perUnit = exactPerUnit(used, unit);
  return {
    perUnit: perUnit === null ? null : Math.round(perUnit),
    perPack: packs.length ? Math.round(sum(packs, (p) => p.price) / sum(packs, (p) => p.quantity)) : null,
    count: used.length,
    lastDate: last.date,
    lastShop: last.shopName,
  };
}

/** The purchases an average is built from: the last `days` days, else the last one (newest first). */
export function averaged<T extends { date: string }>(purchases: T[], today: string, days = PRICE_AVERAGE_DAYS): T[] {
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - days);
  const since = from.toISOString().slice(0, 10);
  const recent = purchases.filter((p) => p.date >= since);
  return recent.length ? recent : purchases.slice(0, 1);
}

/** Unrounded cents per 100 g/ml (per piece) of purchases with a known amount; null without. */
export function exactPerUnit(purchases: { price: number; amount: number | null }[], unit: string): number | null {
  const withAmount = purchases.filter((p) => p.amount && p.amount > 0);
  if (!withAmount.length) return null;
  const price = withAmount.reduce((a, p) => a + p.price, 0);
  return (price / withAmount.reduce((a, p) => a + p.amount!, 0)) * priceBase(unit);
}

/** Sum of a receipt's lines (price + deposit), to compare with the printed total. */
export const receiptLinesTotal = (lines: { price: number; deposit: number }[]) => lines.reduce((a, l) => a + l.price + l.deposit, 0);
