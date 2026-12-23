import { contract, inventoryItem, budgetAccount, budgetAsset, budgetAssetValue, budgetBooking, budgetCategory, budgetImport, budgetLimit, budgetRule, budgetSplit, receipt, vehicle, vehicleCost, type Db } from "@trackalizer/db";
import {
  budgetAssetInputSchema,
  budgetAssetValueInputSchema,
  budgetNetWorthQuerySchema,
  shiftMonth,
  bookingParts,
  FEE_CATEGORY_ID,
  securitiesFee,
  SOURCE_FORMAT,
  orderNumber,
  orderPending,
  budgetAccountInputSchema,
  budgetBookingInputSchema,
  budgetBookingQuerySchema,
  budgetBookingUpdateSchema,
  budgetCategoryInputSchema,
  budgetCategoryUpdateSchema,
  EVERYDAY_ACCOUNT_KINDS,
  budgetMonthQuerySchema,
  budgetPeriodQuerySchema,
  budgetLimitDeleteSchema,
  cardPayment,
  fuelFromBookingSchema,
  budgetLimitInputSchema,
  budgetLimitQuerySchema,
  limitAt,
  limitStatus,
  type BudgetLimitDto,
  type BudgetLimitsDto,
  periodDays,
  type BudgetPeriodDto,
  budgetRuleInputSchema,
  csvMappingSchema,
  detectPreset,
  findHeaderRow,
  mappingHeaders,
  presetOfMapping,
  mapRows,
  matchRule,
  monthEnd,
  parseCsv,
  ruleSuggestions,
  type BudgetAccountDto,
  type BudgetAccountKind,
  type BudgetBookingDto,
  type BudgetCategoryDto,
  type BudgetDirection,
  type BudgetImportDto,
  type BudgetMonthDto,
  type BudgetPreset,
  type BudgetRuleDto,
  type CsvMapping,
  type ParsedBooking,
} from "@trackalizer/shared";
import { and, asc, between, count, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { completeOrders } from "../portfolios.ts";
import { assetDtos, netWorth, ownAsset } from "../assets.ts";
import { matchContracts } from "../contracts.ts";
import { bookingFuelCandidates, categoriseByLinks, matchBookings, receiptCandidates } from "../bookingMatch.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { serverToday } from "./goals.ts";

type AccountRow = typeof budgetAccount.$inferSelect;
type BookingRow = typeof budgetBooking.$inferSelect;
type RuleRow = typeof budgetRule.$inferSelect;

const MAX_CSV_BYTES = 5 * 1024 * 1024;

const importSchema = z.object({
  fileName: z.string().max(200).default(""),
  /** The file, base64. */
  data: z.string().min(1).max(Math.ceil((MAX_CSV_BYTES * 4) / 3) + 4),
  /** Own column mapping when no preset fits (saved on the account). */
  mapping: csvMappingSchema.optional(),
  dryRun: z.boolean().default(true),
});

// ---------- helpers ----------

/** A vehicle link must be one of the user's own vehicles. */
const vehicleAllowed = (db: Db, me: string, input: { kind: string; vehicleId: string | null }) =>
  input.kind !== "vehicle" || !input.vehicleId || !!db.select({ id: vehicle.id }).from(vehicle).where(and(eq(vehicle.id, input.vehicleId), eq(vehicle.userId, me))).get();

const ownAccounts = (db: Db, me: string) => db.select().from(budgetAccount).where(eq(budgetAccount.userId, me)).orderBy(asc(budgetAccount.position), asc(budgetAccount.createdAt)).all();

const ownAccount = (db: Db, me: string, id: string) => db.select().from(budgetAccount).where(and(eq(budgetAccount.id, id), eq(budgetAccount.userId, me))).get();

function accountDtos(db: Db, rows: AccountRow[]): BudgetAccountDto[] {
  if (!rows.length) return [];
  const stats = new Map(
    db
      .select({ accountId: budgetBooking.accountId, sum: sql<number>`coalesce(sum(${budgetBooking.amount}), 0)`, n: count(), last: sql<string | null>`max(${budgetBooking.date})` })
      .from(budgetBooking)
      .where(inArray(budgetBooking.accountId, rows.map((r) => r.id)))
      .groupBy(budgetBooking.accountId)
      .all()
      .map((s) => [s.accountId, s]),
  );
  return rows.map((r) => {
    const s = stats.get(r.id);
    return {
      id: r.id,
      name: r.name,
      kind: r.kind as BudgetAccountKind,
      iban: r.iban,
      openingBalance: r.openingBalance,
      balance: r.openingBalance + (s?.sum ?? 0),
      bookings: s?.n ?? 0,
      lastDate: s?.last ?? null,
      csvFormat: r.csvFormat,
      archived: r.archived,
    };
  });
}

const categoryDto = (r: typeof budgetCategory.$inferSelect): BudgetCategoryDto => ({
  id: r.id,
  parentId: r.parentId,
  name: r.name,
  preset: r.preset as BudgetPreset | null,
  neutral: r.neutral,
  position: r.position,
});

/** Categories left out of the evaluation: neutral ones and their subcategories. */
function neutralCategories(db: Db): Set<string> {
  const rows = db.select({ id: budgetCategory.id, parentId: budgetCategory.parentId, neutral: budgetCategory.neutral }).from(budgetCategory).all();
  const neutral = new Set(rows.filter((r) => r.neutral).map((r) => r.id));
  for (const r of rows) if (r.parentId && neutral.has(r.parentId)) neutral.add(r.id);
  return neutral;
}

/**
 * The parts of a booking that count as income or expense (not transfers, not in neutral
 * categories), their net, and what it moved out of an everyday account by transfer (invested).
 * Cash paid out at the till with a purchase is not invested; with a cash account of its own
 * (`cashAccount`) it stays in, as the booking there cancels it out.
 */
function evaluate(b: BudgetBookingDto, neutral: Set<string>, everyday: Set<string>, cashAccount = false) {
  const parts = bookingParts(b);
  const counted = parts.filter((p) => !p.transfer && !(p.categoryId && neutral.has(p.categoryId)));
  const cash = cashAccount ? null : cardPayment(b.purpose).cash;
  const invested = everyday.has(b.accountId) ? -parts.filter((p) => p.transfer && !(cash && p.amount === -cash)).reduce((a, p) => a + p.amount, 0) : 0;
  return { counted, net: counted.reduce((a, p) => a + p.amount, 0), invested, transfer: parts.some((p) => p.transfer) };
}

const everydayAccounts = (accounts: { id: string; kind: string }[]) => new Set(accounts.filter((a) => EVERYDAY_ACCOUNT_KINDS.includes(a.kind as BudgetAccountKind)).map((a) => a.id));
/** Days between the two sides of a transfer between own accounts at different banks. */
const TRANSFER_DAYS = 5;

/**
 * The bookings behind `invested`, without transfers between two everyday accounts: both sides
 * (opposite amounts on different accounts, a few days apart) cancel out and invest nothing. A side
 * whose other one is missing (e.g. in the next month) stays, as it counts in the sum too.
 */
function investedBookings(bookings: BudgetBookingDto[], everyday: Set<string>, cashAccount: boolean): BudgetBookingDto[] {
  const items = bookings.map((b) => ({ b, amount: evaluate(b, new Set(), everyday, cashAccount).invested, day: Date.parse(b.date) / 86_400_000 })).filter((x) => x.amount !== 0);
  const paired = new Set<(typeof items)[number]>();
  for (const x of items) {
    if (x.amount < 0 || paired.has(x)) continue;
    const other = items
      .filter((y) => y.amount === -x.amount && y.b.accountId !== x.b.accountId && !paired.has(y) && Math.abs(y.day - x.day) <= TRANSFER_DAYS)
      .sort((a, b) => Math.abs(a.day - x.day) - Math.abs(b.day - x.day))[0];
    if (other) paired.add(x).add(other);
  }
  return items.filter((x) => !paired.has(x)).map((x) => x.b);
}

const hasCashAccount = (accounts: { kind: string }[]) => accounts.some((a) => a.kind === "cash");

/** Income, expenses (negative), money moved into investments and the sums per category of a period (transfers and neutral categories left out). */
export function periodSummary(db: Db, me: string, from: string, to: string): BudgetPeriodDto {
  const accounts = ownAccounts(db, me);
  const ids = accounts.map((a) => a.id);
  const out: BudgetPeriodDto = { from, to, income: 0, expenses: 0, invested: 0, categories: [] };
  if (!ids.length) return out;
  const rows = db
    .select()
    .from(budgetBooking)
    .where(and(inArray(budgetBooking.accountId, ids), between(budgetBooking.date, from, to)))
    .all();
  const neutral = neutralCategories(db);
  const everyday = everydayAccounts(accounts);
  const cashAccount = hasCashAccount(accounts);
  const sums = new Map<string | null, { amount: number; count: number }>();
  for (const b of bookingDtos(db, rows)) {
    const e = evaluate(b, neutral, everyday, cashAccount);
    if (e.net > 0) out.income += e.net;
    else out.expenses += e.net;
    out.invested += e.invested;
    for (const part of e.counted) {
      const s = sums.get(part.categoryId) ?? { amount: 0, count: 0 };
      s.amount += part.amount;
      s.count++;
      sums.set(part.categoryId, s);
    }
  }
  out.categories = [...sums].map(([categoryId, s]) => ({ categoryId, ...s })).sort((a, b) => a.amount - b.amount);
  return out;
}

export const categoryExists = (db: Db, id: string | null | undefined) => !id || !!db.select({ id: budgetCategory.id }).from(budgetCategory).where(eq(budgetCategory.id, id)).get();

function bookingDtos(db: Db, rows: BookingRow[]): BudgetBookingDto[] {
  // In chunks, to stay under SQLite's limit of bound parameters with many bookings
  const splits: (typeof budgetSplit.$inferSelect)[] = [];
  const receipts = new Map<string, BudgetBookingDto["receipts"]>();
  const fuelStops = new Map<string, BudgetBookingDto["fuelStops"]>();
  const inventory = new Map<string, BudgetBookingDto["inventory"]>();
  for (let i = 0; i < rows.length; i += 5000) {
    const ids = rows.slice(i, i + 5000).map((r) => r.id);
    splits.push(...db.select().from(budgetSplit).where(inArray(budgetSplit.bookingId, ids)).orderBy(asc(budgetSplit.position)).all());
    for (const r of db.select({ id: receipt.id, bookingId: receipt.bookingId, shopName: receipt.shopName, date: receipt.date, total: receipt.total }).from(receipt).where(inArray(receipt.bookingId, ids)).all()) {
      receipts.set(r.bookingId!, [...(receipts.get(r.bookingId!) ?? []), { id: r.id, shopName: r.shopName, date: r.date, total: r.total }]);
    }
    const stops = db
      .select({ id: vehicleCost.id, bookingId: vehicleCost.bookingId, vehicleId: vehicleCost.vehicleId, vehicleName: vehicle.name, date: vehicleCost.date, kind: vehicleCost.kind, quantity: vehicleCost.quantity })
      .from(vehicleCost)
      .innerJoin(vehicle, eq(vehicle.id, vehicleCost.vehicleId))
      .where(inArray(vehicleCost.bookingId, ids))
      .all();
    for (const x of db.select({ id: inventoryItem.id, name: inventoryItem.name, bookingId: inventoryItem.bookingId }).from(inventoryItem).where(inArray(inventoryItem.bookingId, ids)).all()) {
      inventory.set(x.bookingId!, [...(inventory.get(x.bookingId!) ?? []), { id: x.id, name: x.name }]);
    }
    for (const { bookingId, kind, ...x } of stops) fuelStops.set(bookingId!, [...(fuelStops.get(bookingId!) ?? []), { ...x, kind: kind as "fuel" | "charging" }]);
  }
  const contractIds = [...new Set([...rows.map((r) => r.contractId), ...splits.map((s) => s.contractId)].filter((id): id is string => !!id))];
  const contractNames = new Map(contractIds.length ? db.select({ id: contract.id, name: contract.name }).from(contract).where(inArray(contract.id, contractIds)).all().map((x) => [x.id, x.name]) : []);
  const named = (id: string | null) => (id ? { id, name: contractNames.get(id) ?? "" } : null);
  return rows.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    date: r.date,
    amount: r.amount,
    counterparty: r.counterparty,
    counterpartyIban: r.counterpartyIban,
    purpose: r.purpose,
    categoryId: r.categoryId,
    categorySource: r.categorySource as BudgetBookingDto["categorySource"],
    transfer: r.transfer,
    note: r.note,
    splits: splits.filter((s) => s.bookingId === r.id).map((s) => ({ categoryId: s.categoryId, transfer: s.transfer, amount: s.amount, note: s.note, ...(s.contractId ? { contract: named(s.contractId) } : {}) })),
    importId: r.importId,
    receipts: receipts.get(r.id) ?? [],
    fuelStops: fuelStops.get(r.id) ?? [],
    inventory: inventory.get(r.id) ?? [],
    contract: named(r.contractId),
    contractSource: r.contractSource as BudgetBookingDto["contractSource"],
  }));
}

