import { z } from "zod";
import { isValidDay } from "./calendar.ts";
import { parseCsv, securitiesFee } from "./budget.ts";

/*
 * Depots: transactions per depot (from a broker export), holdings computed from them. Shares and
 * prices are integers in millionths, money in cents.
 */

export const PORTFOLIO_BROKERS = ["scalable", "dkb", "other"] as const;
export type PortfolioBroker = (typeof PORTFOLIO_BROKERS)[number];

/**
 * "retirement" = the subsidised German Altersvorsorgedepot (from 2027): its income is not taxed
 * while saving, only the payouts later, so it takes no part in the saver's allowance, the exemption
 * orders and the advance lump sum.
 */
export const PORTFOLIO_KINDS = ["standard", "retirement"] as const;
export type PortfolioKind = (typeof PORTFOLIO_KINDS)[number];

export const PORTFOLIO_TX_TYPES = ["buy", "sell", "dividend", "fee", "deposit", "withdrawal", "corporate", "transfer", "snapshot"] as const;
export type PortfolioTxType = (typeof PORTFOLIO_TX_TYPES)[number];

/** Millionths: shares and prices. */
export const MICRO = 1_000_000;

const daySchema = z.string().refine(isValidDay, { message: "invalid_input" });
const isinSchema = z.string().regex(/^[A-Z]{2}[A-Z0-9]{9}\d$/, { message: "invalid_input" });

export const portfolioInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  broker: z.enum(PORTFOLIO_BROKERS).default("other"),
  kind: z.enum(PORTFOLIO_KINDS).default("standard"),
  /** Digits only; null = none. */
  accountNumber: z
    .string()
    .trim()
    .max(40)
    .transform((v) => v.replace(/\D/g, "") || null)
    .nullable()
    .default(null),
  cashAccountId: z.string().nullable().default(null),
  /** Retirement depot: the savings rate per month in cents; null = not given. */
  monthlyContribution: z.number().int().positive().max(100_000_000).nullable().default(null),
  archived: z.boolean().default(false),
});
export type PortfolioInput = z.input<typeof portfolioInputSchema>;

export const securityPriceInputSchema = z.object({ isin: isinSchema, date: daySchema, price: z.number().int().positive() });
export type SecurityPriceInput = z.input<typeof securityPriceInputSchema>;
/** Deletes the caller's own prices of a security on a day. */
export const securityPriceDeleteSchema = z.object({ isin: isinSchema, date: daySchema });

/**
 * Where a price came from, best first: entered by hand, a DKB depot export, written through MCP
 * (read from Scalable), fetched from Lang & Schwarz, fetched from Tradegate (fallback). On a day
 * with several, the depots use the best one; the fetched ones are checked against the others.
 */
export const SECURITY_PRICE_SOURCES = ["manual", "dkb", "mcp", "lstc", "tradegate"] as const;
export type SecurityPriceSource = (typeof SECURITY_PRICE_SOURCES)[number];
/** Prices fetched automatically from an exchange. */
export const FETCHED_PRICE_SOURCES: readonly SecurityPriceSource[] = ["lstc", "tradegate"];
/** A fetched price this far off the broker's price on the same day is flagged (exchanges differ a little). */
export const PRICE_DEVIATION_LIMIT = 0.015;

/** Rank of a source (lower = better); unknown sources rank last. */
export function priceSourceRank(source: string): number {
  const i = SECURITY_PRICE_SOURCES.indexOf(source as SecurityPriceSource);
  return i < 0 ? SECURITY_PRICE_SOURCES.length : i;
}

