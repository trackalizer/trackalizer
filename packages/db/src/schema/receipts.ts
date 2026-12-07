import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { budgetBooking, budgetCategory } from "./budget.ts";
import { ledger, ledgerEntry } from "./ledger.ts";
import { food } from "./nutrition.ts";
import { shop, shoppingItem } from "./shopping.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** Something bought that is not food (washing-up liquid, toilet paper): one concrete article. */
export const product = sqliteTable(
  "product",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    brand: text(),
    /** "g", "ml" or "pcs" – the unit of the package and of the price. */
    unit: text().notNull().default("pcs"),
    packageAmount: real(),
    /** Budget category of its receipt lines when a receipt splits its bank booking (null = "other shopping"). */
    budgetCategoryId: text().references(() => budgetCategory.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("product_user_idx").on(t.userId)],
);

/** A scanned receipt; open until every line is assigned and it is marked done. */
export const receipt = sqliteTable(
  "receipt",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Shop name as read from the receipt. */
    shopName: text().notNull().default(""),
    shopId: text().references(() => shop.id, { onDelete: "set null" }),
    /** "YYYY-MM-DD", "HH:MM" or null. */
    date: text().notNull(),
    time: text(),
    /** Total in cents as printed. */
    total: integer().notNull(),
    doneAt: integer({ mode: "timestamp_ms" }),
    /** The bank booking that paid it (card payment); several receipts may share one. */
    bookingId: text().references(() => budgetBooking.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("receipt_user_idx").on(t.userId, t.date), index("receipt_booking_idx").on(t.bookingId)],
);

/** One line of a receipt; prices in cents. */
export const receiptLine = sqliteTable(
  "receipt_line",
  {
    id: id(),
    receiptId: text()
      .notNull()
      .references(() => receipt.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    /** As printed ("JA! H-MILCH 3,5%"). */
    text: text().notNull(),
    /** Readable name, the search term for assigning ("H-Milch 3,5 %"). */
    name: text().notNull().default(""),
    /** Packs, or kg when `weighed`. */
    quantity: real().notNull().default(1),
    weighed: integer({ mode: "boolean" }).notNull().default(false),
    /** After discounts, without deposit; negative for returns and coupons. */
    price: integer().notNull(),
    deposit: integer().notNull().default(0),
    /** "open" | "food" | "product" | "ignored" */
    state: text().notNull().default("open"),
    foodId: text().references(() => food.id, { onDelete: "set null" }),
    productId: text().references(() => product.id, { onDelete: "set null" }),
    /** Bought for this person (one of the owner's ledgers). */
    ledgerId: text().references(() => ledger.id, { onDelete: "set null" }),
    shoppingItemId: text().references(() => shoppingItem.id, { onDelete: "set null" }),
    /** The purchase booked for the person when the receipt was done. */
    ledgerEntryId: text().references(() => ledgerEntry.id, { onDelete: "set null" }),
  },
  (t) => [
    index("receipt_line_receipt_idx").on(t.receiptId, t.position),
    index("receipt_line_food_idx").on(t.foodId),
    index("receipt_line_product_idx").on(t.productId),
  ],
);

/**
 * A price entered by hand for a food or product (bought without a receipt, or long ago): counts
 * like a purchase from a receipt. Either `packs` or `amount` (g/ml/pieces) is set.
 */
export const manualPrice = sqliteTable(
  "manual_price",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    foodId: text().references(() => food.id, { onDelete: "cascade" }),
    productId: text().references(() => product.id, { onDelete: "cascade" }),
    /** "YYYY-MM-DD" */
    date: text().notNull(),
    /** Cents paid. */
    price: integer().notNull(),
    packs: real(),
    /** In the unit of the food or product. */
    amount: real(),
    /** Where it was bought, free text ("Wochenmarkt"). */
    note: text(),
    createdAt: timestamp(),
  },
  (t) => [index("manual_price_food_idx").on(t.foodId), index("manual_price_product_idx").on(t.productId), index("manual_price_user_idx").on(t.userId)],
);

/** A food or product kept in stock by the user; `quantity` in packs (may go below zero). */
export const stockItem = sqliteTable(
  "stock_item",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    foodId: text().references(() => food.id, { onDelete: "cascade" }),
    productId: text().references(() => product.id, { onDelete: "cascade" }),
    quantity: real().notNull().default(0),
    /** Falling below this many packs puts the item on the shopping list; null = no minimum. */
    minQuantity: real(),
    /** Name on the shopping list ("Milch"); null = the food's or product's name. */
    listName: text(),
    /** Fixed use per day in packs, booked automatically; null = measured from the history. */
    dailyUse: real(),
    /** Last day whose daily use is booked. */
    usedThrough: text(),
    /** Goes on the shopping list this many days before it runs out; null = no reminder. */
    reorderDays: integer(),
    /** Put on the list for the current run-down; cleared once the stock lasts long enough again. */
    reorderListed: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("stock_item_food_idx").on(t.userId, t.foodId), uniqueIndex("stock_item_product_idx").on(t.userId, t.productId)],
);

/** History of a stock item: counts, receipts, packs taken for a person or used up. */
export const stockMove = sqliteTable(
  "stock_move",
  {
    id: id(),
    stockItemId: text()
      .notNull()
      .references(() => stockItem.id, { onDelete: "cascade" }),
    /** "count" | "receipt" | "take" | "use" | "daily" */
    kind: text().notNull(),
    date: text().notNull(),
    /** Change in packs. */
    change: real().notNull(),
    receiptId: text().references(() => receipt.id, { onDelete: "set null" }),
    ledgerEntryId: text().references(() => ledgerEntry.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("stock_move_item_idx").on(t.stockItemId, t.date)],
);
