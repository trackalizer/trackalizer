import { budgetAccount, budgetBooking, budgetCategory, budgetSplit, inventoryItem, ledger, product, receipt, receiptLine, vehicle, vehicleCost, type Db } from "@trackalizer/db";
import {
  MATCH_DAYS,
  fuelMatch,
  receiptMatch,
  receiptSplit,
  type BookingFuelCandidateDto,
  type BookingReceiptCandidateDto,
  type FuelBookingCandidateDto,
  type ReceiptBookingCandidateDto,
  type ReceiptBookingDto,
  type ReceiptSplitLine,
} from "@trackalizer/shared";
import { and, asc, eq, inArray, isNotNull, isNull, like, or, sql } from "drizzle-orm";
import { applyRules, ruleCategory } from "./routes/budget.ts";

type ReceiptRow = typeof receipt.$inferSelect;
type BookingRow = typeof budgetBooking.$inferSelect;
type CostRow = typeof vehicleCost.$inferSelect;
const FUEL_KINDS = ["fuel", "charging"];

const GROCERIES = "preset-groceries";
const OTHER_SHOPPING = "preset-other_shopping";
const HOUSEHOLD_HELP = "preset-household_help";
const FUEL = "preset-fuel";

const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const ownAccounts = (db: Db, me: string) => db.select({ id: budgetAccount.id, name: budgetAccount.name }).from(budgetAccount).where(eq(budgetAccount.userId, me)).all();

/** Whether the booking is on one of the user's accounts. */
export const isOwnBooking = (db: Db, me: string, bookingId: string) =>
  !!db
    .select({ id: budgetBooking.id })
    .from(budgetBooking)
    .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
    .where(and(eq(budgetBooking.id, bookingId), eq(budgetAccount.userId, me)))
    .get();

/** The booking (with its account's name) of each receipt or fuel stop that has one. */
export function receiptBookings(db: Db, bookingIds: (string | null)[]): Map<string, ReceiptBookingDto> {
  const ids = [...new Set(bookingIds.filter((id): id is string => !!id))];
  if (!ids.length) return new Map();
  return new Map(
    db
      .select({ id: budgetBooking.id, accountId: budgetBooking.accountId, accountName: budgetAccount.name, date: budgetBooking.date, amount: budgetBooking.amount, counterparty: budgetBooking.counterparty })
      .from(budgetBooking)
      .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
      .where(inArray(budgetBooking.id, ids))
      .all()
      .map((b) => [b.id, b]),
  );
}

/** Bookings of the user's accounts that may have paid these (amount and day window). */
function candidateBookings(db: Db, me: string, paid: { date: string; amount: number }[]): BookingRow[] {
  const accounts = ownAccounts(db, me).map((a) => a.id);
  if (!accounts.length || !paid.length) return [];
  const days = paid.map((r) => r.date).sort();
  const amounts = [...new Set(paid.map((r) => -r.amount))];
  return db
    .select()
    .from(budgetBooking)
    .where(
      and(
        inArray(budgetBooking.accountId, accounts),
        sql`${budgetBooking.date} between ${days[0]} and ${shiftDay(days.at(-1)!, MATCH_DAYS + 5)}`,
        // A cash-back booking is more than the receipt
        or(inArray(budgetBooking.amount, amounts), like(budgetBooking.purpose, "%Auszahlung%")),
      ),
    )
    .all();
}

/** Bookings already paying a fuel stop. */
const fuelLinked = (db: Db, bookingIds: string[]) =>
  new Set(bookingIds.length ? db.select({ id: vehicleCost.bookingId }).from(vehicleCost).where(inArray(vehicleCost.bookingId, bookingIds)).all().map((r) => r.id!) : []);

const asPaid = (r: ReceiptRow) => ({ date: r.date, amount: r.total });

const linkedCounts = (db: Db, bookingIds: string[]) =>
  new Map(
    bookingIds.length
      ? db
          .select({ id: receipt.bookingId, n: sql<number>`count(*)` })
          .from(receipt)
          .where(inArray(receipt.bookingId, bookingIds))
          .groupBy(receipt.bookingId)
          .all()
          .map((r) => [r.id!, r.n])
      : [],
  );

/**
 * Links finished receipts without a booking to the booking that paid them where that is sure and
 * the only candidate both ways (a booking already paying a receipt takes no other), then splits
 * those bookings by the receipts' lines. Runs after imports, new bookings and finished receipts.
 */
