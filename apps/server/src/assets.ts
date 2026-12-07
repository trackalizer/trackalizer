import { budgetAccount, budgetAsset, budgetAssetValue, budgetBooking, vehicle, type Db } from "@trackalizer/db";
import {
  isLiability,
  monthEnd,
  shiftMonth,
  valueAt,
  type BudgetAssetDto,
  type BudgetAssetKind,
  type BudgetNetWorthDto,
  type BudgetNetWorthPoint,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { portfolioValues } from "./portfolios.ts";

type AssetRow = typeof budgetAsset.$inferSelect;

export const ownAsset = (db: Db, me: string, id: string) => db.select().from(budgetAsset).where(and(eq(budgetAsset.id, id), eq(budgetAsset.userId, me))).get();

/** The user's assets and loans with their values (newest first) and the value in force today. */
export function assetDtos(db: Db, me: string, today: string, rows?: AssetRow[]): BudgetAssetDto[] {
  const assets = rows ?? db.select().from(budgetAsset).where(eq(budgetAsset.userId, me)).orderBy(asc(budgetAsset.name)).all();
  if (!assets.length) return [];
  const values = db
    .select()
    .from(budgetAssetValue)
    .where(inArray(budgetAssetValue.assetId, assets.map((a) => a.id)))
    .orderBy(desc(budgetAssetValue.date))
    .all();
  const vehicleIds = assets.flatMap((a) => (a.vehicleId ? [a.vehicleId] : []));
  const vehicleNames = new Map(vehicleIds.length ? db.select({ id: vehicle.id, name: vehicle.name }).from(vehicle).where(inArray(vehicle.id, vehicleIds)).all().map((v) => [v.id, v.name]) : []);
  return assets.map((a) => {
    const own = values.filter((v) => v.assetId === a.id);
    const current = own.find((v) => v.date <= today) ?? null;
    return {
      id: a.id,
      kind: a.kind as BudgetAssetKind,
      name: a.name,
      vehicleId: a.vehicleId,
      vehicleName: a.vehicleId ? (vehicleNames.get(a.vehicleId) ?? null) : null,
      notes: a.notes,
      archived: a.archived,
      value: current?.value ?? null,
      valueDate: current?.date ?? null,
      values: own.map((v) => ({ id: v.id, date: v.date, value: v.value, note: v.note })),
    };
  });
}

/**
 * Net worth today and at the end of each of `months` months up to `month`: the balances of all the
 * user's accounts (archived ones too – a closed account is at 0) plus the depots' securities plus
 * the assets minus the loans, each at the value in force on that day.
 */
export function netWorth(db: Db, me: string, month: string, months: number, today: string): BudgetNetWorthDto {
  const accounts = db.select({ id: budgetAccount.id, opening: budgetAccount.openingBalance }).from(budgetAccount).where(eq(budgetAccount.userId, me)).all();
  const opening = accounts.reduce((s, a) => s + a.opening, 0);
  // Booking sums per month, to add up the balance at each month's end
  const perMonth = accounts.length
    ? db
        .select({ month: sql<string>`substr(${budgetBooking.date}, 1, 7)`, sum: sql<number>`sum(${budgetBooking.amount})` })
        .from(budgetBooking)
        .where(inArray(budgetBooking.accountId, accounts.map((a) => a.id)))
        .groupBy(sql`substr(${budgetBooking.date}, 1, 7)`)
        .all()
    : [];
  const balanceUpTo = (end: string) => opening + perMonth.filter((p) => p.month <= end.slice(0, 7)).reduce((s, p) => s + p.sum, 0);
  const assets = assetDtos(db, me, today);
  const at = (end: string) => {
    let assetSum = 0;
    let liabilities = 0;
    for (const a of assets) {
      const v = valueAt(a.values, end) ?? 0;
      if (isLiability(a.kind)) liabilities += v;
      else assetSum += v;
    }
    return { assets: assetSum, liabilities };
  };
  const total = accounts.length ? opening + perMonth.reduce((s, p) => s + p.sum, 0) : 0;
  const now = at(today);
  const first = shiftMonth(month, 1 - months);
  const ends = Array.from({ length: months }, (_, i) => {
    const m = shiftMonth(first, i);
    return { m, end: monthEnd(m) < today ? monthEnd(m) : today };
  });
  const depots = portfolioValues(db, me, [today, ...ends.map((e) => e.end)]);
  const history: BudgetNetWorthPoint[] = ends.map(({ m, end }) => {
    const accountSum = end === today ? total : balanceUpTo(end);
    const x = at(end);
    const portfolios = depots.get(end) ?? 0;
    return { month: m, accounts: accountSum, portfolios, ...x, net: accountSum + portfolios + x.assets - x.liabilities };
  });
  const portfolios = depots.get(today) ?? 0;
  return { current: { accounts: total, portfolios, ...now, net: total + portfolios + now.assets - now.liabilities }, history };
}
