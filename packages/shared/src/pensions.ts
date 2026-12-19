import { z } from "zod";
import { parseCsv } from "./budget.ts";
import { isValidDay } from "./calendar.ts";
import { parseMoney } from "./ledgers.ts";

/** Statutory (first pillar, also professional pension schemes), occupational, private. */
export const PENSION_PILLARS = ["statutory", "occupational", "private"] as const;
export type PensionPillar = (typeof PENSION_PILLARS)[number];

/** What a value is: a monthly pension, a lump sum instead of it, or a capital value. */
export const PENSION_KINDS = ["pension", "lumpSum", "capital"] as const;
export type PensionKind = (typeof PENSION_KINDS)[number];

/** Guaranteed or projected; reached today or reachable at the start with further contributions. */
export const PENSION_LEVELS = ["guaranteedReached", "projectedReached", "guaranteedReachable", "projectedReachable"] as const;
export type PensionLevel = (typeof PENSION_LEVELS)[number];

export type PensionValueKey = `${PensionKind}${Capitalize<PensionLevel>}`;
export const pensionKey = (kind: PensionKind, level: PensionLevel) => `${kind}${level[0]!.toUpperCase()}${level.slice(1)}` as PensionValueKey;
export const PENSION_VALUE_KEYS: PensionValueKey[] = PENSION_KINDS.flatMap((k) => PENSION_LEVELS.map((l) => pensionKey(k, l)));

/** Yes/no facts the export gives per claim. */
export const PENSION_FLAGS = ["adjusted", "noClaimYet", "noContributions", "invalidity", "survivors", "socialContributions", "tax", "offset"] as const;
export type PensionFlag = (typeof PENSION_FLAGS)[number];
export type PensionFlags = Partial<Record<PensionFlag, boolean | null>>;

export type PensionValues = Record<PensionValueKey, number | null> & { currentCapital: number | null };

/** The pillar from the product type as the export names it. */
export function pillarOf(productType: string): PensionPillar {
  const s = productType.toLowerCase();
  if (/direktversicherung|pensionskasse|pensionsfonds|unterstützungskasse|direktzusage|betrieblich|zusatzversorgung/.test(s)) return "occupational";
  if (/gesetzliche|beamten|versorgungswerk|landwirte/.test(s)) return "statutory";
  return "private";
}

/** A reference compared on letters and digits only ("12-345 678" = "12345678"). */
export const referenceKey = (s: string) => s.replace(/[^0-9a-z]/gi, "").toUpperCase();

/** A reference date older than this many months is shown as stale. */
export const PENSION_STALE_MONTHS = 15;
export function isPensionStale(asOf: string, today: string): boolean {
  const [y, m] = [+today.slice(0, 4), +today.slice(5, 7)];
  const back = y * 12 + m - 1 - PENSION_STALE_MONTHS;
  const limit = `${Math.floor(back / 12)}-${String((back % 12) + 1).padStart(2, "0")}${today.slice(7)}`;
  return asOf < limit;
}

// ---- CSV export of the "Digitale Rentenübersicht" ----

const COLUMNS = {
  provider: "Unternehmensbezeichnung",
  brand: "Bezeichnung der Gesellschaft / Marke / Firma",
  reference: "Aktenzeichen / Ordnungsbegriff",
  productType: "Produktart",
  product: "Produktbezeichnung",
  lumpSumStart: "Leistungsbeginn Einmalbetrag",
  pensionStart: "Leistungsbeginn Rente",
  pensionEnd: "Leistungsende Rente",
  interval: "Intervall Rentenangabe",
  claimKind: "Anspruch",
  benefit: "Leistungsart",
  asOf: "Stichtag Wertangaben",
  currentCapital: "Stand Kapital",
} as const;

const VALUE_COLUMNS: Record<PensionValueKey, string> = {
  pensionGuaranteedReached: "Garantiert erreichte Rente",
  pensionProjectedReached: "Prognostiziert erreichte Rente",
  pensionGuaranteedReachable: "Garantiert erreichbare Rente",
  pensionProjectedReachable: "Prognostiziert erreichbare Rente",
  lumpSumGuaranteedReached: "Garantiert erreichter Einmalbetrag",
  lumpSumProjectedReached: "Prognostiziert erreichter Einmalbetrag",
  lumpSumGuaranteedReachable: "Garantiert erreichbarer Einmalbetrag",
  lumpSumProjectedReachable: "Prognostiziert erreichbarer Einmalbetrag",
  capitalGuaranteedReached: "Garantiert erreichter Kapitalwert",
  capitalProjectedReached: "Prognostiziert erreichter Kapitalwert",
  capitalGuaranteedReachable: "Garantiert erreichbarer Kapitalwert",
  capitalProjectedReachable: "Prognostiziert erreichbarer Kapitalwert",
};

