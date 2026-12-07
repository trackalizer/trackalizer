import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** An address book entry; phones, emails, addresses and further dates as JSON lists. */
export const contact = sqliteTable(
  "contact",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    firstName: text().notNull().default(""),
    lastName: text().notNull().default(""),
    nickname: text().notNull().default(""),
    company: text().notNull().default(""),
    phones: text({ mode: "json" }).$type<{ label: string; value: string }[]>().notNull().default([]),
    emails: text({ mode: "json" }).$type<{ label: string; value: string }[]>().notNull().default([]),
    addresses: text({ mode: "json" })
      .$type<{ label: string; street: string; postalCode: string; city: string; country: string }[]>()
      .notNull()
      .default([]),
    /** "YYYY-MM-DD" or "--MM-DD" (year unknown). */
    birthday: text(),
    dates: text({ mode: "json" }).$type<{ label: string; date: string }[]>().notNull().default([]),
    notes: text().notNull().default(""),
    favorite: integer({ mode: "boolean" }).notNull().default(false),
    /** Group names ("Familie", "Arbeit" …), free text; a contact can be in several. */
    groups: text({ mode: "json" }).$type<string[]>().notNull().default([]),
    createdAt: timestamp(),
    updatedAt: timestamp().$onUpdate(() => new Date()),
  },
  (t) => [index("contact_user_idx").on(t.userId)],
);

/**
 * A calendar: "local" (own events), "birthdays" (one per user, generated from the contacts),
 * "subscription" (ICS address, synced) or "waste" (collection dates of a waste provider, synced).
 */
export const calendar = sqliteTable(
  "calendar",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    name: text().notNull(),
    color: text().notNull(),
    /** Key from CALENDAR_ICONS, null = none. */
    icon: text(),
    /** Default reminders, minutes before the start (JSON list). */
    reminders: text({ mode: "json" }).$type<number[]>().notNull().default([]),
    visible: integer({ mode: "boolean" }).notNull().default(true),
    inFeed: integer({ mode: "boolean" }).notNull().default(true),
    /** Zone for synced times and generated dates. */
    timeZone: text().notNull(),
    /** Subscription: ICS address. */
    url: text(),
    /** Waste: provider and address. */
    config: text({ mode: "json" }).$type<Record<string, unknown>>(),
    lastSyncAt: integer({ mode: "timestamp_ms" }),
    syncError: text(),
    createdAt: timestamp(),
  },
  (t) => [index("calendar_user_idx").on(t.userId)],
);

/** An event; local wall-clock times in `timeZone` (see packages/shared/src/calendar.ts). */
export const calendarEvent = sqliteTable(
  "calendar_event",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    calendarId: text()
      .notNull()
      .references(() => calendar.id, { onDelete: "cascade" }),
    /** UID in the synced source (subscriptions, waste); unique per calendar. */
    uid: text(),
    title: text().notNull(),
    location: text().notNull().default(""),
    notes: text().notNull().default(""),
    allDay: integer({ mode: "boolean" }).notNull(),
    /** "YYYY-MM-DD" (all-day) or "YYYY-MM-DDTHH:mm". */
    start: text().notNull(),
    /** Same form; all-day end is inclusive. */
    end: text().notNull(),
    timeZone: text().notNull(),
    recurrence: text({ mode: "json" }).$type<{
      freq: "daily" | "weekly" | "monthly" | "yearly";
      interval: number;
      byDay: ("MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU")[];
      setPos?: number | null;
      until: string | null;
      count: number | null;
    }>(),
    exdates: text({ mode: "json" }).$type<string[]>().notNull().default([]),
    /** null = the calendar's default reminders. */
    reminders: text({ mode: "json" }).$type<number[]>(),
    createdAt: timestamp(),
    updatedAt: timestamp().$onUpdate(() => new Date()),
  },
  (t) => [
    index("calendar_event_user_start_idx").on(t.userId, t.start),
    uniqueIndex("calendar_event_calendar_uid_idx").on(t.calendarId, t.uid),
  ],
);
