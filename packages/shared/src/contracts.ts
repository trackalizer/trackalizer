import { z } from "zod";
import { payee } from "./budget.ts";
import { dayNumber, isValidDay } from "./calendar.ts";
import { addMonths } from "./vehicles.ts";

/*
 * Contracts: running contracts with outgoing money (insurance, phone, subscriptions …), found from
 * recurring bookings and kept as records of their own. Amounts are positive cents per interval.
 */

export const CONTRACT_KINDS = ["insurance", "telecom", "energy", "subscription", "membership", "donation", "loan", "other"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];
/** Months between payments; 0 = irregular. */
export const CONTRACT_INTERVALS = [1, 3, 6, 12, 0] as const;
export type ContractInterval = (typeof CONTRACT_INTERVALS)[number];
/** What the notice period runs to: the end of the (minimum or renewed) term, the end of a month, or any day. */
export const NOTICE_TO = ["term", "month", "any"] as const;
export type NoticeTo = (typeof NOTICE_TO)[number];

/** Days before a cancellation deadline from which it is shown as coming up. */
export const CANCEL_SOON_DAYS = 60;

/** Contract dates: valid days in a plausible range (a typed "0227" for "2027" is refused). */
export const CONTRACT_YEARS = { min: 1950, max: 2150 } as const;
const day = z.string().refine((d) => isValidDay(d) && +d.slice(0, 4) >= CONTRACT_YEARS.min && +d.slice(0, 4) <= CONTRACT_YEARS.max, { message: "invalid_date" });
const positiveCents = z.number().int().min(0).max(1_000_000_000);
const months = z.number().int().min(0).max(120);

export const contractInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    provider: z.string().trim().max(100).default(""),
    kind: z.enum(CONTRACT_KINDS).default("other"),
    categoryId: z.string().min(1).nullable().default(null),
    accountId: z.string().min(1).nullable().default(null),
    amount: positiveCents,
    interval: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(0)]).default(1),
    startDate: day.nullable().default(null),
    endDate: day.nullable().default(null),
    minTermUntil: day.nullable().default(null),
    noticeMonths: months.nullable().default(null),
    noticeTo: z.enum(NOTICE_TO).default("term"),
    autoRenewMonths: z.number().int().min(1).max(120).nullable().default(null),
    contractNumber: z.string().trim().max(100).default(""),
    notes: z.string().trim().max(1000).default(""),
    mandateRef: z.string().trim().max(100).default(""),
    creditorId: z.string().trim().max(50).default(""),
    counterpartyIban: z
      .string()
      .max(50)
      .default("")
      .transform((s) => s.replace(/\s+/g, "").toUpperCase()),
    counterpartyText: z
      .string()
      .trim()
      .max(100)
      .default("")
      .transform((s) => s.toLowerCase()),
    purposeText: z
      .string()
      .trim()
      .max(100)
      .default("")
      .transform((s) => s.toLowerCase()),
    amountMin: positiveCents.nullable().default(null),
    amountMax: positiveCents.nullable().default(null),
    archived: z.boolean().default(false),
    /** Bookings to link right away (a taken-over suggestion). */
    bookingIds: z.array(z.string().min(1)).max(1000).optional(),
    /** The suggestion it comes from: dismissed with it, so it does not come back. */
    suggestionKey: z.string().max(300).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.amountMin !== null && c.amountMax !== null && c.amountMin > c.amountMax) ctx.addIssue({ code: "custom", path: ["amountMax"], message: "invalid_input" });
    if (c.startDate && c.endDate && c.endDate < c.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "invalid_input" });
  });
export type ContractInput = z.input<typeof contractInputSchema>;

/** Confirms a price change: the new amount from a day on. */
export const contractPriceInputSchema = z.object({ date: day, amount: positiveCents });
export type ContractPriceInput = z.input<typeof contractPriceInputSchema>;