const FLAG_COLUMNS: Record<PensionFlag, string> = {
  adjusted: "Rentenanpassung",
  noClaimYet: "Noch kein Anspruch",
  noContributions: "Keine Beitragszahlung",
  invalidity: "Invaliditätsabsicherung",
  survivors: "Hinterbliebenenabsicherung",
  socialContributions: "Sozialabgabenpflicht",
  tax: "Steuerpflicht",
  offset: "Anrechnung",
};

export interface PensionCsvRow {
  provider: string;
  product: string;
  productType: string;
  pillar: PensionPillar;
  reference: string;
  pensionStart: string | null;
  lumpSumStart: string | null;
  pensionEnd: string | null;
  benefit: string;
  flags: PensionFlags;
  asOf: string;
  values: PensionValues;
}

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
/** "01.10.2049" → "2049-10-01"; anything else → null. */
function germanDay(s: string | undefined): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(clean(s));
  const d = m ? `${m[3]}-${m[2]}-${m[1]}` : "";
  return isValidDay(d) ? d : null;
}
function amount(s: string | undefined): number | null {
  const v = clean(s);
  if (!v) return null;
  const c = parseMoney(v);
  return c !== null && c >= 0 ? c : null;
}
function yesNo(s: string | undefined): boolean | null {
  const v = clean(s).toLowerCase();
  return v === "ja" ? true : v === "nein" ? false : null;
}

/**
 * Reads the CSV export ("Vorsorgeansprüche") of the Digitale Rentenübersicht: columns by their
 * header names, one claim per row. `null` when no header row with provider, reference and
 * reference date is found; rows without a valid reference date are counted in `skipped`.
 */
export function parsePensionCsv(text: string): { rows: PensionCsvRow[]; skipped: number } | null {
  const table = parseCsv(text);
  const headerAt = table.findIndex((r) => [COLUMNS.provider, COLUMNS.reference, COLUMNS.asOf].every((h) => r.some((c) => clean(c) === h)));
  if (headerAt < 0) return null;
  const header = table[headerAt]!.map(clean);
  const col = (name: string) => header.indexOf(name);
  const cell = (row: string[], name: string) => {
    const i = col(name);
    return i < 0 ? undefined : row[i];
  };
  const rows: PensionCsvRow[] = [];
  let skipped = 0;
  for (const r of table.slice(headerAt + 1)) {
    const provider = clean(cell(r, COLUMNS.provider)) || clean(cell(r, COLUMNS.brand));
    if (!provider) continue;
    const asOf = germanDay(cell(r, COLUMNS.asOf));
    if (!asOf) {
      skipped++;
      continue;
    }
    // A yearly figure becomes a monthly one, so all pensions compare
    const yearly = /jahr/i.test(clean(cell(r, COLUMNS.interval)));
    const values = Object.fromEntries(
      PENSION_VALUE_KEYS.map((k) => {
        const v = amount(cell(r, VALUE_COLUMNS[k]));
        return [k, v !== null && yearly && k.startsWith("pension") ? Math.round(v / 12) : v];
      }),
    ) as Record<PensionValueKey, number | null>;
    const productType = clean(cell(r, COLUMNS.productType));
    rows.push({
      provider,
      product: clean(cell(r, COLUMNS.product)),
      productType,
      pillar: pillarOf(productType),
      reference: clean(cell(r, COLUMNS.reference)),
      pensionStart: germanDay(cell(r, COLUMNS.pensionStart)),
      lumpSumStart: germanDay(cell(r, COLUMNS.lumpSumStart)),
      pensionEnd: germanDay(cell(r, COLUMNS.pensionEnd)),
      benefit: [clean(cell(r, COLUMNS.claimKind)), clean(cell(r, COLUMNS.benefit))].filter(Boolean).join(" · "),
      flags: Object.fromEntries(PENSION_FLAGS.map((f) => [f, yesNo(cell(r, FLAG_COLUMNS[f]))])),
      asOf,
      values: { ...values, currentCapital: amount(cell(r, COLUMNS.currentCapital)) },
    });
  }
  return { rows, skipped };
}

