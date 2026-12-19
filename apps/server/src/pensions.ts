import { contract, pensionClaim, pensionValue, userSetting, type Db } from "@trackalizer/db";
import {
  contractTotals,
  monthEnd,
  netPensionSums,
  NO_PENSION_DEDUCTIONS,
  pensionDeductionsSchema,
  type PensionDeductions,
  PENSION_PILLARS,
  PENSION_VALUE_KEYS,
  pensionTotals,
  projectedInTodaysMoney,
  shiftMonth,
  type PensionCoverageDto,
  referenceKey,
  type PensionClaimDto,
  type PensionCsvRow,
  type PensionImportDto,
  type PensionPillar,
  type PensionsDto,
  type PensionValueDto,
} from "@trackalizer/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import { contractDtos } from "./contracts.ts";
import { periodSummary } from "./routes/budget.ts";

type ClaimRow = typeof pensionClaim.$inferSelect;
type ValueRow = typeof pensionValue.$inferSelect;

export const ownClaim = (db: Db, me: string, id: string) => db.select().from(pensionClaim).where(and(eq(pensionClaim.id, id), eq(pensionClaim.userId, me))).get();

const valueDto = (v: ValueRow): PensionValueDto => ({
  id: v.id,
  asOf: v.asOf,
  ...(Object.fromEntries(PENSION_VALUE_KEYS.map((k) => [k, v[k]])) as Omit<PensionValueDto, "id" | "asOf" | "currentCapital">),
  currentCapital: v.currentCapital,
});

/** The user's claims (or the given ones) with their value sets, linked contract and a suggested one. */
export function claimDtos(db: Db, me: string, rows?: ClaimRow[]): PensionClaimDto[] {
  const claims = rows ?? db.select().from(pensionClaim).where(eq(pensionClaim.userId, me)).all();
  if (!claims.length) return [];
  const values = db
    .select()
    .from(pensionValue)
    .where(inArray(pensionValue.claimId, claims.map((c) => c.id)))
    .orderBy(desc(pensionValue.asOf))
    .all();
  const contracts = db
    .select({ id: contract.id, name: contract.name, amount: contract.amount, interval: contract.interval, number: contract.contractNumber })
    .from(contract)
    .where(eq(contract.userId, me))
    .all();
  const linkedIds = new Set(claims.flatMap((c) => (c.contractId ? [c.contractId] : [])));
  const order = (p: string) => PENSION_PILLARS.indexOf(p as PensionPillar);
  return claims
    .map((c) => {
      const linked = c.contractId ? contracts.find((k) => k.id === c.contractId) : undefined;
      const key = referenceKey(c.reference);
      // A contract under the same number, not linked to another claim yet
      const suggested = !linked && key ? contracts.find((k) => !linkedIds.has(k.id) && referenceKey(k.number) === key) : undefined;
      return {
        id: c.id,
        provider: c.provider,
        product: c.product,
        productType: c.productType,
        pillar: c.pillar as PensionPillar,
        reference: c.reference,
        pensionStart: c.pensionStart,
        lumpSumStart: c.lumpSumStart,
        pensionEnd: c.pensionEnd,
        benefit: c.benefit,
        flags: c.flags ?? null,
        contract: linked ? { id: linked.id, name: linked.name, monthly: linked.interval > 0 ? Math.round(linked.amount / linked.interval) : null } : null,
        suggestedContract: suggested ? { id: suggested.id, name: suggested.name } : null,
        notes: c.notes,
        paperlessQuery: c.paperlessQuery,
        archived: c.archived,
        values: values.filter((v) => v.claimId === c.id).map(valueDto),
      };
    })
    .sort((a, b) => order(a.pillar) - order(b.pillar) || a.provider.localeCompare(b.provider) || a.product.localeCompare(b.product));
}

/** Months averaged for the expenses the pensions are set against. */
const EXPENSE_MONTHS = 12;

/**
 * The expected pension against today's costs: running contracts per month without the ones linked
 * to a claim (paying into it ends with the pension), the average expenses of the last whole months
 * that have bookings, and the projected pensions in today's money.
 */
const DEDUCTIONS_KEY = "pensionDeductions";

/** The deductions the user expects in retirement (a user setting); none until set. */
export function loadPensionDeductions(db: Db, me: string): PensionDeductions {
  const row = db.select().from(userSetting).where(and(eq(userSetting.userId, me), eq(userSetting.key, DEDUCTIONS_KEY))).get();
  const parsed = pensionDeductionsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : NO_PENSION_DEDUCTIONS;
}

export function savePensionDeductions(db: Db, me: string, value: PensionDeductions): void {
  db.insert(userSetting)
    .values({ userId: me, key: DEDUCTIONS_KEY, value })
    .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
    .run();
}

