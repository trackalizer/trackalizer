import { z } from "zod";
import { addDays, dayNumber, isValidDay } from "./calendar.ts";
import type { ReceiptBookingDto } from "./receipts.ts";

/**
 * Vehicles with a logbook each. Mode `private`: the odometer comes from readings and fuel stops,
 * everything is freely editable. Mode `tax` (German Finanzamt rules for a "Fahrtenbuch"): every
 * trip with start and end km, business trips with destination and purpose, entries kept in a closed
 * chain (gaps are shown), changes only with a reason and kept as revisions, cancelled instead of
 * deleted, and the time of entry recorded (entries made more than `LATE_DAYS` after the trip are
 * marked). Distances are whole km, amounts integer cents.
 */
export const VEHICLE_MODES = ["private", "tax"] as const;
export type VehicleMode = (typeof VEHICLE_MODES)[number];

export const VEHICLE_FUELS = ["petrol", "diesel", "electric", "hybrid", "lpg", "cng"] as const;
export type VehicleFuel = (typeof VEHICLE_FUELS)[number];

export const TRIP_KINDS = ["business", "commute", "private"] as const;
export type TripKind = (typeof TRIP_KINDS)[number];

export const VEHICLE_COST_KINDS = ["fuel", "charging", "service", "repair", "tyres", "inspection", "insurance", "tax", "parking", "toll", "wash", "other"] as const;
export type VehicleCostKind = (typeof VEHICLE_COST_KINDS)[number];

export const VEHICLE_REMINDER_KINDS = ["hu", "service", "tyres", "other"] as const;
export type VehicleReminderKind = (typeof VEHICLE_REMINDER_KINDS)[number];

/** A trip entered more than this many days after it took place is marked as late. */
export const LATE_DAYS = 7;

const MAX_KM = 9_999_999;
const day = z.string().refine(isValidDay, { message: "invalid_date" });
const km = z.number().int().min(0).max(MAX_KM);
const text = (max: number) => z.string().trim().max(max).default("");

export const vehicleInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  plate: text(20),
  model: text(100),
  fuel: z.enum(VEHICLE_FUELS).default("petrol"),
  notes: z.string().max(2000).default(""),
  archived: z.boolean().default(false),
});
export type VehicleInput = z.input<typeof vehicleInputSchema>;

/** Switch the mode; to `tax` with the day and odometer the logbook starts at. */
export const vehicleModeSchema = z
  .object({ mode: z.enum(VEHICLE_MODES), start: day.nullable().default(null), startKm: km.nullable().default(null) })
  .refine((v) => v.mode === "private" || (v.start !== null && v.startKm !== null), { message: "required" });
export type VehicleModeInput = z.input<typeof vehicleModeSchema>;

export const vehicleReadingInputSchema = z.object({ date: day, km, note: text(300) });
export type VehicleReadingInput = z.input<typeof vehicleReadingInputSchema>;

export const vehicleCostInputSchema = z.object({
  date: day,
  kind: z.enum(VEHICLE_COST_KINDS),
  amount: z.number().int().min(0).max(100_000_000),
  /** Odometer at the time (fuel stops need it for the consumption). */
  km: km.nullable().default(null),
  /** Litres or kWh (fuel, charging). */
  quantity: z.number().positive().max(10_000).nullable().default(null),
  /** Filled up completely: closes a stretch for the consumption. */
  fullTank: z.boolean().default(true),
  note: text(300),
});
export type VehicleCostInput = z.input<typeof vehicleCostInputSchema>;

/** Business trips need destination and purpose (the business partner where there is one). */
export const tripInputSchema = z
  .object({
    date: day,
    startKm: km,
    endKm: km,
    kind: z.enum(TRIP_KINDS),
    destination: text(300),
    purpose: text(300),
    partner: text(200),
    /** Detours and other remarks. */
    note: text(500),
  })
  .refine((t) => t.endKm > t.startKm, { path: ["endKm"], message: "invalid_input" })
  .refine((t) => t.kind !== "business" || (t.destination !== "" && t.purpose !== ""), { path: ["purpose"], message: "required" });
export type TripInput = z.input<typeof tripInputSchema>;

/** A change of a tax logbook entry always carries its reason. */
export const tripUpdateSchema = z.object({ trip: tripInputSchema, reason: z.string().trim().min(3).max(300) });
export type TripUpdateInput = z.input<typeof tripUpdateSchema>;

export const tripCancelSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export type TripCancelInput = z.input<typeof tripCancelSchema>;

