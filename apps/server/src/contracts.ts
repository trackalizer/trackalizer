import { budgetAccount, budgetBooking, budgetSplit, contract, contractDismissed, contractPrice, type Db } from "@trackalizer/db";
import {
  priceSteps,
  priceOn,
  priceSource,
  settledPrices,
  widenRange,
  matchBooking,
  type ContractBooking,
  contractStatus,
  contractTotals,
  detectContracts,
  type ContractDto,
  type ContractInterval,
  type ContractKind,
  type ContractsDto,
  type NoticeTo,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";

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

/** The split parts of these bookings, by booking. */
function partsOf(db: Db, bookingIds: string[]): Map<string, NonNullable<ContractBooking["parts"]>> {
  const out = new Map<string, NonNullable<ContractBooking["parts"]>>();
  for (let i = 0; i < bookingIds.length; i += 500) {
    const rows = db
      .select({ id: budgetSplit.id, bookingId: budgetSplit.bookingId, amount: budgetSplit.amount, note: budgetSplit.note, transfer: budgetSplit.transfer, categoryId: budgetSplit.categoryId, contractId: budgetSplit.contractId })
      .from(budgetSplit)
      .where(inArray(budgetSplit.bookingId, bookingIds.slice(i, i + 500)))
      .orderBy(asc(budgetSplit.position))
      .all();
    for (const { bookingId, ...p } of rows) out.set(bookingId, [...(out.get(bookingId) ?? []), p]);
  }
  return out;
}

/**
 * Links the user's bookings to their contracts by the contracts' conditions (the oldest matching
 * contract wins), a split booking part by part when its notes name contracts (`matchBooking`);
 * bookings linked or unlinked by hand stay as they are. `bookingIds` limits it.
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
  const parts = partsOf(
    db,
    rows.map((b) => b.id),
  );
  let changed = 0;
  db.transaction((tx) => {
    for (const row of rows) {
      const b = { ...row, parts: parts.get(row.id) ?? [] };
      const found = matchBooking(contracts, b);
      let touched = false;
      for (const p of b.parts) {
        const to = found.parts.get(p.id) ?? null;
        if (to === p.contractId) continue;
        tx.update(budgetSplit).set({ contractId: to }).where(eq(budgetSplit.id, p.id)).run();
        touched = true;
      }
      if (found.contractId !== b.contractId) {
        tx.update(budgetBooking)
          .set({ contractId: found.contractId, contractSource: found.contractId ? "match" : null })
          .where(eq(budgetBooking.id, b.id))
          .run();
        touched = true;
      }
      if (touched) changed++;
    }
  });
  return changed;
}

/** The user's contracts with their linked bookings, prices and derived values. */
export function contractDtos(db: Db, me: string, today: string, rows?: ContractRow[]): ContractDto[] {
  const contracts = rows ?? db.select().from(contract).where(eq(contract.userId, me)).orderBy(asc(contract.name)).all();
  if (!contracts.length) return [];
  const ids = contracts.map((c) => c.id);
  const bookings = linkedBookings(db, ids);
  const prices = db.select().from(contractPrice).where(inArray(contractPrice.contractId, ids)).orderBy(desc(contractPrice.fromDate), desc(contractPrice.createdAt)).all();
  return contracts.map((c) => {
    const own = bookings.filter((b) => b.contractId === c.id);
    const ownPrices = prices.filter((p) => p.contractId === c.id);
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
      retirementMonthly: c.retirementMonthly,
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
      prices: ownPrices.map((p) => ({ id: p.id, fromDate: p.fromDate, amount: p.amount, source: priceSource(p, own, today) })),
      bookings: own.slice(0, 24).map(({ contractId: _, splitId, ...b }) => (splitId ? { ...b, splitId } : b)),
      bookingCount: own.length,
      status: contractStatus(base, own, today, ownPrices),
    };
  });
}

/** The bookings and split parts linked to these contracts (a part with its own amount), newest first. */
export function linkedBookings(db: Db, contractIds: string[]) {
  const whole = db
    .select({ id: budgetBooking.id, accountId: budgetBooking.accountId, date: budgetBooking.date, amount: budgetBooking.amount, contractId: budgetBooking.contractId, createdAt: budgetBooking.createdAt })
    .from(budgetBooking)
    .where(inArray(budgetBooking.contractId, contractIds))
    .all()
    .map((b) => ({ ...b, splitId: null as string | null }));
  const parts = db
    .select({ id: budgetBooking.id, accountId: budgetBooking.accountId, date: budgetBooking.date, amount: budgetSplit.amount, contractId: budgetSplit.contractId, createdAt: budgetBooking.createdAt, splitId: budgetSplit.id })
    .from(budgetSplit)
    .innerJoin(budgetBooking, eq(budgetBooking.id, budgetSplit.bookingId))
    .where(inArray(budgetSplit.contractId, contractIds))
    .all();
  return [...whole, ...parts]
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : +b.createdAt - +a.createdAt))
    .map(({ createdAt: _, ...b }) => b);
}

