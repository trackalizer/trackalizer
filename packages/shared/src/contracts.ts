import { z } from "zod";
import { payee } from "./budget.ts";
import { dayNumber, isValidDay } from "./calendar.ts";
import { addMonths } from "./vehicles.ts";

/*
 * Contracts: running contracts with outgoing money (insurance, phone, subscriptions …), found from
 * recurring bookings and kept as records of their own. Amounts are positive cents per interval.
 */

export const CONTRACT_KINDS = ["housing", "insurance", "telecom", "energy", "subscription", "hosting", "membership", "donation", "loan", "tax", "other"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];
/** Months between payments; 0 = irregular. */
export const CONTRACT_INTERVALS = [1, 3, 6, 12, 0] as const;
export type ContractInterval = (typeof CONTRACT_INTERVALS)[number];
/** What the notice period runs to: the end of the (minimum or renewed) term, the end of a month, or any day. */
export const NOTICE_TO = ["term", "month", "any"] as const;
export type NoticeTo = (typeof NOTICE_TO)[number];

/** Days before a cancellation deadline or a contract's end from which it is shown as coming up. */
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
    /** Per month in retirement, in today's money: null = as today, 0 = ends. */
    retirementMonthly: z.number().int().min(0).max(100_000_000).nullable().default(null),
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
/** A price from a day; `fromBooking`: confirms a debit, which replaces the price planned for that payment. */
export const contractPriceInputSchema = z.object({ date: day, amount: positiveCents, fromBooking: z.boolean().default(false) });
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

/** Where a price comes from: a later day (planned), a linked debit of that day and amount, or by hand. */
export const PRICE_SOURCES = ["planned", "booking", "manual"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export interface ContractPriceDto {
  id: string;
  fromDate: string;
  amount: number;
  source: PriceSource;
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
  /** Cents per month expected in retirement (null = as today, 0 = ends). */
  retirementMonthly: number | null;
  minTermUntil: string | null;
  noticeMonths: number | null;
  noticeTo: NoticeTo;
  autoRenewMonths: number | null;
  contractNumber: string;
  notes: string;
  archived: boolean;
  /** Confirmed prices, newest first. */
  prices: ContractPriceDto[];
  /** Linked bookings, newest first (the last 24); a part of a split booking with its amount and `splitId`. */
  bookings: { id: string; date: string; amount: number; accountId: string; splitId?: string }[];
  bookingCount: number;
  status: ContractStatus;
}

export interface ContractStatus {
  /** Cents per month and in the next twelve months, at most to the contract's end (irregular: from the bookings of the last 12 months). */
  monthly: number;
  yearly: number;
  lastDate: string | null;
  /** The next payment expected (null: irregular, ended, or nothing to go by). */
  nextDue: string | null;
  /** Expected but not booked (overdue by more than a third of the interval). */
  missing: boolean;
  /** The latest bookings differ from the contract's amount – waits for confirmation. */
  priceChange: { date: string; from: number; to: number } | null;
  /** A price planned from a later day (e.g. after a cheaper first year); `soon` within `CANCEL_SOON_DAYS`. */
  upcomingPrice: { date: string; from: number; to: number; soon: boolean } | null;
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
  /** Whole bookings to link on taking it over (parts of split bookings are found by the conditions). */
  bookingIds: string[];
  /** The bookings it was found from, newest first (purpose shortened); a part of a split booking with its note as purpose and `splitId`. */
  bookings: { id: string; date: string; amount: number; counterparty: string; purpose: string; splitId?: string }[];
}

export interface ContractsDto {
  contracts: ContractDto[];
  suggestions: ContractSuggestionDto[];
  /** Suggestions the user hid that would show otherwise; those taken over are linked and not here. */
  dismissed: ContractSuggestionDto[];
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
  /** Its split parts, if any. */
  parts?: ContractPart[];
}

/** A part of a split booking: a collective debit lists its contracts, each part notes one. */
export interface ContractPart {
  id: string;
  amount: number;
  note: string;
  transfer: boolean;
  categoryId: string | null;
  contractId: string | null;
}

// ---------- Dates ----------

const lastOfMonth = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).toISOString().slice(0, 10);

// ---------- Matching ----------