const ownBooking = (db: Db, me: string, id: string) =>
  db
    .select({ b: budgetBooking })
    .from(budgetBooking)
    .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
    .where(and(eq(budgetBooking.id, id), eq(budgetAccount.userId, me)))
    .get()?.b;

const userRules = (db: Db, me: string) => db.select().from(budgetRule).where(eq(budgetRule.userId, me)).orderBy(asc(budgetRule.position), asc(budgetRule.createdAt)).all();

type SplitPart = { categoryId: string | null; transfer: boolean; amount: number };

/**
 * A transfer by rule that is a securities order (into the depot): the order's fee is split off as
 * an expense, the rest stays a transfer.
 */
function feeSplit(b: BookingRow, feeCategory: boolean): SplitPart[] {
  const fee = feeCategory ? securitiesFee(b) : null;
  if (!fee) return [];
  return [
    { categoryId: null, transfer: true, amount: b.amount + fee },
    { categoryId: FEE_CATEGORY_ID, transfer: false, amount: -fee },
  ];
}

const sameParts = (a: SplitPart[], b: SplitPart[]) =>
  a.length === b.length && a.every((p, i) => p.categoryId === b[i]!.categoryId && p.transfer === b[i]!.transfer && p.amount === b[i]!.amount);

/**
 * Applies the user's rules to bookings not categorised by hand: a matching rule sets category or
 * transfer (a securities order also gets its fee split off), a booking a rule had categorised falls
 * back to none when no rule matches any more. Splits of such bookings belong to the rules; splits
 * made by hand mark the booking manual. `bookingIds` limits it (new imports).
 */
