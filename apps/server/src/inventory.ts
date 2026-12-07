import { budgetAccount, budgetAssetValue, budgetBooking, inventoryDocument, inventoryItem, inventoryTask, receipt, type Db } from "@trackalizer/db";
import {
  addDays,
  coverEndsSoon,
  coveredUntil,
  inventoryActive,
  legalWarrantyEnd,
  type InventoryBookingCandidateDto,
  type InventoryDetailDto,
  type InventoryDocumentRole,
  type InventoryItemDto,
  type InventoryStatus,
  type InventoryTaskDto,
} from "@trackalizer/shared";
import { and, asc, count, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { receiptBookings } from "./bookingMatch.ts";

type ItemRow = typeof inventoryItem.$inferSelect;
type TaskRow = typeof inventoryTask.$inferSelect;

export const ownItem = (db: Db, userId: string, id: string) => db.select().from(inventoryItem).where(and(eq(inventoryItem.id, id), eq(inventoryItem.userId, userId))).get();

export const hasInventory = (db: Db, userId: string) => !!db.select({ id: inventoryItem.id }).from(inventoryItem).where(eq(inventoryItem.userId, userId)).get();

function taskDto(t: TaskRow, today: string): InventoryTaskDto {
  return {
    id: t.id,
    title: t.title,
    dueDate: t.dueDate,
    intervalMonths: t.intervalMonths,
    doneAt: t.doneAt,
    cost: t.cost,
    note: t.note,
    overdue: !t.doneAt && t.dueDate !== null && t.dueDate < today,
  };
}

const byDue = (a: InventoryTaskDto, b: InventoryTaskDto) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.title.localeCompare(b.title);

function itemDto(r: ItemRow, tasks: TaskRow[], documents: { n: number; invoices: number }, today: string): InventoryItemDto {
  const open = tasks.filter((t) => !t.doneAt && t.dueDate !== null).map((t) => taskDto(t, today)).sort(byDue);
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    manufacturer: r.manufacturer,
    model: r.model,
    serialNumber: r.serialNumber,
    location: r.location,
    purchaseDate: r.purchaseDate,
    price: r.price,
    shop: r.shop,
    legalWarrantyMonths: r.legalWarrantyMonths,
    guaranteeUntil: r.guaranteeUntil,
    status: r.status as InventoryStatus,
    statusDate: r.statusDate,
    notes: r.notes,
    legalWarrantyEnd: legalWarrantyEnd(r),
    coveredUntil: coveredUntil(r),
    coverEndsSoon: coverEndsSoon(r, today),
    nextTask: inventoryActive(r.status) ? (open[0] ?? null) : null,
    documents: documents.n,
    hasInvoice: documents.invoices > 0 || r.receiptId !== null,
    receiptId: r.receiptId,
    bookingId: r.bookingId,
    assetId: r.assetId,
    budgetCategoryId: r.budgetCategoryId,
    noInvoiceNeeded: r.noInvoiceNeeded,
    noBookingNeeded: r.noBookingNeeded,
  };
}

/** The user's items, active ones first, then by category and name. */
export function listInventory(db: Db, userId: string, today: string): InventoryItemDto[] {
  const rows = db.select().from(inventoryItem).where(eq(inventoryItem.userId, userId)).orderBy(asc(inventoryItem.category), asc(inventoryItem.name)).all();
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const tasks = db.select().from(inventoryTask).where(inArray(inventoryTask.itemId, ids)).all();
  const docs = new Map(
    db
      .select({ itemId: inventoryDocument.itemId, n: count(), invoices: sql<number>`sum(${inventoryDocument.role} = 'invoice')` })
      .from(inventoryDocument)
      .where(inArray(inventoryDocument.itemId, ids))
      .groupBy(inventoryDocument.itemId)
      .all()
      .map((d) => [d.itemId, { n: d.n, invoices: Number(d.invoices ?? 0) }]),
  );
  return rows
    .map((r) => itemDto(r, tasks.filter((t) => t.itemId === r.id), docs.get(r.id) ?? { n: 0, invoices: 0 }, today))
    .sort((a, b) => Number(!inventoryActive(a.status)) - Number(!inventoryActive(b.status)));
}

export function inventoryDetail(db: Db, userId: string, id: string, today: string): InventoryDetailDto | null {
  const row = ownItem(db, userId, id);
  if (!row) return null;
  const tasks = db.select().from(inventoryTask).where(eq(inventoryTask.itemId, id)).all();
  const docs = db.select().from(inventoryDocument).where(eq(inventoryDocument.itemId, id)).orderBy(asc(inventoryDocument.createdAt)).all();
  const history = tasks
    .filter((t) => t.doneAt)
    .map((t) => taskDto(t, today))
    .sort((a, b) => b.doneAt!.localeCompare(a.doneAt!) || a.title.localeCompare(b.title));
  const rec = row.receiptId ? db.select({ id: receipt.id, shopName: receipt.shopName, date: receipt.date, total: receipt.total }).from(receipt).where(eq(receipt.id, row.receiptId)).get() : undefined;
  const value = row.assetId
    ? db
        .select({ amount: budgetAssetValue.value, date: budgetAssetValue.date })
        .from(budgetAssetValue)
        .where(and(eq(budgetAssetValue.assetId, row.assetId), lte(budgetAssetValue.date, today)))
        .orderBy(desc(budgetAssetValue.date))
        .get()
    : undefined;
  return {
    ...itemDto(row, tasks, { n: docs.length, invoices: docs.filter((d) => d.role === "invoice").length }, today),
    documentList: docs.map((d) => ({ id: d.id, paperlessId: d.paperlessId, role: d.role as InventoryDocumentRole, title: d.title })),
    tasks: tasks.filter((t) => !t.doneAt).map((t) => taskDto(t, today)).sort(byDue),
    history,
    historyCost: history.reduce((s, t) => s + (t.cost ?? 0), 0),
    receipt: rec ?? null,
    payment: (row.bookingId && receiptBookings(db, [row.bookingId]).get(row.bookingId)) || null,
    value: value ?? null,
  };
}

