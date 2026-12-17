import { budgetAccount, budgetBooking, contract, contractDismissed, contractPrice, type Db } from "@trackalizer/db";
import {
  priceSteps,
  contractMatches,
  contractStatus,
  contractTotals,
  detectContracts,
  type ContractDto,
  type ContractInterval,
  type ContractKind,
  type ContractsDto,
  type NoticeTo,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";

type ContractRow = typeof contract.$inferSelect;

export const ownContract = (db: Db, me: string, id: string) => db.select().from(contract).where(and(eq(contract.id, id), eq(contract.userId, me))).get();

const accountIds = (db: Db, me: string) =>
  db
    .select({ id: budgetAccount.id })
    .from(budgetAccount)
    .where(eq(budgetAccount.userId, me))
    .all()
    .map((a) => a.id);

const bookingFields = {
  id: budgetBooking.id,
  accountId: budgetBooking.accountId,
  date: budgetBooking.date,
  amount: budgetBooking.amount,
  counterparty: budgetBooking.counterparty,
  counterpartyIban: budgetBooking.counterpartyIban,
  purpose: budgetBooking.purpose,
  transfer: budgetBooking.transfer,
  categoryId: budgetBooking.categoryId,
  contractId: budgetBooking.contractId,
  contractSource: budgetBooking.contractSource,
};

/**
 * Links the user's bookings to their contracts by the contracts' conditions (the oldest matching
 * contract wins); bookings linked or unlinked by hand stay as they are. `bookingIds` limits it.
 * Returns the number of bookings changed.
 */
export function matchContracts(db: Db, me: string, bookingIds?: string[]): number {
  const accounts = accountIds(db, me);
  if (!accounts.length || bookingIds?.length === 0) return 0;
  const contracts = db.select().from(contract).where(eq(contract.userId, me)).orderBy(asc(contract.createdAt)).all();
  const rows = db
    .select(bookingFields)
    .from(budgetBooking)
    .where(
      and(
        inArray(budgetBooking.accountId, accounts),
        or(isNull(budgetBooking.contractSource), eq(budgetBooking.contractSource, "match")),
        bookingIds ? inArray(budgetBooking.id, bookingIds) : undefined,
      ),
    )
    .all();
  let changed = 0;
  db.transaction((tx) => {
    for (const b of rows) {
      const found = contracts.find((c) => contractMatches(c, b))?.id ?? null;
      if (found === b.contractId) continue;
      tx.update(budgetBooking)
        .set({ contractId: found, contractSource: found ? "match" : null })
        .where(eq(budgetBooking.id, b.id))
        .run();
      changed++;
    }
  });
  return changed;
}

/** The user's contracts with their linked bookings, prices and derived values. */
export function contractDtos(db: Db, me: string, today: string, rows?: ContractRow[]): ContractDto[] {
  const contracts = rows ?? db.select().from(contract).where(eq(contract.userId, me)).orderBy(asc(contract.name)).all();
  if (!contracts.length) return [];
  const ids = contracts.map((c) => c.id);
  const bookings = db
    .select({ id: budgetBooking.id, accountId: budgetBooking.accountId, date: budgetBooking.date, amount: budgetBooking.amount, contractId: budgetBooking.contractId })
    .from(budgetBooking)
    .where(inArray(budgetBooking.contractId, ids))
    .orderBy(desc(budgetBooking.date), desc(budgetBooking.createdAt))
    .all();
  const prices = db.select().from(contractPrice).where(inArray(contractPrice.contractId, ids)).orderBy(desc(contractPrice.fromDate), desc(contractPrice.createdAt)).all();
  return contracts.map((c) => {
    const own = bookings.filter((b) => b.contractId === c.id);
    const base = {
      ...c,
      kind: c.kind as ContractKind,
      interval: c.interval as ContractInterval,
      noticeTo: c.noticeTo as NoticeTo,
    };
    return {
      id: c.id,
      name: c.name,
      provider: c.provider,
      kind: base.kind,
      categoryId: c.categoryId,
      accountId: c.accountId,
      amount: c.amount,
      interval: base.interval,
      startDate: c.startDate,
      endDate: c.endDate,
      minTermUntil: c.minTermUntil,
      noticeMonths: c.noticeMonths,
      noticeTo: base.noticeTo,
      autoRenewMonths: c.autoRenewMonths,
      contractNumber: c.contractNumber,
      notes: c.notes,
      mandateRef: c.mandateRef,
      creditorId: c.creditorId,
      counterpartyIban: c.counterpartyIban,
      counterpartyText: c.counterpartyText,
      purposeText: c.purposeText,
      amountMin: c.amountMin,
      amountMax: c.amountMax,
      archived: c.archived,
      prices: prices.filter((p) => p.contractId === c.id).map((p) => ({ id: p.id, fromDate: p.fromDate, amount: p.amount })),
      bookings: own.slice(0, 24).map(({ contractId: _, ...b }) => b),
      bookingCount: own.length,
      status: contractStatus(base, own, today),
    };
  });
}

/** Contracts, suggestions from the bookings not linked yet, and the monthly/yearly totals. */
export function contractsOverview(db: Db, me: string, today: string): ContractsDto {
  matchContracts(db, me);
  const contracts = contractDtos(db, me, today);
  const accounts = accountIds(db, me);
  const bookings = accounts.length ? db.select(bookingFields).from(budgetBooking).where(inArray(budgetBooking.accountId, accounts)).all() : [];
  const dismissed = new Set(
    db
      .select({ key: contractDismissed.key })
      .from(contractDismissed)
      .where(eq(contractDismissed.userId, me))
      .all()
      .map((d) => d.key),
  );
  // A booking unlinked by hand belongs to no suggestion either
  const suggestions = detectContracts(
    bookings.map((b) => (b.contractSource === "manual" && !b.contractId ? { ...b, contractId: "none" } : b)),
    today,
    dismissed,
  );
  return { contracts, suggestions, totals: contractTotals(contracts, today) };
}

export function dismissSuggestion(db: Db, me: string, key: string) {
  db.insert(contractDismissed).values({ userId: me, key }).onConflictDoNothing().run();
}

/**
 * Replaces a contract's price history by the one its linked bookings show (`priceSteps`); the
 * contract's own amount closes it from `today` when the bookings end on another one. Without
 * bookings (or irregular) the history stays as it is. Returns whether it was replaced.
 */
export function rebuildPrices(db: Db, contractId: string, today: string): boolean {
  const c = db.select().from(contract).where(eq(contract.id, contractId)).get();
  if (!c) return false;
  const steps = priceSteps(db.select({ date: budgetBooking.date, amount: budgetBooking.amount }).from(budgetBooking).where(eq(budgetBooking.contractId, contractId)).all(), c.interval);
  if (!steps.length) return false;
  if (steps.at(-1)!.amount !== c.amount) steps.push({ fromDate: today, amount: c.amount });
  db.transaction((tx) => {
    tx.delete(contractPrice).where(eq(contractPrice.contractId, contractId)).run();
    tx.insert(contractPrice).values(steps.map((p) => ({ contractId, ...p }))).run();
  });
  return true;
}

