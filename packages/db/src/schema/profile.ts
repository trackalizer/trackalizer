import { sql } from "drizzle-orm";
import { blob, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";

const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** Personal data for the energy calculation; one row per user. */
export const userProfile = sqliteTable("user_profile", {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** "male" | "female" – only used by the BMR formula. */
  sex: text().notNull(),
  /** "YYYY-MM-DD"; the age is derived for each day. */
  birthDate: text().notNull(),
  heightCm: real().notNull(),
  /** Key from ACTIVITY_LEVELS in @trackalizer/shared. */
  activityLevel: text().notNull(),
  /** Key from BMR_FORMULAS in @trackalizer/shared. */
  bmrFormula: text().notNull().default("mifflin_st_jeor"),
  updatedAt: timestamp().$onUpdate(() => new Date()),
});

/**
 * Profile photo, resized in the browser (small WebP/JPEG). Stored in the database so it is part
 * of every backup; `user.image` points to the API route that serves it.
 */
export const userPhoto = sqliteTable("user_photo", {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  contentType: text().notNull(),
  data: blob({ mode: "buffer" }).notNull(),
  updatedAt: timestamp().$onUpdate(() => new Date()),
});

/** Personal settings as JSON per key (e.g. "ai"); secrets inside are encrypted by the server. */
export const userSetting = sqliteTable(
  "user_setting",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text().notNull(),
    value: text({ mode: "json" }).notNull(),
    updatedAt: timestamp().$onUpdate(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);