/** Contracts, suggestions from the bookings not linked yet (hidden ones apart), and the monthly/yearly totals. */
export function contractsOverview(db: Db, me: string, today: string): ContractsDto {
  applyDuePrices(db, me, today);
  matchContracts(db, me);
  const contracts = contractDtos(db, me, today);
  const accounts = accountIds(db, me);
  const rows = accounts.length ? db.select(bookingFields).from(budgetBooking).where(inArray(budgetBooking.accountId, accounts)).all() : [];
  const parts = partsOf(
    db,
    rows.map((b) => b.id),
  );
  const bookings = rows.map((b) => ({ ...b, parts: parts.get(b.id) ?? [] }));
  const dismissed = new Set(
    db
      .select({ key: contractDismissed.key })
      .from(contractDismissed)
      .where(eq(contractDismissed.userId, me))
      .all()
      .map((d) => d.key),
  );
  // A booking unlinked by hand belongs to no suggestion either
  const found = detectContracts(
    bookings.map((b) => (b.contractSource === "manual" && !b.contractId ? { ...b, contractId: "none" } : b)),
    today,
  );
  return { contracts, suggestions: found.filter((s) => !dismissed.has(s.key)), dismissed: found.filter((s) => dismissed.has(s.key)), totals: contractTotals(contracts, today) };
}

/**
 * Moves a price a debit has come for to that debit's day (`settledPrices`), then makes a planned
 * price the contract's amount once its day has come: the amount is always the latest price from
 * today or before (its amount range widened to take it).
 */
export function applyDuePrices(db: Db, me: string, today: string) {
  const contracts = db.select().from(contract).where(eq(contract.userId, me)).all();
  if (!contracts.length) return;
  const debits = linkedBookings(
    db,
    contracts.map((c) => c.id),
  );
  const stored = db
    .select()
    .from(contractPrice)
    .where(
      inArray(
        contractPrice.contractId,
        contracts.map((c) => c.id),
      ),
    )
    .all();
  db.transaction((tx) => {
    for (const c of contracts) {
      const own = debits.filter((b) => b.contractId === c.id);
      for (const move of settledPrices(
        stored.filter((p) => p.contractId === c.id),
        own,
        c.interval,
      ))
        tx.update(contractPrice).set({ fromDate: move.fromDate }).where(eq(contractPrice.id, move.id)).run();
    }
  });
  const prices = db
    .select()
    .from(contractPrice)
    .where(
      inArray(
        contractPrice.contractId,
        contracts.map((c) => c.id),
      ),
    )
    .all();
  for (const c of contracts) {
    const due = priceOn(
      prices.filter((p) => p.contractId === c.id),
      today,
    );
    if (due && due.amount !== c.amount) db.update(contract).set({ amount: due.amount, ...widenRange(c, due.amount) }).where(eq(contract.id, c.id)).run();
  }
}

export function dismissSuggestion(db: Db, me: string, key: string) {
  db.insert(contractDismissed).values({ userId: me, key }).onConflictDoNothing().run();
}

export function restoreSuggestion(db: Db, me: string, key: string) {
  db.delete(contractDismissed)
    .where(and(eq(contractDismissed.userId, me), eq(contractDismissed.key, key)))
    .run();
}

/**
 * Replaces a contract's price history by the one its linked bookings show (`priceSteps`); the
 * contract's own amount closes it from `today` when the bookings end on another one. Without
 * bookings (or irregular) the history stays as it is. Returns whether it was replaced.
 */
export function rebuildPrices(db: Db, contractId: string, today: string): boolean {
  const c = db.select().from(contract).where(eq(contract.id, contractId)).get();
  if (!c) return false;
  const steps = priceSteps(linkedBookings(db, [contractId]), c.interval, c.amount);
  if (!steps.length) return false;
  if (steps.at(-1)!.amount !== c.amount) steps.push({ fromDate: today, amount: c.amount });
  // Planned prices (from a later day) are not in the bookings yet: keep them
  db.transaction((tx) => {
    tx.delete(contractPrice).where(and(eq(contractPrice.contractId, contractId), lte(contractPrice.fromDate, today))).run();
    tx.insert(contractPrice).values(steps.map((p) => ({ contractId, ...p }))).run();
  });
  return true;
}

