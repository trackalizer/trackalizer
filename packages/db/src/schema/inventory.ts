import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { budgetAsset, budgetBooking, budgetCategory } from "./budget.ts";
import { receipt } from "./receipts.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** A thing the user owns (robot mower, TV, drill): purchase, warranty, where it is. */
export const inventoryItem = sqliteTable(
  "inventory_item",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    category: text().notNull().default(""),
    manufacturer: text().notNull().default(""),
    model: text().notNull().default(""),
    serialNumber: text().notNull().default(""),
    location: text().notNull().default(""),
    purchaseDate: text(),
    /** Cents. */
    price: integer(),
    shop: text().notNull().default(""),
    /** Legal warranty ("Gewährleistung") in months from the purchase date; null = none. */
    legalWarrantyMonths: integer().default(24),
    /** Manufacturer's guarantee ("Garantie") until this day. */
    guaranteeUntil: text(),
    /** "in_use" | "defective" | "sold" | "disposed" */
    status: text().notNull().default("in_use"),
    statusDate: text(),
    notes: text().notNull().default(""),
    /** No invoice wanted (returns go through the shop's account …): not shown as missing. */
    noInvoiceNeeded: integer({ mode: "boolean" }).notNull().default(false),
    /** No bank booking to link (paid cash, a gift …): not shown as missing. */
    noBookingNeeded: integer({ mode: "boolean" }).notNull().default(false),
    receiptId: text().references((): AnySQLiteColumn => receipt.id, { onDelete: "set null" }),
    bookingId: text().references((): AnySQLiteColumn => budgetBooking.id, { onDelete: "set null" }),
    /** Counted in the net worth through this asset. */
    assetId: text().references((): AnySQLiteColumn => budgetAsset.id, { onDelete: "set null" }),
    /** Budget category a linked bank booking takes (unless categorised by hand). */
    budgetCategoryId: text().references((): AnySQLiteColumn => budgetCategory.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("inventory_item_user_idx").on(t.userId)],
);

/** A Paperless-ngx document of an item (invoice, warranty card, manual). */
export const inventoryDocument = sqliteTable(
  "inventory_document",
  {
    id: id(),
    itemId: text()
      .notNull()
      .references(() => inventoryItem.id, { onDelete: "cascade" }),
    paperlessId: integer().notNull(),
    /** "invoice" | "warranty" | "manual" | "other" */
    role: text().notNull().default("invoice"),
    /** The document's title when it was linked. */
    title: text().notNull().default(""),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("inventory_document_item_doc_idx").on(t.itemId, t.paperlessId)],
);

/**
 * Maintenance of an item: due by date, repeating every n months (a done one is followed by the
 * next). A row done without a due date is a plain history entry (repair). Done rows with their
 * cost are the item's history.
 */
export const inventoryTask = sqliteTable(
  "inventory_task",
  {
    id: id(),
    itemId: text()
      .notNull()
      .references(() => inventoryItem.id, { onDelete: "cascade" }),
    title: text().notNull(),
    dueDate: text(),
    intervalMonths: integer(),
    doneAt: text(),
    /** Cents. */
    cost: integer(),
    note: text().notNull().default(""),
    createdAt: timestamp(),
  },
  (t) => [index("inventory_task_item_idx").on(t.itemId)],
);
