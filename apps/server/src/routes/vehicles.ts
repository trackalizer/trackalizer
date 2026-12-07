import { vehicle, vehicleCost, vehicleReading, vehicleReminder, vehicleTrip, vehicleTripRevision, type Db } from "@trackalizer/db";
import {
  nextReminder,
  tripCancelSchema,
  tripInputSchema,
  tripOverlaps,
  tripUpdateSchema,
  receiptBookingLinkSchema,
  vehicleCostInputSchema,
  vehicleInputSchema,
  vehicleModeSchema,
  vehicleReadingInputSchema,
  vehicleReminderDoneSchema,
  vehicleReminderInputSchema,
  type TripFields,
} from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { isOwnBooking, categoriseByLinks, fuelBookingCandidates, matchBookings } from "../bookingMatch.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { tripFields, vehicleDetail, listVehicles } from "../vehicles.ts";
import { serverToday } from "./goals.ts";

type VehicleRow = typeof vehicle.$inferSelect;
// Helpers take any route's context (the middleware chain refines the type per route)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = Context<any, any, any>;
const dbOf = (c: Ctx) => c.get("db") as Db;
const meOf = (c: Ctx) => (c.get("user") as { id: string }).id;

/** The client's day when it sends one (`?today=`), else the server's. */
const dayOf = (c: Ctx) => {
  const q = c.req.query("today");
  return q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : serverToday();
};

const ownVehicle = (db: Db, userId: string, id: string) => db.select().from(vehicle).where(and(eq(vehicle.id, id), eq(vehicle.userId, userId))).get();

/** The vehicle of the request, or null (404 sent by the caller). */
function vehicleOf(c: Ctx): VehicleRow | null {
  return ownVehicle(dbOf(c), meOf(c), c.req.param("id") as string) ?? null;
}

const detail = (c: Ctx, id: string, status: 200 | 201 = 200) => c.json(vehicleDetail(dbOf(c), meOf(c), id, dayOf(c)), status);
const notFound = (c: Ctx) => c.json({ error: "not_found" }, 404);
const ownCost = (db: Db, v: VehicleRow, id: string) => db.select().from(vehicleCost).where(and(eq(vehicleCost.id, id), eq(vehicleCost.vehicleId, v.id))).get();

/**
 * Checks a trip against the tax logbook: not in the future, not before the logbook starts, no
 * overlap with another trip's km, and dates in the order of the km (a later stretch cannot have an
 * earlier day). Returns an error code or null.
 */
function tripProblem(db: Db, v: VehicleRow, trip: TripFields, today: string, ownId?: string): string | null {
  if (trip.date > today) return "trip_future";
  if ((v.logbookStart && trip.date < v.logbookStart) || (v.logbookStartKm !== null && trip.startKm < v.logbookStartKm)) return "trip_before_start";
  const others = db.select().from(vehicleTrip).where(eq(vehicleTrip.vehicleId, v.id)).all();
  if (tripOverlaps(trip, others.map((o) => ({ ...o, cancelledAt: o.cancelledAt ? "x" : null })), ownId)) return "trip_overlap";
  const active = others.filter((o) => o.id !== ownId && !o.cancelledAt);
  if (active.some((o) => (o.endKm <= trip.startKm && o.date > trip.date) || (o.startKm >= trip.endKm && o.date < trip.date))) return "trip_order";
  return null;
}