const compact = (s: string) => s.replace(/\s+/g, "");

// Banks send the purpose in lines of fixed length; joined with spaces, a space may tear any value or label
const label = (names: string[]) => new RegExp(`(?:^|\\s)(?:${names.map((n) => [...n].join("\\s?")).join("|")})\\s?:`);
const MANDATE = label(["MREF"]);
const CREDITOR = label(["CRED"]);
const ANY_LABEL = label(["EREF", "KREF", "MREF", "CRED", "DEBT", "SVWZ", "ABWA", "ABWE", "IBAN", "BIC"]);

/** A labelled value in a purpose: `value` up to the next label without spaces (without a next label: the first word), and its first word. */
function sepaField(purpose: string, name: RegExp): { value: string; first: string } {
  const at = name.exec(purpose);
  if (!at) return { value: "", first: "" };
  const rest = purpose.slice(at.index + at[0].length);
  const end = ANY_LABEL.exec(rest);
  const first = /\S+/.exec(end ? rest.slice(0, end.index) : rest)?.[0] ?? "";
  return { value: end ? compact(rest.slice(0, end.index)) : first, first };
}

/** SEPA direct debit fields in a purpose, without spaces: mandate reference (MREF) and creditor id (CRED). */
export function sepaRefs(purpose: string): { mandate: string; creditor: string } {
  return { mandate: sepaField(purpose, MANDATE).value, creditor: sepaField(purpose, CREDITOR).value };
}

/** The first word alone counts too: contracts may hold only that of a mandate reference with spaces. */
function hasRef(purpose: string, name: RegExp, wanted: string): boolean {
  const { value, first } = sepaField(purpose, name);
  return value === compact(wanted) || first === wanted;
}

export const hasConditions = (m: ContractMatch) => !!(m.mandateRef || m.creditorId || m.counterpartyIban || m.counterpartyText || m.purposeText);

/**
 * Whether a booking meets all of a contract's set conditions (outgoing, not a transfer; a contract
 * without conditions matches nothing). `text` is what the purpose condition looks at (a part: its note).
 */
export function contractMatches(
  m: ContractMatch & { accountId?: string | null },
  b: Pick<ContractBooking, "accountId" | "amount" | "counterparty" | "counterpartyIban" | "purpose" | "transfer">,
  text = b.purpose,
): boolean {
  if (!hasConditions(m) || b.amount >= 0 || b.transfer) return false;
  if (m.accountId && m.accountId !== b.accountId) return false;
  if (m.mandateRef && !hasRef(b.purpose, MANDATE, m.mandateRef)) return false;
  if (m.creditorId && !hasRef(b.purpose, CREDITOR, m.creditorId)) return false;
  if (m.counterpartyIban && (b.counterpartyIban ?? "").replace(/\s+/g, "").toUpperCase() !== m.counterpartyIban) return false;
  if (m.counterpartyText && !b.counterparty.toLowerCase().includes(m.counterpartyText)) return false;
  if (m.purposeText && !norm(text).includes(norm(m.purposeText))) return false;
  const abs = -b.amount;
  if (m.amountMin !== null && abs < m.amountMin) return false;
  if (m.amountMax !== null && abs > m.amountMax) return false;
  return true;
}

/**
 * Whether a part of a split booking belongs to a contract: the booking meets the conditions, with
 * the part's amount and its note in place of the purpose – so only a contract with a purpose text
 * can take a part.
 */
export function partMatches(m: ContractMatch & { accountId?: string | null }, b: Parameters<typeof contractMatches>[1], part: Pick<ContractPart, "amount" | "note" | "transfer">): boolean {
  return !!m.purposeText && contractMatches(m, { ...b, amount: part.amount, transfer: b.transfer || part.transfer }, part.note);
}

/**
 * Where a booking belongs: the contract of each part, when at least one part of a split booking
 * matches one (parts with a note only), else the contract of the whole booking. The first matching
 * contract in `contracts` wins.
 */