/** The best price of each day out of prices from several sources, sorted by day. */
export function bestPrices<T extends { date: string; price: number; source: string }>(rows: T[]): T[] {
  const best = new Map<string, T>();
  for (const r of rows) {
    const b = best.get(r.date);
    if (!b || priceSourceRank(r.source) < priceSourceRank(b.source)) best.set(r.date, r);
  }
  return [...best.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** A fetched price compared with the broker's (or one entered by hand) of the same day. */
export interface PriceCheckDto {
  date: string;
  /** Millionths of EUR. */
  reference: number;
  referenceSource: SecurityPriceSource;
  fetched: number;
  fetchedSource: SecurityPriceSource;
  /** fetched / reference − 1, e.g. −0.004. */
  deviation: number;
  /** Beyond PRICE_DEVIATION_LIMIT. */
  flagged: boolean;
}

/** Compares, for every day with both, the best fetched price with the best other one; oldest first. */
export function priceChecks(rows: { date: string; price: number; source: string }[]): PriceCheckDto[] {
  const days = new Map<string, { ref?: { price: number; source: string }; fetched?: { price: number; source: string } }>();
  for (const r of rows) {
    const fetched = FETCHED_PRICE_SOURCES.includes(r.source as SecurityPriceSource);
    const d = days.get(r.date) ?? {};
    const key = fetched ? "fetched" : "ref";
    const cur = d[key];
    if (!cur || priceSourceRank(r.source) < priceSourceRank(cur.source)) d[key] = { price: r.price, source: r.source };
    days.set(r.date, d);
  }
  const out: PriceCheckDto[] = [];
  for (const [date, d] of days) {
    if (!d.ref || !d.fetched) continue;
    const deviation = Math.round((d.fetched.price / d.ref.price - 1) * 10000) / 10000;
    out.push({
      date,
      reference: d.ref.price,
      referenceSource: d.ref.source as SecurityPriceSource,
      fetched: d.fetched.price,
      fetchedSource: d.fetched.source as SecurityPriceSource,
      deviation,
      flagged: Math.abs(deviation) > PRICE_DEVIATION_LIMIT,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Fetched histories are adjusted for capital measures (rights issues, splits the depot did not go
 * through as such) – before such a day their prices are a fraction of what was quoted then. The
 * broker's prices (by hand, DKB, Scalable) anchor them: when the fetched price is this far off a
 * broker's price of the same day, the history there is taken as adjusted. Small gaps are just
 * different exchanges and times (US results after the close) and stay.
 */
export const PRICE_ADJUSTMENT_LIMIT = 0.05;

/**
 * Aligns fetched prices to the broker's: between two broker prices that both show the same
 * adjustment (ratios within 1 %), fetched days are scaled by the ratio (interpolated); where only
 * one side shows one, or they differ (the measure took effect in between, on an unknown day), the
 * fetched days are left out – the broker's prices carry the depot there. Returns the rows to use.
 */
export function anchorFetchedPrices<T extends { date: string; price: number; source: string }>(rows: T[]): { rows: T[]; scaled: number; dropped: number } {
  const isFetched = (r: T) => FETCHED_PRICE_SOURCES.includes(r.source as SecurityPriceSource);
  const fetched = bestPrices(rows.filter(isFetched));
  const refs = bestPrices(rows.filter((r) => !isFetched(r)));
  if (!fetched.length || !refs.length) return { rows, scaled: 0, dropped: 0 };
  // Ratio broker / fetched on each broker day (the fetched price of that day or up to 4 days before)
  const anchors: { date: string; ratio: number }[] = [];
  let j = 0;
  for (const r of refs) {
    while (j + 1 < fetched.length && fetched[j + 1]!.date <= r.date) j++;
    const f = fetched[j]!;
    if (f.date > r.date || Date.parse(r.date) - Date.parse(f.date) > 4 * 86_400_000) continue;
    anchors.push({ date: r.date, ratio: r.price / f.price });
  }
  if (!anchors.some((a) => Math.abs(a.ratio - 1) > PRICE_ADJUSTMENT_LIMIT)) return { rows, scaled: 0, dropped: 0 };
  const off = (a: { ratio: number } | undefined) => !!a && Math.abs(a.ratio - 1) > PRICE_ADJUSTMENT_LIMIT;
  const adjusted = new Map<T, T | null>();
  let k = 0;
  let scaled = 0;
  let dropped = 0;
  for (const f of fetched) {
    while (k < anchors.length && anchors[k]!.date <= f.date) k++;
    const before = anchors[k - 1];
    const after = before?.date === f.date ? before : anchors[k];
    if (!off(before) && !off(after)) continue;
    if (before && after && off(before) && off(after) && Math.abs(before.ratio / after.ratio - 1) < 0.01) {
      const span = Date.parse(after.date) - Date.parse(before.date);
      const w = span > 0 ? (Date.parse(f.date) - Date.parse(before.date)) / span : 0;
      adjusted.set(f, { ...f, price: Math.round(f.price * (before.ratio + (after.ratio - before.ratio) * w)) });
      scaled++;
    } else {
      adjusted.set(f, null);
      dropped++;
    }
  }
  // Only the best fetched row of a day was looked at; drop the others of an adjusted day too
  const touched = new Map([...adjusted].map(([f, v]) => [f.date, v]));
  const out = rows.flatMap((r) => {
    if (!isFetched(r) || !touched.has(r.date)) return [r];
    const v = adjusted.get(r);
    return v ? [v] : [];
  });
  return { rows: out, scaled, dropped };
}

/**
 * Splits of a security seen in the transactions: a corporate action on one day that takes old
 * shares out and books new ones of the same ISIN (e.g. NVIDIA 3 → 30). Fetched histories are
 * split-adjusted; prices before a split are multiplied back by its ratio.
 */
export function splitRatios(txs: { date: string; type: string; isin: string | null; shares: number }[], isin: string): { date: string; ratio: number }[] {
  const byDay = new Map<string, { out: number; in: number }>();
  for (const t of txs) {
    if (t.type !== "corporate" || t.isin !== isin || !t.shares) continue;
    const d = byDay.get(t.date) ?? { out: 0, in: 0 };
    if (t.shares < 0) d.out -= t.shares;
    else d.in += t.shares;
    byDay.set(t.date, d);
  }
  return [...byDay].flatMap(([date, d]) => (d.out > 0 && d.in > 0 && d.in !== d.out ? [{ date, ratio: d.in / d.out }] : [])).sort((a, b) => a.date.localeCompare(b.date));
}

/** A split-adjusted price of `date` as it was quoted then (before later splits). */
export const unadjustedPrice = (price: number, date: string, splits: { date: string; ratio: number }[]) =>
  splits.reduce((p, s) => (date < s.date ? p * s.ratio : p), price);
export const securityPricesInputSchema = z.object({
  source: z.enum(["manual", "mcp"]).default("manual"),
  prices: z.array(securityPriceInputSchema).min(1).max(500),
});

export interface ParsedPortfolioTx {
  date: string;
  type: PortfolioTxType;
  isin: string | null;
  name: string;
  shares: number;
  price: number | null;
  amount: number;
  fee: number;
  tax: number;
  currency: string;
  importKey: string;
}

export interface PortfolioHoldingDto {
  isin: string;
  name: string;
  /** Millionths. */
  shares: number;
  /** Cost basis in cents (average cost). */
  cost: number;
  /** Millionths of EUR; the latest known (price table or last transaction), null if none. */
  price: number | null;
  priceDate: string | null;
  /** Cents; null without a price. */
  value: number | null;
  /** Where the price came from (null: from a transaction). */
  priceSource?: SecurityPriceSource | null;
  /** The latest day a fetched price could be compared with the broker's. */
  priceCheck?: PriceCheckDto | null;
  dividends: number;
  /** Realised gain or loss of sales, in cents. */
  realized: number;
}

export interface PortfolioImportDto {
  id: string;
  fileName: string;
  format: string;
  added: number;
  skipped: number;
  createdAt: string;
}

export interface PortfolioDto {
  id: string;
  name: string;
  broker: PortfolioBroker;
  kind: PortfolioKind;
  accountNumber: string | null;
  cashAccountId: string | null;
  cashAccountName: string | null;
  /** Balance of the settlement account, cents (null without one). */
  cash: number | null;
  archived: boolean;
  /** Open positions, largest value first. */
  holdings: PortfolioHoldingDto[];
  /** Positions sold off completely (for their realised gain and dividends). */
  closed: PortfolioHoldingDto[];
  /** Sums over the open positions (value: those with a price) and all positions (dividends, realised, fees). */
  value: number;
  cost: number;
  dividends: number;
  realized: number;
  fees: number;
  transactions: number;
  lastDate: string | null;
  imports: PortfolioImportDto[];
  /** Orders fetched from the bank whose shares are not known yet; in none of the figures above. */
  pending: PendingOrderDto[];
  /** Retirement depot: contribution and expected allowance per year, newest first; else empty. */
  retirement: RetirementYearDto[];
  /** Retirement depot: savings rate per month in cents, as entered. */
  monthlyContribution: number | null;
  /** Where the running year ends up with the savings rate; null without one (or without `retirement`). */
  retirementForecast: RetirementForecastDto | null;
}

/** The running contribution year of a retirement depot with the savings rate going on, in cents. */
export interface RetirementForecastDto {
  year: number;
  /** Paid in by the end of the year. */
  contribution: number;
  allowance: number;
  /** What is then still missing up to the subsidised maximum. */
  missing: number;
  /** Rate per open month (this one included until its rate is in) that reaches the maximum; null when nothing is missing or no month is left. */
  neededMonthly: number | null;
}

/** One contribution year of a retirement depot, in cents. */
export interface RetirementYearDto {
  year: number;
  /** Money paid in by the user (deposits less withdrawals). */
  contribution: number;
  /** Basic allowance to expect for it; paid after the year, so part of no other figure. */
  allowance: number;
  /** What can still be paid in with an allowance. */
  open: number;
  /** The further allowance that would bring. */
  openAllowance: number;
}

/** A securities order on the giro account that waits for its statement (the fetched text is cut off). */
export interface PendingOrderDto {
  bookingId: string;
  /** Day it was booked on the giro account. */
  date: string;
  type: "buy" | "sell";
  isin: string;
  name: string;
  /** Cents as booked, fee included (negative: a purchase). */
  amount: number;
}

/** Orders completed from their statements in Paperless, and how many still wait. */
export interface PendingOrdersSyncDto {
  completed: number;
  pending: number;
}

export interface PortfolioTxDto {
  id: string;
  portfolioId: string;
  date: string;
  type: PortfolioTxType;
  isin: string | null;
  name: string;
  shares: number;
  price: number | null;
  amount: number;
  fee: number;
  tax: number;
  currency: string;
  /** The booking it was put on (Scalable: on the settlement account) or read from (DKB: on the giro account). */
  bookingId: string | null;
}

/** Rows of a broker export with a type Trackalizer does not know, as the file names it. */
export interface UnknownTxType {
  type: string;
  count: number;
  /** Sum in cents (rows with an unreadable amount count as 0). */
  amount: number;
}

export interface PortfolioImportResult {
  format: string;
  /** New transactions (in a dry run: would be added). */
  added: number;
  /** Already imported (same transaction in an earlier export). */
  duplicates: number;
  /** Rows not taken: pending, cancelled or unreadable. */
  skipped: number;
  /** Executed rows not taken because their type is not known (e.g. a new kind of credit). */
  unknown: UnknownTxType[];
  first: string | null;
  last: string | null;
  /** Bookings put (or to be put) on the settlement account. */
  bookings: number;
  dryRun: boolean;
}

// ---------- parsing ----------

/** "1.502,25" / "-8.059,108" / "2,131428571" → number (NaN when unreadable, 0 when empty). */
export function germanNumber(s: string): number {
  const t = s.trim();
  if (!t) return 0;
  if (!/^-?[\d.]*(?:,\d*)?$/.test(t)) return Number.NaN;
  return Number(t.replace(/\./g, "").replace(",", "."));
}

/** Rounds half away from zero (−126,025 € → −12603 cents, as the broker does). */
const round = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
const cents = (s: string) => round(germanNumber(s) * 100);
const micro = (s: string) => round(germanNumber(s) * MICRO);

const SCALABLE_HEADERS = ["date", "time", "status", "reference", "description", "assetType", "type", "isin", "shares", "price", "amount", "fee", "tax", "currency"];
const SCALABLE_TYPES: Record<string, PortfolioTxType> = {
  Deposit: "deposit",
  Withdrawal: "withdrawal",
  Buy: "buy",
  "Savings plan": "buy",
  Sell: "sell",
  Distribution: "dividend",
  Interest: "dividend",
  Fee: "fee",
  "Corporate action": "corporate",
  "Security transfer": "transfer",
};

/** The Scalable Capital broker export ("…ScalableCapital-Broker-Transactions.csv"), or null when the file is not one. */
export function parseScalableCsv(text: string): { transactions: ParsedPortfolioTx[]; skipped: number; unknown: UnknownTxType[] } | null {
  const rows = parseCsv(text);
  const header = rows[0]?.map((h) => h.trim());
  if (!header || !SCALABLE_HEADERS.every((h) => header.includes(h))) return null;
  const col = (r: string[], name: string) => (r[header.indexOf(name)] ?? "").trim();
  const transactions: ParsedPortfolioTx[] = [];
  const seen = new Map<string, number>();
  const unknown = new Map<string, UnknownTxType>();
  let skipped = 0;
  for (const r of rows.slice(1)) {
    if (r.every((c) => !c.trim())) continue;
    const typeName = col(r, "type").slice(0, 60);
    const type = SCALABLE_TYPES[typeName];
    const date = col(r, "date");
    const amount = cents(col(r, "amount"));
    const shares = micro(col(r, "shares"));
    if (col(r, "status") === "Executed" && typeName && !type) {
      const u = unknown.get(typeName) ?? { type: typeName, count: 0, amount: 0 };
      unknown.set(typeName, { ...u, count: u.count + 1, amount: u.amount + (amount || 0) });
      continue;
    }
    if (col(r, "status") !== "Executed" || !type || !isValidDay(date) || !Number.isFinite(amount) || !Number.isFinite(shares)) {
      skipped++;
      continue;
    }
    const isin = col(r, "isin") || null;
    const price = col(r, "price") ? micro(col(r, "price")) : null;
    const fee = Math.abs(cents(col(r, "fee")) || 0);
    const tax = cents(col(r, "tax")) || 0;
    // The same row twice in one file (rare, e.g. storno pairs share nothing else) stays two
    const base = [col(r, "reference"), date, type, isin ?? "", shares, amount].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    transactions.push({
      date,
      type,
      isin,
      name: col(r, "description"),
      // Sales come with positive or negative shares; buys add, sales take out
      shares: type === "buy" ? Math.abs(shares) : type === "sell" ? -Math.abs(shares) : shares,
      price: price !== null && Number.isFinite(price) ? price : null,
      amount,
      fee,
      tax,
      currency: col(r, "currency") || "EUR",
      importKey: `scalable:${base}${n > 1 ? `#${n}` : ""}`,
    });
  }
  return { transactions, skipped, unknown: [...unknown.values()] };
}

/** Depot numbers compared without leading zeros ("0512345678" = "512345678"). */
export const sameAccountNumber = (a: string | null, b: string | null) => !!a && !!b && a.replace(/^0+/, "") === b.replace(/^0+/, "");

/**
 * The DKB depot export ("depot-export-<date>.csv": holdings with entry and valuation price) as a
 * holdings statement on its day: one `snapshot` per position (cost = shares × entry price, price =
 * valuation price), or null when the file is not one.
 */
export function parseDkbDepotCsv(text: string): { transactions: ParsedPortfolioTx[]; skipped: number; accountNumber: string | null } | null {
  const rows = parseCsv(text);
  const headerRow = rows.findIndex((r) => ["Depotnummer", "ISIN", "Einstiegskurs", "Bewertungskurs", "Stückzahl"].every((h) => r.map((c) => c.trim()).includes(h)));
  if (headerRow < 0) return null;
  const header = rows[headerRow]!.map((h) => h.trim());
  const col = (r: string[], name: string) => (r[header.indexOf(name)] ?? "").trim();
  const value = (s: string) => germanNumber(s.replace(/€|EUR|\s/g, ""));
  const transactions: ParsedPortfolioTx[] = [];
  let skipped = 0;
  let accountNumber: string | null = null;
  for (const r of rows.slice(headerRow + 1)) {
    if (r.every((c) => !c.trim())) continue;
    const date = germanDay(col(r, "Datum der Erstellung"));
    const isin = col(r, "ISIN");
    const shares = round(value(col(r, "Stückzahl")) * MICRO);
    const entry = value(col(r, "Einstiegskurs"));
    const price = round(value(col(r, "Bewertungskurs")) * MICRO);
    if (!date || !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin) || !Number.isFinite(shares) || !Number.isFinite(entry) || !Number.isFinite(price)) {
      skipped++;
      continue;
    }
    accountNumber ??= col(r, "Depotnummer").replace(/\D/g, "") || null;
    transactions.push({
      date,
      type: "snapshot",
      isin,
      name: col(r, "Wertpapierbezeichnung"),
      shares,
      price: price > 0 ? price : null,
      amount: Math.round((shares / MICRO) * entry * 100),
      fee: 0,
      tax: 0,
      currency: "EUR",
      importKey: `dkb:${date}:${isin}`,
    });
  }
  return { transactions, skipped, accountNumber };
}

/** "14.11.2026" / "14.11.26" → "2026-11-14", or null. */
function germanDay(s: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s.trim());
  if (!m) return null;
  const day = `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return isValidDay(day) ? day : null;
}

/** Whether a 12-character text is an ISIN with a valid check digit. */
export function isIsin(s: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s)) return false;
  const digits = [...s].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** The last valid ISIN in a text where it may be glued to the words around it ("UC.ETFIE00B4K6B022IHR"). */
function gluedIsin(text: string): string | null {
  let found: string | null = null;
  for (let i = 0; i + 12 <= text.length; i++) if (isIsin(text.slice(i, i + 12))) found = text.slice(i, i + 12);
  return found;
}

const DEPOT = /Depot\s*(\d+)/i;
const WKN = /(?:WKN|KENN-NR\.)\s+([A-Z0-9]{6})/i;

/** The ISIN of a giro booking's purpose: after "ISIN", else found by its check digit after the WKN. */
function purposeIsin(purpose: string): string | null {
  const named = /ISIN\s+([A-Z]{2}[A-Z0-9]{9}\d)/.exec(purpose)?.[1];
  if (named) return named;
  const wkn = WKN.exec(purpose);
  return wkn ? gluedIsin(purpose.slice(wkn.index + wkn[0].length).toUpperCase()) : null;
}

/**
 * The order day: "05.11.2026 ", or with the order number run into it – "07.11.2022000001711442700"
 * or, older, "24.05.21000001111111100" (two-digit year): the reading nearest the booking day.
 */
function orderDay(purpose: string, booked: string): string | null {
  const m = /Wertp\.\s*Abrechn\.\s*(\d{2}\.\d{2}\.)(\d{2})(\d{2})?/i.exec(purpose);
  if (!m) return null;
  const readings = [m[3] ? germanDay(`${m[1]}${m[2]}${m[3]}`) : null, germanDay(`${m[1]}${m[2]}`)].filter((d): d is string => !!d);
  const gap = (d: string) => Math.abs(Date.parse(d) - Date.parse(booked));
  return readings.sort((a, b) => gap(a) - gap(b))[0] ?? null;
}

/**
 * A depot's transactions read from bookings on a giro account (DKB: "Depot 0512345678
 * Wertp.Abrechn. 05.11.2026 … WKN … Gesch.Art KV … ISIN … Preis 44,68 EUR Stück 3,3572" and
 * "Depot … Wertpapierertrag 30.09.2026 … ISIN …"): buys and sales with shares (the fee split off
 * as with the budget's securities orders), dividends.
 * Older DKB purposes (until 2022) are upper case with words run together and no "ISIN" ("DEPOT
 * 512345678 WERTP. ABRECHN. 24.05.21000001111111100 WKN A2JSDA GESCH.ART KVAIS-AM.MS.W SRI U.ETF
 * DRCLU1861134382IHR FONDSSPARPLANPREIS 69,92 EUR STÜCK 1,4302", dividends "WERTPAPIERZAHLUNG FÜR
 * KENN-NR. A12CX1 … IE00BKX55T58 0088…"): the ISIN is found by its check digit, and a WKN takes the
 * ISIN most of its bookings name (one misread ISIN does not open a second position). A one-off
 * order without shares in the purpose gets them from the nearest priced order of the security
 * within 45 days, rounded to whole shares as one-off orders are (an estimate, the fee in the price). Bookings of other depots or without ISIN are left out.
 */
export function giroDepotTransactions(
  bookings: { id: string; date: string; amount: number; purpose: string; fetched?: boolean }[],
  accountNumber: string,
): (ParsedPortfolioTx & { bookingId: string; reference?: string | null; pending?: boolean })[] {
  const own = accountNumber.replace(/^0+/, "");
  const mine = bookings.flatMap((b) => {
    const depot = DEPOT.exec(b.purpose)?.[1]?.replace(/^0+/, "");
    // Old statements' text may run the next digit into the depot number
    if (!depot || !(depot === own || (depot.length === own.length + 1 && depot.startsWith(own)))) return [];
    const isin = purposeIsin(b.purpose);
    const wkn = WKN.exec(b.purpose)?.[1]?.toUpperCase() ?? null;
    return isin || wkn ? [{ ...b, isin, wkn }] : [];
  });
  // The ISIN most bookings of a WKN name
  const votes = new Map<string, Map<string, number>>();
  for (const b of mine) {
    if (!b.wkn || !b.isin) continue;
    const v = votes.get(b.wkn) ?? new Map<string, number>();
    v.set(b.isin, (v.get(b.isin) ?? 0) + 1);
    votes.set(b.wkn, v);
  }
  const isinOf = (b: (typeof mine)[number]) => {
    const v = b.wkn ? votes.get(b.wkn) : undefined;
    return v ? [...v].sort((x, y) => y[1] - x[1])[0]![0] : b.isin;
  };

  const out: (ParsedPortfolioTx & { bookingId: string; reference?: string | null; pending?: boolean })[] = [];
  const unpriced: { tx: ParsedPortfolioTx & { bookingId: string }; sign: number }[] = [];
  for (const b of mine) {
    const isin = isinOf(b);
    if (!isin) continue;
    const base = { isin, currency: "EUR", bookingId: b.id, importKey: `giro:${b.id}`, tax: 0 };
    // The name starts and ends with a non-space: with several parts taking the same spaces, 2,000 of them took a second
    const name = (
      /(?:WKN\s+\S{6}|KENN-NR\.\s+\S{6})\s+(?:Gesch\.Art\s+(?:KV|VK)\s*)?(?:St(?:ü|ue|u)ck\s+[\d.,]+\s+)?(?:(\S(?:.*?\S)??)\s*)??(?:ISIN\s+)?[A-Z]{2}[A-Z0-9]{9}\d/i.exec(b.purpose)?.[1] ?? ""
    ).trim();
    const income = /Wertpapierertrag\s+(\d{2}\.\d{2}\.\d{4})(?:\s+0*(\d+))?/.exec(b.purpose);
    const oldIncome = /WERTPAPIERZAHLUNG\s+F(?:Ü|UE)R\s+KENN-NR\./i.test(b.purpose);
    if (income || oldIncome) {
      const day = income ? income[1]! : /Depot\s*\d+\s+(\d{2}\.\d{2}\.\d{4})/i.exec(b.purpose)?.[1];
      out.push({ ...base, date: (day && germanDay(day)) ?? b.date, type: "dividend", name, shares: 0, price: null, amount: b.amount, fee: 0, reference: income?.[2] ?? null });
      continue;
    }
    const kind = /Gesch\.Art\s*(KV|VK)/i.exec(b.purpose)?.[1]?.toUpperCase();
    const day = orderDay(b.purpose, b.date);
    if (!kind || !day) continue;
    const buy = kind === "KV";
    if (b.fetched && orderPending(b.purpose)) {
      out.push({ ...base, date: b.date, type: buy ? "buy" : "sell", name, shares: 0, price: null, amount: b.amount, fee: 0, pending: true });
      continue;
    }
    const sharesText = /St(?:ü|ue|u)ck\s+([\d.,]+)/i.exec(b.purpose)?.[1];
    const priceText = /Preis\s+([\d.,]+)\s+EUR/i.exec(b.purpose)?.[1];
    if (!sharesText) {
      const tx = { ...base, date: day, type: buy ? ("buy" as const) : ("sell" as const), name, shares: 0, price: null, amount: b.amount, fee: 0 };
      unpriced.push({ tx, sign: buy ? 1 : -1 });
      continue;
    }
    const shares = round(germanNumber(sharesText) * MICRO);
    if (!Number.isFinite(shares) || shares <= 0) continue;
    const fee = buy ? (securitiesFee(b) ?? 0) : 0;
    const amount = b.amount + fee;
    const price = priceText ? round(germanNumber(priceText) * MICRO) : Math.round((Math.abs(amount) / 100 / (shares / MICRO)) * MICRO);
    out.push({ ...base, date: day, type: buy ? "buy" : "sell", name, shares: buy ? shares : -shares, price: Number.isFinite(price) && price > 0 ? price : null, amount, fee });
  }
  // One-off orders without shares: priced like the nearest order of the security
  const DAY = 86_400_000;
  for (const { tx, sign } of unpriced) {
    const near = out
      .filter((t) => t.isin === tx.isin && t.price && (t.type === "buy" || t.type === "sell"))
      .map((t) => ({ price: t.price!, gap: Math.abs(Date.parse(t.date) - Date.parse(tx.date)) }))
      .filter((t) => t.gap <= 45 * DAY)
      .sort((a, b) => a.gap - b.gap)[0];
    if (!near) continue;
    // One-off orders are for whole shares; the price then includes the fee
    const shares = Math.max(1, Math.round(Math.abs(tx.amount) / 100 / (near.price / MICRO))) * MICRO;
    out.push({ ...tx, shares: sign * shares, price: Math.round((Math.abs(tx.amount) / 100 / (shares / MICRO)) * MICRO) });
  }
  return out;
}

/** Bookings fetched over the standard bank formats carry at most this much of the purpose. */
const FETCHED_PURPOSE = 140;

/** The order number in a giro booking's purpose ("Wertp.Abrechn. 05.11.2026 000001711442700"), without leading zeros. */
export function orderNumber(purpose: string): string | null {
  return /Wertp\.\s*Abrechn\.\s*\d{2}\.\d{2}\.\d{4}\s*0*(\d{6,16})\b/i.exec(purpose)?.[1] ?? null;
}

/**
 * Whether a fetched booking is a securities order cut off before its shares. A text that ends right
 * at the limit may hold only the first digits of them, so it counts as cut off, too.
 */
export function orderPending(purpose: string): boolean {
  if (!/Wertp\.\s*Abrechn\./i.test(purpose) || !/Gesch\.Art\s*(?:KV|VK)/i.test(purpose)) return false;
  return !/St(?:ü|ue|u)ck\s+[\d.,]+/i.test(purpose) || (purpose.length >= FETCHED_PURPOSE - 1 && purpose.length <= FETCHED_PURPOSE);
}

/** Puts price and shares at the end of a cut off order's purpose, worded as in the bank's CSV export. */
export function completeOrderPurpose(purpose: string, s: Pick<ParsedPurchase, "isin" | "shares" | "gross">): string {
  const text = purpose.replace(/\bPreis\b.*$/i, "").trimEnd();
  const number = (n: number, digits: number) => n.toFixed(digits).replace(".", ",");
  const price = s.gross / 100 / (s.shares / MICRO);
  const isin = purposeIsin(text) ? "" : ` ISIN ${s.isin}`;
  return `${text}${isin} Preis ${number(price, 8)} EUR Stück ${number(s.shares / MICRO, 6).replace(/,?0+$/, "")}`;
}

/** A DKB purchase statement ("Wertpapier Abrechnung Kauf"); money in cents, shares in millionths. */
export interface ParsedPurchase {
  accountNumber: string;
  /** "Auftragsnummer" – also in the giro booking's purpose. */
  number: string;
  isin: string;
  shares: number;
  /** Value without the fee. */
  gross: number;
  /** Amount booked on the giro account (> 0). */
  net: number;
}

/**
 * Reads a DKB purchase statement; null for anything else or when its figures do not fit together.
 * No two neighbouring parts of a pattern take the same spaces, or long runs of them would take seconds.
 */
export function parseDkbPurchase(text: string): ParsedPurchase | null {
  if (!/Wertpapier\s+Abrechnung\s+Kauf/.test(text)) return null;
  const accountNumber = /Depotnummer\s+(\d+)/.exec(text)?.[1];
  const number = /Auftragsnummer\s+([\d/.]+)/.exec(text)?.[1]?.replace(/\D/g, "").replace(/^0+/, "");
  const position = /Stück\s+([\d.,]+)\s+(?:\S[^\n]*?)??\b([A-Z]{2}[A-Z0-9]{9}\d)\b/.exec(text);
  const price = germanNumber(/Ausführungskurs\s+([\d.,]+)\s*EUR/.exec(text)?.[1] ?? "");
  const gross = cents(/Kurswert\s+([\d.,]+)\s*(?:-\s*)?EUR/.exec(text)?.[1] ?? "");
  const net = cents(/Ausmachender Betrag\s+([\d.,]+)\s*-\s*EUR/.exec(text)?.[1] ?? "");
  if (!accountNumber || !number || !position || !isIsin(position[2]!)) return null;
  const shares = micro(position[1]!);
  if (!(shares > 0) || !(gross > 0) || !(net >= gross) || !(price > 0)) return null;
  // The printed price is rounded: a misread figure is off by more
  if (Math.abs((shares / MICRO) * price * 100 - gross) > Math.max(2, (shares / MICRO) * 0.6, gross * 0.001)) return null;
  return { accountNumber, number, isin: position[2]!, shares, gross, net };
}

/** What a DKB statement is about: income ("Ertragsabrechnung") or a tax-effective fund merger. */
export const PORTFOLIO_STATEMENT_KINDS = ["distribution", "advance", "merger"] as const;
export type PortfolioStatementKind = (typeof PORTFOLIO_STATEMENT_KINDS)[number];

/**
 * A DKB statement as read from its text (money in cents, EUR; shares in millionths). A merger:
 * `isin`/`shares` go out, `newIsin`/`newShares` come in, `gross` is the tax value they are sold and
 * bought at.
 */
export interface ParsedStatement {
  kind: PortfolioStatementKind;
  /** Depot number as printed. */
  accountNumber: string;
  /** "Abrechnungsnr." – also in the giro booking's purpose (with leading zeros). */
  number: string;
  /** Payment day (Zahlbarkeitstag). */
  date: string;
  isin: string;
  shares: number;
  /** Distribution or advance lump sum before tax. */
  gross: number;
  /** Taxable after the partial exemption. */
  taxable: number;
  /** Saver's allowance used by it. */
  allowanceUsed: number;
  /** Base of the capital gains tax (taxable − allowance used − loss pots). */
  taxBase: number;
  /** Capital gains tax + solidarity surcharge + church tax. */
  tax: number;
  /** Amount booked (+ credit, − debit; 0 for an advance lump sum without tax). */
  net: number;
  /** Year of the tax pots and what is left of the saver's allowance after it (null when not printed). */
  potYear: number | null;
  allowanceLeft: number | null;
  /** Tax base taxed so far in the year (pots' last column). */
  taxedYtd: number | null;
  /** A merger's incoming security (else null and 0). */
  newIsin: string | null;
  newShares: number;
}

const statementCents = (s: string | undefined) => (s === undefined ? 0 : cents(s));

/**
 * Reads a DKB "Ausschüttung Investmentfonds", "Vorabpauschale Investmentfonds" or "Steuerwirksame
 * Fondsverschmelzung" statement; null for anything else.
 * As in parseDkbPurchase, no two neighbouring parts of a pattern take the same spaces.
 */
export function parseDkbStatement(text: string): ParsedStatement | null {
  if (/Steuerwirksame Fondsverschmelzung/.test(text)) return parseDkbMerger(text);
  const kind = /Ausschüttung Investmentfonds/.test(text) ? "distribution" : /Vorabpauschale Investmentfonds/.test(text) ? "advance" : null;
  if (!kind) return null;
  const accountNumber = /Depotnummer\s+(\d+)/.exec(text)?.[1];
  const number = /Abrechnungsnr\.\s*(\d+)/.exec(text)?.[1];
  const day = germanDay(/Zahlbarkeitstag\s+(\d{2}\.\d{2}\.\d{4})/.exec(text)?.[1] ?? "") ?? germanDay(/Datum\s+(\d{2}\.\d{2}\.\d{4})/.exec(text)?.[1] ?? "");
  const position = /Stück\s+([\d.,]+)\s+(?:\S[^\n]*?)??\b([A-Z]{2}[A-Z0-9]{9}\d)\b/.exec(text);
  if (!accountNumber || !number || !day || !position) return null;
  const amount = (re: RegExp) => statementCents(re.exec(text)?.[1]);
  const gross =
    kind === "distribution"
      ? amount(/^Ausschüttung\s+(?:[\d.,]+\s+[A-Z]{3}\s+)?([\d.,]+)\+?\s*EUR/m)
      : amount(/Steuerpflichtige Vorabpauschale\s+([\d.,]+)\+?\s*EUR/);
  // Foreign currency: the taxable part converted ("Umrechnung in EUR"), else the EUR line
  const converted = /Umrechnung in EUR\s+([\d.,]+)\s*EUR/.exec(text)?.[1];
  const taxable = converted !== undefined ? cents(converted) : amount(/Ertrag nach Teilfreistellung\s+([\d.,]+)\+?\s*EUR/);
  const levy = (name: string) => amount(new RegExp(`${name}\\s+[\\d,]+\\s*%\\s+auf\\s+[\\d.,]+\\s*EUR\\s+([\\d.,]+)\\s*-`));
  const netMatch = /Ausmachender Betrag\s+([\d.,]+)\s*([+-])\s*EUR/.exec(text);
  const pots = /Verrechnungstöpfe\s+(\d{4})/.exec(text);
  const after = /^Nachher\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)/m.exec(text);
  const tax = levy("Kapitalertragsteuer") + levy("Solidaritätszuschlag") + levy("Kirchensteuer");
  if (!Number.isFinite(gross) || gross <= 0) return null;
  return {
    kind,
    accountNumber,
    number: number.replace(/^0+/, ""),
    date: day,
    isin: position[2]!,
    shares: micro(position[1]!),
    gross,
    taxable: Number.isFinite(taxable) ? taxable : 0,
    allowanceUsed: amount(/Verrechneter Sparer-?pauschbetrag\s+([\d.,]+)\s*(?:-\s*)?EUR/i),
    taxBase: amount(/Berechnungsgrundlage für die Kapitalertragsteuer\s+([\d.,]+)\+?\s*EUR/),
    tax,
    net: netMatch ? cents(netMatch[1]!) * (netMatch[2] === "-" ? -1 : 1) : kind === "advance" ? (tax ? -tax : 0) : gross - tax,
    potYear: pots ? Number(pots[1]) : null,
    allowanceLeft: after ? cents(after[3]!) : null,
    taxedYtd: after ? cents(after[5]!) : null,
    newIsin: null,
    newShares: 0,
  };
}

/**
 * A tax-effective fund merger: the old fund's shares go out ("Ausbuchung Stück 50,2500-"), the new
 * one's come in ("Einbuchung Stück …"), with value day, tax value ("Kurswert") and the tax on the
 * gain. The text may come in columns (labels first, values after), so only what reads safely is taken.
 */
function parseDkbMerger(text: string): ParsedStatement | null {
  const accountNumber = /Depotnummer[\s\S]{0,200}?\b(\d{9,10})\b/.exec(text)?.[1];
  const day = germanDay(/Valuta\s+(\d{2}\.\d{2}\.\d{4})/.exec(text)?.[1] ?? "");
  const out = /Ausbuchung\s+Stück\s+([\d.,]+)-/.exec(text);
  const inShares = /Einbuchung\s+Stück\s+([\d.,]+)/.exec(text)?.[1];
  const gross = statementCents(/Kurswert\s+([\d.,]+)\s*EUR/.exec(text)?.[1]);
  if (!accountNumber || !day || !out || !inShares || !(gross > 0)) return null;
  // The ISINs after the bookings: the first goes out, the next other one comes in
  const isins: string[] = [];
  for (const m of text.slice(out.index).matchAll(/\b([A-Z]{2}[A-Z0-9]{9}\d)\b/g)) if (isIsin(m[1]!) && !isins.includes(m[1]!)) isins.push(m[1]!);
  if (isins.length < 2) return null;
  const amount = (re: RegExp) => statementCents(re.exec(text)?.[1]);
  const levy = (name: string) => amount(new RegExp(`${name}\\s+[\\d,]+\\s*%\\s+auf\\s+[\\d.,]+\\s*EUR\\s+([\\d.,]+)\\s*-`));
  const tax = levy("Kapitalertragsteuer") + levy("Solidaritätszuschlag") + levy("Kirchensteuer");
  const netMatch = /Ausmachender Betrag\s+([\d.,]+)\s*([+-])\s*EUR/.exec(text);
  const after = /^Nachher\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)-?\s+(-?[\d.,]+)/m.exec(text);
  return {
    kind: "merger",
    accountNumber,
    number: /Belegnummer\s+(\d+)/.exec(text)?.[1] ?? "",
    date: day,
    isin: isins[0]!,
    shares: micro(out[1]!),
    gross,
    taxable: amount(/Veräußerungsergebnis \(Differenzmethode\)\s+([\d.,]+)\+\s*EUR/),
    allowanceUsed: amount(/Verrechneter Sparer-?pauschbetrag\s+([\d.,]+)\s*(?:-\s*)?EUR/i),
    taxBase: amount(/Berechnungsgrundlage für die Kapitalertragsteuer\s+([\d.,]+)\+?\s*EUR/),
    tax,
    net: netMatch ? cents(netMatch[1]!) * (netMatch[2] === "-" ? -1 : 1) : tax ? -tax : 0,
    potYear: after ? Number(day.slice(0, 4)) : null,
    allowanceLeft: after ? cents(after[3]!) : null,
    taxedYtd: after ? cents(after[5]!) : null,
    newIsin: isins[1]!,
    newShares: micro(inShares),
  };
}

export interface PortfolioStatementSyncDto {
  /** Documents titled "Ertragsabrechnung" or naming a fund merger in Paperless. */
  documents: number;
  /** Statements read and saved (new or updated). */
  saved: number;
  /** Readable, but for a depot number none of the user's depots has. */
  otherDepot: number;
  /** An income statement that is not a distribution or advance lump sum, or unreadable. */
  unreadable: number;
}

// ---------- evaluation ----------

/**
 * What a transaction moves on the settlement account, in cents: orders and fees net of fee and tax,
 * dividends as credited (their tax is already deducted); corporate actions and security transfers
 * move no money.
 */
export function cashEffect(t: Pick<ParsedPortfolioTx, "type" | "amount" | "fee" | "tax">): number {
  switch (t.type) {
    case "buy":
    case "sell":
      return t.amount - t.fee - t.tax;
    case "dividend":
      return t.amount;
    case "fee":
    case "deposit":
    case "withdrawal":
      return t.amount - t.fee;
    default:
      return 0;
  }
}

type HoldingTx = Pick<ParsedPortfolioTx, "date" | "type" | "isin" | "name" | "shares" | "price" | "amount" | "fee" | "tax">;

const RIGHTS = /bezugsrecht|subscription right|\bBZR\b/i;

/**
 * The subscription price paid with one day's corporate actions, in cents: when rights go out and
 * shares come in at a higher stated value (a rights exercise; the broker debits the difference,
 * which its export lacks), else 0.
 */
export function subscriptionPaid(legs: Pick<HoldingTx, "type" | "isin" | "name" | "shares" | "amount">[]): number {
  const corporate = legs.filter((l) => l.type === "corporate" && l.isin);
  const out = corporate.filter((l) => l.shares < 0);
  const incoming = corporate.filter((l) => l.shares > 0 && !RIGHTS.test(l.name));
  if (!incoming.length || !out.some((l) => RIGHTS.test(l.name))) return 0;
  const paid = incoming.reduce((s, l) => s + Math.abs(l.amount), 0) - out.reduce((s, l) => s + Math.abs(l.amount), 0);
  return paid > 0 ? Math.round(paid) : 0;
}

/**
 * The subscription prices of the transactions' corporate-action days (`subscriptionPaid`), each
 * at the day's first incoming share leg, which carries its settlement-account booking.
 */
export function subscriptionPayments<T extends Pick<HoldingTx, "date" | "type" | "isin" | "name" | "shares" | "amount">>(txs: T[]): Map<T, number> {
  const days = new Map<string, T[]>();
  for (const t of txs) if (t.type === "corporate" && t.isin) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  const out = new Map<T, number>();
  for (const legs of days.values()) {
    const paid = subscriptionPaid(legs);
    const leg = legs.find((l) => l.shares > 0 && !RIGHTS.test(l.name));
    if (paid && leg) out.set(leg, paid);
  }
  return out;
}

interface Position {
  isin: string;
  name: string;
  shares: number;
  cost: number;
  dividends: number;
  realized: number;
  price: number | null;
  priceDate: string | null;
}

/** Takes `shares` (> 0) out of a position: its share of the cost basis, which is returned. */
function takeOut(p: Position, shares: number): number {
  if (p.shares <= 0) return 0;
  const part = p.cost * Math.min(1, shares / p.shares);
  p.cost -= part;
  p.shares -= shares;
  if (p.shares <= 0) {
    p.shares = 0;
    p.cost = 0;
  }
  return part;
}

/**
 * The positions after the transactions up to `date` (all when null), average cost basis.
 * - Security transfers that cancel out per security (a move between custodians) are ignored, so
 *   the cost basis stays; others move shares at the stated value.
 * - Corporate actions of one day form one event: securities going out pass their cost basis on to
 *   the ones coming in (by their stated value); one security going out and in (split, merger of
 *   lines) keeps it; securities coming in alone (rights, bonus shares) start at no cost; rights
 *   going out for shares of a higher stated value add the difference as the subscription price paid.
 * - A holdings statement (`snapshot`, at the end of its day) sets its positions to the stated
 *   shares and cost; positions it does not list are gone. Before the first statement the
 *   positions are worked out forwards when the transactions up to it reach its shares (the
 *   history is complete), else backwards from it (its shares minus the orders in between).
 */
export function positions(txs: HoldingTx[], date: string | null = null): Map<string, Position> {
  const firstStatement = txs.reduce<string | null>((min, t) => (t.type === "snapshot" && (!min || t.date < min) ? t.date : min), null);
  if (date && firstStatement && date < firstStatement && !completeBefore(txs, firstStatement)) return backwards(txs, date, firstStatement);
  return forwards(txs, date);
}

/**
 * Whether the transactions up to a statement add up to its positions: each stated position within
 * 1 % of its shares (estimated one-off orders may be a little off), and nothing else left open.
 */
function completeBefore(txs: HoldingTx[], statement: string): boolean {
  const before = forwards(txs.filter((t) => t.type !== "snapshot"), statement);
  const stated = txs.filter((t) => t.type === "snapshot" && t.date === statement && t.isin);
  if (!stated.length) return false;
  const close = (have: number, want: number) => Math.abs(have - want) <= Math.max(want * 0.01, MICRO / 1000);
  if (!stated.every((t) => close(before.get(t.isin!)?.shares ?? 0, t.shares))) return false;
  const listed = new Set(stated.map((t) => t.isin));
  return [...before.values()].every((p) => listed.has(p.isin) || p.shares <= MICRO / 1000);
}

/** The positions on `date` before the first statement on `statement`: back from it. */
function backwards(txs: HoldingTx[], date: string, statement: string): Map<string, Position> {
  const all = forwards(txs, statement);
  for (const p of all.values()) {
    p.price = null;
    p.priceDate = null;
  }
  for (const t of txs) {
    const p = t.isin ? all.get(t.isin) : undefined;
    if (!p) continue;
    if (t.date > date && t.date <= statement) {
      if (t.type === "buy") {
        p.shares -= t.shares;
        p.cost -= -t.amount + t.fee;
      } else if (t.type === "sell") p.shares -= t.shares;
      else if (t.type === "dividend") p.dividends -= t.amount;
    } else if (t.date <= date && t.price && (t.type === "buy" || t.type === "sell") && (!p.priceDate || t.date >= p.priceDate)) {
      p.price = t.price;
      p.priceDate = t.date;
    }
  }
  for (const p of all.values()) {
    if (p.shares <= 0) {
      p.shares = 0;
      p.cost = 0;
    }
    p.cost = Math.max(0, p.cost);
    p.realized = 0;
  }
  return all;
}

function forwards(txs: HoldingTx[], date: string | null): Map<string, Position> {
  const last = (t: HoldingTx) => (t.type === "snapshot" ? 1 : 0);
  const sorted = txs.filter((t) => !date || t.date <= date).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : last(a) - last(b)));
  const transferNet = new Map<string, number>();
  for (const t of txs) if (t.type === "transfer" && t.isin) transferNet.set(t.isin, (transferNet.get(t.isin) ?? 0) + t.shares);
  const all = new Map<string, Position>();
  const pos = (t: HoldingTx) => {
    let p = all.get(t.isin!);
    if (!p) all.set(t.isin!, (p = { isin: t.isin!, name: t.name, shares: 0, cost: 0, dividends: 0, realized: 0, price: null, priceDate: null }));
    if (t.name && t.name !== t.isin) p.name = t.name;
    if (t.price && t.price > 0 && (t.type === "buy" || t.type === "sell" || t.type === "transfer" || t.type === "snapshot") && (!p.priceDate || t.date >= p.priceDate)) {
      p.price = t.price;
      p.priceDate = t.date;
    }
    return p;
  };
  const doneDays = new Set<string>();
  for (const t of sorted) {
    if (!t.isin) continue;
    if (t.type !== "corporate" && t.type !== "snapshot") apply(t, pos, transferNet);
    else if (!doneDays.has(`${t.type}:${t.date}`)) {
      // The day's corporate actions or statement together
      doneDays.add(`${t.type}:${t.date}`);
      const day = sorted.filter((d) => d.type === t.type && d.date === t.date && d.isin);
      if (t.type === "corporate") corporateDay(day, pos);
      else {
        const listed = new Set(day.map((d) => d.isin));
        for (const p of all.values()) if (!listed.has(p.isin)) takeOut(p, p.shares);
        for (const d of day) {
          const p = pos(d);
          p.shares = d.shares;
          p.cost = d.amount;
        }
      }
    }
  }
  return all;
}

function apply(t: HoldingTx, pos: (t: HoldingTx) => Position, transferNet: Map<string, number>) {
  const p = pos(t);
  switch (t.type) {
    case "buy":
      p.shares += t.shares;
      p.cost += -t.amount + t.fee;
      break;
    case "sell": {
      const part = takeOut(p, -t.shares);
      p.realized += t.amount - t.fee - t.tax - part;
      break;
    }
    case "dividend":
      p.dividends += t.amount;
      break;
    case "transfer":
      if (transferNet.get(t.isin!) === 0) break;
      if (t.shares > 0) {
        p.shares += t.shares;
        p.cost += Math.abs(t.amount);
      } else takeOut(p, -t.shares);
      break;
  }
}

function corporateDay(legs: HoldingTx[], pos: (t: HoldingTx) => Position) {
  const net = new Map<string, { shares: number; value: number; leg: HoldingTx }>();
  for (const l of legs) {
    const n = net.get(l.isin!) ?? { shares: 0, value: 0, leg: l };
    n.shares += l.shares;
    if (l.shares > 0) n.value += Math.abs(l.amount);
    if (l.shares > 0 || !net.has(l.isin!)) n.leg = l;
    net.set(l.isin!, n);
  }
  // A rights exercise: the subscription price paid adds to the cost basis of the new shares
  let pool = subscriptionPaid(legs);
  for (const [, n] of net) if (n.shares < 0) pool += takeOut(pos(n.leg), -n.shares);
  const receivers = [...net.values()].filter((n) => n.shares > 0);
  const weight = receivers.reduce((s, n) => s + n.value, 0);
  for (const n of receivers) {
    const p = pos(n.leg);
    p.shares += n.shares;
    p.cost += pool * (weight > 0 ? n.value / weight : 1 / receivers.length);
  }
  if (!receivers.length && pool > 0) {
    // Gone without replacement: a loss on the first security that went out
    const first = [...net.values()].find((n) => n.shares < 0);
    if (first) pos(first.leg).realized -= pool;
  }
}

/** The price on `date` from a price list (any order): the latest one on or before it. */
export function securityPriceAt<T extends { date: string; price: number }>(prices: T[], date: string): T | null {
  let best: T | null = null;
  for (const p of prices) if (p.date <= date && (!best || p.date > best.date)) best = p;
  return best;
}

/** Value of `shares` millionths at `price` millionths of EUR, in cents. */
export const holdingValue = (shares: number, price: number) => Math.round((shares / MICRO) * (price / MICRO) * 100);

/**
 * Holdings on `date` (all transactions when null; prices: the latest on or before the day, from
 * the price list or the transactions). Open ones (largest value first) and closed ones.
 */
export function holdings(
  txs: HoldingTx[],
  prices: Map<string, { date: string; price: number; source?: string }[]>,
  date: string | null = null,
): { open: PortfolioHoldingDto[]; closed: PortfolioHoldingDto[] } {
  const open: PortfolioHoldingDto[] = [];
  const closed: PortfolioHoldingDto[] = [];
  for (const p of positions(txs, date).values()) {
    const listed = securityPriceAt(prices.get(p.isin) ?? [], date ?? "9999-12-31");
    const fromList = !!listed && (!p.priceDate || listed.date >= p.priceDate);
    const price = fromList ? listed : p.price !== null ? { date: p.priceDate!, price: p.price } : null;
    const h: PortfolioHoldingDto = {
      isin: p.isin,
      name: p.name,
      shares: p.shares,
      cost: Math.round(p.cost),
      price: price?.price ?? null,
      priceDate: price?.date ?? null,
      priceSource: fromList ? ((listed.source ?? "manual") as SecurityPriceSource) : null,
      value: price && p.shares ? holdingValue(p.shares, price.price) : p.shares ? null : 0,
      dividends: p.dividends,
      realized: Math.round(p.realized),
    };
    (p.shares > 0 ? open : closed).push(h);
  }
  open.sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.name.localeCompare(b.name));
  closed.sort((a, b) => a.name.localeCompare(b.name));
  return { open, closed };
}


// ---------- dashboard ----------

/** Funds and ETFs (Irish and Luxembourg ISINs, or named so) vs single stocks. */
export type SecurityKind = "etf" | "stock";
export const securityKind = (isin: string, name: string): SecurityKind =>
  /^(IE|LU)/.test(isin) || /\b(ETF|UCITS|Xtrackers|iShares|Fonds|Fund)\b/i.test(name) ? "etf" : "stock";

export const portfolioDashboardQuerySchema = z.object({ portfolio: z.string().max(60).default("all") });

export interface DashboardPositionDto {
  isin: string;
  name: string;
  kind: SecurityKind;
  shares: number;
  cost: number;
  /** Market value, or the cost basis while no price is known (`price` null). */
  value: number;
  price: number | null;
  priceDate: string | null;
  /** Where the price came from (null: from a transaction). */
  priceSource?: SecurityPriceSource | null;
  /** The latest day a fetched price could be compared with the broker's. */
  priceCheck?: PriceCheckDto | null;
  gain: number;
  /** Gain on cost, e.g. 0.12 = +12 %; null without cost. */
  gainPct: number | null;
  /** Share of the depots' securities value. */
  weight: number;
  dividends: number;
  realized: number;
  /** Ids of the depots holding it. */
  portfolios: string[];
  /** Yearly volatility of its month-end prices over the last 3 years; null with too few prices. */
  volatility: number | null;
  /** The user's own category (allocation by own categories). */
  category: string | null;
}

export interface PortfolioDashboardDto {
  asOf: string;
  /** The depots included. */
  portfolios: { id: string; name: string; broker: PortfolioBroker }[];
  value: number;
  /** Cost basis of the open positions (invested capital). */
  cost: number;
  gain: number;
  gainPct: number | null;
  realized: number;
  dividends: number;
  dividends12m: number;
  /** Order fees and account fees. */
  fees: number;
  /** Taxes stated on sales and dividends. */
  taxes: number;
  /** Cash on the depots' settlement accounts (kind broker). */
  cash: number;
  /** Price gain + realised + dividends − account fees. */
  totalReturn: number;
  /** Money-weighted return per year (IRR, "IZF"); null when it cannot be computed. */
  irr: number | null;
  /** Time-weighted return over the whole period, e.g. 0.35 = +35 %. */
  twr: number | null;
  /** Yearly volatility from the monthly returns of the last 3 years. */
  volatility: number | null;
  /** Month ends (the last one: today): value and invested capital, in cents. */
  series: { date: string; value: number; invested: number }[];
  /** Value per depot at the same dates, and its time-weighted return per month (0 before it starts). */
  depotSeries: { id: string; values: number[]; returns: number[] }[];
  /** Per calendar year: value at the start and end, net money invested, dividends, gain, returns. */
  years: DashboardYearDto[];
  /** Dividends per month and security (net as credited, and the tax withheld). */
  dividendRows: { month: string; isin: string; name: string; amount: number; tax: number }[];
  /** Time-weighted return per month. */
  monthlyReturns: { month: string; r: number }[];
  positions: DashboardPositionDto[];
  closed: DashboardPositionDto[];
  dividendsByYear: { year: string; amount: number }[];
  /** Net money put into securities per month (buys − sales). */
  contributions: { month: string; amount: number }[];
  /** Distributions expected in the next 12 months, by date (estimated from last year's). */
  dividendForecast: DividendForecastDto[];
}

export interface DashboardYearDto {
  year: string;
  /** Value at the end of the year before (0 before the first depot starts). */
  start: number;
  /** Value at the end of the year (today for the current one). */
  end: number;
  /** Buys − sales, plus holdings a depot brought in when it started. */
  invested: number;
  dividends: number;
  /** end − start − invested + dividends */
  gain: number;
  /** Time-weighted return of the year (the months chained). */
  twr: number;
  /** Money-weighted return of the year (not per year for the current, partial one). */
  irr: number | null;
}

export const securityCategoryInputSchema = z.object({ isin: isinSchema, category: z.string().trim().max(60).nullable() });
export type SecurityCategoryInput = z.input<typeof securityCategoryInputSchema>;


type FlowTx = Pick<ParsedPortfolioTx, "date" | "type" | "amount" | "fee" | "tax">;

/** What a transaction moves between the investor and the securities: + = money in (buy), − = out (sale). */
export function investedFlow(t: FlowTx): number {
  if (t.type === "buy") return -t.amount + t.fee;
  if (t.type === "sell") return -(t.amount - t.fee - t.tax);
  return 0;
}

/**
 * Time-weighted return of one period (Modified Dietz with flows in the middle): value at start
 * and end, net money invested during it, dividends paid out of it.
 */
export function periodReturn(start: number, end: number, invested: number, dividends: number): number {
  const base = start + invested / 2;
  return base > 0 ? (end + dividends - start - invested) / base : 0;
}

/**
 * Basic allowance (Grundzulage) of a retirement depot from contribution year 2027, cents: § 84
 * sentence 1 EStG (rates and brackets) and § 86 EStG (minimum contribution). Without the child
 * allowance, the bonus for savers under 25 and the rules for spouses.
 */
export const BASIC_ALLOWANCE = { from: 2027, minimum: 12_000, first: 36_000, firstRate: 0.5, maximum: 180_000, restRate: 0.25 } as const;

/** The basic allowance for what was paid in during a year, in cents. */
export function basicAllowance(contribution: number): number {
  const a = BASIC_ALLOWANCE;
  if (contribution < a.minimum) return 0;
  const counted = Math.min(contribution, a.maximum);
  return Math.round(Math.min(counted, a.first) * a.firstRate + Math.max(0, counted - a.first) * a.restRate);
}

/**
 * A retirement depot's contribution years up to today, newest first. The contribution is what was
 * paid in, not what was bought (purchases also reinvest distributions); withdrawals come off, so a
 * returned debit does not count. Empty when purchases are known but no deposits: then the money's
 * way in is not in the transactions, and 0 would be wrong.
 */
export function retirementYears(txs: Pick<ParsedPortfolioTx, "date" | "type" | "amount">[], today: string): RetirementYearDto[] {
  const moved = txs.filter((t) => t.type === "deposit" || t.type === "withdrawal");
  if (!moved.length && txs.some((t) => t.type === "buy" || t.type === "snapshot")) return [];
  const out: RetirementYearDto[] = [];
  const first = Math.max(BASIC_ALLOWANCE.from, Number((moved.map((t) => t.date).sort()[0] ?? today).slice(0, 4)));
  for (let year = Number(today.slice(0, 4)); year >= first; year--) {
    const contribution = Math.max(0, moved.filter((t) => t.date.startsWith(`${year}-`)).reduce((s, t) => s + t.amount, 0));
    const allowance = basicAllowance(contribution);
    out.push({ year, contribution, allowance, open: Math.max(0, BASIC_ALLOWANCE.maximum - contribution), openAllowance: basicAllowance(BASIC_ALLOWANCE.maximum) - allowance });
  }
  return out;
}

/**
 * The running year with `monthly` paid in every month to its end. This month counts with what is
 * not in yet, so a rate that failed shows at the latest in the month after.
 */
export function retirementForecast(txs: Pick<ParsedPortfolioTx, "date" | "type" | "amount">[], monthly: number, today: string): RetirementForecastDto | null {
  const now = retirementYears(txs, today)[0];
  if (!now) return null;
  const paid = txs.filter((t) => (t.type === "deposit" || t.type === "withdrawal") && t.date.startsWith(today.slice(0, 7))).reduce((s, t) => s + t.amount, 0);
  const due = Math.max(0, monthly - Math.max(0, paid));
  const later = 12 - Number(today.slice(5, 7));
  const contribution = now.contribution + due + later * monthly;
  const missing = Math.max(0, BASIC_ALLOWANCE.maximum - contribution);
  const months = later + (due > 0 ? 1 : 0);
  return { year: now.year, contribution, allowance: basicAllowance(contribution), missing, neededMonthly: missing && months ? Math.ceil(now.open / months) : null };
}

/** Internal rate of return per year of dated cash flows (− = paid in, + = received); null without a sign change. */
export function irr(flows: { date: string; amount: number }[]): number | null {
  if (!flows.some((f) => f.amount < 0) || !flows.some((f) => f.amount > 0)) return null;
  const t0 = Date.parse(flows[0]!.date);
  const years = flows.map((f) => (Date.parse(f.date) - t0) / (365.25 * 86_400_000));
  const npv = (r: number) => flows.reduce((s, f, i) => s + f.amount / (1 + r) ** years[i]!, 0);
  let lo = -0.99;
  let hi = 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** Standard deviation of monthly returns, per year (× √12); null with fewer than 3 months. */
export function volatility(monthly: number[]): number | null {
  if (monthly.length < 3) return null;
  const mean = monthly.reduce((a, b) => a + b, 0) / monthly.length;
  const variance = monthly.reduce((a, r) => a + (r - mean) ** 2, 0) / (monthly.length - 1);
  return Math.sqrt(variance) * Math.sqrt(12);
}

// ---------- taxes ----------

/**
 * Base rates (Basiszins) for the advance lump sum as published by the Federal Ministry of
 * Finance, in hundredths of a percent; a negative one means no advance lump sum. Years not listed
 * are entered by the user.
 */
export const BASE_RATES: Readonly<Record<number, number>> = { 2018: 87, 2019: 52, 2020: 7, 2021: -45, 2022: -5, 2023: 255, 2024: 229, 2025: 253, 2026: 320 };

/** Saver's allowance (Sparer-Pauschbetrag) of a single person, cents: 1,000 € since 2023, 801 € before. */
export const defaultAllowance = (year: number) => (year >= 2023 ? 100_000 : 80_100);

/** Partial exemption (Teilfreistellung) of equity funds: 30 % of their income is tax-free. */
export const EQUITY_FUND_EXEMPTION = 0.3;

/** Capital gains tax with solidarity surcharge (no church tax). */
export const CAPITAL_GAINS_TAX = 0.26375;

/** Either or both; a field left out stays, null resets it to the default. */
export const taxYearInputSchema = z
  .object({
    allowance: z.number().int().min(0).max(100_000_000).nullable().optional(),
    /** Hundredths of a percent (253 = 2.53 %). */
    baseRate: z.number().int().min(-2000).max(2000).nullable().optional(),
  })
  .refine((x) => x.allowance !== undefined || x.baseRate !== undefined, { message: "invalid_input" });
export type TaxYearInput = z.input<typeof taxYearInputSchema>;

export const exemptionInputSchema = z.object({
  amount: z.number().int().min(0).max(100_000_000),
  used: z.number().int().min(0).max(100_000_000).nullable(),
});
export type ExemptionInput = z.input<typeof exemptionInputSchema>;

export const portfolioTaxesQuerySchema = portfolioDashboardQuerySchema.extend({ year: z.coerce.number().int().min(2000).max(2100).optional() });

/** One fund's advance lump sum of a year. */
export interface AdvanceFundDto {
  isin: string;
  name: string;
  /** Value at the start of the year of the shares held then and bought during it (bought ones less 1/12 per month before). */
  startValue: number;
  /** Basisertrag: start value × base rate × 0.7. */
  base: number;
  /** Price gain over the year plus distributions – the most it can be. */
  cap: number;
  distributions: number;
  /** Vorabpauschale before the partial exemption. */
  gross: number;
  /** What counts for tax (equity funds: 70 %). */
  taxable: number;
}

export interface AdvanceDto {
  /** Base rate used, hundredths of a percent; null when unknown (then no amounts). */
  baseRate: number | null;
  /** As the bank's statements state it (DKB from Paperless); null when there are none. */
  statement: { gross: number; taxable: number; tax: number } | null;
  gross: number;
  taxable: number;
  funds: AdvanceFundDto[];
}

export interface TaxDepotDto {
  id: string;
  name: string;
  broker: PortfolioBroker;
  /** Exemption order (Freistellungsauftrag) of the year, cents. */
  exemption: number;
  /** Used as the bank states it; null = estimated. */
  usedManual: number | null;
  /** Taxable part of the year's dividends (gross; funds 70 %). */
  dividends: number;
  /** Taxable part of the year's realised gains and losses (funds 70 %). */
  realized: number;
  /**
   * Interest credited in the year on the user's accounts at the same bank (same bank code in the
   * IBAN as the settlement account, e.g. the DKB Tagesgeld): gross from the settlement's purpose,
   * the tax withheld on it and the accounts; it uses the same exemption order.
   */
  interest: { gross: number; tax: number; accounts: string[] };
  /** The year before's advance lump sum, taxed at the start of this year. */
  advance: AdvanceDto;
  /** Dividends + realised + interest + advance: income that uses the exemption first. */
  income: number;
  /** Estimated use of the exemption: the income, at most the exemption. */
  usedEstimate: number;
  /** Income beyond the exemption (taxed). */
  over: number;
  /** Taxes withheld on its transactions in the year. */
  taxPaid: number;
  /** This year's advance lump sum (estimated with today's prices while running), taxed next January. */
  nextAdvance: AdvanceDto;
  /** Used per the latest bank statement of the year: exemption − allowance left (null without one). */
  usedStatement: { used: number; date: string } | null;
  /** The bank's income statements of the year. */
  statements: PortfolioStatementDto[];
}

export interface PortfolioStatementDto {
  documentId: number;
  kind: PortfolioStatementKind;
  date: string;
  isin: string;
  name: string;
  shares: number;
  gross: number;
  taxable: number;
  allowanceUsed: number;
  tax: number;
  net: number;
  /** A merger's incoming security (else null). */
  newName: string | null;
}

export interface PortfolioTaxesDto {
  year: number;
  /** Years with depot transactions, up to the current one. */
  years: number[];
  /** Saver's allowance of the year, cents (the user's or the default). */
  allowance: number;
  allowanceIsDefault: boolean;
  /** Base rate of the year and of the year before as entered by the user, else built in (null when neither). */
  baseRate: { value: number | null; source: "user" | "builtin" | null };
  previousBaseRate: { value: number | null; source: "user" | "builtin" | null };
  /** The taxed depots; retirement depots are in `untaxed`. */
  depots: TaxDepotDto[];
  /** Retirement depots (Altersvorsorgedepot): no tax while saving, in none of the figures. */
  untaxed: { id: string; name: string }[];
}

/**
 * Advance lump sum (Vorabpauschale, § 18 InvStG) of one fund in a year: the base return (value at
 * the start × base rate × 0.7; shares bought during the year count less 1/12 per full month before
 * the purchase), at most the year's price gain plus distributions, less the distributions; never
 * below 0. Prices in millionths, money in cents, `rate` as a fraction.
 */
export function advanceLumpSum(i: {
  sharesStart: number;
  buys: { month: number; shares: number }[];
  sharesEnd: number;
  startPrice: number;
  endPrice: number;
  distributions: number;
  rate: number;
}): { startValue: number; base: number; cap: number; gross: number } {
  const weighted = i.sharesStart + i.buys.reduce((s, b) => s + (b.shares * (12 - b.month)) / 12, 0);
  const startValue = holdingValue(weighted, i.startPrice);
  const base = Math.round(startValue * 0.7 * Math.max(0, i.rate));
  const cap = Math.max(0, holdingValue(i.sharesEnd, i.endPrice) - holdingValue(i.sharesEnd, i.startPrice) + i.distributions);
  return { startValue, base, cap, gross: Math.max(0, Math.min(base, cap) - i.distributions) };
}

/** The part of a fund's or stock's income that counts for tax: equity funds 70 %, the rest all. */
export const taxablePart = (kind: SecurityKind, amount: number) => Math.round(kind === "etf" ? amount * (1 - EQUITY_FUND_EXEMPTION) : amount);

/** The bank code (BLZ) of a German IBAN, else null. */
export const bankCode = (iban: string | null | undefined) => (iban && /^DE\d{20}$/.test(iban) ? iban.slice(4, 12) : null);

/**
 * Interest from a bank's account settlement in a booking's purpose ("Abrechnung 30.09.2026 …
 * Zinsen für Guthaben 75,87+ … Kapitalertragsteuer 18,97- Solidaritätszuschlag 1,04-", as the
 * DKB writes it): gross interest and the taxes withheld in cents, and the settlement day (the
 * year it counts for); null when the purpose shows no credit interest.
 */
export function accountInterest(purpose: string, bookingDate: string): { gross: number; tax: number; date: string } | null {
  const cents = (raw: string) => Math.round(Number(raw.replace(/\./g, "").replace(",", ".")) * 100);
  const gross = /Zinsen f(?:ü|ue)r Guthaben\s+([\d.]+,\d{2})\s*\+/i.exec(purpose);
  if (!gross) return null;
  const tax = ["Kapitalertragsteuer", "Solidarit(?:ä|ae)tszuschlag", "Kirchensteuer"].reduce((sum, name) => {
    const m = new RegExp(`${name}\\s+([\\d.]+,\\d{2})\\s*-`, "i").exec(purpose);
    return sum + (m ? cents(m[1]!) : 0);
  }, 0);
  const at = /Abrechnung\s+(\d{2})\.(\d{2})\.(\d{4})/.exec(purpose);
  return { gross: cents(gross[1]!), tax, date: at ? `${at[3]}-${at[2]}-${at[1]}` : bookingDate };
}

/** One expected distribution of a security in the coming 12 months (all depots together). */
export interface DividendForecastDto {
  isin: string;
  name: string;
  kind: SecurityKind;
  /** Payment day: announced, else estimated (the day of last year's payment a year on). */
  date: string;
  /** Announced by the outside source (DivvyDiary): pay day, ex-day and amount are known. */
  announced: boolean;
  /** Ex-day of an announced one. */
  exDate: string | null;
  /** The payment of last year an estimated one is projected from (null when announced). */
  basedOn: string | null;
  /** The estimated day has passed and nothing came yet. */
  late: boolean;
  /** Shares held today, millionths. */
  shares: number;
  /** Gross per share as announced (in EUR at the ECB rate) or as last year (credited + tax), millionths of EUR. */
  perShare: number;
  /** Shares today × per share, cents. */
  gross: number;
  /** After the estimated tax (saver's allowance left on the depot's exemption order, partial exemption of equity funds, US withholding), cents. */
  net: number;
}

type ForecastTx = HoldingTx & { portfolioId: string };

/** A dividend as an outside source lists it: per share in its currency and in EUR, millionths. */
export interface AnnouncedDividendDto {
  exDate: string;
  payDate: string;
  amount: number;
  currency: string;
  amountEur: number | null;
  special: boolean;
}

/** Projected and announced payments this close stand for the same one. */
const SAME_PAYMENT_DAYS = 40;

const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const nextYear = (date: string) => {
  const d = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  return d.endsWith("-02-29") ? d.replace("-02-29", "-02-28") : d;
};

/** US dividends: 15 % withheld at source (with the W-8BEN form), credited against the German tax. */
const US_WITHHOLDING = 0.15;

/**
 * The distributions expected in the 12 months after `today`, from the depots' own history: every
 * payment of a security still held from the last year (plus 45 days, so a payment due these days
 * is not lost) recurs a year later at the same gross per share, for the shares held today. A
 * projected day that has passed counts as received when the security paid since 45 days before
 * it, else it is still expected (`late`). Securities that paid nothing in that span (suspended
 * dividends, accumulating funds) get no forecast. Per share = the payment ÷ the shares held 14
 * days before it (around the ex-day).
 * Announced dividends (`announced`, ISIN → list, from an outside source) replace the projections
 * within 40 days of their pay day and come in for securities without history: amount in EUR ×
 * the shares held before the ex-day (today's while it is ahead); received when a payment was
 * booked between the ex-day and 45 days after the pay day, else expected (`late` once the pay day
 * has passed). Net: per depot, the taxable part (equity funds 70 %) is first covered by
 * `allowanceLeft` (depot → year → cents, used up in date order), the rest taxed at 26.375 %; US
 * stocks at least their 15 % withholding. Depots in `untaxed` (retirement depots) pay no German
 * tax; the US withholding stays.
 */
export function dividendForecast(
  txs: ForecastTx[],
  today: string,
  allowanceLeft: Map<string, Map<number, number>> = new Map(),
  announced: Map<string, AnnouncedDividendDto[]> = new Map(),
  untaxed: ReadonlySet<string> = new Set(),
): DividendForecastDto[] {
  const depots = [...new Set(txs.map((t) => t.portfolioId))];
  const byDepot = new Map(depots.map((id) => [id, txs.filter((t) => t.portfolioId === id)]));
  const sharesOn = (date: string | null) => new Map(depots.map((id) => [id, positions(byDepot.get(id)!, date)]));
  const now = sharesOn(today);
  const held = (pos: Map<string, Map<string, Position>>, isin: string) => [...pos.values()].reduce((s, m) => s + Math.max(0, m.get(isin)?.shares ?? 0), 0);
  const split = (pos: Map<string, Map<string, Position>>, isin: string, perShare: number) =>
    depots.map((id) => ({ id, gross: Math.round((perShare * Math.max(0, pos.get(id)!.get(isin)?.shares ?? 0)) / (10_000 * MICRO)) })).filter((x) => x.gross > 0);
  const from = addDays(today, -365 - 45);
  const horizon = addDays(today, 365);
  const payments = txs.filter((t) => t.type === "dividend" && t.isin && t.amount + t.tax > 0).sort((a, b) => a.date.localeCompare(b.date));
  const items: (DividendForecastDto & { perDepot: { id: string; gross: number }[] })[] = [];
  const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
  for (const isin of new Set([...payments.map((t) => t.isin!), ...announced.keys()])) {
    if (held(now, isin) <= 0) continue;
    const own = payments.filter((t) => t.isin === isin);
    const name = [...txs].reverse().find((t) => t.isin === isin && t.name)?.name || isin;
    const kind = securityKind(isin, name);
    const mine: typeof items = [];
    // One event per payment day (several depots, or a payment split in two bookings within 10 days)
    const events: { date: string; gross: number }[] = [];
    for (const t of own) {
      const last = events.at(-1);
      if (last && t.date <= addDays(last.date, 10)) last.gross += t.amount + t.tax;
      else events.push({ date: t.date, gross: t.amount + t.tax });
    }
    for (const e of events.filter((x) => x.date > from && x.date <= today)) {
      const before = held(sharesOn(addDays(e.date, -14)), isin) || held(sharesOn(addDays(e.date, -1)), isin);
      if (before <= 0) continue;
      const date = nextYear(e.date);
      let late = false;
      if (date <= today) {
        if (own.some((t) => t.date > addDays(e.date, 45) && t.date >= addDays(date, -45))) continue;
        late = true;
      }
      const perShare = Math.round((e.gross * 10_000 * MICRO) / before);
      const perDepot = split(now, isin, perShare);
      const gross = perDepot.reduce((s, x) => s + x.gross, 0);
      if (gross > 0) mine.push({ isin, name, kind, date, announced: false, exDate: null, basedOn: e.date, late, shares: held(now, isin), perShare, gross, net: gross, perDepot });
    }
    for (const a of announced.get(isin) ?? []) {
      if (!a.amountEur || a.payDate <= addDays(today, -45) || a.payDate > horizon) continue;
      for (let i = mine.length - 1; i >= 0; i--) if (!mine[i]!.announced && daysApart(mine[i]!.date, a.payDate) <= SAME_PAYMENT_DAYS) mine.splice(i, 1);
      if (own.some((t) => t.date >= a.exDate && t.date >= addDays(a.payDate, -10) && t.date <= addDays(a.payDate, 45))) continue;
      const pos = a.exDate <= today ? sharesOn(addDays(a.exDate, -1)) : now;
      const perDepot = split(pos, isin, a.amountEur);
      const gross = perDepot.reduce((s, x) => s + x.gross, 0);
      if (gross > 0) mine.push({ isin, name, kind, date: a.payDate, announced: true, exDate: a.exDate, basedOn: null, late: a.payDate <= today, shares: held(pos, isin), perShare: a.amountEur, gross, net: gross, perDepot });
    }
    items.push(...mine);
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || b.gross - a.gross);
  // Taxes in date order, each depot using up what is left of its allowance per year
  const left = new Map([...allowanceLeft].map(([id, years]) => [id, new Map(years)]));
  for (const item of items) {
    const year = Number((item.late ? today : item.date).slice(0, 4));
    let tax = 0;
    for (const d of item.perDepot) {
      const years = left.get(d.id) ?? new Map<number, number>();
      left.set(d.id, years);
      const taxable = untaxed.has(d.id) ? 0 : taxablePart(item.kind, d.gross);
      const covered = Math.min(Math.max(0, years.get(year) ?? 0), taxable);
      years.set(year, (years.get(year) ?? 0) - covered);
      const german = Math.round((taxable - covered) * CAPITAL_GAINS_TAX);
      tax += item.isin.startsWith("US") && item.kind === "stock" ? Math.max(Math.round(d.gross * US_WITHHOLDING), german) : german;
    }
    item.net = item.gross - tax;
  }
  return items.map(({ perDepot: _, ...x }) => x);
}

/**
 * Instance setting (System → Connections → Prices & dividends): whether the evening run fetches
 * prices (Lang & Schwarz, Tradegate) and, with them, announced dividends from DivvyDiary.
 */
export const securityDataSettingsSchema = z.object({ prices: z.boolean(), dividends: z.boolean() });
export type SecurityDataSettings = z.infer<typeof securityDataSettingsSchema>;
