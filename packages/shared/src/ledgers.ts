import { z } from "zod";
import { addDays, expandOccurrences, isValidDay, recurrenceSchema, type Recurrence } from "./calendar.ts";

/**
 * Open items: running accounts with one person each (e.g. a helper). Amounts are integer cents,
 * signed: positive = in the person's favour (the user owes more: cleaning, laundry fee, the person
 * bought something for the user), negative = in the user's favour (a payment, a purchase the user
 * made for the person). The balance is the sum: > 0 the user owes the person, < 0 the other way.
 */
export const LEDGER_ENTRY_KINDS = ["charge", "payment", "purchase", "other"] as const;
export type LedgerEntryKind = (typeof LEDGER_ENTRY_KINDS)[number];

/** Direction a kind usually has: +1 = in the person's favour. */
export const LEDGER_KIND_SIGN: Record<LedgerEntryKind, 1 | -1> = { charge: 1, payment: -1, purchase: -1, other: 1 };

/** Recurring entries: a charge (cleaning) or a standing payment. */
export const LEDGER_CHARGE_KINDS = ["charge", "payment"] as const;
export type LedgerChargeKind = (typeof LEDGER_CHARGE_KINDS)[number];

const MAX_CENTS = 100_000_000;
const day = z.string().refine(isValidDay, { message: "invalid_date" });
const amount = z
  .number()
  .int()
  .min(-MAX_CENTS)
  .max(MAX_CENTS)
  .refine((n) => n !== 0, { message: "required" });

export const ledgerInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  contactId: z.string().min(1).nullable().default(null),
  currency: z.string().regex(/^[A-Z]{3}$/).default("EUR"),
  notes: z.string().max(2000).default(""),
  archived: z.boolean().default(false),
  /** Budget category of what is bought for the person in a split bank booking; left out = unchanged. */
  budgetCategoryId: z.string().min(1).nullable().optional(),
});
export type LedgerInput = z.input<typeof ledgerInputSchema>;

export const ledgerEntryInputSchema = z.object({
  date: day,
  kind: z.enum(LEDGER_ENTRY_KINDS),
  description: z.string().trim().max(300).default(""),
  /** Signed cents, see above. */
  amount,
});
export type LedgerEntryInput = z.input<typeof ledgerEntryInputSchema>;

export const ledgerChargeInputSchema = z
  .object({
    kind: z.enum(LEDGER_CHARGE_KINDS),
    description: z.string().trim().min(1).max(300),
    /** Cents, always positive; the sign follows from the kind. */
    amount: z.number().int().min(1).max(MAX_CENTS),
    /** First due day. */
    start: day,
    recurrence: recurrenceSchema.refine((r) => r.freq !== "daily", { message: "invalid_input" }),
  })
  .superRefine((c, ctx) => {
    if (c.recurrence.until && c.recurrence.until < c.start) {
      ctx.addIssue({ code: "custom", path: ["recurrence", "until"], message: "end_before_start" });
    }
  });
export type LedgerChargeInput = z.input<typeof ledgerChargeInputSchema>;

export const ledgerQuerySchema = z.object({ today: day.optional() });

export interface LedgerDto {
  id: string;
  name: string;
  contactId: string | null;
  /** Name of the linked contact (null when none or deleted). */
  contactName: string | null;
  currency: string;
  notes: string;
  archived: boolean;
  budgetCategoryId: string | null;
  /** Cents; > 0 the user owes the person. */
  balance: number;
  lastEntryDate: string | null;
  /** Next due day of any recurring entry after today. */
  nextDue: string | null;
}

export interface LedgerEntryDto {
  id: string;
  date: string;
  kind: LedgerEntryKind;
  description: string;
  amount: number;
  /** Booked from this recurring entry (null = entered by hand or the recurring entry is gone). */
  chargeId: string | null;
  /** Balance after this entry (in date order). */
  balance: number;
}

export interface LedgerChargeDto {
  id: string;
  kind: LedgerChargeKind;
  description: string;
  /** Cents, positive. */
  amount: number;
  start: string;
  recurrence: Recurrence;
  /** Next due day after today, null when the series has ended. */
  nextDue: string | null;
}

export interface LedgerDetailDto extends LedgerDto {
  charges: LedgerChargeDto[];
  /** Newest first. */
  entries: LedgerEntryDto[];
}

/** Due days of a recurring entry from `from` to `to` (inclusive). */
export function chargeDueDays(charge: { start: string; recurrence: Recurrence }, from: string, to: string): string[] {
  if (to < from) return [];
  return expandOccurrences({ start: charge.start, end: charge.start, recurrence: charge.recurrence }, from, to);
}