// ---- Input and answers ----

const day = z.string().refine(isValidDay, { message: "invalid_date" });
const optionalDay = day.nullable().default(null);
const value = z.number().int().min(0).max(100_000_000_00).nullable().default(null);

export const pensionImportSchema = z.object({
  csv: z.string().min(1).max(1_000_000),
  dryRun: z.boolean().default(true),
});
export type PensionImportInput = z.input<typeof pensionImportSchema>;

export const pensionClaimInputSchema = z.object({
  provider: z.string().trim().min(1).max(200),
  product: z.string().trim().max(200).default(""),
  productType: z.string().trim().max(300).default(""),
  pillar: z.enum(PENSION_PILLARS).default("private"),
  reference: z.string().trim().max(100).default(""),
  pensionStart: optionalDay,
  lumpSumStart: optionalDay,
  pensionEnd: optionalDay,
  benefit: z.string().trim().max(300).default(""),
  contractId: z.string().min(1).nullable().default(null),
  notes: z.string().trim().max(1000).default(""),
  /** Paperless full-text search for the claim's letters; "" = built from the reference. */
  paperlessQuery: z.string().trim().max(200).default(""),
  archived: z.boolean().default(false),
});
export type PensionClaimInput = z.input<typeof pensionClaimInputSchema>;

/** A value set on a reference date; the same date again replaces it. */
export const pensionValueInputSchema = z.object({
  asOf: day,
  ...(Object.fromEntries(PENSION_VALUE_KEYS.map((k) => [k, value])) as Record<PensionValueKey, typeof value>),
  currentCapital: value,
});
export type PensionValueInput = z.input<typeof pensionValueInputSchema>;

export type PensionValueDto = PensionValues & { id: string; asOf: string };

export interface PensionClaimDto {
  id: string;
  provider: string;
  product: string;
  productType: string;
  pillar: PensionPillar;
  reference: string;
  pensionStart: string | null;
  lumpSumStart: string | null;
  pensionEnd: string | null;
  benefit: string;
  flags: PensionFlags | null;
  /** The linked contract with its cost per month (null when irregular). */
  contract: { id: string; name: string; monthly: number | null } | null;
  /** A contract whose number equals the reference, while none is linked. */
  suggestedContract: { id: string; name: string } | null;
  notes: string;
  /** The Paperless search as entered ("" = the default from the reference, `pensionPaperlessQuery`). */
  paperlessQuery: string;
  archived: boolean;
  /** Newest first. */
  values: PensionValueDto[];
}

/** The expected pension against today's costs (all monthly cents). */
export interface PensionCoverageDto {
  /** Running contracts per month without those linked to a claim (their contributions end with the pension). */
  fixedCosts: number;
  /** The contributions left out above. */
  contributions: number;
  /** Average expenses per month of the last whole months with bookings (up to 12); null without any. */
  expenses: number | null;
  expenseMonths: number;
  /** The projected reachable pensions in today's money (`PENSION_INFLATION` a year until each start). */
  projectedToday: number;
  /** The deductions in retirement the user expects (tax, health and care insurance), in percent. */
  deductions: PensionDeductions;
  /** The three pension sums after the deductions; null while no rate is set. */
  net: PensionNetSums | null;
  /** The costs in retirement: the yardsticks the card draws. */
  retirement: PensionRetirementCosts;
}

/**
 * Costs expected in retirement, in today's money: the fixed costs without the contracts ending
 * before the first pension starts and with the amounts entered for retirement; the expenses less the
 * same savings and the contributions into pension contracts.
 */
export interface PensionRetirementCosts {
  /** The first pension start of the claims not archived; null without one. */
  from: string | null;
  fixedCosts: number;
  expenses: number | null;
  /** The contracts that change, per month: today and in retirement (0 = ends). */
  changes: { id: string; name: string; endDate: string | null; today: number; retirement: number }[];
}