/** Links a booking to a contract by hand (null = no contract, also kept against matching), or hands it back to matching. */
export const contractLinkSchema = z.object({ contractId: z.string().min(1).nullable(), auto: z.boolean().default(false) });

export const contractDismissSchema = z.object({ key: z.string().min(1).max(300) });

/** The matching conditions of a contract. */
export interface ContractMatch {
  mandateRef: string;
  creditorId: string;
  counterpartyIban: string;
  counterpartyText: string;
  purposeText: string;
  amountMin: number | null;
  amountMax: number | null;
}

export interface ContractPriceDto {
  id: string;
  fromDate: string;
  amount: number;
}

export interface ContractDto extends ContractMatch {
  id: string;
  name: string;
  provider: string;
  kind: ContractKind;
  categoryId: string | null;
  accountId: string | null;
  amount: number;
  interval: ContractInterval;
  startDate: string | null;
  endDate: string | null;
  minTermUntil: string | null;
  noticeMonths: number | null;
  noticeTo: NoticeTo;
  autoRenewMonths: number | null;
  contractNumber: string;
  notes: string;
  archived: boolean;
  /** Confirmed prices, newest first. */
  prices: ContractPriceDto[];
  /** Linked bookings, newest first (the last 24). */
  bookings: { id: string; date: string; amount: number; accountId: string }[];
  bookingCount: number;
  status: ContractStatus;
}

export interface ContractStatus {
  /** Cents per month and per year (irregular: from the bookings of the last 12 months). */
  monthly: number;
  yearly: number;
  lastDate: string | null;
  /** The next payment expected (null: irregular, ended, or nothing to go by). */
  nextDue: string | null;
  /** Expected but not booked (overdue by more than a third of the interval). */
  missing: boolean;
  /** The latest bookings differ from the contract's amount – waits for confirmation. */
  priceChange: { date: string; from: number; to: number } | null;
  cancellation: Cancellation | null;
}

export interface Cancellation {
  /** Last day to give notice for `endsAt`. */
  cancelBy: string;
  /** The earliest end with notice given by `cancelBy`. */
  endsAt: string;
  /** A real deadline (notice to the end of a term), not "any time". */
  deadline: boolean;
  /** The deadline is within `CANCEL_SOON_DAYS`. */
  soon: boolean;
}

export interface ContractSuggestionDto extends ContractMatch {
  /** Stable key of the group (dismissing stores it). */
  key: string;
  name: string;
  provider: string;
  interval: Exclude<ContractInterval, 0>;
  /** Latest amount (positive cents). */
  amount: number;
  yearly: number;
  first: string;
  last: string;
  count: number;
  categoryId: string | null;
  accountId: string;
  bookingIds: string[];
  /** The bookings it was found from, newest first (purpose shortened). */
  bookings: { id: string; date: string; amount: number; counterparty: string; purpose: string }[];
}

export interface ContractsDto {
  contracts: ContractDto[];
  suggestions: ContractSuggestionDto[];
  totals: { monthly: number; yearly: number; count: number };
}

/** A booking as the contract functions need it. */
export interface ContractBooking {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  counterparty: string;
  counterpartyIban: string | null;
  purpose: string;
  transfer: boolean;
  categoryId: string | null;
  contractId: string | null;
}

// ---------- Dates ----------

const lastOfMonth = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).toISOString().slice(0, 10);

// ---------- Matching ----------

/** SEPA direct debit fields in a purpose: mandate reference (MREF) and creditor id (CRED). */
export function sepaRefs(purpose: string): { mandate: string; creditor: string } {
  const field = (name: string) => new RegExp(`(?:^|\\s)${name}:\\s*(\\S+)`).exec(purpose)?.[1] ?? "";
  return { mandate: field("MREF"), creditor: field("CRED") };
}

export const hasConditions = (m: ContractMatch) => !!(m.mandateRef || m.creditorId || m.counterpartyIban || m.counterpartyText || m.purposeText);

