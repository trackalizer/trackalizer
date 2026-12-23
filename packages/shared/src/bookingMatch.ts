import { z } from "zod";
// Matching scanned receipts to the bank bookings that paid them, and splitting such a booking by
// the receipts' lines.

/**
 * What a card payment's purpose tells: the day and time it was paid at the till ("… 07.11.2026 um
 * 09:05:38 Uhr …", the bank books it days later), and a cash-back at the till ("Zahlung 34,03 EUR
 * Auszahlung 60,00 EUR": the booking is both, only the first part is the purchase). Spaces do not
 * count: a line break of the bank may tear a value ("60,0 0 EUR").
 */
export function cardPayment(purpose: string): { date: string | null; time: string | null; paid: number | null; cash: number | null } {
  const text = purpose.replace(/\s+/g, "");
  const at = /(\d{2})\.(\d{2})\.(\d{4})um(\d{2}):(\d{2})/.exec(text) ?? /(\d{2})\.(\d{2})\.(\d{4})/.exec(purpose);
  const cents = (raw: string) => Math.round(Number(raw.replace(/\./g, "").replace(",", ".")) * 100);
  const back = /Zahlung([\d.]+,\d{2})EURAuszahlung([\d.]+,\d{2})EUR/i.exec(text);
  return {
    date: at ? `${at[3]}-${at[2]}-${at[1]}` : null,
    time: at?.[4] ? `${at[4]}:${at[5]}` : null,
    paid: back ? cents(back[1]!) : null,
    cash: back ? cents(back[2]!) : null,
  };
}