export function matchBooking<C extends ContractMatch & { id: string; accountId?: string | null }>(contracts: C[], b: ContractBooking): { contractId: string | null; parts: Map<string, string | null> } {
  const parts = new Map<string, string | null>();
  for (const p of b.parts ?? []) parts.set(p.id, p.note.trim() ? (contracts.find((c) => partMatches(c, b, p))?.id ?? null) : null);
  if ([...parts.values()].some(Boolean)) return { contractId: null, parts };
  for (const id of parts.keys()) parts.set(id, null);
  return { contractId: contracts.find((c) => contractMatches(c, b))?.id ?? null, parts };
}

// ---------- Detection ----------

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Gaps in days that fit each interval. */
const INTERVAL_GAPS: Record<1 | 3 | 6 | 12, [number, number]> = { 1: [25, 35], 3: [80, 100], 6: [170, 195], 12: [350, 380] };

/**
 * The leading words of a purpose up to the first one with a digit ("Abschluss per 31.01.2026" →
 * "Abschluss per"), when one of them has at least four letters; else empty.
 */
function purposeStem(purpose: string): string {
  const words: string[] = [];
  for (const w of purpose.trim().split(/\s+/)) {
    if (!w || /\d/.test(w) || words.length === 4) break;
    words.push(w);
  }
  return words.some((w) => /\p{L}{4}/u.test(w)) ? words.join(" ") : "";
}

/**
 * What groups a booking with the others of the same contract, and the conditions that find them:
 * a PayPal debit by its merchant, a SEPA debit by mandate and creditor, else the counterparty;
 * without a counterparty (a bank's own fee) by the leading words of the purpose.
 */
export function contractGroup(b: Pick<ContractBooking, "counterparty" | "purpose">): { key: string; provider: string; match: ContractMatch } | null {
  const empty: ContractMatch = { mandateRef: "", creditorId: "", counterpartyIban: "", counterpartyText: "", purposeText: "", amountMin: null, amountMax: null };
  const merchant = payee(b);
  if (merchant !== b.counterparty) return { key: `merchant:${norm(merchant)}`, provider: merchant, match: { ...empty, counterpartyText: "paypal", purposeText: norm(merchant) } };
  const { mandate, creditor } = sepaRefs(b.purpose);
  if (mandate) return { key: `mandate:${creditor}:${mandate}`, provider: b.counterparty.trim(), match: { ...empty, mandateRef: mandate, creditorId: creditor } };
  const cp = norm(b.counterparty);
  if (cp) return { key: `counterparty:${cp}`, provider: b.counterparty.trim(), match: { ...empty, counterpartyText: cp } };
  const stem = purposeStem(b.purpose);
  return stem ? { key: `purpose:${norm(stem)}`, provider: stem, match: { ...empty, purposeText: norm(stem) } } : null;
}

/**
 * A contract drafted from one booking (the "new contract" button of a booking): its group's
 * conditions, its amount monthly, its category and account. Without a mandate an amount range keeps
 * other payments to the same counterparty out, as for suggestions.
 */