/** The category the user's rules give a booking (null without a match or for a transfer). */
export function ruleCategory(db: Db, me: string, b: { accountId: string; amount: number; counterparty: string; purpose: string }): string | null {
  const rule = matchRule(userRules(db, me), b);
  return rule && !rule.transfer ? rule.categoryId : null;
}

export function applyRules(db: Db, me: string, bookingIds?: string[]): number {
  const accounts = ownAccounts(db, me).map((a) => a.id);
  if (!accounts.length || bookingIds?.length === 0) return 0;
  const rules = userRules(db, me);
  const feeCategory = categoryExists(db, FEE_CATEGORY_ID);
  const rows = db
    .select()
    .from(budgetBooking)
    .where(
      and(
        inArray(budgetBooking.accountId, accounts),
        or(isNull(budgetBooking.categorySource), eq(budgetBooking.categorySource, "rule")),
        bookingIds ? inArray(budgetBooking.id, bookingIds) : undefined,
      ),
    )
    .all();
  const splits = new Map<string, SplitPart[]>();
  for (let i = 0; i < rows.length; i += 500) {
    const ids = rows.slice(i, i + 500).map((r) => r.id);
    for (const s of db.select().from(budgetSplit).where(inArray(budgetSplit.bookingId, ids)).orderBy(asc(budgetSplit.position)).all()) {
      splits.set(s.bookingId, [...(splits.get(s.bookingId) ?? []), s]);
    }
  }
  let changed = 0;
  db.transaction((tx) => {
    for (const b of rows) {
      const rule = matchRule(rules, b);
      const parts = rule?.transfer ? feeSplit(b, feeCategory) : [];
      const next = rule
        ? parts.length
          ? { categoryId: null, transfer: false, ruleId: rule.id, categorySource: "rule" }
          : { categoryId: rule.categoryId, transfer: rule.transfer, ruleId: rule.id, categorySource: "rule" }
        : { categoryId: null, transfer: false, ruleId: null, categorySource: null };
      const current = splits.get(b.id) ?? [];
      if (next.categoryId === b.categoryId && next.transfer === b.transfer && next.ruleId === b.ruleId && next.categorySource === b.categorySource && sameParts(parts, current)) continue;
      tx.update(budgetBooking).set(next).where(eq(budgetBooking.id, b.id)).run();
      if (!sameParts(parts, current)) {
        tx.delete(budgetSplit).where(eq(budgetSplit.bookingId, b.id)).run();
        if (parts.length) tx.insert(budgetSplit).values(parts.map((p, position) => ({ bookingId: b.id, ...p, position }))).run();
      }
      changed++;
    }
  });
  return changed;
}

function ruleDtos(db: Db, rows: RuleRow[]): BudgetRuleDto[] {
  const counts = new Map(
    rows.length
      ? db
          .select({ ruleId: budgetBooking.ruleId, n: count() })
          .from(budgetBooking)
          .where(inArray(budgetBooking.ruleId, rows.map((r) => r.id)))
          .groupBy(budgetBooking.ruleId)
          .all()
          .map((c) => [c.ruleId, c.n])
      : [],
  );
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    counterpartyText: r.counterpartyText,
    purposeText: r.purposeText,
    amountMin: r.amountMin,
    amountMax: r.amountMax,
    direction: r.direction as BudgetDirection,
    accountId: r.accountId,
    categoryId: r.categoryId,
    transfer: r.transfer,
    position: r.position,
    matches: counts.get(r.id) ?? 0,
  }));
}

/**
 * An account's IBAN, given after other accounts were imported: their bookings to or from it not
 * categorised by hand become transfers (as an import would have marked them).
 */
function markTransfersTo(db: Db, me: string, account: AccountRow) {
  if (!account.iban) return;
  const others = ownAccounts(db, me)
    .filter((a) => a.id !== account.id)
    .map((a) => a.id);
  if (!others.length) return;
  db.update(budgetBooking)
    .set({ transfer: true, categoryId: null, categorySource: "manual", ruleId: null })
    .where(
      and(
        inArray(budgetBooking.accountId, others),
        eq(budgetBooking.counterpartyIban, account.iban),
        or(isNull(budgetBooking.categorySource), eq(budgetBooking.categorySource, "rule")),
        sql`not exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id})`,
      ),
    )
    .run();
}

/** CSV bytes: UTF-8 when valid, else Windows-1252 (Sparkasse, ING and others still export that). */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

type ParsedFile =
  | { status: "ok"; format: string; mapping: CsvMapping; bookings: ParsedBooking[]; skipped: number; unreadable: number; openingBalance: number | null }
  | { status: "unknown"; rows: string[][]; headerRow: number };

/** Whether the account has bookings from the external booking source. */
const hasSourceBookings = (db: Db, accountId: string) =>
  !!db.select({ id: budgetImport.id }).from(budgetImport).where(and(eq(budgetImport.accountId, accountId), eq(budgetImport.format, SOURCE_FORMAT))).limit(1).get();

/**
 * The bookings the account does not have yet: by import key and, when `counted` (accounts fed from
 * two places whose texts may differ), then by day and amount, each booking of the account usable
 * once – two of −4.20 € on a day where the account has one leave one.
 */
export function freshBookings(db: Db, accountId: string, bookings: ParsedBooking[], counted: boolean): ParsedBooking[] {
  const existing = db.select({ key: budgetBooking.importKey, date: budgetBooking.date, amount: budgetBooking.amount }).from(budgetBooking).where(eq(budgetBooking.accountId, accountId)).all();
  const keys = new Set(existing.map((b) => b.key));
  const fresh = bookings.filter((b) => !keys.has(b.key));
  if (!counted) return fresh;
  const same = new Set(bookings.map((b) => b.key));
  const left = new Map<string, number>();
  for (const b of existing) {
    if (b.key !== null && same.has(b.key)) continue;
    left.set(`${b.date}|${b.amount}`, (left.get(`${b.date}|${b.amount}`) ?? 0) + 1);
  }
  return fresh.filter((b) => {
    const n = left.get(`${b.date}|${b.amount}`) ?? 0;
    if (n) left.set(`${b.date}|${b.amount}`, n - 1);
    return !n;
  });
}

/** Whether a booking moves money between the user's own accounts (marked so in the file, or by the IBAN). */
function transferCheck(db: Db, me: string, accountId: string): (b: ParsedBooking) => boolean {
  const ownIbans = new Set(ownAccounts(db, me).filter((a) => a.id !== accountId && a.iban).map((a) => a.iban!));
  return (b) => b.transfer || (!!b.counterpartyIban && ownIbans.has(b.counterpartyIban));
}