export function pensionCoverage(db: Db, me: string, claims: PensionClaimDto[], today: string): PensionCoverageDto {
  const deductions = loadPensionDeductions(db, me);
  const linked = new Set(claims.flatMap((c) => (!c.archived && c.contract ? [c.contract.id] : [])));
  const contracts = contractDtos(db, me, today);
  const all = contractTotals(contracts, today).monthly;
  const unlinked = contracts.filter((c) => !linked.has(c.id));
  const fixedCosts = contractTotals(unlinked, today).monthly;
  const month = today.slice(0, 7);
  const spent = Array.from({ length: EXPENSE_MONTHS }, (_, i) => {
    const m = shiftMonth(month, -1 - i);
    return -periodSummary(db, me, `${m}-01`, monthEnd(m)).expenses;
  }).filter((e) => e > 0);
  const expenses = spent.length ? Math.round(spent.reduce((a, e) => a + e, 0) / spent.length) : null;
  const contributions = all - fixedCosts;
  // In retirement: contracts ending before the first pension start drop out, an amount entered for retirement replaces today's
  const from = claims.filter((c) => !c.archived && c.pensionStart).reduce<string | null>((first, c) => (first === null || c.pensionStart! < first ? c.pensionStart! : first), null);
  const changes = unlinked
    .filter((c) => !c.archived && !(c.endDate && c.endDate <= today))
    .flatMap((c) => {
      const retirement = from && c.endDate && c.endDate < from ? 0 : c.retirementMonthly;
      return retirement === null || retirement === c.status.monthly ? [] : [{ id: c.id, name: c.name, endDate: c.endDate, today: c.status.monthly, retirement }];
    });
  const saved = changes.reduce((s, c) => s + c.today - c.retirement, 0);
  return {
    fixedCosts,
    contributions,
    expenses,
    retirement: { from, fixedCosts: fixedCosts - saved, expenses: expenses === null ? null : Math.max(0, expenses - contributions - saved), changes },
    expenseMonths: spent.length,
    projectedToday: projectedInTodaysMoney(claims, today),
    deductions,
    net: netPensionSums(claims, deductions, today),
  };
}

export function pensionsOverview(db: Db, me: string, today: string): PensionsDto {
  const claims = claimDtos(db, me);
  return { claims, totals: pensionTotals(claims), coverage: pensionCoverage(db, me, claims, today) };
}

/** The claim an export row belongs to: by its reference, or by provider and product without one. */
function findClaim(claims: ClaimRow[], row: PensionCsvRow): ClaimRow | undefined {
  const key = referenceKey(row.reference);
  if (key) return claims.find((c) => referenceKey(c.reference) === key);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return claims.find((c) => !referenceKey(c.reference) && same(c.provider, row.provider) && same(c.product, row.product));
}

/**
 * Takes over the rows of an export: a new claim for an unknown one, a new value set for a reference
 * date not stored yet (the newest one also refreshes the claim's facts), nothing for a known date.
 * The dry run only reports what would happen.
 */
export function importPensions(db: Db, me: string, rows: PensionCsvRow[], skipped: number, dryRun: boolean): PensionImportDto {
  return db.transaction((tx) => {
    const claims = tx.select().from(pensionClaim).where(eq(pensionClaim.userId, me)).all();
    const values = claims.length ? tx.select({ claimId: pensionValue.claimId, asOf: pensionValue.asOf }).from(pensionValue).where(inArray(pensionValue.claimId, claims.map((c) => c.id))).all() : [];
    const result: PensionImportDto["rows"] = [];
    for (const row of rows) {
      const facts = { product: row.product, productType: row.productType, pensionStart: row.pensionStart, lumpSumStart: row.lumpSumStart, pensionEnd: row.pensionEnd, benefit: row.benefit, flags: row.flags };
      let claim = findClaim(claims, row);
      const own = claim ? values.filter((v) => v.claimId === claim!.id) : [];
      const status = !claim ? "new" : own.some((v) => v.asOf === row.asOf) ? "known" : "update";
      result.push({ provider: row.provider, product: row.product, reference: row.reference, asOf: row.asOf, status });
      if (dryRun || status === "known") continue;
      if (!claim) {
        claim = tx.insert(pensionClaim).values({ userId: me, provider: row.provider, pillar: row.pillar, reference: row.reference, ...facts }).returning().get();
        claims.push(claim);
      } else if (own.every((v) => v.asOf < row.asOf)) {
        tx.update(pensionClaim).set(facts).where(eq(pensionClaim.id, claim.id)).run();
      }
      tx.insert(pensionValue).values({ claimId: claim.id, asOf: row.asOf, ...row.values }).run();
      values.push({ claimId: claim.id, asOf: row.asOf });
    }
    return { dryRun, rows: result, skipped };
  });
}