export function suggestionFromBooking(b: Pick<ContractBooking, "id" | "date" | "amount" | "counterparty" | "purpose" | "categoryId" | "accountId">): ContractSuggestionDto | null {
  const g = contractGroup(b);
  if (!g || b.amount >= 0) return null;
  const amount = -b.amount;
  const range = g.match.mandateRef ? {} : { amountMin: Math.floor(amount * 0.8), amountMax: Math.ceil(amount * 1.2) };
  return { ...g.match, ...range, key: "", name: g.provider, provider: g.provider, interval: 1, amount, yearly: amount * 12, first: b.date, last: b.date, count: 1, categoryId: b.categoryId, accountId: b.accountId, bookingIds: [b.id], bookings: [] };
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

/**
 * The longest run of dates (ascending) whose steps each fit one interval, skipping dates between
 * them: the yearly debits among purchases of the same amount. Null without a run of three (two
 * for a year).
 */
export function rhythmRun(dates: string[]): { interval: 1 | 3 | 6 | 12; dates: string[] } | null {
  for (const interval of [1, 3, 6, 12] as const) {
    const [lo, hi] = INTERVAL_GAPS[interval];
    let best: string[] = [];
    for (let i = 0; i < dates.length; i++) {
      const run = [dates[i]!];
      for (const d of dates.slice(i + 1)) {
        const gap = dayNumber(d) - dayNumber(run[run.length - 1]!);
        if (gap >= lo && gap <= hi) run.push(d);
      }
      if (run.length > best.length) best = run;
    }
    if (best.length >= (interval === 12 ? 2 : 3)) return { interval, dates: best };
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
 * of the latest ones (within 20 %), or with exactly an amount that comes more than once, when
 * their dates follow an interval and the latest is not
 * overdue by more than half an interval; a SEPA mandate group also with all its debits, whatever
 * their amounts (a premium that rises faster than 20 %). Groups with a booking already linked to a contract
 * are left out. Largest yearly sum first.
 */
export function detectContracts(bookings: ContractBooking[], today: string): ContractSuggestionDto[] {
  type Unit = ContractBooking & { splitId?: string };
  const groups = new Map<string, { provider: string; name: string; match: ContractMatch; rows: Unit[] }>();
  const add = (key: string, provider: string, name: string, match: ContractMatch, u: Unit) => {
    const entry = groups.get(key) ?? { provider, name, match, rows: [] };
    entry.rows.push(u);
    groups.set(key, entry);
  };
  const since = addMonths(today, -24);
  // A split booking counts by its noted parts (a collective debit: one part per contract); the
  // notes of a group also take its whole bookings whose purpose names them
  const notes = new Map<string, Map<string, string>>();
  const whole: { b: ContractBooking; g: NonNullable<ReturnType<typeof contractGroup>> }[] = [];
  for (const b of bookings) {
    // Partly a transfer between own accounts (a savings plan order with its fee split off): no contract
    if (b.amount >= 0 || b.transfer || b.date < since || b.parts?.some((p) => p.transfer)) continue;
    const g = contractGroup(b);
    if (!g) continue;
    const parts = (b.parts ?? []).filter((p) => p.note.trim() && p.amount < 0 && !p.transfer);
    if (!parts.length) {
      whole.push({ b, g });
      continue;
    }
    for (const p of parts) {
      const note = norm(p.note);
      const known = notes.get(g.key) ?? new Map<string, string>();
      known.set(note, p.note.trim());
      notes.set(g.key, known);
      const unit: Unit = { ...b, amount: p.amount, categoryId: p.categoryId, contractId: p.contractId ?? b.contractId, purpose: p.note.trim(), splitId: p.id };
      add(`${g.key}|note:${note}`, g.provider, p.note.trim(), { ...g.match, purposeText: note }, unit);
    }
  }
  for (const { b, g } of whole) {
    const purpose = norm(b.purpose);
    const note = [...(notes.get(g.key)?.keys() ?? [])].sort((x, y) => y.length - x.length).find((n) => purpose.includes(n));
    if (note) add(`${g.key}|note:${note}`, g.provider, notes.get(g.key)!.get(note)!, { ...g.match, purposeText: note }, b);
    else add(g.key, g.provider, g.provider, g.match, b);
  }
  const out: ContractSuggestionDto[] = [];
  for (const [groupKey, g] of groups) {
    if (g.rows.some((b) => b.contractId)) continue;
    const rows = [...g.rows].sort((a, b) => (a.date < b.date ? 1 : -1));
    const anchors = [...new Set(rows.slice(0, 5).map((b) => b.amount))];
    // A subset of the group as a suggestion: undefined without a rhythm, null when
    // overdue (the group's contract has ended), else the suggestion
    const suggest = (subset: Unit[], key: string, exact?: number): ContractSuggestionDto | null | undefined => {
      let asc = subset.map((b) => b.date).reverse();
      let interval = rhythm(asc);
      // Of an exact amount only the run that keeps the rhythm, without purchases of that amount
      if (exact !== undefined) {
        const run = rhythmRun(asc);
        if (run) {
          interval = run.interval;
          const keep = new Set(run.dates);
          subset = subset.filter((b) => keep.has(b.date));
          asc = run.dates;
        }
      }
      if (!interval) return undefined;
      const last = subset[0]!;
      if (dayNumber(today) - dayNumber(last.date) > INTERVAL_GAPS[interval][1] * 1.5) return null;
      const amount = -last.amount;
      // An amount range tells this contract apart from other bookings in the group – and, without a
      // mandate, from older ones with the same counterparty or merchant that matching would also find
      const mixed = subset.length < rows.length || !g.match.mandateRef;
      const amounts = subset.map((b) => -b.amount);
      const range = exact !== undefined ? { amountMin: exact, amountMax: exact } : mixed ? { amountMin: Math.floor(Math.min(...amounts) * 0.8), amountMax: Math.ceil(Math.max(...amounts) * 1.2) } : {};
      return {
        ...g.match,
        ...range,
        key: `${key}|${interval}`,
        name: g.name,
        provider: g.provider,
        interval,
        amount,
        yearly: Math.round((amount * 12) / interval),
        first: asc[0]!,
        last: last.date,
        count: subset.length,
        categoryId: mostCommon(subset.map((b) => b.categoryId)),
        accountId: mostCommon(subset.map((b) => b.accountId))!,
        bookingIds: subset.filter((b) => !b.splitId).map((b) => b.id),
        bookings: subset
          .map((b) => ({ id: b.id, date: b.date, amount: b.amount, counterparty: b.counterparty, purpose: b.purpose.slice(0, 140), ...(b.splitId ? { splitId: b.splitId } : {}) }))
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
      };
    };
    const subsets = anchors.map((anchor) => rows.filter((b) => near(b.amount, anchor)));
    // One mandate is one contract: when no amount band has a rhythm (a premium raised by more than
    // the band, e.g. a pet insurance going up each year), all its debits together may still have one
    if (g.match.mandateRef) subsets.push(rows);
    // The first subset with a rhythm decides the group's contract
    let taken = new Set<Unit>();
    for (const subset of subsets) {
      const s = suggest(subset, groupKey);
      if (s === undefined) continue;
      if (s) out.push(s);
      taken = new Set(subset);
      break;
    }
    // Besides it, an amount that comes again to the cent, outside that contract: a yearly
    // fee in a group with many other payments (a shop's subscription on its shopping mandate, a
    // bank's card fee next to its savings plans). Only debits of exactly that amount count, as a
    // band would take the purchases around it.
    const counts = new Map<number, number>();
    for (const b of rows) counts.set(b.amount, (counts.get(b.amount) ?? 0) + 1);
    for (const [amount, count] of counts) {
      const same = rows.filter((b) => b.amount === amount);
      if (count < 2 || same.some((b) => taken.has(b))) continue;
      const s = suggest(
        same,
        `${groupKey}|amount:${-amount}`,
        -amount,
      );
      if (s) out.push(s);
    }
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}

// ---------- Derived values ----------

/**
 * When the contract can be cancelled: with notice to the end of a term, the first term end whose
 * deadline (end − notice) is today or later – terms run from the minimum term on in steps of
 * the renewal (monthly without one); to a month's end or any day it is "now", ending after the
 * notice (not before the start or the minimum term). Null without a notice period, once ended, or
 * when the contract ends by then anyway (cancelled: its end date is set).
 */
export function cancellation(
  c: { noticeMonths: number | null; noticeTo: NoticeTo; minTermUntil: string | null; autoRenewMonths: number | null; startDate: string | null; endDate: string | null },
  today: string,
): Cancellation | null {
  if (c.noticeMonths === null || (c.endDate && c.endDate <= today)) return null;
  const n = c.noticeMonths;
  const result = (cancelBy: string, endsAt: string, deadline: boolean): Cancellation | null =>
    c.endDate && endsAt >= c.endDate
      ? null
      : { cancelBy, endsAt, deadline, soon: deadline && dayNumber(cancelBy) - dayNumber(today) <= CANCEL_SOON_DAYS };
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
  const earliest = c.startDate && c.startDate > notice ? c.startDate : notice;
  let endsAt = c.noticeTo === "month" ? lastOfMonth(earliest) : earliest;
  if (termEnd && endsAt < termEnd) endsAt = termEnd;
  return result(today, endsAt, false);
}

/**
 * Cost, next payment, missing debit, price change and cancellation of a contract from its linked
 * bookings (newest first). A contract without conditions is entered by hand: it never shows as
 * missing, its next payment counts from the end of its minimum term (paid ahead until then) and its
 * renewals or, without a term, from the start.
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
  prices: { fromDate: string; amount: number }[] = [],
): ContractStatus {
  const ended = c.archived || (!!c.endDate && c.endDate <= today);
  // A credit linked by hand (a refund) is no payment: it only lowers an irregular contract's cost
  const debits = bookings.filter((b) => b.amount < 0);
  const lastDate = debits[0]?.date ?? null;
  const yearAgo = addMonths(today, -12);
  const lastYear = -bookings.filter((b) => b.date > yearAgo).reduce((s, b) => s + b.amount, 0);
  const planned = ended || c.interval <= 0 ? undefined : upcomingPrice(prices, today, c.amount);
  // Per month the price of today; per year the next twelve months: a planned price from its day on,
  // and only up to the contract's end
  const shareUntil = (date: string) => Math.min(1, Math.max(0, (dayNumber(date) - dayNumber(today)) / 365));
  const total = c.endDate && !ended ? shareUntil(c.endDate) : 1;
  const share = planned ? Math.min(total, shareUntil(planned.fromDate)) : total;
  const yearly = c.interval > 0 ? Math.round(((c.amount * share + (planned?.amount ?? 0) * (total - share)) * 12) / c.interval) : lastYear;
  const monthly = c.interval > 0 ? Math.round(c.amount / c.interval) : Math.round(lastYear / 12);
  let nextDue: string | null = null;
  let missing = false;
  if (!ended && c.interval > 0) {
    if (hasConditions(c) && lastDate) {
      nextDue = addMonths(lastDate, c.interval);
      missing = dayNumber(today) - dayNumber(nextDue) > Math.round((c.interval * 30) / 3);
    } else if (!hasConditions(c) && c.minTermUntil && c.autoRenewMonths) {
      // Kept by hand with a term (e.g. a domain paid ahead): due when the term ends, then per renewal
      nextDue = c.minTermUntil;
      for (let i = 0; i < 2000 && nextDue < today; i++) nextDue = addMonths(nextDue, c.autoRenewMonths);
    } else if (c.startDate) {
      nextDue = c.startDate;
      for (let i = 0; i < 2000 && nextDue < today; i++) nextDue = addMonths(nextDue, c.interval);
    }
  }
  // The period from the end on is not paid for any more
  if (nextDue && c.endDate && nextDue >= c.endDate) nextDue = null;
  let priceChange: ContractStatus["priceChange"] = null;
  if (!ended && c.interval > 0 && debits.length) {
    const latest = -debits[0]!.amount;
    // Monthly and quarterly debits must agree twice in a row (one-off corrections stay out)
    const confirmed = c.interval >= 6 || (debits.length >= 2 && -debits[1]!.amount === latest);
    // A debit at the planned price (a little early) is no surprise
    if (latest !== c.amount && confirmed && latest !== planned?.amount) priceChange = { date: debits[0]!.date, from: c.amount, to: latest };
  }
  const upcoming = planned ? { date: planned.fromDate, from: c.amount, to: planned.amount, soon: dayNumber(planned.fromDate) - dayNumber(today) <= CANCEL_SOON_DAYS } : null;
  return { monthly, yearly, lastDate, nextDue, missing, priceChange, upcomingPrice: upcoming, cancellation: ended ? null : cancellation(c, today) };
}

/** The price of a day: the latest one from that day or before (null without any). */
export function priceOn<P extends { fromDate: string; amount: number }>(prices: P[], day: string): P | null {
  let best: P | null = null;
  for (const p of prices) if (p.fromDate <= day && (!best || p.fromDate > best.fromDate)) best = p;
  return best;
}

type Debit = { date: string; amount: number };

/** Days a debit may lie from the day of its price: half the longest gap of the interval. */
const priceWindow = (interval: number) => (interval === 1 || interval === 3 || interval === 6 || interval === 12 ? Math.round(INTERVAL_GAPS[interval][1] / 2) : 0);

const bookedOn = (p: { fromDate: string; amount: number }, debits: Debit[]) => debits.some((b) => b.date === p.fromDate && -b.amount === p.amount);

export function priceSource(p: { fromDate: string; amount: number }, debits: Debit[], today: string): PriceSource {
  if (p.fromDate > today) return "planned";
  return bookedOn(p, debits) ? "booking" : "manual";
}

/**
 * Prices a debit has come for: a price not yet booked on its own day whose amount was debited
 * within half an interval of that day moves to the day of that debit (a planned raise, debited two
 * days later, becomes the price of that debit). The moves, by price id.
 */
export function settledPrices<P extends { id: string; fromDate: string; amount: number }>(prices: P[], debits: Debit[], interval: number): { id: string; fromDate: string }[] {
  const window = priceWindow(interval);
  if (!window) return [];
  const taken = new Set(prices.map((p) => p.fromDate));
  const moves: { id: string; fromDate: string }[] = [];
  for (const p of prices) {
    if (bookedOn(p, debits)) continue;
    const hit = debits
      .filter((b) => -b.amount === p.amount && Math.abs(dayNumber(b.date) - dayNumber(p.fromDate)) <= window && !taken.has(b.date))
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    if (!hit) continue;
    taken.delete(p.fromDate);
    taken.add(hit.date);
    moves.push({ id: p.id, fromDate: hit.date });
  }
  return moves;
}

/**
 * The prices a confirmed debit replaces: those within half an interval of its day that no debit
 * has confirmed (the price planned for this payment, which came at another amount).
 */
export function replacedByDebit<P extends { id: string; fromDate: string; amount: number }>(prices: P[], debits: Debit[], interval: number, date: string): P[] {
  const window = priceWindow(interval);
  return prices.filter((p) => p.fromDate !== date && Math.abs(dayNumber(p.fromDate) - dayNumber(date)) <= window && !bookedOn(p, debits));
}

/** The next price planned after `today` that differs from the current amount. */
export function upcomingPrice<P extends { fromDate: string; amount: number }>(prices: P[], today: string, current: number): P | undefined {
  return prices.filter((p) => p.fromDate > today).sort((a, b) => (a.fromDate < b.fromDate ? -1 : 1)).find((p) => p.amount !== current);
}

/** An amount range (when the contract has one) widened to take a price of `amount` (±20 %). */
export function widenRange(m: Pick<ContractMatch, "amountMin" | "amountMax">, amount: number): Pick<ContractMatch, "amountMin" | "amountMax"> {
  return {
    amountMin: m.amountMin === null ? null : Math.min(m.amountMin, Math.floor(amount * 0.8)),
    amountMax: m.amountMax === null ? null : Math.max(m.amountMax, Math.ceil(amount * 1.2)),
  };
}

/**
 * The price history read from a contract's bookings (any order): runs of the same amount, oldest
 * first; a run counts from two bookings (half-yearly and yearly ones: from one), so a single
 * correction or extra charge does not start a price; credits are left out. Irregular contracts have none.
 */
export function priceSteps(bookings: { date: string; amount: number }[], interval: number, current?: number): { fromDate: string; amount: number }[] {
  if (interval <= 0) return [];
  const asc = bookings.filter((b) => b.amount < 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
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
  // The latest bookings at the contract's current price start it, even when there is only one so far
  const latest = runs.at(-1);
  if (current !== undefined && latest?.amount === current && steps.at(-1)?.amount !== current) steps.push({ fromDate: latest.fromDate, amount: current });
  return steps;
}

/** Running contracts whose end date is within the next 60 days (`CANCEL_SOON_DAYS`), the earliest first. */
export function endingSoon<C extends Pick<ContractDto, "archived" | "endDate">>(contracts: C[], today: string): (C & { endDate: string })[] {
  return contracts
    .filter((c): c is C & { endDate: string } => !c.archived && !!c.endDate && c.endDate > today && dayNumber(c.endDate) - dayNumber(today) <= CANCEL_SOON_DAYS)
    .sort((a, b) => a.endDate.localeCompare(b.endDate));
}

/** Sums over running contracts (not archived, not ended). */
export function contractTotals(contracts: Pick<ContractDto, "archived" | "endDate" | "status">[], today: string) {
  const running = contracts.filter((c) => !c.archived && !(c.endDate && c.endDate <= today));
  return { monthly: running.reduce((s, c) => s + c.status.monthly, 0), yearly: running.reduce((s, c) => s + c.status.yearly, 0), count: running.length };
}