/** Next due day after `today` (looking ahead up to two years), or null. */
export function nextChargeDue(charge: { start: string; recurrence: Recurrence }, today: string): string | null {
  return chargeDueDays(charge, addDays(today, 1), addDays(today, 731))[0] ?? null;
}

/**
 * Entries with the balance after each one, oldest first by date, then by creation (stable for
 * several entries on one day).
 */
export function withRunningBalance<T extends { date: string; amount: number }>(entries: T[]): (T & { balance: number })[] {
  let balance = 0;
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => {
      balance += e.amount;
      return { ...e, balance };
    });
}

/** "12,50" / "12.50" / "-3" → cents; null when not a number. */
export function parseMoney(text: string): number | null {
  const s = text.trim().replace(/\s/g, "").replace(/[€$]/g, "");
  if (!/^-?\d+([.,]\d{1,2})?$/.test(s)) {
    // "1.234,50" / "1,234.50"
    const m = /^(-?)(\d{1,3}(?:[.,]\d{3})+)([.,]\d{1,2})?$/.exec(s);
    if (!m) return null;
    const sep = m[2]!.match(/[.,]/)![0];
    if (m[3] && m[3][0] === sep) return null;
    return parseMoney(`${m[1]}${m[2]!.replaceAll(sep, "")}${m[3] ?? ""}`);
  }
  const [whole, frac = ""] = s.replace(",", ".").split(".");
  const sign = whole!.startsWith("-") ? -1 : 1;
  return sign * (Math.abs(+whole!) * 100 + +(frac + "00").slice(0, 2));
}

/** Cents as money in the locale ("12,50 €"). */
export function formatMoney(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}

/** Cents as an input value ("12,50" in German), without sign. */
export function moneyInputValue(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(Math.abs(cents) / 100);
}

// ---------------------------------------------------------------------------------------------
// Months and averages (the history stays complete; the views group it)

export interface LedgerMonth<T> {
  /** "YYYY-MM". */
  month: string;
  /** Sum of the positive amounts (charges, purchases by the person …), cents. */
  plus: number;
  /** Sum of the negative amounts (payments, purchases for the person …), cents, ≤ 0. */
  minus: number;
  /** Balance after the month's last entry. */
  endBalance: number;
  /** Newest first, as given. */
  entries: T[];
}

/** Entries (newest first, with running balance) grouped by calendar month, newest month first. */
export function ledgerMonths<T extends { date: string; amount: number; balance: number }>(entries: T[]): LedgerMonth<T>[] {
  const out: LedgerMonth<T>[] = [];
  for (const e of entries) {
    const month = e.date.slice(0, 7);
    let m = out.at(-1);
    if (!m || m.month !== month) {
      // The first entry seen of a month is its newest, so its balance is the month's end
      m = { month, plus: 0, minus: 0, endBalance: e.balance, entries: [] };
      out.push(m);
    }
    if (e.amount > 0) m.plus += e.amount;
    else m.minus += e.amount;
    m.entries.push(e);
  }
  return out;
}

/** The month before "YYYY-MM". */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export interface LedgerAverage {
  /** Full months the average covers (1–3). */
  months: number;
  /** Average positive amounts per month, cents. */
  plus: number;
  /** Average negative amounts per month, cents, ≤ 0. */
  minus: number;
}

/**
 * Average per month over the last up to `count` complete months before today's month – only
 * months from the first entry on, so a new account is not averaged down. Null without one
 * complete month.
 */
export function ledgerMonthlyAverage(entries: { date: string; amount: number }[], today: string, count = 3): LedgerAverage | null {
  if (entries.length === 0) return null;
  const first = entries.reduce((m, e) => (e.date < m ? e.date : m), entries[0]!.date).slice(0, 7);
  const months: string[] = [];
  for (let m = previousMonth(today.slice(0, 7)); months.length < count && m >= first; m = previousMonth(m)) months.push(m);
  if (months.length === 0) return null;
  const inRange = entries.filter((e) => months.includes(e.date.slice(0, 7)));
  const plus = inRange.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const minus = inRange.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0);
  return { months: months.length, plus: Math.round(plus / months.length), minus: Math.round(minus / months.length) };
}

/** "+45,00 €", "−12,30 €" (typographic minus) or "0,00 €" without sign. */
export function signedMoney(cents: number, format: (abs: number) => string): string {
  return cents === 0 ? format(0) : `${cents > 0 ? "+" : "−"}${format(Math.abs(cents))}`;
}