export const vehicleRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(listVehicles(c.get("db"), c.get("user")!.id, dayOf(c))))
  .post("/", zodValidator("json", vehicleInputSchema), (c) => {
    const row = c.get("db").insert(vehicle).values({ ...c.req.valid("json"), userId: c.get("user")!.id }).returning().get();
    return detail(c, row.id, 201);
  })
  .get("/:id", (c) => (vehicleOf(c) ? detail(c, c.req.param("id")) : notFound(c)))
  .put("/:id", zodValidator("json", vehicleInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    c.get("db").update(vehicle).set(c.req.valid("json")).where(eq(vehicle.id, v.id)).run();
    return detail(c, v.id);
  })
  // To tax mode with the logbook's start; back to private only while it has no trips
  .put("/:id/mode", zodValidator("json", vehicleModeSchema), (c) => {
    const db = c.get("db");
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const { mode, start, startKm } = c.req.valid("json");
    const hasTrips = !!db.select({ id: vehicleTrip.id }).from(vehicleTrip).where(eq(vehicleTrip.vehicleId, v.id)).get();
    if (hasTrips) return c.json({ error: "vehicle_has_trips" }, 409);
    db.update(vehicle)
      .set(mode === "tax" ? { mode, logbookStart: start, logbookStartKm: startKm } : { mode, logbookStart: null, logbookStartKm: null })
      .where(eq(vehicle.id, v.id))
      .run();
    return detail(c, v.id);
  })
  // A vehicle with a tax logbook can only be archived (the logbook must be kept)
  .delete("/:id", (c) => {
    const db = c.get("db");
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    if (db.select({ id: vehicleTrip.id }).from(vehicleTrip).where(eq(vehicleTrip.vehicleId, v.id)).get()) return c.json({ error: "vehicle_has_trips" }, 409);
    db.delete(vehicle).where(eq(vehicle.id, v.id)).run();
    return c.body(null, 204);
  })

  // Odometer readings
  .post("/:id/readings", zodValidator("json", vehicleReadingInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    c.get("db").insert(vehicleReading).values({ ...c.req.valid("json"), vehicleId: v.id }).run();
    return detail(c, v.id, 201);
  })
  .put("/:id/readings/:rid", zodValidator("json", vehicleReadingInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const res = c.get("db").update(vehicleReading).set(c.req.valid("json")).where(and(eq(vehicleReading.id, c.req.param("rid")), eq(vehicleReading.vehicleId, v.id))).run();
    return res.changes ? detail(c, v.id) : notFound(c);
  })
  .delete("/:id/readings/:rid", (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const res = c.get("db").delete(vehicleReading).where(and(eq(vehicleReading.id, c.req.param("rid")), eq(vehicleReading.vehicleId, v.id))).run();
    return res.changes ? detail(c, v.id) : notFound(c);
  })

  // Costs
  .post("/:id/costs", zodValidator("json", vehicleCostInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    c.get("db").insert(vehicleCost).values({ ...c.req.valid("json"), vehicleId: v.id }).run();
    matchBookings(dbOf(c), meOf(c));
    return detail(c, v.id, 201);
  })
  .put("/:id/costs/:cid", zodValidator("json", vehicleCostInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const db = dbOf(c);
    const old = ownCost(db, v, c.req.param("cid"));
    if (!old) return notFound(c);
    const input = c.req.valid("json");
    // No longer a fuel stop: the booking is not its payment any more
    const bookingId = ["fuel", "charging"].includes(input.kind) ? old.bookingId : null;
    db.update(vehicleCost).set({ ...input, bookingId }).where(eq(vehicleCost.id, old.id)).run();
    if (old.bookingId && !bookingId) categoriseByLinks(db, meOf(c), old.bookingId, false);
    matchBookings(db, meOf(c));
    return detail(c, v.id);
  })
  .delete("/:id/costs/:cid", (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const db = dbOf(c);
    const old = ownCost(db, v, c.req.param("cid"));
    if (!old) return notFound(c);
    db.delete(vehicleCost).where(eq(vehicleCost.id, old.id)).run();
    if (old.bookingId) categoriseByLinks(db, meOf(c), old.bookingId, false);
    return detail(c, v.id);
  })
  // Bank bookings that may have paid a fuel stop
  .get("/:id/costs/:cid/bookings", (c) => {
    const v = vehicleOf(c);
    const cost = v && ownCost(dbOf(c), v, c.req.param("cid"));
    return cost ? c.json(fuelBookingCandidates(dbOf(c), meOf(c), cost)) : notFound(c);
  })
  // Links the booking that paid a fuel stop or charging, or unlinks it (null)
  .put("/:id/costs/:cid/booking", zodValidator("json", receiptBookingLinkSchema), (c) => {
    const v = vehicleOf(c);
    const db = dbOf(c);
    const cost = v && ownCost(db, v, c.req.param("cid"));
    if (!v || !cost) return notFound(c);
    if (!["fuel", "charging"].includes(cost.kind)) return c.json({ error: "invalid_input" }, 400);
    const { bookingId } = c.req.valid("json");
    if (bookingId && !isOwnBooking(db, meOf(c), bookingId)) return notFound(c);
    db.update(vehicleCost).set({ bookingId }).where(eq(vehicleCost.id, cost.id)).run();
    for (const id of new Set([cost.bookingId, bookingId])) if (id) categoriseByLinks(db, meOf(c), id, false);
    return detail(c, v.id);
  })

  // Tax logbook: trips are added, changed with a reason (kept as revision) or cancelled – never deleted
  .post("/:id/trips", zodValidator("json", tripInputSchema), (c) => {
    const db = c.get("db");
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    if (v.mode !== "tax") return c.json({ error: "vehicle_not_tax" }, 409);
    const trip = c.req.valid("json");
    const problem = tripProblem(db, v, trip, dayOf(c));
    if (problem) return c.json({ error: problem }, 409);
    db.insert(vehicleTrip).values({ ...trip, vehicleId: v.id }).run();
    return detail(c, v.id, 201);
  })
  .put("/:id/trips/:tid", zodValidator("json", tripUpdateSchema), (c) => {
    const db = c.get("db");
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const row = db.select().from(vehicleTrip).where(and(eq(vehicleTrip.id, c.req.param("tid")), eq(vehicleTrip.vehicleId, v.id))).get();
    if (!row) return notFound(c);
    if (row.cancelledAt) return c.json({ error: "trip_cancelled" }, 409);
    const { trip, reason } = c.req.valid("json");
    const before = tripFields(row);
    if (JSON.stringify(before) === JSON.stringify({ ...before, ...trip })) return detail(c, v.id);
    const problem = tripProblem(db, v, trip, dayOf(c), row.id);
    if (problem) return c.json({ error: problem }, 409);
    db.transaction((tx) => {
      tx.insert(vehicleTripRevision).values({ tripId: row.id, reason, before }).run();
      tx.update(vehicleTrip).set(trip).where(eq(vehicleTrip.id, row.id)).run();
    });
    return detail(c, v.id);
  })
  .post("/:id/trips/:tid/cancel", zodValidator("json", tripCancelSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const res = c
      .get("db")
      .update(vehicleTrip)
      .set({ cancelledAt: new Date(), cancelReason: c.req.valid("json").reason })
      .where(and(eq(vehicleTrip.id, c.req.param("tid")), eq(vehicleTrip.vehicleId, v.id)))
      .run();
    return res.changes ? detail(c, v.id) : notFound(c);
  })

  // Reminders (HU, service, tyres …)
  .post("/:id/reminders", zodValidator("json", vehicleReminderInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    c.get("db").insert(vehicleReminder).values({ ...c.req.valid("json"), vehicleId: v.id }).run();
    return detail(c, v.id, 201);
  })
  .put("/:id/reminders/:rid", zodValidator("json", vehicleReminderInputSchema), (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const res = c.get("db").update(vehicleReminder).set(c.req.valid("json")).where(and(eq(vehicleReminder.id, c.req.param("rid")), eq(vehicleReminder.vehicleId, v.id))).run();
    return res.changes ? detail(c, v.id) : notFound(c);
  })
  .delete("/:id/reminders/:rid", (c) => {
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const res = c.get("db").delete(vehicleReminder).where(and(eq(vehicleReminder.id, c.req.param("rid")), eq(vehicleReminder.vehicleId, v.id))).run();
    return res.changes ? detail(c, v.id) : notFound(c);
  })
  // Done: kept as history; a repeating one is followed by the next (from the day and km it was done)
  .post("/:id/reminders/:rid/done", zodValidator("json", vehicleReminderDoneSchema), (c) => {
    const db = c.get("db");
    const v = vehicleOf(c);
    if (!v) return notFound(c);
    const row = db.select().from(vehicleReminder).where(and(eq(vehicleReminder.id, c.req.param("rid")), eq(vehicleReminder.vehicleId, v.id))).get();
    if (!row) return notFound(c);
    if (row.doneAt) return c.json({ error: "reminder_done" }, 409);
    const done = c.req.valid("json");
    db.transaction((tx) => {
      tx.update(vehicleReminder).set({ doneAt: done.date, doneKm: done.km }).where(eq(vehicleReminder.id, row.id)).run();
      const next = nextReminder(row, done);
      if (next) {
        const { kind, title, intervalMonths, intervalKm, notes } = row;
        tx.insert(vehicleReminder).values({ vehicleId: v.id, kind, title, intervalMonths, intervalKm, notes, ...next }).run();
      }
    });
    return detail(c, v.id);
  });