export function matchReceipts(db: Db, me: string): number {
  const open = db.select().from(receipt).where(and(eq(receipt.userId, me), isNotNull(receipt.doneAt), isNull(receipt.bookingId))).all();
  const bookings = candidateBookings(db, me, open.map(asPaid));
  const taken = linkedCounts(db, bookings.map((b) => b.id));
  const fuel = fuelLinked(db, bookings.map((b) => b.id));
  const free = bookings.filter((b) => !taken.has(b.id) && !fuel.has(b.id));
  const sure = new Map<string, string[]>();
  const byBooking = new Map<string, string[]>();
  for (const r of open) {
    for (const b of free) {
      if (receiptMatch(r, b) !== "sure") continue;
      sure.set(r.id, [...(sure.get(r.id) ?? []), b.id]);
      byBooking.set(b.id, [...(byBooking.get(b.id) ?? []), r.id]);
    }
  }
  const linked: string[] = [];
  for (const [receiptId, ids] of sure) {
    if (ids.length !== 1 || byBooking.get(ids[0]!)!.length !== 1) continue;
    db.update(receipt).set({ bookingId: ids[0]! }).where(eq(receipt.id, receiptId)).run();
    linked.push(ids[0]!);
  }
  for (const id of linked) categoriseByLinks(db, me, id, false);
  return linked.length;
}

/** The user's fuel stops and charging (costs of their vehicles), optionally only unlinked ones. */
const ownFuelStops = (db: Db, me: string, unlinked: boolean) =>
  db
    .select({ c: vehicleCost, vehicleName: vehicle.name })
    .from(vehicleCost)
    .innerJoin(vehicle, eq(vehicle.id, vehicleCost.vehicleId))
    .where(and(eq(vehicle.userId, me), inArray(vehicleCost.kind, FUEL_KINDS), unlinked ? isNull(vehicleCost.bookingId) : undefined))
    .all();

/**
 * Links fuel stops and charging without a booking to the card payment at the station where that
 * is sure (amount, payment day, the station named) and the only candidate both ways; the booking
 * gets the fuel category.
 */
export function matchFuel(db: Db, me: string): number {
  const open = ownFuelStops(db, me, true).map((x) => x.c);
  const bookings = candidateBookings(db, me, open);
  const taken = linkedCounts(db, bookings.map((b) => b.id));
  const fuel = fuelLinked(db, bookings.map((b) => b.id));
  const free = bookings.filter((b) => !taken.has(b.id) && !fuel.has(b.id));
  const sure = new Map<string, string[]>();
  const byBooking = new Map<string, string[]>();
  for (const c of open) {
    for (const b of free) {
      if (fuelMatch(c, b) !== "sure") continue;
      sure.set(c.id, [...(sure.get(c.id) ?? []), b.id]);
      byBooking.set(b.id, [...(byBooking.get(b.id) ?? []), c.id]);
    }
  }
  const linked: string[] = [];
  for (const [costId, ids] of sure) {
    if (ids.length !== 1 || byBooking.get(ids[0]!)!.length !== 1) continue;
    db.update(vehicleCost).set({ bookingId: ids[0]! }).where(eq(vehicleCost.id, costId)).run();
    linked.push(ids[0]!);
  }
  for (const id of linked) categoriseByLinks(db, me, id, false);
  return linked.length;
}

/** Links receipts and fuel stops to the bookings that surely paid them; the number linked. */
export const matchBookings = (db: Db, me: string) => matchReceipts(db, me) + matchFuel(db, me);

/** Bookings that may have paid a fuel stop, sure ones first; bookings paying something else are left out. */
export function fuelBookingCandidates(db: Db, me: string, c: CostRow): FuelBookingCandidateDto[] {
  const names = new Map(ownAccounts(db, me).map((a) => [a.id, a.name]));
  const rows = candidateBookings(db, me, [c]).filter((b) => b.id !== c.bookingId);
  const taken = linkedCounts(db, rows.map((b) => b.id));
  const fuel = fuelLinked(db, rows.map((b) => b.id));
  return rows
    .filter((b) => !taken.has(b.id) && !fuel.has(b.id))
    .flatMap((b) => {
      const strength = fuelMatch(c, b);
      return strength ? [{ id: b.id, accountId: b.accountId, accountName: names.get(b.accountId) ?? "", date: b.date, amount: b.amount, counterparty: b.counterparty, purpose: b.purpose, strength }] : [];
    })
    .sort((a, b) => (a.strength === b.strength ? a.date.localeCompare(b.date) : a.strength === "sure" ? -1 : 1));
}