/** Adds new bookings as one import (removable as a whole), then runs rules, contracts and receipt matching. */
export function addBookings(
  db: Db,
  me: string,
  accountId: string,
  fresh: ParsedBooking[],
  imported: { fileName: string; format: string; skipped: number; account?: Partial<Pick<AccountRow, "csvFormat" | "csvMapping" | "openingBalance">> },
): string {
  const isTransfer = transferCheck(db, me, accountId);
  const importId = db.transaction((tx) => {
    const imp = tx
      .insert(budgetImport)
      .values({ accountId, fileName: imported.fileName, format: imported.format, added: fresh.length, skipped: imported.skipped })
      .returning({ id: budgetImport.id })
      .get();
    for (let i = 0; i < fresh.length; i += 200) {
      tx.insert(budgetBooking)
        .values(
          fresh.slice(i, i + 200).map((b) => ({
            accountId,
            date: b.date,
            amount: b.amount,
            counterparty: b.counterparty,
            counterpartyIban: b.counterpartyIban,
            purpose: b.purpose,
            transfer: isTransfer(b),
            // A transfer read from the file is a fact, not a rule's guess
            categorySource: isTransfer(b) ? "manual" : null,
            importId: imp.id,
            importKey: b.key,
          })),
        )
        .onConflictDoNothing()
        .run();
    }
    if (imported.account && Object.keys(imported.account).length) tx.update(budgetAccount).set(imported.account).where(eq(budgetAccount.id, accountId)).run();
    return imp.id;
  });
  const added = db.select({ id: budgetBooking.id }).from(budgetBooking).where(eq(budgetBooking.importId, importId)).all().map((b) => b.id);
  applyRules(db, me, added);
  matchContracts(db, me, added);
  matchBookings(db, me);
  return importId;
}

function parseFile(text: string, account: AccountRow, mapping?: CsvMapping): ParsedFile | { error: string } {
  const rows = parseCsv(text);
  if (!rows.length) return { error: "csv_empty" };
  const saved = account.csvFormat === "custom" && account.csvMapping ? csvMappingSchema.safeParse(account.csvMapping) : null;
  const custom = mapping ?? (saved?.success ? saved.data : undefined);
  // A preset's mapping sent back (or saved earlier) is read as that preset, with its text patterns
  const preset = custom ? presetOfMapping(custom) : null;
  if (preset) {
    const headerRow = findHeaderRow(rows, preset.detect);
    if (headerRow >= 0) return { status: "ok", format: preset.id, mapping: preset.mapping, ...mapRows(rows, headerRow, preset.mapping) };
  }
  if (custom) {
    const headerRow = findHeaderRow(rows, mappingHeaders(custom));
    if (headerRow >= 0) return { status: "ok", format: "custom", mapping: custom, ...mapRows(rows, headerRow, custom) };
    if (mapping) return { error: "csv_columns" };
  }
  const found = detectPreset(rows);
  if (found) return { status: "ok", format: found.preset.id, mapping: found.preset.mapping, ...mapRows(rows, found.headerRow, found.preset.mapping) };
  // Unknown format: the widest of the first rows is most likely the header
  const head = rows.slice(0, 30);
  const headerRow = head.reduce((best, r, i) => (r.filter(Boolean).length > head[best]!.filter(Boolean).length ? i : best), 0);
  return { status: "unknown", rows: rows.slice(0, headerRow + 6), headerRow };
}

const lowerTexts = (r: { text: string; counterpartyText: string; purposeText: string }) => ({
  text: r.text.toLocaleLowerCase("de"),
  counterpartyText: r.counterpartyText.toLocaleLowerCase("de"),
  purposeText: r.purposeText.toLocaleLowerCase("de"),
});

// ---------- routes ----------

/**
 * The budgets that hold in `month` – the user's own (over their accounts) and the household's
 * (over everyone's) – with what was spent in their category and its subcategories, and the
 * months before.
 */
