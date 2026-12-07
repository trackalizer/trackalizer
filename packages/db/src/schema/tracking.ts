import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/**
 * A place data comes from: manual entry, a connector (Polar, Health Connect, FinTS …)
 * or a file import. Connector credentials will live in `config` (encrypted) later.
 */
export const dataSource = sqliteTable(
  "data_source",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Connector type, e.g. "manual", "polar", "health_connect", "csv_import". */
    connector: text().notNull(),
    name: text().notNull(),
    config: text({ mode: "json" }).$type<Record<string, unknown>>(),
    enabled: integer({ mode: "boolean" }).notNull().default(true),
    lastSyncAt: integer({ mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("data_source_user_idx").on(t.userId)],
);

/**
 * Generic time series for numeric measurements (weight, body fat, steps, heart rate …).
 * `metric` refers to a key from the metric catalog in @trackalizer/shared.
 */
export const measurement = sqliteTable(
  "measurement",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    metric: text().notNull(),
    value: real().notNull(),
    unit: text().notNull(),
    measuredAt: integer({ mode: "timestamp_ms" }).notNull(),
    sourceId: text().references(() => dataSource.id, { onDelete: "set null" }),
    /** ID of the record in the external system, used to deduplicate synced data. */
    externalId: text(),
    note: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("measurement_user_metric_time_idx").on(t.userId, t.metric, t.measuredAt),
    uniqueIndex("measurement_source_external_idx").on(t.sourceId, t.externalId),
  ],
);

/** Instance-wide settings as JSON values (backup schedule, generated secrets …). */
export const appSetting = sqliteTable("app_setting", {
  key: text().primaryKey(),
  value: text({ mode: "json" }).notNull(),
  updatedAt: integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`)
    .$onUpdate(() => new Date()),
});

/** A training session from a connector (Polar): one row per exercise, deduplicated by externalId. */
export const exercise = sqliteTable(
  "exercise",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sourceId: text().references(() => dataSource.id, { onDelete: "set null" }),
    externalId: text(),
    startTime: integer({ mode: "timestamp_ms" }).notNull(),
    /** Minutes east of UTC where the session was recorded. */
    utcOffset: integer().notNull().default(0),
    durationSec: integer().notNull(),
    sport: text().notNull(),
    detailedSport: text(),
    kcal: real(),
    heartRateAvg: integer(),
    heartRateMax: integer(),
    /** Meters. */
    distance: real(),
    createdAt: createdAt(),
  },
  (t) => [
    index("exercise_user_time_idx").on(t.userId, t.startTime),
    uniqueIndex("exercise_source_external_idx").on(t.sourceId, t.externalId),
  ],
);