/** Fuel stops without a booking that the booking may have paid. */
export function bookingFuelCandidates(db: Db, me: string, b: BookingRow): BookingFuelCandidateDto[] {
  if (b.amount >= 0) return [];
  return ownFuelStops(db, me, true)
    .flatMap(({ c, vehicleName }) => {
      const strength = fuelMatch(c, b);
      return strength ? [{ id: c.id, vehicleId: c.vehicleId, vehicleName, date: c.date, kind: c.kind as "fuel" | "charging", amount: c.amount, quantity: c.quantity, strength }] : [];
    })
    .sort((x, y) => (x.strength === y.strength ? y.date.localeCompare(x.date) : x.strength === "sure" ? -1 : 1));
}

/** Bookings that may have paid a receipt, sure ones first. */
export function bookingCandidates(db: Db, me: string, r: ReceiptRow): ReceiptBookingCandidateDto[] {
  const names = new Map(ownAccounts(db, me).map((a) => [a.id, a.name]));
  const rows = candidateBookings(db, me, [asPaid(r)]).filter((b) => b.id !== r.bookingId);
  const counts = linkedCounts(db, rows.map((b) => b.id));
  return rows
    .flatMap((b) => {
      const strength = receiptMatch(r, b);
      return strength
        ? [{ id: b.id, accountId: b.accountId, accountName: names.get(b.accountId) ?? "", date: b.date, amount: b.amount, counterparty: b.counterparty, purpose: b.purpose, strength, receipts: counts.get(b.id) ?? 0 }]
        : [];
    })
    .sort((a, b) => (a.strength === b.strength ? a.date.localeCompare(b.date) : a.strength === "sure" ? -1 : 1));
}

/** Finished receipts without a booking that the booking may have paid. */
export function receiptCandidates(db: Db, me: string, b: BookingRow): BookingReceiptCandidateDto[] {
  if (b.amount >= 0) return [];
  const rows = db
    .select()
    .from(receipt)
    .where(and(eq(receipt.userId, me), isNotNull(receipt.doneAt), isNull(receipt.bookingId), sql`${receipt.date} between ${shiftDay(b.date, -(MATCH_DAYS + 5))} and ${b.date}`))
    .all();
  return rows
    .flatMap((r) => {
      const strength = receiptMatch(r, b);
      return strength ? [{ id: r.id, shopName: r.shopName, date: r.date, time: r.time, total: r.total, strength }] : [];
    })
    .sort((x, y) => (x.strength === y.strength ? y.date.localeCompare(x.date) : x.strength === "sure" ? -1 : 1));
}

/**
 * Categorises a booking by what it paid: split by the lines of its receipts (see below), or – for
 * a fuel stop – the fuel category. Not over a choice made by hand unless `force` (the user asks
 * for it). A booking whose receipts and fuel stops are all gone goes back to the rules. Returns
 * whether it was one of these (and so not the rules' business).
 *
 * Receipts: split by the lines: food → groceries, a product → its budget
 * category (else other shopping), bought for a person → that ledger's category (else household
 * help, with the person's name as note), ignored lines with the largest part, a cash-back as a
 * transfer. Not over a choice made by hand unless `force` (the user asks for it). A booking
 * whose receipts are all gone goes back to the rules.
 */