export const vehicleReminderInputSchema = z
  .object({
    kind: z.enum(VEHICLE_REMINDER_KINDS),
    /** The client fills in the kind's name in the UI language ("HU", "Inspektion"). */
    title: z.string().trim().min(1).max(100),
    dueDate: day.nullable().default(null),
    dueKm: km.nullable().default(null),
    /** Repeats: the next one is due this long after it was done. */
    intervalMonths: z.number().int().min(1).max(120).nullable().default(null),
    intervalKm: z.number().int().min(100).max(1_000_000).nullable().default(null),
    notes: z.string().max(1000).default(""),
  })
  .refine((r) => r.dueDate !== null || r.dueKm !== null, { path: ["dueDate"], message: "required" });
export type VehicleReminderInput = z.input<typeof vehicleReminderInputSchema>;

export const vehicleReminderDoneSchema = z.object({ date: day, km: km.nullable().default(null) });
export type VehicleReminderDoneInput = z.input<typeof vehicleReminderDoneSchema>;

// ---------------------------------------------------------------------------------------------
// DTOs

export interface VehicleReminderDto {
  id: string;
  vehicleId: string;
  kind: VehicleReminderKind;
  title: string;
  dueDate: string | null;
  dueKm: number | null;
  intervalMonths: number | null;
  intervalKm: number | null;
  notes: string;
  doneAt: string | null;
  doneKm: number | null;
  /** The day it is due: the date, or for km the day the odometer is expected there; the earlier one. */
  due: string | null;
  overdue: boolean;
}

export interface VehicleDto {
  id: string;
  name: string;
  plate: string;
  model: string;
  fuel: VehicleFuel;
  mode: VehicleMode;
  logbookStart: string | null;
  logbookStartKm: number | null;
  notes: string;
  archived: boolean;
  /** Latest known odometer and its day (readings, fuel stops, trips). */
  km: number | null;
  kmDate: string | null;
  /** Average km per day over the last year, for km-based reminders. */
  kmPerDay: number | null;
  /** Open reminders, the next due first. */
  reminders: VehicleReminderDto[];
  /** Tax mode: gaps in the km chain (always shown until filled). */
  gaps: number;
  /** Value from a linked asset under Finances (the latest up to today), null without one. */
  value: { amount: number; date: string; assetId: string } | null;
}

export interface VehicleReadingDto {
  id: string;
  date: string;
  km: number;
  note: string;
}

export interface VehicleCostDto {
  id: string;
  date: string;
  kind: VehicleCostKind;
  amount: number;
  km: number | null;
  quantity: number | null;
  fullTank: boolean;
  note: string;
  /**
   * A budget booking that names the vehicle's plate (Kfz-Steuer, insurance): shown as a cost of
   * the vehicle, read-only here (`id` is the booking's); null for costs entered on the vehicle.
   */
  bookingId: string | null;
  /** Fuel stops and charging entered on the vehicle: the bank booking that paid it. */
  payment: ReceiptBookingDto | null;
}

/**
 * Finds a plate in a booking text, however it is written: "KA-XY 107" matches "KA XY 107",
 * "KAXY107" and "ka-xy-107", but not "KA XY 1070"; null for plates too short to be safe.
 */
export function plateMatcher(plate: string | null): RegExp | null {
  const parts = (plate ?? "").toUpperCase().match(/[\p{L}]+|\d+/gu) ?? [];
  if (parts.length < 2 || parts.join("").length < 4) return null;
  const body = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]*");
  return new RegExp(`(?<![\\p{L}\\d])${body}(?![\\p{L}\\d])`, "iu");
}

/** The cost kind of a booking from its text; "other" when nothing fits. */
export function bookingCostKind(text: string): VehicleCostKind {
  if (/kfz-?steuer|kraftfahrzeugsteuer/i.test(text)) return "tax";
  if (/versicher|haftpflicht|kasko/i.test(text)) return "insurance";
  if (/hauptuntersuchung|t[üu]v|dekra|gt[üu]\b/i.test(text)) return "inspection";
  return "other";
}

export interface TripRevisionDto {
  id: string;
  changedAt: string;
  reason: string;
  /** The entry as it was before this change. */
  before: TripFields;
}

export interface TripFields {
  date: string;
  startKm: number;
  endKm: number;
  kind: TripKind;
  destination: string;
  purpose: string;
  partner: string;
  note: string;
}

export interface TripDto extends TripFields {
  id: string;
  /** When it was entered (ISO). */
  createdAt: string;
  /** Entered more than `LATE_DAYS` after the trip. */
  late: boolean;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Oldest first. */
  revisions: TripRevisionDto[];
}

export interface TripGap {
  fromKm: number;
  toKm: number;
}

export interface VehicleYearStats {
  year: number;
  km: number | null;
  costs: number;
  costsByKind: Partial<Record<VehicleCostKind, number>>;
  /** Cents per km. */
  costPerKm: number | null;
  /** Litres (or kWh) per 100 km from full-tank stretches ending in the year. */
  consumption: number | null;
  /** Tax mode: km per trip kind. */
  tripKm: Record<TripKind, number> | null;
}