/** Whether a booking meets all of a contract's set conditions (outgoing, not a transfer; a contract without conditions matches nothing). */
export function contractMatches(m: ContractMatch & { accountId?: string | null }, b: Pick<ContractBooking, "accountId" | "amount" | "counterparty" | "counterpartyIban" | "purpose" | "transfer">): boolean {
  if (!hasConditions(m) || b.amount >= 0 || b.transfer) return false;
  if (m.accountId && m.accountId !== b.accountId) return false;
  if (m.mandateRef || m.creditorId) {
    const refs = sepaRefs(b.purpose);
    if (m.mandateRef && refs.mandate !== m.mandateRef) return false;
    if (m.creditorId && refs.creditor !== m.creditorId) return false;
  }
  if (m.counterpartyIban && (b.counterpartyIban ?? "").replace(/\s+/g, "").toUpperCase() !== m.counterpartyIban) return false;
  if (m.counterpartyText && !b.counterparty.toLowerCase().includes(m.counterpartyText)) return false;
  if (m.purposeText && !b.purpose.toLowerCase().includes(m.purposeText)) return false;
  const abs = -b.amount;
  if (m.amountMin !== null && abs < m.amountMin) return false;
  if (m.amountMax !== null && abs > m.amountMax) return false;
  return true;
}

// ---------- Detection ----------

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Gaps in days that fit each interval. */
const INTERVAL_GAPS: Record<1 | 3 | 6 | 12, [number, number]> = { 1: [25, 35], 3: [80, 100], 6: [170, 195], 12: [350, 380] };

/**
 * What groups a booking with the others of the same contract, and the conditions that find them:
 * a PayPal debit by its merchant, a SEPA debit by mandate and creditor, else the counterparty.
 */
export function contractGroup(b: Pick<ContractBooking, "counterparty" | "purpose">): { key: string; provider: string; match: ContractMatch } | null {
  const empty: ContractMatch = { mandateRef: "", creditorId: "", counterpartyIban: "", counterpartyText: "", purposeText: "", amountMin: null, amountMax: null };
  const merchant = payee(b);
  if (merchant !== b.counterparty) return { key: `merchant:${norm(merchant)}`, provider: merchant, match: { ...empty, counterpartyText: "paypal", purposeText: norm(merchant) } };
  const { mandate, creditor } = sepaRefs(b.purpose);
  if (mandate) return { key: `mandate:${creditor}:${mandate}`, provider: b.counterparty.trim(), match: { ...empty, mandateRef: mandate, creditorId: creditor } };
  const cp = norm(b.counterparty);
  if (!cp) return null;
  return { key: `counterparty:${cp}`, provider: b.counterparty.trim(), match: { ...empty, counterpartyText: cp } };
}

/** The interval most gaps between the dates (ascending) fit, or null. */
export function rhythm(dates: string[]): 1 | 3 | 6 | 12 | null {
  if (dates.length < 2) return null;
  const gaps = dates.slice(1).map((d, i) => dayNumber(d) - dayNumber(dates[i]!));
  for (const interval of [1, 3, 6, 12] as const) {
    if (dates.length < (interval === 12 ? 2 : 3)) continue;
    const [lo, hi] = INTERVAL_GAPS[interval];
    if (gaps.filter((g) => g >= lo && g <= hi).length >= Math.ceil(gaps.length * 0.75)) return interval;
  }
  return null;
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * 0.2, 100);

const mostCommon = <T>(values: T[]): T | null => {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: T | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
};

/**
 * Contract suggestions from the bookings: per group the bookings with about the same amount as one
 * of the latest ones (within 20 %), when their dates follow an interval and the latest is not
 * overdue by more than half an interval. Groups with a booking already linked to a contract and
 * dismissed keys are left out. Largest yearly sum first.
 */
