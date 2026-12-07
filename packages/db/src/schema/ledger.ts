import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { budgetCategory } from "./budget.ts";
import { contact } from "./calendar.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/**
 * A running account with one person (e.g. a helper). Amounts are cents; the balance is the sum
 * of the entries: positive = the user owes the person, negative = the person owes the user.
 */
export const ledger = sqliteTable(
  "ledger",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    contactId: text().references(() => contact.id, { onDelete: "set null" }),
    currency: text().notNull().default("EUR"),
    notes: text().notNull().default(""),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    /** Budget category of what is bought for the person when a receipt splits its bank booking (null = household help). */
    budgetCategoryId: text().references(() => budgetCategory.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("ledger_user_idx").on(t.userId)],
);

/**
 * A recurring entry (weekly cleaning, monthly laundry fee). Due occurrences up to today are booked
 * as real entries; `bookedThrough` is the last day already looked at, so a deleted booking
 * (cleaning cancelled) does not come back and a changed amount applies from the next one on.
 */
export const ledgerCharge = sqliteTable(
  "ledger_charge",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ledgerId: text()
      .notNull()
      .references(() => ledger.id, { onDelete: "cascade" }),
    /** "charge" (amount > 0) or "payment" (standing order, amount < 0). */
    kind: text().notNull(),
    description: text().notNull(),
    amount: integer().notNull(),
    /** First due day "YYYY-MM-DD". */
    start: text().notNull(),
    recurrence: text({ mode: "json" })
      .$type<{ freq: string; interval: number; byDay: string[]; setPos?: number | null; until: string | null; count: number | null }>()
      .notNull(),
    bookedThrough: text(),
    createdAt: timestamp(),
  },
  (t) => [index("ledger_charge_ledger_idx").on(t.ledgerId)],
);

/** One booking; `amount` signed in cents (see `ledger`). */
export const ledgerEntry = sqliteTable(
  "ledger_entry",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ledgerId: text()
      .notNull()
      .references(() => ledger.id, { onDelete: "cascade" }),
    date: text().notNull(),
    /** "charge", "payment", "purchase" or "other". */
    kind: text().notNull(),
    description: text().notNull().default(""),
    amount: integer().notNull(),
    /** Booked automatically from this recurring entry on `date`. */
    chargeId: text().references(() => ledgerCharge.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [
    index("ledger_entry_ledger_idx").on(t.ledgerId, t.date),
    uniqueIndex("ledger_entry_charge_date_idx").on(t.chargeId, t.date),
  ],
);