export interface VehicleDetailDto extends VehicleDto {
  readings: VehicleReadingDto[];
  costs: VehicleCostDto[];
  /** Tax mode: all trips, newest first, cancelled ones included. */
  trips: TripDto[];
  tripGaps: TripGap[];
  /** Done reminders, newest first. */
  doneReminders: VehicleReminderDto[];
  /** Per year with data, newest first. */
  years: VehicleYearStats[];
}

// ---------------------------------------------------------------------------------------------
// Calculations

type Point = { date: string; km: number };

/** The odometer readings of a vehicle from all sources, by day and km. */
export function odometerPoints(input: {
  readings: Point[];
  costs: { date: string; km: number | null }[];
  trips: { date: string; startKm: number; endKm: number; cancelledAt: string | null }[];
}): Point[] {
  const pts: Point[] = [...input.readings.map((r) => ({ date: r.date, km: r.km }))];
  for (const c of input.costs) if (c.km !== null) pts.push({ date: c.date, km: c.km });
  for (const t of input.trips) if (!t.cancelledAt) pts.push({ date: t.date, km: t.startKm }, { date: t.date, km: t.endKm });
  return pts.sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
}

/** Latest odometer: the highest km (a reading out of order does not pull it back). */
export function latestKm(points: Point[]): Point | null {
  return points.reduce<Point | null>((best, p) => (!best || p.km > best.km || (p.km === best.km && p.date > best.date) ? p : best), null);
}

/** Average km per day over the last 365 days (at least 14 days apart), else null. */
export function kmPerDay(points: Point[], today: string): number | null {
  const recent = points.filter((p) => p.date >= addDays(today, -365) && p.date <= today);
  if (recent.length < 2) return null;
  const first = recent[0]!;
  const last = latestKm(recent)!;
  const days = dayNumber(last.date) - dayNumber(first.date);
  if (days < 14 || last.km <= first.km) return null;
  return (last.km - first.km) / days;
}

/** Due day of a reminder: its date, or the day the odometer reaches its km at the current pace. */
export function reminderDue(
  r: { dueDate: string | null; dueKm: number | null },
  current: { km: number | null; perDay: number | null },
  today: string,
): { due: string | null; overdue: boolean } {
  let byKm: string | null = null;
  if (r.dueKm !== null && current.km !== null) {
    if (current.km >= r.dueKm) byKm = today;
    else if (current.perDay) byKm = addDays(today, Math.ceil((r.dueKm - current.km) / current.perDay));
  }
  const due = [r.dueDate, byKm].filter((d): d is string => d !== null).sort()[0] ?? null;
  const overdue = (r.dueDate !== null && r.dueDate < today) || (r.dueKm !== null && current.km !== null && current.km >= r.dueKm);
  return { due, overdue };
}

/** The next occurrence after a reminder was done (null when it does not repeat). */
export function nextReminder(
  r: { dueDate: string | null; dueKm: number | null; intervalMonths: number | null; intervalKm: number | null },
  done: { date: string; km: number | null },
): { dueDate: string | null; dueKm: number | null } | null {
  if (r.intervalMonths === null && r.intervalKm === null) return null;
  const dueDate = r.intervalMonths !== null ? addMonths(done.date, r.intervalMonths) : null;
  const dueKm = r.intervalKm !== null && done.km !== null ? done.km + r.intervalKm : null;
  return dueDate === null && dueKm === null ? null : { dueDate, dueKm };
}

/** Same day `months` later (end of month when that day does not exist). */
export function addMonths(date: string, months: number): string {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7) - 1 + months;
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const d = Math.min(+date.slice(8, 10), last);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Gaps in the km chain of a tax logbook, from its start km over all trips not cancelled. */
export function tripGaps(startKm: number | null, trips: { startKm: number; endKm: number; cancelledAt: string | null }[]): TripGap[] {
  const active = trips.filter((t) => !t.cancelledAt).sort((a, b) => a.startKm - b.startKm);
  const gaps: TripGap[] = [];
  let expected = startKm ?? active[0]?.startKm ?? 0;
  for (const t of active) {
    if (t.startKm > expected) gaps.push({ fromKm: expected, toKm: t.startKm });
    expected = Math.max(expected, t.endKm);
  }
  return gaps;
}

/** Whether a trip's km range overlaps another trip that is not cancelled. */
export function tripOverlaps(trip: { startKm: number; endKm: number }, others: { id: string; startKm: number; endKm: number; cancelledAt: string | null }[], ownId?: string): boolean {
  return others.some((o) => o.id !== ownId && !o.cancelledAt && trip.startKm < o.endKm && o.startKm < trip.endKm);
}

