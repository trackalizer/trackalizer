import { z } from "zod";
import { isValidDay } from "./calendar.ts";

/**
 * Shopping list, shared by all accounts of the instance. An item belongs to some shops or, with
 * no shop, to any; filtering by a shop shows its items plus those without a shop.
 */
const shopIds = z
  .array(z.string().min(1))
  .max(20)
  .default([])
  .transform((ids) => [...new Set(ids)]);

export const shoppingItemInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  quantity: z.string().trim().max(50).default(""),
  note: z.string().trim().max(300).default(""),
  shopIds,
  /** Bought for this person: one of the signed-in user's ledgers (open items). */
  ledgerId: z.string().min(1).nullable().default(null),
});
export type ShoppingItemInput = z.input<typeof shoppingItemInputSchema>;

/**
 * Books checked items bought for a person as one purchase on their ledger (in the user's
 * favour); the amount is the part of the receipt for them.
 */
export const shoppingBookSchema = z.object({
  ledgerId: z.string().min(1),
  itemIds: z.array(z.string().min(1)).min(1).max(200),
  /** Cents, positive. */
  amount: z.number().int().min(1).max(100_000_000),
  date: z.string().refine(isValidDay, { message: "invalid_date" }),
  description: z.string().trim().max(300).default(""),
});
export type ShoppingBookInput = z.input<typeof shoppingBookSchema>;

export const shoppingCheckSchema = z.object({ checked: z.boolean() });

export const shopInputSchema = z.object({ name: z.string().trim().min(1).max(50) });
export type ShopInput = z.input<typeof shopInputSchema>;

export const shopOrderSchema = z.array(z.string().min(1)).max(100);

export const shoppingSuggestionQuerySchema = z.object({ q: z.string().max(100).optional() });

export interface ShopDto {
  id: string;
  name: string;
}

export interface ShoppingItemDto {
  id: string;
  name: string;
  quantity: string;
  note: string;
  shopIds: string[];
  /** Name of the account that added it, null when it was the signed-in user or is unknown. */
  addedBy: string | null;
  ledgerId: string | null;
  /** Name of the person it is bought for (shown to every account). */
  ledgerName: string | null;
  /** The ledger is the signed-in user's (only then it can be booked or changed to another). */
  ledgerMine: boolean;
  /** Already booked as a purchase on the ledger. */
  booked: boolean;
  checkedAt: string | null;
  checkedBy: string | null;
  createdAt: string;
}

export interface ShoppingListDto {
  shops: ShopDto[];
  /** Open items first (oldest first), then checked ones (latest first). */
  items: ShoppingItemDto[];
}

/** A previously bought item, offered again. */
export interface ShoppingSuggestionDto {
  id: string;
  name: string;
  quantity: string;
  shopIds: string[];
  /** Bought for this person last time (only the signed-in user's ledgers). */
  ledgerId: string | null;
  count: number;
}

/** Answer of adding an item: `existing` when an open item of that name was already there. */
export interface AddShoppingItemDto {
  item: ShoppingItemDto;
  existing: boolean;
}

/** Checked items disappear from the list after this long. */
export const SHOPPING_CHECKED_KEEP_MS = 24 * 60 * 60 * 1000;

/** Key to compare item names (case and surrounding spaces ignored). */
export const shoppingKey = (name: string) => name.trim().toLocaleLowerCase();

const articleWords = (s: string) =>
  s
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && /\p{L}/u.test(w));

/**
 * Whether a shopping item is the article of a receipt line: a word (4+ letters, so "1kg" does not
 * count) of the item's name appears in the line's texts or one of the line's in the item's name –
 * "Hähnchen-Unterkeulen 1kg" is "Hähnchen-Unterkeulen XXL", "Toastbrot" is "Toast". Only used
 * among the lines and items of one person.
 */
export function sameArticle(itemName: string, lineTexts: (string | null | undefined)[]): boolean {
  const line = lineTexts.filter(Boolean).join(" ");
  const lineLower = line.toLocaleLowerCase();
  const itemLower = itemName.toLocaleLowerCase();
  return articleWords(itemName).some((w) => lineLower.includes(w)) || articleWords(line).some((w) => itemLower.includes(w));
}

/** Whether an item shows when the list is filtered by `shopId` (null = all shops). */
export function inShop(item: Pick<ShoppingItemDto, "shopIds">, shopId: string | null): boolean {
  return !shopId || item.shopIds.length === 0 || item.shopIds.includes(shopId);
}

/** Booking text from the bought items: "Rewe: Milch, Brot". */
export function shoppingBookingText(names: string[], shopName?: string | null, max = 300): string {
  const text = `${shopName ? `${shopName}: ` : ""}${names.join(", ")}`;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