export function detectContracts(bookings: ContractBooking[], today: string, dismissed: Set<string>): ContractSuggestionDto[] {
  const groups = new Map<string, { provider: string; match: ContractMatch; rows: ContractBooking[] }>();
  const since = addMonths(today, -24);
  for (const b of bookings) {
    if (b.amount >= 0 || b.transfer || b.date < since) continue;
    const g = contractGroup(b);
    if (!g) continue;
    const entry = groups.get(g.key) ?? { provider: g.provider, match: g.match, rows: [] };
    entry.rows.push(b);
    groups.set(g.key, entry);
  }
  const out: ContractSuggestionDto[] = [];
  for (const [groupKey, g] of groups) {
    if (g.rows.some((b) => b.contractId)) continue;
    const rows = [...g.rows].sort((a, b) => (a.date < b.date ? 1 : -1));
    const anchors = [...new Set(rows.slice(0, 5).map((b) => b.amount))];
    for (const anchor of anchors) {
      const subset = rows.filter((b) => near(b.amount, anchor));
      const asc = subset.map((b) => b.date).reverse();
      const interval = rhythm(asc);
      if (!interval) continue;
      const key = `${groupKey}|${interval}`;
      if (dismissed.has(key)) break;
      const last = subset[0]!;
      if (dayNumber(today) - dayNumber(last.date) > INTERVAL_GAPS[interval][1] * 1.5) break;
      const amount = -last.amount;
      // Other bookings in the group (other amounts) → the amount range tells this contract apart
      const mixed = subset.length < rows.length;
      const amounts = subset.map((b) => -b.amount);
      out.push({
        ...g.match,
        ...(mixed ? { amountMin: Math.floor(Math.min(...amounts) * 0.8), amountMax: Math.ceil(Math.max(...amounts) * 1.2) } : {}),
        key,
        name: g.provider,
        provider: g.provider,
        interval,
        amount,
        yearly: Math.round((amount * 12) / interval),
        first: asc[0]!,
        last: last.date,
        count: subset.length,
        categoryId: mostCommon(subset.map((b) => b.categoryId)),
        accountId: mostCommon(subset.map((b) => b.accountId))!,
        bookingIds: subset.map((b) => b.id),
        bookings: subset
          .map((b) => ({ id: b.id, date: b.date, amount: b.amount, counterparty: b.counterparty, purpose: b.purpose.slice(0, 140) }))
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
      });
      break;
    }
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}

// ---------- Derived values ----------

/**
 * When the contract can be cancelled: with notice to the end of a term, the first term end whose
 * deadline (end − notice) is today or later – terms run from the minimum term on in steps of
 * the renewal (monthly without one); to a month's end or any day it is "now", ending after the
 * notice (not before the minimum term). Null without a notice period or once ended.
 */
export function cancellation(
  c: { noticeMonths: number | null; noticeTo: NoticeTo; minTermUntil: string | null; autoRenewMonths: number | null; endDate: string | null },
  today: string,
): Cancellation | null {
  if (c.noticeMonths === null || (c.endDate && c.endDate <= today)) return null;
  const n = c.noticeMonths;
  const result = (cancelBy: string, endsAt: string, deadline: boolean): Cancellation => ({
    cancelBy,
    endsAt,
    deadline,
    soon: deadline && dayNumber(cancelBy) - dayNumber(today) <= CANCEL_SOON_DAYS,
  });
  const termEnd = c.minTermUntil;
  if (c.noticeTo === "term" || (termEnd && addMonths(termEnd, -n) >= today)) {
    if (!termEnd) return null;
    const step = c.autoRenewMonths ?? 1;
    // From the minimum term's end in whole steps; a term ending on a month's last day keeps doing so
    const monthEnds = termEnd === lastOfMonth(termEnd);
    const at = (months: number) => (monthEnds ? lastOfMonth(addMonths(termEnd.slice(0, 8) + "01", months)) : addMonths(termEnd, months));
    let i = 0;
    while (i < 2000 && at(i * step - n) < today) i++;
    return result(at(i * step - n), at(i * step), true);
  }
  const notice = addMonths(today, n);
  let endsAt = c.noticeTo === "month" ? lastOfMonth(notice) : notice;
  if (termEnd && endsAt < termEnd) endsAt = termEnd;
  return result(today, endsAt, false);
}

/**
 * Cost, next payment, missing debit, price change and cancellation of a contract from its linked
 * bookings (newest first). A contract without conditions is entered by hand: it never shows as
 * missing, its next payment counts from the start.
 */
export function contractStatus(
  c: ContractMatch & {
    amount: number;
    interval: number;
    startDate: string | null;
    endDate: string | null;
    archived: boolean;
    noticeMonths: number | null;
    noticeTo: NoticeTo;
    minTermUntil: string | null;
    autoRenewMonths: number | null;
  },
  bookings: { date: string; amount: number }[],
  today: string,
): ContractStatus {
  const ended = c.archived || (!!c.endDate && c.endDate <= today);
  const lastDate = bookings[0]?.date ?? null;
  const yearAgo = addMonths(today, -12);
  const lastYear = -bookings.filter((b) => b.date > yearAgo).reduce((s, b) => s + b.amount, 0);
  const yearly = c.interval > 0 ? Math.round((c.amount * 12) / c.interval) : lastYear;
  const monthly = Math.round(yearly / 12);
  let nextDue: string | null = null;
  let missing = false;
  if (!ended && c.interval > 0) {
    if (hasConditions(c) && lastDate) {
      nextDue = addMonths(lastDate, c.interval);
      missing = dayNumber(today) - dayNumber(nextDue) > Math.round((c.interval * 30) / 3);
    } else if (c.startDate) {
      nextDue = c.startDate;
      for (let i = 0; i < 2000 && nextDue < today; i++) nextDue = addMonths(nextDue, c.interval);
    }
  }
  let priceChange: ContractStatus["priceChange"] = null;
  if (!ended && c.interval > 0 && bookings.length) {
    const latest = -bookings[0]!.amount;
    // Monthly and quarterly debits must agree twice in a row (one-off corrections stay out)
    const confirmed = c.interval >= 6 || (bookings.length >= 2 && -bookings[1]!.amount === latest);
    if (latest !== c.amount && confirmed) priceChange = { date: bookings[0]!.date, from: c.amount, to: latest };
  }
  return { monthly, yearly, lastDate, nextDue, missing, priceChange, cancellation: ended ? null : cancellation(c, today) };
}

/**
 * The price history read from a contract's bookings (any order): runs of the same amount, oldest
 * first; a run counts from two bookings (half-yearly and yearly ones: from one), so a single
 * correction or extra charge does not start a price. Irregular contracts have none.
 */
export function priceSteps(bookings: { date: string; amount: number }[], interval: number): { fromDate: string; amount: number }[] {
  if (interval <= 0) return [];
  const asc = [...bookings].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const runs: { fromDate: string; amount: number; n: number }[] = [];
  for (const b of asc) {
    const last = runs.at(-1);
    if (last && last.amount === -b.amount) last.n++;
    else runs.push({ fromDate: b.date, amount: -b.amount, n: 1 });
  }
  const steps: { fromDate: string; amount: number }[] = [];
  for (const r of runs.filter((r) => r.n >= (interval >= 6 ? 1 : 2))) {
    if (steps.at(-1)?.amount !== r.amount) steps.push({ fromDate: r.fromDate, amount: r.amount });
  }
  return steps;
}

/** Sums over running contracts (not archived, not ended). */
export function contractTotals(contracts: Pick<ContractDto, "archived" | "endDate" | "status">[], today: string) {
  const running = contracts.filter((c) => !c.archived && !(c.endDate && c.endDate <= today));
  return { monthly: running.reduce((s, c) => s + c.status.monthly, 0), yearly: running.reduce((s, c) => s + c.status.yearly, 0), count: running.length };
}