export function budgetLimits(db: Db, me: string, month: string, months: number, today: string): BudgetLimitsDto {
  const thisMonth = today.slice(0, 7);
  const elapsed = month < thisMonth ? 1 : month > thisMonth ? 0 : Number(today.slice(8, 10)) / Number(monthEnd(month).slice(8, 10));
  const out: BudgetLimitsDto = { month, elapsed, limits: [] };
  const rows = db
    .select()
    .from(budgetLimit)
    .where(or(eq(budgetLimit.userId, me), isNull(budgetLimit.userId)))
    .all();
  const groups = new Map<string, { categoryId: string; household: boolean; rows: typeof rows }>();
  for (const r of rows) {
    const key = `${r.userId ? "own" : "household"}:${r.categoryId}`;
    const g = groups.get(key) ?? { categoryId: r.categoryId, household: !r.userId, rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }
  const current = [...groups.values()].filter((g) => limitAt(g.rows, month) !== null);
  if (!current.length) return out;

  const first = shiftMonth(month, 1 - months);
  const monthList = Array.from({ length: months }, (_, i) => shiftMonth(first, i));
  const household = current.some((g) => g.household);
  const accounts = db.select({ id: budgetAccount.id, userId: budgetAccount.userId }).from(budgetAccount).where(household ? undefined : eq(budgetAccount.userId, me)).all();
  const mine = new Set(accounts.filter((a) => a.userId === me).map((a) => a.id));
  // Spent per month and category (a subcategory's parts count for its top category too), all and own
  const spent = new Map<string, { all: number; mine: number }>();
  if (accounts.length) {
    const bookings = db
      .select()
      .from(budgetBooking)
      .where(and(inArray(budgetBooking.accountId, accounts.map((a) => a.id)), between(budgetBooking.date, `${first}-01`, monthEnd(month))))
      .all();
    const parentOf = new Map(db.select({ id: budgetCategory.id, parentId: budgetCategory.parentId }).from(budgetCategory).all().map((c) => [c.id, c.parentId]));
    const neutral = neutralCategories(db);
    for (const b of bookingDtos(db, bookings)) {
      for (const part of evaluate(b, neutral, new Set()).counted) {
        if (!part.categoryId) continue;
        for (const id of [part.categoryId, parentOf.get(part.categoryId)]) {
          if (!id) continue;
          const key = `${b.date.slice(0, 7)}:${id}`;
          const s = spent.get(key) ?? { all: 0, mine: 0 };
          s.all -= part.amount;
          if (mine.has(b.accountId)) s.mine -= part.amount;
          spent.set(key, s);
        }
      }
    }
  }
  const spentIn = (m: string, g: { categoryId: string; household: boolean }) => {
    const s = spent.get(`${m}:${g.categoryId}`);
    return s ? (g.household ? s.all : s.mine) : 0;
  };
  out.limits = current.map((g): BudgetLimitDto => {
    const amount = limitAt(g.rows, month)!;
    const from = g.rows.filter((r) => r.fromMonth <= month).sort((a, b) => b.fromMonth.localeCompare(a.fromMonth))[0]!.fromMonth;
    const total = spentIn(month, g);
    return {
      categoryId: g.categoryId,
      household: g.household,
      amount,
      fromMonth: from,
      spent: total,
      mine: g.household ? (spent.get(`${month}:${g.categoryId}`)?.mine ?? 0) : null,
      status: limitStatus(total, amount),
      history: monthList.map((m) => ({ month: m, amount: limitAt(g.rows, m), spent: spentIn(m, g) })),
    };
  });
  out.limits.sort((a, b) => b.spent / b.amount - a.spent / a.amount);
  return out;
}

export const budgetRoutes = new Hono<AppEnv>()
  .use(requireUser)
  // Accounts
  .get("/accounts", (c) => c.json(accountDtos(c.get("db"), ownAccounts(c.get("db"), c.get("user")!.id))))
  .post("/accounts", zodValidator("json", budgetAccountInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const position = ownAccounts(db, me).length;
    const row = db.insert(budgetAccount).values({ userId: me, position, ...c.req.valid("json") }).returning().get();
    markTransfersTo(db, me, row);
    return c.json(accountDtos(db, [row])[0], 201);
  })
  .put("/accounts/:id", zodValidator("json", budgetAccountInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    if (!ownAccount(db, me, c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    const row = db.update(budgetAccount).set(c.req.valid("json")).where(eq(budgetAccount.id, c.req.param("id"))).returning().get()!;
    markTransfersTo(db, me, row);
    return c.json(accountDtos(db, [row])[0]);
  })
  .delete("/accounts/:id", (c) => {
    const deleted = c
      .get("db")
      .delete(budgetAccount)
      .where(and(eq(budgetAccount.id, c.req.param("id")), eq(budgetAccount.userId, c.get("user")!.id)))
      .returning({ id: budgetAccount.id })
      .all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // Import (dry run first)
  .post("/accounts/:id/import", zodValidator("json", importSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const account = ownAccount(db, me, c.req.param("id"));
    if (!account) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    const bytes = Buffer.from(input.data, "base64");
    if (bytes.length > MAX_CSV_BYTES) return c.json({ error: "file_too_large" }, 413);
    const parsed = parseFile(decodeCsv(bytes), account, input.mapping);
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    if (parsed.status === "unknown") return c.json(parsed);

    const fresh = freshBookings(db, account.id, parsed.bookings, hasSourceBookings(db, account.id));
    const isTransfer = transferCheck(db, me, account.id);
    const rules = userRules(db, me);
    const dates = parsed.bookings.map((b) => b.date).sort();
    // The first import of an account without an opening balance sets it from the file's balances
    const hasBookings = !!db.select({ id: budgetBooking.id }).from(budgetBooking).where(eq(budgetBooking.accountId, account.id)).limit(1).get();
    const openingBalance = !hasBookings && account.openingBalance === 0 && parsed.openingBalance !== null ? parsed.openingBalance : null;
    const summary = {
      status: "ok" as const,
      format: parsed.format,
      from: dates[0] ?? null,
      to: dates.at(-1) ?? null,
      total: parsed.bookings.length,
      added: fresh.length,
      duplicates: parsed.bookings.length - fresh.length,
      skipped: parsed.skipped,
      unreadable: parsed.unreadable,
      preview: fresh.slice(0, 10).map((b) => {
        const rule = isTransfer(b) ? undefined : matchRule(rules, { ...b, accountId: account.id });
        return { date: b.date, amount: b.amount, counterparty: b.counterparty, purpose: b.purpose, transfer: isTransfer(b) || !!rule?.transfer, categoryId: rule?.categoryId ?? null };
      }),
      openingBalance,
      importId: null as string | null,
    };
    if (input.dryRun) return c.json(summary);
    // The file has the whole texts: orders fetched without their shares get them from it
    const orders = parsed.bookings.flatMap((b) => {
      const number = orderPending(b.purpose) ? null : orderNumber(b.purpose);
      return number ? [{ number, amount: b.amount, purpose: () => b.purpose }] : [];
    });
    applyRules(db, me, completeOrders(db, me, orders));
    if (!fresh.length) return c.json(summary);

    const importId = addBookings(db, me, account.id, fresh, {
      fileName: input.fileName,
      format: parsed.format,
      skipped: parsed.bookings.length - fresh.length,
      account: {
        csvFormat: parsed.format,
        csvMapping: parsed.format === "custom" ? (parsed.mapping as unknown as Record<string, unknown>) : account.csvMapping,
        ...(openingBalance !== null ? { openingBalance } : {}),
      },
    });
    return c.json({ ...summary, importId }, 201);
  })
  .get("/accounts/:id/imports", (c) => {
    const db = c.get("db");
    if (!ownAccount(db, c.get("user")!.id, c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    const rows = db.select().from(budgetImport).where(eq(budgetImport.accountId, c.req.param("id"))).all();
    const spans = new Map(
      db
        .select({ id: budgetBooking.importId, from: sql<string>`min(${budgetBooking.date})`, to: sql<string>`max(${budgetBooking.date})` })
        .from(budgetBooking)
        .where(eq(budgetBooking.accountId, c.req.param("id")))
        .groupBy(budgetBooking.importId)
        .all()
        .map((s) => [s.id, s]),
    );
    const dtos = rows.map((r): BudgetImportDto => {
      const span = spans.get(r.id);
      return { id: r.id, accountId: r.accountId, fileName: r.fileName, format: r.format, added: r.added, skipped: r.skipped, createdAt: r.createdAt.toISOString(), from: span?.from ?? null, to: span?.to ?? null };
    });
    // Newest bookings first, then newest import
    dtos.sort((a, b) => (b.to ?? "").localeCompare(a.to ?? "") || b.createdAt.localeCompare(a.createdAt));
    return c.json(dtos);
  })
  .delete("/imports/:id", (c) => {
    const db = c.get("db");
    const row = db
      .select({ id: budgetImport.id, format: budgetImport.format, accountId: budgetImport.accountId })
      .from(budgetImport)
      .innerJoin(budgetAccount, eq(budgetAccount.id, budgetImport.accountId))
      .where(and(eq(budgetImport.id, c.req.param("id")), eq(budgetAccount.userId, c.get("user")!.id)))
      .get();
    if (!row) return c.json({ error: "not_found" }, 404);
    db.transaction((tx) => {
      // Bookings read from a statement moved the opening balance back; removing them moves it forward again
      if (row.format === "paperless") {
        const sum = tx.get<{ s: number }>(sql`select coalesce(sum(amount), 0) as s from budget_booking where import_id = ${row.id}`)?.s ?? 0;
        tx.update(budgetAccount).set({ openingBalance: sql`${budgetAccount.openingBalance} + ${sum}` }).where(eq(budgetAccount.id, row.accountId)).run();
      }
      tx.delete(budgetImport).where(eq(budgetImport.id, row.id)).run();
    });
    return c.body(null, 204);
  })
  // Categories (shared by the household)
  .get("/categories", (c) =>
    c.json(
      c
        .get("db")
        .select()
        .from(budgetCategory)
        .orderBy(asc(budgetCategory.position), asc(budgetCategory.createdAt))
        .all()
        .map(categoryDto),
    ),
  )
  .post("/categories", zodValidator("json", budgetCategoryInputSchema), (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    if (input.parentId) {
      const parent = db.select().from(budgetCategory).where(eq(budgetCategory.id, input.parentId)).get();
      // Two levels only
      if (!parent || parent.parentId) return c.json({ error: "invalid_input" }, 400);
    }
    const siblings = db
      .select({ n: count() })
      .from(budgetCategory)
      .where(input.parentId ? eq(budgetCategory.parentId, input.parentId) : isNull(budgetCategory.parentId))
      .get()!.n;
    const r = db.insert(budgetCategory).values({ name: input.name, parentId: input.parentId, position: siblings }).returning().get();
    return c.json(categoryDto(r), 201);
  })
  // Categories are shared by all accounts: only admins change or delete them, everyone adds
  .put("/categories/:id", zodValidator("json", budgetCategoryUpdateSchema), (c) => {
    if (c.get("user")!.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const db = c.get("db");
    const row = db.select().from(budgetCategory).where(eq(budgetCategory.id, c.req.param("id"))).get();
    if (!row) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    const name = input.name || null;
    // Only a preset may go back to its translated name
    if (!name && !row.preset) return c.json({ error: "invalid_input" }, 400);
    // Moving: under another top category or up to the top level; two levels only, so a top
    // category with subcategories stays where it is
    let move: { parentId: string | null; position: number } | undefined;
    if (input.parentId !== undefined && input.parentId !== row.parentId) {
      if (input.parentId) {
        const parent = db.select().from(budgetCategory).where(eq(budgetCategory.id, input.parentId)).get();
        if (!parent || parent.parentId || parent.id === row.id) return c.json({ error: "invalid_input" }, 400);
        if (db.select({ id: budgetCategory.id }).from(budgetCategory).where(eq(budgetCategory.parentId, row.id)).get()) return c.json({ error: "invalid_input" }, 400);
      }
      const siblings = db
        .select({ n: count() })
        .from(budgetCategory)
        .where(input.parentId ? eq(budgetCategory.parentId, input.parentId) : isNull(budgetCategory.parentId))
        .get()!.n;
      move = { parentId: input.parentId, position: siblings };
    }
    const r = db
      .update(budgetCategory)
      .set({ name, ...(input.neutral !== undefined ? { neutral: input.neutral } : {}), ...move })
      .where(eq(budgetCategory.id, row.id))
      .returning()
      .get()!;
    return c.json(categoryDto(r));
  })
  .delete("/categories/:id", (c) => {
    if (c.get("user")!.role !== "admin") return c.json({ error: "forbidden" }, 403);
    // Bookings of everyone in it (and its subcategories) become uncategorised; rules into it go.
    const deleted = c.get("db").delete(budgetCategory).where(eq(budgetCategory.id, c.req.param("id"))).returning({ id: budgetCategory.id }).all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // Rules
  .get("/rules", (c) => c.json(ruleDtos(c.get("db"), userRules(c.get("db"), c.get("user")!.id))))
  .post("/rules", zodValidator("json", budgetRuleInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (input.accountId && !ownAccount(db, me, input.accountId)) return c.json({ error: "not_found" }, 404);
    if (!categoryExists(db, input.categoryId)) return c.json({ error: "not_found" }, 404);
    // New rules go first: they are usually more specific than the older ones
    const top = db.select({ min: sql<number | null>`min(${budgetRule.position})` }).from(budgetRule).where(eq(budgetRule.userId, me)).get()?.min ?? 0;
    const row = db.insert(budgetRule).values({ userId: me, ...input, ...lowerTexts(input), position: top - 1 }).returning().get();
    const changed = applyRules(db, me);
    return c.json({ rule: ruleDtos(db, [row])[0], changed }, 201);
  })
  .put("/rules/:id", zodValidator("json", budgetRuleInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    const where = and(eq(budgetRule.id, c.req.param("id")), eq(budgetRule.userId, me));
    if (!db.select({ id: budgetRule.id }).from(budgetRule).where(where).get()) return c.json({ error: "not_found" }, 404);
    if (input.accountId && !ownAccount(db, me, input.accountId)) return c.json({ error: "not_found" }, 404);
    if (!categoryExists(db, input.categoryId)) return c.json({ error: "not_found" }, 404);
    const row = db.update(budgetRule).set({ ...input, ...lowerTexts(input) }).where(where).returning().get()!;
    const changed = applyRules(db, me);
    return c.json({ rule: ruleDtos(db, [row])[0], changed });
  })
  .post("/rules/:id/move", zodValidator("json", z.object({ direction: z.enum(["up", "down"]) })), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const rules = userRules(db, me);
    const i = rules.findIndex((r) => r.id === c.req.param("id"));
    if (i < 0) return c.json({ error: "not_found" }, 404);
    const j = c.req.valid("json").direction === "up" ? i - 1 : i + 1;
    if (j >= 0 && j < rules.length) {
      [rules[i], rules[j]] = [rules[j]!, rules[i]!];
      db.transaction((tx) => rules.forEach((r, position) => tx.update(budgetRule).set({ position }).where(eq(budgetRule.id, r.id)).run()));
      applyRules(db, me);
    }
    return c.json(ruleDtos(db, userRules(db, me)));
  })
  .delete("/rules/:id", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const deleted = db
      .delete(budgetRule)
      .where(and(eq(budgetRule.id, c.req.param("id")), eq(budgetRule.userId, me)))
      .returning({ id: budgetRule.id })
      .all();
    if (!deleted.length) return c.json({ error: "not_found" }, 404);
    // Bookings it had categorised (ruleId now null) are re-evaluated
    db.update(budgetBooking)
      .set({ categorySource: null, categoryId: null, transfer: false })
      .where(and(eq(budgetBooking.categorySource, "rule"), isNull(budgetBooking.ruleId), inArray(budgetBooking.accountId, ownAccounts(db, me).map((a) => a.id))))
      .run();
    applyRules(db, me);
    return c.body(null, 204);
  })
  // Uncategorised bookings grouped by the rule that would catch them
  .get("/rules/suggestions", (c) => {
    const db = c.get("db");
    const accounts = ownAccounts(db, c.get("user")!.id).map((a) => a.id);
    if (!accounts.length) return c.json([]);
    const rows = db
      .select({ amount: budgetBooking.amount, counterparty: budgetBooking.counterparty, purpose: budgetBooking.purpose })
      .from(budgetBooking)
      .where(
        and(
          inArray(budgetBooking.accountId, accounts),
          isNull(budgetBooking.categoryId),
          eq(budgetBooking.transfer, false),
          sql`not exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id})`,
        ),
      )
      .orderBy(desc(budgetBooking.date))
      .all();
    return c.json(ruleSuggestions(rows));
  })
  .post("/rules/apply", (c) => c.json({ changed: applyRules(c.get("db"), c.get("user")!.id) }))
  // Bookings
  .get("/bookings", zodValidator("query", budgetBookingQuerySchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const q = c.req.valid("query");
    const own = ownAccounts(db, me);
    const accounts = own.map((a) => a.id).filter((id) => !q.accountId || id === q.accountId);
    if (!accounts.length) return c.json([]);
    const days = q.month ? periodDays({ month: q.month }) : q.quarter ? periodDays({ quarter: q.quarter }) : q.year ? periodDays({ year: q.year }) : null;
    const everyday = everydayAccounts(own);
    let categoryFilter;
    if (q.categoryId === "invested") {
      categoryFilter = and(
        inArray(budgetBooking.accountId, [...everyday]),
        or(eq(budgetBooking.transfer, true), sql`exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id} and s.transfer = 1)`),
      );
    } else if (q.categoryId === "none") {
      categoryFilter = and(isNull(budgetBooking.categoryId), eq(budgetBooking.transfer, false), sql`not exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id})`);
    } else if (q.categoryId) {
      const ids = [q.categoryId, ...db.select({ id: budgetCategory.id }).from(budgetCategory).where(eq(budgetCategory.parentId, q.categoryId)).all().map((x) => x.id)];
      categoryFilter = or(
        inArray(budgetBooking.categoryId, ids),
        sql`exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id} and s.category_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}))`,
      );
    }
    const text = q.q ? `%${q.q.replace(/[%_]/g, "")}%` : null;
    const rows = db
      .select()
      .from(budgetBooking)
      .where(
        and(
          inArray(budgetBooking.accountId, accounts),
          days ? between(budgetBooking.date, days[0], days[1]) : undefined,
          categoryFilter,
          q.contractId ? or(eq(budgetBooking.contractId, q.contractId), sql`exists (select 1 from budget_split s where s.booking_id = ${budgetBooking.id} and s.contract_id = ${q.contractId})`) : undefined,
          text ? or(like(budgetBooking.counterparty, text), like(budgetBooking.purpose, text), like(budgetBooking.note, text)) : undefined,
        ),
      )
      .orderBy(desc(budgetBooking.date), desc(budgetBooking.createdAt))
      .limit(q.limit)
      .all();
    const bookings = bookingDtos(db, rows);
    if (q.categoryId !== "invested") return c.json(bookings);
    return c.json(investedBookings(bookings, everyday, hasCashAccount(own)));
  })
  .post("/bookings", zodValidator("json", budgetBookingInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const { splits, accountId, ...input } = c.req.valid("json");
    if (!ownAccount(db, me, accountId)) return c.json({ error: "not_found" }, 404);
    if (![input.categoryId, ...splits.map((s) => s.categoryId)].every((id) => categoryExists(db, id))) return c.json({ error: "not_found" }, 404);
    const manual = !!input.categoryId || input.transfer || splits.length > 0;
    const row = db.transaction((tx) => {
      const r = tx
        .insert(budgetBooking)
        .values({ accountId, ...input, categoryId: splits.length ? null : input.categoryId, categorySource: manual ? "manual" : null })
        .returning()
        .get();
      if (splits.length) tx.insert(budgetSplit).values(splits.map((s, position) => ({ bookingId: r.id, ...s, position }))).run();
      return r;
    });
    if (!manual) applyRules(db, me, [row.id]);
    matchContracts(db, me, [row.id]);
    matchBookings(db, me);
    const fresh = db.select().from(budgetBooking).where(eq(budgetBooking.id, row.id)).get()!;
    return c.json(bookingDtos(db, [fresh])[0], 201);
  })
  .patch("/bookings/:id", zodValidator("json", budgetBookingUpdateSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const booking = db
      .select({ b: budgetBooking })
      .from(budgetBooking)
      .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
      .where(and(eq(budgetBooking.id, c.req.param("id")), eq(budgetAccount.userId, me)))
      .get()?.b;
    if (!booking) return c.json({ error: "not_found" }, 404);
    const { splits, ...input } = c.req.valid("json");
    // Imported bookings keep what the bank says
    if (booking.importId && (input.date !== undefined || input.amount !== undefined || input.counterparty !== undefined || input.purpose !== undefined)) {
      return c.json({ error: "booking_imported" }, 409);
    }
    const amount = input.amount ?? booking.amount;
    if (splits?.length && splits.reduce((a, s) => a + s.amount, 0) !== amount) return c.json({ error: "invalid_input", issues: [{ path: ["splits"], message: "split_sum" }] }, 400);
    if (![input.categoryId, ...(splits ?? []).map((s) => s.categoryId)].every((id) => categoryExists(db, id))) return c.json({ error: "not_found" }, 404);
    const categorising = input.categoryId !== undefined || input.transfer !== undefined || splits !== undefined;
    db.transaction((tx) => {
      tx.update(budgetBooking)
        .set({
          ...input,
          ...(splits?.length ? { categoryId: null } : {}),
          // A choice made by hand is never overridden by rules; clearing everything hands it back to them
          ...(categorising
            ? (input.categoryId !== undefined ? input.categoryId : booking.categoryId) || (input.transfer ?? booking.transfer) || splits?.length
              ? { categorySource: "manual", ruleId: null }
              : { categorySource: null, ruleId: null }
            : {}),
        })
        .where(eq(budgetBooking.id, booking.id))
        .run();
      // A category or transfer for the whole booking replaces its parts
      if (splits !== undefined || input.categoryId || input.transfer) {
        tx.delete(budgetSplit).where(eq(budgetSplit.bookingId, booking.id)).run();
        if (splits?.length) tx.insert(budgetSplit).values(splits.map((s, position) => ({ bookingId: booking.id, ...s, position }))).run();
      }
    });
    const row = db.select().from(budgetBooking).where(eq(budgetBooking.id, booking.id)).get()!;
    // Cleared by hand: back to its receipts' split, else to the rules
    if (!row.categorySource && !categoriseByLinks(db, me, row.id, false)) applyRules(db, me, [row.id]);
    // Amount or texts of a booking entered by hand may have changed
    matchContracts(db, me, [row.id]);
    return c.json(bookingDtos(db, [db.select().from(budgetBooking).where(eq(budgetBooking.id, booking.id)).get()!])[0]);
  })
  // Receipts the booking may have paid
  .get("/bookings/:id/receipts", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const b = ownBooking(db, me, c.req.param("id"));
    return b ? c.json(receiptCandidates(db, me, b)) : c.json({ error: "not_found" }, 404);
  })
  // Splits the booking by its receipts' lines, also over a choice made by hand
  .post("/bookings/:id/receipt-split", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const b = ownBooking(db, me, c.req.param("id"));
    if (!b) return c.json({ error: "not_found" }, 404);
    if (!db.select({ id: receipt.id }).from(receipt).where(eq(receipt.bookingId, b.id)).get()) return c.json({ error: "no_receipt" }, 409);
    categoriseByLinks(db, me, b.id, true);
    return c.json(bookingDtos(db, [db.select().from(budgetBooking).where(eq(budgetBooking.id, b.id)).get()!])[0]);
  })
  // Fuel stops the booking may have paid
  .get("/bookings/:id/fuel", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const b = ownBooking(db, me, c.req.param("id"));
    return b ? c.json(bookingFuelCandidates(db, me, b)) : c.json({ error: "not_found" }, 404);
  })
  // A fuel stop entered from the card payment at the station: its day and amount
  .post("/bookings/:id/fuel", zodValidator("json", fuelFromBookingSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const b = ownBooking(db, me, c.req.param("id"));
    const input = c.req.valid("json");
    if (!b || !db.select({ id: vehicle.id }).from(vehicle).where(and(eq(vehicle.id, input.vehicleId), eq(vehicle.userId, me))).get()) return c.json({ error: "not_found" }, 404);
    if (b.amount >= 0) return c.json({ error: "invalid_input" }, 400);
    const card = cardPayment(b.purpose);
    const amount = card.paid !== null && card.cash !== null ? card.paid : -b.amount;
    db.insert(vehicleCost).values({ ...input, vehicleId: input.vehicleId, date: card.date ?? b.date, amount, bookingId: b.id }).run();
    categoriseByLinks(db, me, b.id, false);
    return c.json(bookingDtos(db, [db.select().from(budgetBooking).where(eq(budgetBooking.id, b.id)).get()!])[0], 201);
  })
  // Links receipts and fuel stops to the bookings that surely paid them
  .post("/match", (c) => c.json({ linked: matchBookings(c.get("db"), c.get("user")!.id) }))
  .delete("/bookings/:id", (c) => {
    const db = c.get("db");
    const row = db
      .select({ id: budgetBooking.id })
      .from(budgetBooking)
      .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
      .where(and(eq(budgetBooking.id, c.req.param("id")), eq(budgetAccount.userId, c.get("user")!.id)))
      .get();
    if (!row) return c.json({ error: "not_found" }, 404);
    db.delete(budgetBooking).where(eq(budgetBooking.id, row.id)).run();
    return c.body(null, 204);
  })
  // Sums of a month, quarter or calendar year (money flow)
  .get("/period", zodValidator("query", budgetPeriodQuerySchema), (c) => {
    const [from, to] = periodDays(c.req.valid("query"));
    return c.json(periodSummary(c.get("db"), c.get("user")!.id, from, to));
  })
  // Month overview
  .get("/month", zodValidator("query", budgetMonthQuerySchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const { month, months } = c.req.valid("query");
    const accounts = ownAccounts(db, me);
    const ids = accounts.map((a) => a.id);
    const empty: BudgetMonthDto = { month, income: 0, expenses: 0, categories: [], uncategorised: 0, transfers: 0, history: [], accounts: accountDtos(db, accounts) };
    const first = shiftMonth(month, 1 - months);
    const history = Array.from({ length: months }, (_, i) => ({ month: shiftMonth(first, i), income: 0, expenses: 0 }));
    if (!ids.length) return c.json({ ...empty, history });
    const rows = db
      .select()
      .from(budgetBooking)
      .where(and(inArray(budgetBooking.accountId, ids), between(budgetBooking.date, `${first}-01`, monthEnd(month))))
      .all();
    const sums = new Map<string | null, { amount: number; count: number }>();
    const out = { ...empty, history };
    const neutral = neutralCategories(db);
    for (const b of bookingDtos(db, rows)) {
      const slot = history.find((x) => x.month === b.date.slice(0, 7))!;
      const current = slot.month === month;
      // Transfers (whole bookings or parts of them) and neutral categories are neither income nor expense
      const e = evaluate(b, neutral, new Set());
      if (current && e.transfer) out.transfers++;
      if (current && !b.categoryId && !b.transfer && !b.splits.length) out.uncategorised++;
      if (e.net > 0) slot.income += e.net;
      else slot.expenses += e.net;
      if (!current) continue;
      for (const part of e.counted) {
        const s = sums.get(part.categoryId) ?? { amount: 0, count: 0 };
        s.amount += part.amount;
        s.count++;
        sums.set(part.categoryId, s);
      }
    }
    out.income = history.at(-1)!.income;
    out.expenses = history.at(-1)!.expenses;
    out.categories = [...sums].map(([categoryId, s]) => ({ categoryId, ...s })).sort((a, b) => a.amount - b.amount);
    return c.json(out);
  })
  // Monthly budgets per category, own and household
  .get("/limits", zodValidator("query", budgetLimitQuerySchema), (c) => {
    const { month, months } = c.req.valid("query");
    return c.json(budgetLimits(c.get("db"), c.get("user")!.id, month, months, serverToday()));
  })
  .put("/limits", zodValidator("json", budgetLimitInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    // The household budget counts everyone's bookings: only admins set it
    if (input.household && c.get("user")!.role !== "admin") return c.json({ error: "forbidden" }, 403);
    if (!categoryExists(db, input.categoryId)) return c.json({ error: "not_found" }, 404);
    const scope = and(input.household ? isNull(budgetLimit.userId) : eq(budgetLimit.userId, me), eq(budgetLimit.categoryId, input.categoryId));
    db.transaction((tx) => {
      const rows = tx.select().from(budgetLimit).where(scope).all();
      tx.delete(budgetLimit).where(and(scope, eq(budgetLimit.fromMonth, input.fromMonth))).run();
      // A row repeating the amount that holds anyway is left out
      const before = limitAt(rows.filter((r) => r.fromMonth < input.fromMonth), input.fromMonth);
      if (input.amount !== before) tx.insert(budgetLimit).values({ userId: input.household ? null : me, categoryId: input.categoryId, fromMonth: input.fromMonth, amount: input.amount }).run();
    });
    return c.body(null, 204);
  })
  .delete("/limits", zodValidator("query", budgetLimitDeleteSchema), (c) => {
    const { categoryId, household } = c.req.valid("query");
    if (household && c.get("user")!.role !== "admin") return c.json({ error: "forbidden" }, 403);
    const res = c
      .get("db")
      .delete(budgetLimit)
      .where(and(household ? isNull(budgetLimit.userId) : eq(budgetLimit.userId, c.get("user")!.id), eq(budgetLimit.categoryId, categoryId)))
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // Assets and loans, valued by hand
  .get("/assets", (c) => c.json(assetDtos(c.get("db"), c.get("user")!.id, serverToday())))
  .post("/assets", zodValidator("json", budgetAssetInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!vehicleAllowed(db, me, input)) return c.json({ error: "not_found" }, 404);
    const row = db.insert(budgetAsset).values({ ...input, vehicleId: input.kind === "vehicle" ? input.vehicleId : null, userId: me }).returning().get();
    return c.json(assetDtos(db, me, serverToday(), [row])[0], 201);
  })
  .put("/assets/:id", zodValidator("json", budgetAssetInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!ownAsset(db, me, c.req.param("id")) || !vehicleAllowed(db, me, input)) return c.json({ error: "not_found" }, 404);
    const row = db.update(budgetAsset).set({ ...input, vehicleId: input.kind === "vehicle" ? input.vehicleId : null }).where(eq(budgetAsset.id, c.req.param("id"))).returning().get()!;
    return c.json(assetDtos(db, me, serverToday(), [row])[0]);
  })
  .delete("/assets/:id", (c) => {
    const res = c.get("db").delete(budgetAsset).where(and(eq(budgetAsset.id, c.req.param("id")), eq(budgetAsset.userId, c.get("user")!.id))).run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // A value per day: the same day again replaces it
  .post("/assets/:id/values", zodValidator("json", budgetAssetValueInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const asset = ownAsset(db, me, c.req.param("id"));
    if (!asset) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    db.insert(budgetAssetValue)
      .values({ ...input, assetId: asset.id })
      .onConflictDoUpdate({ target: [budgetAssetValue.assetId, budgetAssetValue.date], set: { value: input.value, note: input.note } })
      .run();
    return c.json(assetDtos(db, me, serverToday(), [asset])[0], 201);
  })
  .delete("/assets/:id/values/:valueId", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const asset = ownAsset(db, me, c.req.param("id"));
    if (!asset) return c.json({ error: "not_found" }, 404);
    const res = db.delete(budgetAssetValue).where(and(eq(budgetAssetValue.id, c.req.param("valueId")), eq(budgetAssetValue.assetId, asset.id))).run();
    return res.changes ? c.json(assetDtos(db, me, serverToday(), [asset])[0]) : c.json({ error: "not_found" }, 404);
  })
  .get("/networth", zodValidator("query", budgetNetWorthQuerySchema), (c) => {
    const { month, months } = c.req.valid("query");
    return c.json(netWorth(c.get("db"), c.get("user")!.id, month, months, serverToday()));
  });