export function categoriseByLinks(db: Db, me: string, bookingId: string, force: boolean): boolean {
  const b = db.select().from(budgetBooking).where(eq(budgetBooking.id, bookingId)).get();
  if (!b || (b.categorySource === "manual" && !force)) return false;
  const receipts = db.select({ id: receipt.id }).from(receipt).where(and(eq(receipt.bookingId, b.id), isNotNull(receipt.doneAt))).all();
  // Inventory items it paid for, with a budget category (receipts go first): one item for the whole
  // amount takes the booking whole; a collective booking (several items, or more than the items'
  // prices) is split – a part per item with its price, category and name, the rest in the category
  // the rules give it
  const items = receipts.length
    ? []
    : db
        .select({ name: inventoryItem.name, categoryId: inventoryItem.budgetCategoryId, price: inventoryItem.price })
        .from(inventoryItem)
        .where(and(eq(inventoryItem.bookingId, b.id), isNotNull(inventoryItem.budgetCategoryId)))
        .orderBy(asc(inventoryItem.name))
        .all();
  if (items.length) {
    const priced = items.filter((i) => i.price !== null && i.price > 0);
    const rest = b.amount + priced.reduce((s, i) => s + i.price!, 0);
    // Not to be split: a single item that is the whole amount or has no price, items without prices,
    // or items worth more than the booking – then the most expensive one decides
    const splittable = priced.length > 0 && rest <= 0 && !(items.length === 1 && rest === 0);
    const whole = splittable ? null : [...items].sort((x, y) => (y.price ?? 0) - (x.price ?? 0))[0]!;
    const restCategory = splittable && rest < 0 ? ruleCategory(db, me, b) : null;
    db.transaction((tx) => {
      tx.delete(budgetSplit).where(eq(budgetSplit.bookingId, b.id)).run();
      if (whole) {
        tx.update(budgetBooking)
          .set({ categoryId: whole.categoryId, transfer: false, ruleId: null, categorySource: "inventory", note: b.note || whole.name })
          .where(eq(budgetBooking.id, b.id))
          .run();
        return;
      }
      const parts = priced.map((i) => ({ categoryId: i.categoryId, transfer: false, amount: -i.price!, note: i.name }));
      if (rest < 0) parts.push({ categoryId: restCategory, transfer: false, amount: rest, note: "" });
      tx.update(budgetBooking).set({ categoryId: null, transfer: false, ruleId: null, categorySource: "inventory" }).where(eq(budgetBooking.id, b.id)).run();
      tx.insert(budgetSplit).values(parts.map((p, position) => ({ bookingId: b.id, ...p, position }))).run();
    });
    return true;
  }
  if (!receipts.length && db.select({ id: vehicleCost.id }).from(vehicleCost).where(eq(vehicleCost.bookingId, b.id)).get()) {
    const fuel = db.select({ id: budgetCategory.id }).from(budgetCategory).where(eq(budgetCategory.id, FUEL)).get();
    db.transaction((tx) => {
      tx.delete(budgetSplit).where(eq(budgetSplit.bookingId, b.id)).run();
      tx.update(budgetBooking).set({ categoryId: fuel?.id ?? null, transfer: false, ruleId: null, categorySource: "fuel" }).where(eq(budgetBooking.id, b.id)).run();
    });
    return true;
  }
  if (!receipts.length) {
    if (b.categorySource !== "receipt" && b.categorySource !== "fuel" && b.categorySource !== "inventory") return false;
    db.transaction((tx) => {
      tx.delete(budgetSplit).where(eq(budgetSplit.bookingId, b.id)).run();
      tx.update(budgetBooking).set({ categoryId: null, categorySource: null, ruleId: null, transfer: false }).where(eq(budgetBooking.id, b.id)).run();
    });
    applyRules(db, me, [b.id]);
    return false;
  }
  const lines = db.select().from(receiptLine).where(inArray(receiptLine.receiptId, receipts.map((r) => r.id))).all();
  const known = new Set(db.select({ id: budgetCategory.id }).from(budgetCategory).all().map((c) => c.id));
  const productIds = [...new Set(lines.flatMap((l) => (l.productId ? [l.productId] : [])))];
  const products = new Map(productIds.length ? db.select({ id: product.id, c: product.budgetCategoryId }).from(product).where(inArray(product.id, productIds)).all().map((p) => [p.id, p.c]) : []);
  const ledgerIds = [...new Set(lines.flatMap((l) => (l.ledgerId ? [l.ledgerId] : [])))];
  const ledgers = new Map(ledgerIds.length ? db.select().from(ledger).where(inArray(ledger.id, ledgerIds)).all().map((l) => [l.id, l]) : []);
  const ifKnown = (id: string | null | undefined) => (id && known.has(id) ? id : null);
  const split: ReceiptSplitLine[] = lines.map((l) => {
    const person = l.ledgerId ? ledgers.get(l.ledgerId) : undefined;
    const amount = l.price + l.deposit;
    if (person) return { categoryId: ifKnown(person.budgetCategoryId ?? HOUSEHOLD_HELP), note: person.name, amount };
    if (l.state === "food" && l.foodId) return { categoryId: ifKnown(GROCERIES), note: "", amount };
    if (l.state === "product" && l.productId) return { categoryId: ifKnown(products.get(l.productId) ?? OTHER_SHOPPING), note: "", amount };
    return { categoryId: null, note: "", amount };
  });
  const parts = receiptSplit(split, b);
  const whole = parts.length === 1 && !parts[0]!.transfer ? parts[0]! : null;
  db.transaction((tx) => {
    tx.delete(budgetSplit).where(eq(budgetSplit.bookingId, b.id)).run();
    tx.update(budgetBooking)
      .set({ categoryId: whole ? whole.categoryId : null, transfer: false, ruleId: null, categorySource: "receipt" })
      .where(eq(budgetBooking.id, b.id))
      .run();
    if (!whole && parts.length) tx.insert(budgetSplit).values(parts.map((p, position) => ({ bookingId: b.id, ...p, position }))).run();
  });
  return true;
}