/** Monthly pensions compared with today's costs: guaranteed reachable, projected reachable at the start and in today's money. */
export interface PensionNetSums {
  guaranteedReachable: number;
  projectedReachable: number;
  projectedToday: number;
}

export interface PensionsDto {
  claims: PensionClaimDto[];
  /** Sums over the claims not archived, each with its newest values: monthly pensions and lump sums per level. */
  totals: { pension: Record<PensionLevel, number>; lumpSum: Record<PensionLevel, number> };
  coverage: PensionCoverageDto;
}

export interface PensionImportDto {
  dryRun: boolean;
  rows: { provider: string; product: string; reference: string; asOf: string; status: "new" | "update" | "known" }[];
  skipped: number;
}

/** The sums the tiles show: per level the newest values of the claims not archived (lump sums apart). */
export function pensionTotals(claims: Pick<PensionClaimDto, "archived" | "values">[]): PensionsDto["totals"] {
  const zero = () => Object.fromEntries(PENSION_LEVELS.map((l) => [l, 0])) as Record<PensionLevel, number>;
  const totals = { pension: zero(), lumpSum: zero() };
  for (const c of claims) {
    const latest = c.values[0];
    if (c.archived || !latest) continue;
    for (const l of PENSION_LEVELS) {
      totals.pension[l] += latest[pensionKey("pension", l)] ?? 0;
      totals.lumpSum[l] += latest[pensionKey("lumpSum", l)] ?? 0;
    }
  }
  return totals;
}

const deductionRate = z.number().min(0).max(100).nullable().default(null);

/**
 * Expected deductions from the pensions in retirement, in percent: one rate for all, and optionally
 * one per pillar (statutory pensions pay health and care insurance, occupational ones are taxed in
 * full, private ones only with their yield share). A pillar without its own rate takes the general one.
 */
export const pensionDeductionsSchema = z.object({
  /** Health insurance in retirement: statutory or private; it only picks the help text, nothing is computed from it. */
  healthInsurance: z.enum(["statutory", "private"]).nullable().default(null),
  rate: deductionRate,
  pillars: z.object({ statutory: deductionRate, occupational: deductionRate, private: deductionRate }).default({ statutory: null, occupational: null, private: null }),
});
export type PensionDeductions = z.infer<typeof pensionDeductionsSchema>;
export const NO_PENSION_DEDUCTIONS: PensionDeductions = { healthInsurance: null, rate: null, pillars: { statutory: null, occupational: null, private: null } };

/** The rate for a pillar: its own, else the general one; null when neither is set. */
export function pensionDeductionRate(d: PensionDeductions, pillar: PensionPillar): number | null {
  return d.pillars[pillar] ?? d.rate;
}

/** The rates as text: "20 %", with own pillar rates "20 % · Privat 10 %" (pillar names from the UI). */
export function pensionDeductionsText(d: PensionDeductions, pillars: Record<PensionPillar, string>, locale: string): string {
  const pct = (n: number) => `${n.toLocaleString(locale)} %`;
  const own = PENSION_PILLARS.filter((x) => d.pillars[x] !== null).map((x) => `${pillars[x]} ${pct(d.pillars[x]!)}`);
  return [d.rate !== null ? pct(d.rate) : "", ...own].filter(Boolean).join(" · ");
}

/**
 * The compared sums after the deductions, claim by claim with the rate of its pillar (a pillar
 * without any rate counts in full); null while no rate is set at all.
 */
export function netPensionSums(claims: Pick<PensionClaimDto, "archived" | "values" | "pensionStart" | "pillar">[], d: PensionDeductions, today: string): PensionNetSums | null {
  if (d.rate === null && PENSION_PILLARS.every((p) => d.pillars[p] === null)) return null;
  const sums: PensionNetSums = { guaranteedReachable: 0, projectedReachable: 0, projectedToday: 0 };
  for (const c of claims) {
    const latest = c.values[0];
    if (c.archived || !latest) continue;
    const keep = 1 - (pensionDeductionRate(d, c.pillar) ?? 0) / 100;
    sums.guaranteedReachable += Math.round((latest.pensionGuaranteedReachable ?? 0) * keep);
    if (latest.pensionProjectedReachable !== null) {
      sums.projectedReachable += Math.round(latest.pensionProjectedReachable * keep);
      sums.projectedToday += Math.round(inTodaysMoney(latest.pensionProjectedReachable, today, c.pensionStart) * keep);
    }
  }
  return sums;
}