const GENERIC = new Set(["markt", "supermarkt", "filiale", "gmbh", "ohg", "kg", "ag", "co", "der", "die", "das", "und", "sagt", "danke"]);
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The shop's first telling word ("REWE", "ALDI SÜD" → aldi, "dm-drogerie markt" → dm) appears in the text. */
export function shopNamed(shopName: string, text: string): boolean {
  const key = words(shopName).find((w) => w.length >= 2 && !GENERIC.has(w));
  return !!key && words(text).includes(key);
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000;

export interface MatchReceipt {
  date: string;
  time: string | null;
  total: number;
  shopName: string;
}
export interface MatchBooking {
  date: string;
  amount: number;
  counterparty: string;
  purpose: string;
}
/** "sure" may be linked on its own when it is the only candidate both ways; "likely" is a suggestion. */
export type MatchStrength = "sure" | "likely";

/** Days a booking may come after the receipt when the purpose names no payment day. */
export const MATCH_DAYS = 5;

/**
 * Whether a booking may have paid a receipt: the amount must be exactly the total (with a
 * cash-back the purchase part). A card payment's own day must be the receipt's; with both times
 * within 30 minutes, or the shop named, it is sure. Without a payment day the booking must come
 * 0–5 days after the receipt, sure when it names the shop.
 */
export function receiptMatch(r: MatchReceipt, b: MatchBooking): MatchStrength | null {
  if (b.amount >= 0) return null;
  const card = cardPayment(b.purpose);
  const spent = card.paid !== null && card.cash !== null ? card.paid : -b.amount;
  if (spent !== r.total) return null;
  const named = shopNamed(r.shopName, `${b.counterparty} ${b.purpose}`);
  if (card.date) {
    if (card.date !== r.date) return null;
    if (card.time && r.time && Math.abs(minutes(card.time) - minutes(r.time)) <= 30) return "sure";
    return named ? "sure" : "likely";
  }
  const days = dayNumber(b.date) - dayNumber(r.date);
  if (days < 0 || days > MATCH_DAYS) return null;
  return named ? "sure" : "likely";
}

// Fuel and charging brands and words in a station's bank text (lower case, umlauts written out)
const STATIONS = new Set(["aral", "shell", "esso", "jet", "total", "totalenergies", "avia", "agip", "eni", "omv", "bft", "star", "hem", "orlen", "westfalen", "raiffeisen", "q1", "tankstelle", "tankst", "tankcenter", "ionity", "enbw", "tesla", "supercharger", "allego", "fastned", "ladestation", "elli", "maingau", "ewe"]);

/** The bank text names a fuel or charging station (a brand or "Tankstelle"). */
export const stationNamed = (text: string) => words(text).some((w) => STATIONS.has(w) || w.startsWith("tankstelle"));

/**
 * Whether a booking may have paid a fuel stop (no time and no shop on the stop): the amount must be
 * exact; a card payment's own day must be the stop's, else the booking comes 0–5 days later. Sure
 * when the text names a station, else likely.
 */
export function fuelMatch(c: { date: string; amount: number }, b: MatchBooking): MatchStrength | null {
  if (b.amount >= 0) return null;
  const card = cardPayment(b.purpose);
  const spent = card.paid !== null && card.cash !== null ? card.paid : -b.amount;
  if (spent !== c.amount) return null;
  if (card.date) {
    if (card.date !== c.date) return null;
  } else {
    const days = dayNumber(b.date) - dayNumber(c.date);
    if (days < 0 || days > MATCH_DAYS) return null;
  }
  return stationNamed(`${b.counterparty} ${b.purpose}`) ? "sure" : "likely";
}

export interface ReceiptSplitLine {
  /** The line's budget category; null = no own one (ignored lines): goes with the largest part. */
  categoryId: string | null;
  /** E.g. "für Erika" for lines bought for a person. */
  note: string;
  /** Cents paid for the line (price + deposit), positive. */
  amount: number;
}
export interface ReceiptSplitPart {
  categoryId: string | null;
  transfer: boolean;
  amount: number;
  note: string;
}

/** A rest up to this many cents (rounding, a coupon not on a line) goes with the largest part; more stays without a category. */
export const SPLIT_TOLERANCE = 100;

/**
 * The parts of a booking paid for receipts: the lines summed per category and note (as expenses),
 * a cash-back as a transfer part, lines without a category and a small rest added to the largest
 * part. The parts add up to the booking.
 */
export function receiptSplit(lines: ReceiptSplitLine[], booking: { amount: number; purpose: string }): ReceiptSplitPart[] {
  const parts: ReceiptSplitPart[] = [];
  let loose = 0;
  for (const l of lines) {
    if (!l.categoryId) {
      loose -= l.amount;
      continue;
    }
    const part = parts.find((p) => p.categoryId === l.categoryId && p.note === l.note);
    if (part) part.amount -= l.amount;
    else parts.push({ categoryId: l.categoryId, transfer: false, amount: -l.amount, note: l.note });
  }
  parts.sort((a, b) => a.amount - b.amount);
  const largest = parts.find((p) => !p.note) ?? parts[0];
  if (largest) largest.amount += loose;
  else if (loose) parts.push({ categoryId: null, transfer: false, amount: loose, note: "" });
  const cash = cardPayment(booking.purpose).cash;
  if (cash) parts.push({ categoryId: null, transfer: true, amount: -cash, note: "" });
  const rest = booking.amount - parts.reduce((a, p) => a + p.amount, 0);
  if (rest) {
    if (Math.abs(rest) <= SPLIT_TOLERANCE && largest) largest.amount += rest;
    else parts.push({ categoryId: null, transfer: false, amount: rest, note: "" });
  }
  return parts.filter((p) => p.amount !== 0);
}

/** A booking that may have paid a receipt. */
export interface ReceiptBookingCandidateDto {
  id: string;
  accountId: string;
  accountName: string;
  date: string;
  amount: number;
  counterparty: string;
  purpose: string;
  strength: MatchStrength;
  /** Already linked to other receipts (a booking may pay several). */
  receipts: number;
}

/** A finished receipt a booking may have paid. */
export interface BookingReceiptCandidateDto {
  id: string;
  shopName: string;
  date: string;
  time: string | null;
  total: number;
  strength: MatchStrength;
}

/** Links a receipt to the booking that paid it, or unlinks it (null). */
export const receiptBookingLinkSchema = z.object({ bookingId: z.string().min(1).nullable() });

/** A booking that may have paid a fuel stop (same shape as for receipts). */
export type FuelBookingCandidateDto = Omit<ReceiptBookingCandidateDto, "receipts">;

/** A fuel stop or charging without a booking that a booking may have paid. */
export interface BookingFuelCandidateDto {
  id: string;
  vehicleId: string;
  vehicleName: string;
  date: string;
  kind: "fuel" | "charging";
  amount: number;
  quantity: number | null;
  strength: MatchStrength;
}

/** A fuel stop entered from a bank booking: day and amount come from the booking. */
export const fuelFromBookingSchema = z.object({
  vehicleId: z.string().min(1),
  kind: z.enum(["fuel", "charging"]).default("fuel"),
  km: z.number().int().min(0).max(10_000_000).nullable().default(null),
  quantity: z.number().positive().max(10_000).nullable().default(null),
  fullTank: z.boolean().default(true),
});
export type FuelFromBookingInput = z.input<typeof fuelFromBookingSchema>;
