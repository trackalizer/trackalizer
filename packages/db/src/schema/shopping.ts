import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { ledger, ledgerEntry } from "./ledger.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

// The shopping list is shared by all accounts of the instance (a household): no owner column
// filters it; `addedBy`/`checkedBy` only say who did what.

/** A shop to filter the list by ("Rewe", "dm", "Baumarkt"). */
export const shop = sqliteTable("shop", {
  id: id(),
  name: text().notNull(),
  position: integer().notNull().default(0),
  createdAt: timestamp(),
});

/** An item on the list; `shopIds` empty = any shop. Checked items stay a while (undo). */
export const shoppingItem = sqliteTable(
  "shopping_item",
  {
    id: id(),
    name: text().notNull(),
    /** Free text: "2", "500 g", "1 Pck". */
    quantity: text().notNull().default(""),
    note: text().notNull().default(""),
    shopIds: text({ mode: "json" }).$type<string[]>().notNull().default([]),
    addedBy: text().references(() => user.id, { onDelete: "set null" }),
    /** Bought for this person (open items, see ledger.ts); the ledger belongs to one account. */
    ledgerId: text().references(() => ledger.id, { onDelete: "set null" }),
    /** Booked as a purchase on that ledger already. */
    ledgerEntryId: text().references(() => ledgerEntry.id, { onDelete: "set null" }),
    checkedAt: integer({ mode: "timestamp_ms" }),
    checkedBy: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("shopping_item_checked_idx").on(t.checkedAt)],
);

/**
 * Items bought before, one row per name (compared ignoring case): the source of suggestions
 * while typing and of "often bought". Updated whenever an item is added.
 */
export const shoppingUsual = sqliteTable(
  "shopping_usual",
  {
    id: id(),
    /** Lower-case name, for matching. */
    key: text().notNull(),
    name: text().notNull(),
    quantity: text().notNull().default(""),
    shopIds: text({ mode: "json" }).$type<string[]>().notNull().default([]),
    ledgerId: text().references(() => ledger.id, { onDelete: "set null" }),
    count: integer().notNull().default(0),
    lastAddedAt: timestamp(),
  },
  (t) => [uniqueIndex("shopping_usual_key_idx").on(t.key)],
);