/** Entered more than `LATE_DAYS` after the trip's day. */
export const tripLate = (date: string, createdAt: Date | string) => {
  const created = typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  return dayNumber(created.toISOString().slice(0, 10)) - dayNumber(date) > LATE_DAYS;
};

/**
 * Consumption per 100 km over full-tank stretches: from one full tank to the next, the quantity of
 * every stop after the first (partial ones included) over the km driven. Grouped by the year the
 * stretch ends in.
 */
export function consumptionByYear(costs: { date: string; kind: string; km: number | null; quantity: number | null; fullTank: boolean }[]): Map<number, number> {
  const stops = costs
    .filter((c) => (c.kind === "fuel" || c.kind === "charging") && c.km !== null && c.quantity !== null)
    .sort((a, b) => a.km! - b.km! || a.date.localeCompare(b.date));
  const sums = new Map<number, { q: number; d: number }>();
  let lastFull: number | null = null;
  let q = 0;
  for (const s of stops) {
    if (lastFull !== null) q += s.quantity!;
    if (s.fullTank) {
      if (lastFull !== null && s.km! > lastFull) {
        const y = +s.date.slice(0, 4);
        const acc = sums.get(y) ?? { q: 0, d: 0 };
        sums.set(y, { q: acc.q + q, d: acc.d + (s.km! - lastFull) });
      }
      lastFull = s.km!;
      q = 0;
    }
  }
  return new Map([...sums].filter(([, v]) => v.d > 0).map(([y, v]) => [y, Number(((v.q / v.d) * 100).toFixed(2))]));
}

/** Statistics per year with data: km, costs (per kind, per km), consumption and trip km per kind. */
export function vehicleYears(input: {
  points: Point[];
  costs: { date: string; kind: VehicleCostKind; amount: number; km: number | null; quantity: number | null; fullTank: boolean }[];
  trips: { date: string; startKm: number; endKm: number; kind: TripKind; cancelledAt: string | null }[] | null;
}): VehicleYearStats[] {
  const years = new Set<number>([...input.points.map((p) => +p.date.slice(0, 4)), ...input.costs.map((c) => +c.date.slice(0, 4))]);
  const consumption = consumptionByYear(input.costs);
  return [...years]
    .sort((a, b) => b - a)
    .map((year) => {
      const inYear = input.points.filter((p) => +p.date.slice(0, 4) === year);
      const before = latestKm(input.points.filter((p) => +p.date.slice(0, 4) < year));
      const max = latestKm(inYear);
      const min = inYear.reduce<number | null>((m, p) => (m === null || p.km < m ? p.km : m), null);
      const from = before?.km ?? min;
      const kmYear = max && from !== null && max.km > from ? max.km - from : null;
      const costs = input.costs.filter((c) => +c.date.slice(0, 4) === year);
      const costsByKind: Partial<Record<VehicleCostKind, number>> = {};
      for (const c of costs) costsByKind[c.kind] = (costsByKind[c.kind] ?? 0) + c.amount;
      const total = costs.reduce((a, c) => a + c.amount, 0);
      let tripKm: Record<TripKind, number> | null = null;
      if (input.trips) {
        tripKm = { business: 0, commute: 0, private: 0 };
        for (const t of input.trips) if (!t.cancelledAt && +t.date.slice(0, 4) === year) tripKm[t.kind] += t.endKm - t.startKm;
      }
      return { year, km: kmYear, costs: total, costsByKind, costPerKm: kmYear ? Number((total / kmYear).toFixed(1)) : null, consumption: consumption.get(year) ?? null, tripKm };
    });
}

/** A read odometer more than this above the vehicle's last one is questioned. */
export const ODOMETER_JUMP_KM = 5000;

/**
 * The vehicle a read odometer most likely belongs to: the one whose latest km is the closest below
 * it (within `ODOMETER_JUMP_KM`); null when none fits.
 */
export function suggestVehicle<T extends { id: string; km: number | null; archived: boolean }>(vehicles: T[], km: number): T | null {
  return (
    vehicles
      .filter((v) => !v.archived && v.km !== null && v.km <= km && km - v.km <= ODOMETER_JUMP_KM)
      .sort((a, b) => b.km! - a.km!)[0] ?? null
  );
}

/** Whether a read odometer fits the vehicle: below its latest km, or a jump of more than `ODOMETER_JUMP_KM`. */
export function odometerFit(vehicle: { km: number | null }, km: number): "ok" | "below" | "jump" {
  if (vehicle.km === null) return "ok";
  if (km < vehicle.km) return "below";
  return km - vehicle.km > ODOMETER_JUMP_KM ? "jump" : "ok";
}