/** Inflation assumed to bring projected pensions back to today's money. */
export const PENSION_INFLATION = 0.02;

/** A future amount in today's money: discounted by `PENSION_INFLATION` a year from today to the day it is paid from. */
export function inTodaysMoney(cents: number, today: string, from: string | null): number {
  if (!from || from <= today) return cents;
  const years = (Date.parse(`${from}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / (365.25 * 86_400_000);
  return Math.round(cents / (1 + PENSION_INFLATION) ** years);
}

/** The projected reachable monthly pensions of the claims not archived, each in today's money until its start. */
export function projectedInTodaysMoney(claims: Pick<PensionClaimDto, "archived" | "values" | "pensionStart">[], today: string): number {
  return claims.reduce((sum, c) => {
    const v = c.archived ? null : (c.values[0]?.pensionProjectedReachable ?? null);
    return v === null ? sum : sum + inTodaysMoney(v, today, c.pensionStart);
  }, 0);
}

/** An example for the help on today's money: the biggest projected pension still to start, at its start and today. */
export function todaysMoneyExample(claims: Pick<PensionClaimDto, "archived" | "values" | "pensionStart">[], today: string): { nominal: number; today: number; year: string } | null {
  let best: { nominal: number; today: number; year: string } | null = null;
  for (const c of claims) {
    const v = c.archived ? null : (c.values[0]?.pensionProjectedReachable ?? null);
    if (v === null || !c.pensionStart || c.pensionStart <= today || (best && best.nominal >= v)) continue;
    best = { nominal: v, today: inTodaysMoney(v, today, c.pensionStart), year: c.pensionStart.slice(0, 4) };
  }
  return best;
}

/**
 * Paperless full-text search for a claim's letters: the query entered, else the reference as a
 * phrase of its parts (letters print "77-123456-1" or "12 150385 D 123") or written together.
 * A German pension insurance number (`12 345678 A 123`) gets its usual spacing.
 */
export function pensionPaperlessQuery(claim: Pick<PensionClaimDto, "paperlessQuery" | "reference">): string {
  if (claim.paperlessQuery.trim()) return claim.paperlessQuery.trim();
  const compact = referenceKey(claim.reference);
  if (!compact) return "";
  const drv = /^(\d{2})(\d{6})([A-Z])(\d{3})$/.exec(compact);
  const parts = drv ? drv.slice(1) : (claim.reference.match(/[0-9A-Za-z]+/g) ?? []);
  const phrase = parts.join(" ");
  return parts.length > 1 ? `"${phrase}" OR ${compact}` : compact;
}

/** The help's texts for the yardsticks (the web's and the app's i18n). */
export interface YardstickTexts {
  fixed: (contributions: string | null) => string;
  expenses: (months: number | null) => string;
  bars: string;
  retirementFixed: (amount: string, today: string) => string;
  retirementExpenses: (amount: string, today: string) => string;
  change: (name: string, today: string, retirement: string | null, ends: string | null) => string;
  retirementHint: (from: string | null) => string;
}

/** The help's lines on the yardsticks: fixed costs and expenses today and in retirement, the contracts that change. */
export function pensionYardstickLines(coverage: PensionCoverageDto, h: YardstickTexts, money: (cents: number) => string, date: (day: string) => string): string[] {
  const r = coverage.retirement;
  const lines = [h.fixed(coverage.contributions > 0 ? money(coverage.contributions) : null)];
  if (r.changes.length) {
    lines.push(h.retirementFixed(money(r.fixedCosts), money(coverage.fixedCosts)));
    for (const c of r.changes) lines.push(h.change(c.name, money(c.today), c.retirement ? money(c.retirement) : null, c.retirement === 0 && c.endDate && r.from && c.endDate < r.from ? date(c.endDate) : null));
  }
  lines.push(h.expenses(coverage.expenses !== null ? coverage.expenseMonths : null));
  if (r.expenses !== null && coverage.expenses !== null && r.expenses !== coverage.expenses) lines.push(h.retirementExpenses(money(r.expenses), money(coverage.expenses)));
  lines.push(h.bars, h.retirementHint(r.from ? date(r.from) : null));
  return lines;
}
