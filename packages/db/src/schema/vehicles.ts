import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { budgetBooking } from "./budget.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** A vehicle with its logbook mode: "private" (free editing) or "tax" (Finanzamt rules). */
export const vehicle = sqliteTable(
  "vehicle",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    plate: text().notNull().default(""),
    model: text().notNull().default(""),
    /** "petrol" | "diesel" | "electric" | "hybrid" | "lpg" | "cng" */
    fuel: text().notNull().default("petrol"),
    /** "private" | "tax" */
    mode: text().notNull().default("private"),
    /** Tax mode: the day and odometer the logbook starts at. */
    logbookStart: text(),
    logbookStartKm: integer(),
    notes: text().notNull().default(""),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [index("vehicle_user_idx").on(t.userId)],
);

/** An odometer reading on its own (private mode; e.g. read off the dashboard). */
export const vehicleReading = sqliteTable(
  "vehicle_reading",
  {
    id: id(),
    vehicleId: text()
      .notNull()
      .references(() => vehicle.id, { onDelete: "cascade" }),
    date: text().notNull(),
    km: integer().notNull(),
    note: text().notNull().default(""),
    createdAt: timestamp(),
  },
  (t) => [index("vehicle_reading_vehicle_idx").on(t.vehicleId, t.date)],
);

/** A cost: fuel stop or charging (with odometer and quantity), service, insurance … */
export const vehicleCost = sqliteTable(
  "vehicle_cost",
  {
    id: id(),
    vehicleId: text()
      .notNull()
      .references(() => vehicle.id, { onDelete: "cascade" }),
    date: text().notNull(),
    kind: text().notNull(),
    /** Cents. */
    amount: integer().notNull(),
    km: integer(),
    /** Litres or kWh. */
    quantity: real(),
    fullTank: integer({ mode: "boolean" }).notNull().default(true),
    note: text().notNull().default(""),
    /** Fuel stops: the bank booking that paid it (card payment at the station). */
    bookingId: text().references((): AnySQLiteColumn => budgetBooking.id, { onDelete: "set null" }),
    createdAt: timestamp(),
  },
  (t) => [index("vehicle_cost_vehicle_idx").on(t.vehicleId, t.date), index("vehicle_cost_booking_idx").on(t.bookingId)],
);

/**
 * A trip of a tax logbook. Never deleted: changes keep the previous state as a revision with its
 * reason, a wrong entry is cancelled (with a reason) and stays visible.
 */
export const vehicleTrip = sqliteTable(
  "vehicle_trip",
  {
    id: id(),
    vehicleId: text()
      .notNull()
      .references(() => vehicle.id, { onDelete: "cascade" }),
    date: text().notNull(),
    startKm: integer().notNull(),
    endKm: integer().notNull(),
    /** "business" | "commute" | "private" */
    kind: text().notNull(),
    destination: text().notNull().default(""),
    purpose: text().notNull().default(""),
    partner: text().notNull().default(""),
    note: text().notNull().default(""),
    createdAt: timestamp(),
    cancelledAt: integer({ mode: "timestamp_ms" }),
    cancelReason: text(),
  },
  (t) => [index("vehicle_trip_vehicle_idx").on(t.vehicleId, t.startKm)],
);

/** The state of a trip before a change, with the reason given for it. */
export const vehicleTripRevision = sqliteTable(
  "vehicle_trip_revision",
  {
    id: id(),
    tripId: text()
      .notNull()
      .references(() => vehicleTrip.id, { onDelete: "cascade" }),
    changedAt: timestamp(),
    reason: text().notNull(),
    before: text({ mode: "json" })
      .$type<{ date: string; startKm: number; endKm: number; kind: string; destination: string; purpose: string; partner: string; note: string }>()
      .notNull(),
  },
  (t) => [index("vehicle_trip_revision_trip_idx").on(t.tripId)],
);

/**
 * Something due for a vehicle (HU, service, tyres): by date and/or km. Done ones stay as history;
 * a repeating one is followed by the next.
 */
export const vehicleReminder = sqliteTable(
  "vehicle_reminder",
  {
    id: id(),
    vehicleId: text()
      .notNull()
      .references(() => vehicle.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    title: text().notNull(),
    dueDate: text(),
    dueKm: integer(),
    intervalMonths: integer(),
    intervalKm: integer(),
    notes: text().notNull().default(""),
    doneAt: text(),
    doneKm: integer(),
    createdAt: timestamp(),
  },
  (t) => [index("vehicle_reminder_vehicle_idx").on(t.vehicleId)],
);
