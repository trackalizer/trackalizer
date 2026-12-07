import { budgetAccount, budgetAsset, budgetAssetValue, budgetBooking, budgetSplit, vehicle, vehicleCost, vehicleReading, vehicleReminder, vehicleTrip, vehicleTripRevision, type Db } from "@trackalizer/db";
import {
  bookingCostKind,
  kmPerDay,
  latestKm,
  odometerPoints,
  plateMatcher,
  reminderDue,
  tripGaps,
  tripLate,
  vehicleYears,
  type TripDto,
  type TripFields,
  type TripKind,
  type ReceiptBookingDto,
  type VehicleCostDto,
  type VehicleCostKind,
  type VehicleDetailDto,
  type VehicleDto,
  type VehicleFuel,
  type VehicleMode,
  type VehicleReminderDto,
  type VehicleReminderKind,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, like, lt, lte, or, sql } from "drizzle-orm";
import { receiptBookings } from "./bookingMatch.ts";
import { serverToday } from "./routes/goals.ts";

type VehicleRow = typeof vehicle.$inferSelect;
type ReminderRow = typeof vehicleReminder.$inferSelect;
type TripRow = typeof vehicleTrip.$inferSelect;

/** Everything about a set of vehicles, loaded in one go per table. */
function load(db: Db, rows: VehicleRow[]) {
  const ids = rows.map((r) => r.id);
  const by = <T extends { vehicleId: string }>(list: T[]) => {
    const m = new Map<string, T[]>(ids.map((id) => [id, []]));
    for (const x of list) m.get(x.vehicleId)?.push(x);
    return m;
  };
  if (!ids.length) return { readings: by([]), costs: new Map<string, VehicleCostDto[]>(), trips: by([]), reminders: by([]), values: new Map<string, VehicleDto["value"]>() };
  const ownRows = db.select().from(vehicleCost).where(inArray(vehicleCost.vehicleId, ids)).all();
  const own = by(ownRows);
  const payments = receiptBookings(db, ownRows.map((c) => c.bookingId));
  const booked = bookingCosts(db, rows);
  const costs = new Map(ids.map((id) => [id, [...own.get(id)!.map((c) => costDto(c, payments)), ...(booked.get(id) ?? [])].sort((a, b) => b.date.localeCompare(a.date))]));
  return {
    readings: by(db.select().from(vehicleReading).where(inArray(vehicleReading.vehicleId, ids)).orderBy(desc(vehicleReading.date), desc(vehicleReading.km)).all()),
    costs,
    trips: by(db.select().from(vehicleTrip).where(inArray(vehicleTrip.vehicleId, ids)).orderBy(desc(vehicleTrip.startKm)).all()),
    reminders: by(db.select().from(vehicleReminder).where(inArray(vehicleReminder.vehicleId, ids)).all()),
    values: assetValues(db, ids),
  };
}

/** The value of each vehicle from the asset linked to it (latest up to today, server day). */
function assetValues(db: Db, ids: string[]): Map<string, VehicleDto["value"]> {
  const today = serverToday();
  const rows = db
    .select({ vehicleId: budgetAsset.vehicleId, assetId: budgetAsset.id, date: budgetAssetValue.date, value: budgetAssetValue.value })
    .from(budgetAsset)
    .innerJoin(budgetAssetValue, eq(budgetAssetValue.assetId, budgetAsset.id))
    .where(and(inArray(budgetAsset.vehicleId, ids), lte(budgetAssetValue.date, today)))
    .orderBy(desc(budgetAssetValue.date))
    .all();
  const out = new Map<string, VehicleDto["value"]>();
  for (const r of rows) if (r.vehicleId && !out.has(r.vehicleId)) out.set(r.vehicleId, { amount: r.value, date: r.date, assetId: r.assetId });
  return out;
}

/**
 * Expenses in the owner's budget that name a vehicle's plate (Kfz-Steuer, insurance) as costs of
 * that vehicle – read at load time, so they follow the bookings (no copy to keep in step). A
 * booking split into parts counts by the parts whose note names the plate (one insurance debit for
 * two cars); an unsplit booking only when its purpose names a single one of the owner's vehicles.
 */