const LARGER_LIMIT = 20;

/** Prepayment ("Vorkasse"): paid up to this many days before the purchase (invoice/delivery) date. */
const PREPAID_DAYS = 120;

/**
 * Bank bookings that may have paid an item, best first: those naming an order number from its
 * invoices (any amount, 120 days before to 60 after the purchase), then exactly its price (120
 * days before – prepayment – to 30 after) and then larger expenses (collective bookings, closest
 * amount first) from 3 days before to 30 after.
 */
export function inventoryBookingCandidates(db: Db, userId: string, row: ItemRow, orders: string[] = []): InventoryBookingCandidateDto[] {
  if (!row.purchaseDate) return [];
  const rows = db
    .select({
      id: budgetBooking.id,
      accountId: budgetBooking.accountId,
      accountName: budgetAccount.name,
      date: budgetBooking.date,
      amount: budgetBooking.amount,
      counterparty: budgetBooking.counterparty,
      purpose: budgetBooking.purpose,
    })
    .from(budgetBooking)
    .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
    .where(
      and(
        eq(budgetAccount.userId, userId),
        lt(budgetBooking.amount, 0),
        eq(budgetBooking.transfer, false),
        sql`${budgetBooking.date} between ${addDays(row.purchaseDate, -PREPAID_DAYS)} and ${addDays(row.purchaseDate, orders.length ? 60 : 30)}`,
      ),
    )
    .orderBy(asc(budgetBooking.date))
    .all()
    .filter((b) => b.id !== row.bookingId);
  const inWindow = (b: { date: string }) => b.date <= addDays(row.purchaseDate!, 30);
  const nearPurchase = (b: { date: string }) => inWindow(b) && b.date >= addDays(row.purchaseDate!, -3);
  const wanted = orders.map((o) => o.toLowerCase());
  const byOrder = rows.filter((b) => wanted.some((o) => b.purpose.toLowerCase().includes(o)));
  const seen = new Set(byOrder.map((b) => b.id));
  const exact = row.price ? rows.filter((b) => !seen.has(b.id) && inWindow(b) && b.amount === -row.price!) : [];
  for (const b of exact) seen.add(b.id);
  const larger = row.price
    ? rows
        .filter((b) => !seen.has(b.id) && nearPurchase(b) && -b.amount > row.price!)
        .sort((a, b) => b.amount - a.amount)
        .slice(0, LARGER_LIMIT)
    : [];
  return [...byOrder.map((b) => ({ ...b, match: "order" as const })), ...exact.map((b) => ({ ...b, match: "exact" as const })), ...larger.map((b) => ({ ...b, match: "larger" as const }))];
}

/** Finished receipts of the user within a week of the purchase date (all recent ones without a date). */
export function inventoryReceiptCandidates(db: Db, userId: string, row: ItemRow) {
  const near = row.purchaseDate ? sql`${receipt.date} between ${addDays(row.purchaseDate, -7)} and ${addDays(row.purchaseDate, 7)}` : undefined;
  return db
    .select({ id: receipt.id, shopName: receipt.shopName, date: receipt.date, total: receipt.total })
    .from(receipt)
    .where(and(eq(receipt.userId, userId), sql`${receipt.doneAt} is not null`, near))
    .orderBy(desc(receipt.date))
    .limit(30)
    .all();
}

export interface InventoryDue {
  key: string;
  itemId: string;
  itemName: string;
  kind: "task" | "warranty" | "guarantee";
  /** The task's title; empty for the cover ends. */
  title: string;
  note: string;
  day: string;
}

/**
 * What the inventory calendar shows: open tasks with a due day and the ends of the legal warranty
 * and the guarantee – only for items in use or defective. Past cover ends are left out; overdue
 * tasks stay on their day.
 */
export function inventoryDues(db: Db, userId: string, today: string): InventoryDue[] {
  const items = db.select().from(inventoryItem).where(and(eq(inventoryItem.userId, userId), inArray(inventoryItem.status, ["in_use", "defective"]))).all();
  if (!items.length) return [];
  const names = new Map(items.map((i) => [i.id, i.name]));
  const out: InventoryDue[] = [];
  for (const t of db
    .select()
    .from(inventoryTask)
    .where(and(inArray(inventoryTask.itemId, [...names.keys()]), sql`${inventoryTask.doneAt} is null`, sql`${inventoryTask.dueDate} is not null`))
    .all()) {
    out.push({ key: t.id, itemId: t.itemId, itemName: names.get(t.itemId)!, kind: "task", title: t.title, note: t.note, day: t.dueDate! });
  }
  for (const i of items) {
    const legal = legalWarrantyEnd(i);
    if (legal && legal >= today) out.push({ key: `${i.id}-warranty`, itemId: i.id, itemName: i.name, kind: "warranty", title: "", note: "", day: legal });
    if (i.guaranteeUntil && i.guaranteeUntil >= today) out.push({ key: `${i.id}-guarantee`, itemId: i.id, itemName: i.name, kind: "guarantee", title: "", note: "", day: i.guaranteeUntil });
  }
  return out;
}