function bookingCosts(db: Db, rows: VehicleRow[]): Map<string, VehicleCostDto[]> {
  const out = new Map<string, VehicleCostDto[]>();
  const wanted = new Set(rows.map((r) => r.id));
  for (const userId of new Set(rows.map((r) => r.userId))) {
    // All the owner's plates, so a text naming two vehicles is recognised even for one of them
    const plates = db
      .select()
      .from(vehicle)
      .where(eq(vehicle.userId, userId))
      .all()
      .map((v) => ({ id: v.id, plate: v.plate, re: plateMatcher(v.plate) }))
      .filter((p) => p.re);
    if (!plates.some((p) => wanted.has(p.id))) continue;
    const add = (vehicleId: string, cost: VehicleCostDto) => {
      if (!wanted.has(vehicleId)) return;
      out.set(vehicleId, [...(out.get(vehicleId) ?? []), cost]);
    };
    const named = (text: string) => plates.filter((p) => p.re!.test(text));
    // Narrowed in SQL to texts containing every part of a plate ("UL", "MQ", "7" – one part alone,
    // such as a single digit, is in most texts), in the purpose or a split's note; matched exactly below
    const partsOf = plates.map((p) => p.plate!.match(/[\p{L}]+|\d+/gu)!);
    const bookings = db
      .select({ id: budgetBooking.id, date: budgetBooking.date, amount: budgetBooking.amount, counterparty: budgetBooking.counterparty, purpose: budgetBooking.purpose })
      .from(budgetBooking)
      .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
      .where(
        and(
          eq(budgetAccount.userId, userId),
          eq(budgetBooking.transfer, false),
          lt(budgetBooking.amount, 0),
          or(
            ...partsOf.flatMap((parts) => [
              and(...parts.map((part) => like(budgetBooking.purpose, `%${part}%`))),
              sql`exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id} and ${sql.join(
                parts.map((part) => sql`s.note like ${`%${part}%`}`),
                sql` and `,
              )})`,
            ]),
          ),
          // Paying a fuel stop entered on the vehicle: already counted there
          sql`not exists (select 1 from vehicle_cost c where c.booking_id = ${budgetBooking.id})`,
        ),
      )
      .all();
    const splits = new Map<string, (typeof budgetSplit.$inferSelect)[]>();
    if (bookings.length) {
      for (const x of db.select().from(budgetSplit).where(inArray(budgetSplit.bookingId, bookings.map((b) => b.id))).all()) {
        splits.set(x.bookingId, [...(splits.get(x.bookingId) ?? []), x]);
      }
    }
    for (const b of bookings) {
      const text = `${b.counterparty} ${b.purpose}`;
      const cost = (id: string, amount: number, kindText: string): VehicleCostDto => ({
        id,
        date: b.date,
        kind: bookingCostKind(kindText),
        amount,
        km: null,
        quantity: null,
        fullTank: false,
        note: b.counterparty,
        bookingId: b.id,
        payment: null,
      });
      const parts = splits.get(b.id) ?? [];
      if (parts.length) {
        for (const part of parts) {
          const hits = part.transfer || part.amount >= 0 ? [] : named(part.note);
          if (hits.length === 1) add(hits[0]!.id, cost(part.id, -part.amount, `${part.note} ${text}`));
        }
        continue;
      }
      const hits = named(b.purpose);
      if (hits.length === 1) add(hits[0]!.id, cost(b.id, -b.amount, text));
    }
  }
  return out;
}

function reminderDto(r: ReminderRow, current: { km: number | null; perDay: number | null }, today: string): VehicleReminderDto {
  const { due, overdue } = r.doneAt ? { due: null, overdue: false } : reminderDue(r, current, today);
  return {
    id: r.id,
    vehicleId: r.vehicleId,
    kind: r.kind as VehicleReminderKind,
    title: r.title,
    dueDate: r.dueDate,
    dueKm: r.dueKm,
    intervalMonths: r.intervalMonths,
    intervalKm: r.intervalKm,
    notes: r.notes,
    doneAt: r.doneAt,
    doneKm: r.doneKm,
    due,
    overdue,
  };
}

const byDue = (a: VehicleReminderDto, b: VehicleReminderDto) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title);

function costDto(c: typeof vehicleCost.$inferSelect, payments: Map<string, ReceiptBookingDto>): VehicleCostDto {
  return {
    id: c.id,
    date: c.date,
    kind: c.kind as VehicleCostKind,
    amount: c.amount,
    km: c.km,
    quantity: c.quantity,
    fullTank: c.fullTank,
    note: c.note,
    bookingId: null,
    payment: (c.bookingId && payments.get(c.bookingId)) || null,
  };
}

export const tripFields = (t: TripRow): TripFields => ({
  date: t.date,
  startKm: t.startKm,
  endKm: t.endKm,
  kind: t.kind as TripKind,
  destination: t.destination,
  purpose: t.purpose,
  partner: t.partner,
  note: t.note,
});

function summarize(row: VehicleRow, data: ReturnType<typeof load>, today: string) {
  const readings = data.readings.get(row.id) ?? [];
  const costs = data.costs.get(row.id) ?? [];
  const trips = data.trips.get(row.id) ?? [];
  const points = odometerPoints({ readings, costs, trips: trips.map((t) => ({ ...t, cancelledAt: t.cancelledAt ? "x" : null })) });
  const latest = latestKm(points);
  const perDay = kmPerDay(points, today);
  const current = { km: latest?.km ?? null, perDay };
  const reminders = (data.reminders.get(row.id) ?? []).map((r) => reminderDto(r, current, today));
  const gaps = row.mode === "tax" ? tripGaps(row.logbookStartKm, trips.map((t) => ({ ...t, cancelledAt: t.cancelledAt ? "x" : null }))) : [];
  const dto: VehicleDto = {
    id: row.id,
    name: row.name,
    plate: row.plate,
    model: row.model,
    fuel: row.fuel as VehicleFuel,
    mode: row.mode as VehicleMode,
    logbookStart: row.logbookStart,
    logbookStartKm: row.logbookStartKm,
    notes: row.notes,
    archived: row.archived,
    km: latest?.km ?? null,
    kmDate: latest?.date ?? null,
    kmPerDay: perDay !== null ? Number(perDay.toFixed(1)) : null,
    reminders: reminders.filter((r) => !r.doneAt).sort(byDue),
    gaps: gaps.length,
    value: data.values.get(row.id) ?? null,
  };
  return { dto, readings, costs, trips, points, reminders, gaps };
}

export function listVehicles(db: Db, userId: string, today: string): VehicleDto[] {
  const rows = db.select().from(vehicle).where(eq(vehicle.userId, userId)).orderBy(asc(vehicle.archived), asc(vehicle.name)).all();
  const data = load(db, rows);
  return rows.map((r) => summarize(r, data, today).dto);
}

export function vehicleDetail(db: Db, userId: string, id: string, today: string): VehicleDetailDto | null {
  const row = db.select().from(vehicle).where(and(eq(vehicle.id, id), eq(vehicle.userId, userId))).get();
  if (!row) return null;
  const s = summarize(row, load(db, [row]), today);
  const tripIds = s.trips.map((t) => t.id);
  const revisions = tripIds.length ? db.select().from(vehicleTripRevision).where(inArray(vehicleTripRevision.tripId, tripIds)).orderBy(asc(vehicleTripRevision.changedAt)).all() : [];
  const trips: TripDto[] = s.trips.map((t) => ({
    id: t.id,
    ...tripFields(t),
    createdAt: t.createdAt.toISOString(),
    late: tripLate(t.date, t.createdAt),
    cancelledAt: t.cancelledAt?.toISOString() ?? null,
    cancelReason: t.cancelReason,
    revisions: revisions
      .filter((r) => r.tripId === t.id)
      .map((r) => ({ id: r.id, changedAt: r.changedAt.toISOString(), reason: r.reason, before: { ...r.before, kind: r.before.kind as TripKind } })),
  }));
  return {
    ...s.dto,
    readings: s.readings.map((r) => ({ id: r.id, date: r.date, km: r.km, note: r.note })),
    costs: s.costs,
    trips,
    tripGaps: s.gaps,
    doneReminders: s.reminders.filter((r) => r.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!)),
    years: vehicleYears({
      points: s.points,
      costs: s.costs,
      trips: row.mode === "tax" || s.trips.length ? s.trips.map((t) => ({ ...tripFields(t), cancelledAt: t.cancelledAt ? "x" : null })) : null,
    }),
  };
}

/** Open reminders of all the user's vehicles (not archived) with their due day, for the calendar. */
export function openVehicleReminders(db: Db, userId: string, today: string): { reminder: VehicleReminderDto; vehicle: VehicleDto }[] {
  return listVehicles(db, userId, today)
    .filter((v) => !v.archived)
    .flatMap((v) => v.reminders.filter((r) => r.due !== null).map((reminder) => ({ reminder, vehicle: v })));
}

export const hasVehicles = (db: Db, userId: string) => !!db.select({ id: vehicle.id }).from(vehicle).where(eq(vehicle.userId, userId)).get();
