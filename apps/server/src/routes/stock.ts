import { food, ledger, ledgerEntry, product, receipt, receiptLine, shoppingItem, shoppingUsual, stockItem, stockMove, type Db } from "@trackalizer/db";
import {
  daysBetween,
  packPrice,
  stockOutlook,
  stockCountSchema,
  stockCreateSchema,
  stockSettingsSchema,
  stockTakeSchema,
  shoppingKey,
  stockTakeText,
  type FoodUnit,
  type ProductUnit,
  type StockDetailDto,
  type StockItemDto,
  type StockMoveKind,
  type StockTakeDto,
} from "@trackalizer/shared";
import { and, desc, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { visibleTo } from "./foods.ts";
import { serverToday } from "./goals.ts";
import { lineState, priceList } from "./receipts.ts";

type ItemRow = typeof stockItem.$inferSelect;
type LineRow = typeof receiptLine.$inferSelect;
interface Target {
  name: string;
  brand: string | null;
  unit: FoodUnit | ProductUnit;
  packageAmount: number | null;
}

function targets(db: Db, rows: ItemRow[]): Map<string, Target> {
  const foodIds = rows.flatMap((r) => (r.foodId ? [r.foodId] : []));
  const productIds = rows.flatMap((r) => (r.productId ? [r.productId] : []));
  const cols = { id: food.id, name: food.name, brand: food.brand, unit: food.unit, packageAmount: food.packageAmount };
  const out = new Map<string, Target>();
  if (foodIds.length) for (const { id, ...f } of db.select(cols).from(food).where(inArray(food.id, foodIds)).all()) out.set(id, { ...f, unit: f.unit as FoodUnit });
  if (productIds.length) {
    const pcols = { id: product.id, name: product.name, brand: product.brand, unit: product.unit, packageAmount: product.packageAmount };
    for (const { id, ...p } of db.select(pcols).from(product).where(inArray(product.id, productIds)).all()) out.set(id, { ...p, unit: p.unit as ProductUnit });
  }
  return out;
}

type MoveRow = typeof stockMove.$inferSelect;

/** Moves per stock item, newest first. */
function movesOf(db: Db | Tx, ids: string[]): Map<string, MoveRow[]> {
  const out = new Map<string, MoveRow[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const rows = db.select().from(stockMove).where(inArray(stockMove.stockItemId, ids)).orderBy(desc(stockMove.date), desc(stockMove.createdAt)).all();
  for (const m of rows) out.get(m.stockItemId)?.push(m);
  return out;
}

function toDtos(db: Db, me: string, rows: ItemRow[], today = serverToday()): StockItemDto[] {
  const byTarget = targets(db, rows);
  const prices = new Map(priceList(db, me, today).map((p) => [`${p.kind}:${p.id}`, p.stats]));
  const moves = movesOf(db, rows.map((r) => r.id));
  return rows.flatMap((r) => {
    const kind = r.foodId ? ("food" as const) : ("product" as const);
    const targetId = (r.foodId ?? r.productId)!;
    const t = byTarget.get(targetId);
    if (!t) return [];
    return [
      {
        id: r.id,
        kind,
        targetId,
        ...t,
        quantity: r.quantity,
        minQuantity: r.minQuantity,
        listName: r.listName,
        packPrice: packPrice(prices.get(`${kind}:${targetId}`) ?? null, t.unit, t.packageAmount),
        dailyUse: r.dailyUse,
        reorderDays: r.reorderDays,
        ...stockOutlook(r, moves.get(r.id) ?? [], today),
      },
    ];
  });
}

export function listStock(db: Db, me: string, today = serverToday()): StockItemDto[] {
  refreshStock(db, me, today);
  return toDtos(db, me, db.select().from(stockItem).where(eq(stockItem.userId, me)).all(), today).sort((a, b) => a.name.localeCompare(b.name));
}

function detail(db: Db, me: string, row: ItemRow, today = serverToday()): StockDetailDto | null {
  const item = toDtos(db, me, [row], today)[0];
  if (!item) return null;
  const moves = db.select().from(stockMove).where(eq(stockMove.stockItemId, row.id)).orderBy(desc(stockMove.date), desc(stockMove.createdAt)).all();
  return {
    ...item,
    moves: moves.map((m) => ({ id: m.id, kind: m.kind as StockMoveKind, date: m.date, change: m.change, receiptId: m.receiptId, ledgerEntryId: m.ledgerEntryId })),
  };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Moves the stock by `change` packs and logs it; falling below the minimum puts the item on the
 * shopping list. Returns whether it was listed.
 */
function move(
  tx: Db | Tx,
  me: string,
  row: ItemRow,
  kind: StockMoveKind,
  date: string,
  change: number,
  links: { receiptId?: string; ledgerEntryId?: string } = {},
): boolean {
  const after = Number((row.quantity + change).toFixed(3));
  tx.update(stockItem).set({ quantity: after }).where(eq(stockItem.id, row.id)).run();
  tx.insert(stockMove).values({ stockItemId: row.id, kind, date, change, ...links }).run();
  const crossed = row.minQuantity !== null && row.quantity >= row.minQuantity && after < row.minQuantity;
  return crossed && putOnList(tx, me, row);
}

/**
 * Brings the stock up to `today` (one user's, or everyone's for the shared shopping list): books
 * the fixed daily use since the last booked day – added to the newest move when that is a daily
 * one, so the history keeps one line per stretch – and puts items on the shopping list once they
 * last no more than their reorder days (once per run-down). Runs on every read; returns whether
 * something was listed.
 */
export function refreshStock(db: Db, me: string | null, today: string): boolean {
  const where: SQL | undefined = me ? eq(stockItem.userId, me) : undefined;
  const rows = db
    .select()
    .from(stockItem)
    .where(where)
    .all()
    .filter((r) => (r.dailyUse && r.usedThrough !== today) || r.reorderDays !== null || r.reorderListed);
  if (!rows.length) return false;
  let listed = false;
  db.transaction((tx) => {
    for (const row of rows) {
      if (row.dailyUse && (!row.usedThrough || row.usedThrough < today)) {
        const days = row.usedThrough ? daysBetween(row.usedThrough, today) : 0;
        const change = -Number((row.dailyUse * days).toFixed(3));
        if (change) {
          const last = tx.select().from(stockMove).where(eq(stockMove.stockItemId, row.id)).orderBy(desc(stockMove.date), desc(stockMove.createdAt)).get();
          if (last?.kind === "daily") {
            const after = Number((row.quantity + change).toFixed(3));
            tx.update(stockMove).set({ change: Number((last.change + change).toFixed(3)), date: today }).where(eq(stockMove.id, last.id)).run();
            tx.update(stockItem).set({ quantity: after }).where(eq(stockItem.id, row.id)).run();
            if (row.minQuantity !== null && row.quantity >= row.minQuantity && after < row.minQuantity) listed = putOnList(tx, row.userId, row) || listed;
            row.quantity = after;
          } else {
            listed = move(tx, row.userId, row, "daily", today, change) || listed;
            row.quantity = Number((row.quantity + change).toFixed(3));
          }
        }
        tx.update(stockItem).set({ usedThrough: today }).where(eq(stockItem.id, row.id)).run();
      }
      listed = checkReorder(tx, row, today) || listed;
    }
  });
  return listed;
}

/** Lists the item once it lasts no more than its reorder days; clears the mark once it lasts longer. */
function checkReorder(tx: Db | Tx, row: ItemRow, today: string): boolean {
  if (row.reorderDays === null) {
    if (row.reorderListed) tx.update(stockItem).set({ reorderListed: false }).where(eq(stockItem.id, row.id)).run();
    return false;
  }
  const { daysLeft } = stockOutlook(row, movesOf(tx, [row.id]).get(row.id) ?? [], today);
  const due = daysLeft !== null && daysLeft <= row.reorderDays;
  if (due === row.reorderListed) return false;
  tx.update(stockItem).set({ reorderListed: due }).where(eq(stockItem.id, row.id)).run();
  row.reorderListed = due;
  return due && putOnList(tx, row.userId, row);
}

/**
 * Puts a stock item on the household's shopping list unless an open item of that name is there:
 * with quantity and shops of its last time on the list, else the shop of its last receipt.
 */
function putOnList(tx: Db | Tx, me: string, row: ItemRow): boolean {
  const name = row.listName || targets(tx as Db, [row]).get((row.foodId ?? row.productId)!)?.name;
  if (!name) return false;
  const key = shoppingKey(name);
  if (tx.select({ name: shoppingItem.name }).from(shoppingItem).where(isNull(shoppingItem.checkedAt)).all().some((i) => shoppingKey(i.name) === key)) return false;
  const usual = tx.select().from(shoppingUsual).where(eq(shoppingUsual.key, key)).get();
  const lastShop = tx
    .select({ shopId: receipt.shopId })
    .from(receiptLine)
    .innerJoin(receipt, eq(receipt.id, receiptLine.receiptId))
    .where(and(eq(receipt.userId, me), isNotNull(receipt.shopId), row.foodId ? eq(receiptLine.foodId, row.foodId) : eq(receiptLine.productId, row.productId!)))
    .orderBy(desc(receipt.date))
    .get()?.shopId;
  tx.insert(shoppingItem)
    .values({ name, quantity: usual?.quantity ?? "", shopIds: usual?.shopIds.length ? usual.shopIds : lastShop ? [lastShop] : [], addedBy: me })
    .run();
  return true;
}

/**
 * A done receipt fills the stock: lines not bought for a person whose food or product is kept in
 * stock; weighed lines only when the package is known (kg → packs).
 */
export function addReceiptToStock(tx: Db | Tx, me: string, receiptId: string, date: string, lines: LineRow[]) {
  const items = tx.select().from(stockItem).where(eq(stockItem.userId, me)).all();
  if (!items.length) return;
  const byTarget = targets(tx as Db, items);
  for (const l of lines) {
    const state = lineState(l);
    if (l.ledgerId || (state !== "food" && state !== "product")) continue;
    const row = items.find((i) => (state === "food" ? i.foodId === l.foodId : i.productId === l.productId));
    if (!row) continue;
    const t = byTarget.get((state === "food" ? l.foodId : l.productId)!);
    const packs = !l.weighed ? l.quantity : t?.packageAmount && t.unit !== "pcs" ? (l.quantity * 1000) / t.packageAmount : null;
    if (!packs) continue;
    move(tx, me, row, "receipt", date, Number(packs.toFixed(3)), { receiptId });
    row.quantity += Number(packs.toFixed(3));
  }
}

const ownItem = (db: Db, me: string, id: string) => db.select().from(stockItem).where(and(eq(stockItem.id, id), eq(stockItem.userId, me))).get();

/** The client's day when it sends one (`?today=`), else the server's. */
const dayOf = (q: string | undefined) => (q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : serverToday());

export const stockRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(listStock(c.get("db"), c.get("user")!.id, dayOf(c.req.query("today")))))
  .post("/", zodValidator("json", stockCreateSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    const allowed = input.foodId
      ? !!db.select({ id: food.id }).from(food).where(and(eq(food.id, input.foodId), visibleTo(me))).get()
      : !!db.select({ id: product.id }).from(product).where(and(eq(product.id, input.productId!), eq(product.userId, me))).get();
    if (!allowed) return c.json({ error: "not_found" }, 404);
    const existing = db
      .select()
      .from(stockItem)
      .where(and(eq(stockItem.userId, me), input.foodId ? eq(stockItem.foodId, input.foodId) : eq(stockItem.productId, input.productId!)))
      .get();
    if (existing) return c.json({ error: "stock_exists", id: existing.id }, 409);
    const row = db.transaction((tx) => {
      const r = tx.insert(stockItem).values({ userId: me, foodId: input.foodId, productId: input.productId }).returning().get();
      if (input.quantity) move(tx, me, r, "count", input.date, input.quantity);
      return tx.select().from(stockItem).where(eq(stockItem.id, r.id)).get()!;
    });
    return c.json(detail(db, me, row), 201);
  })
  .get("/:id", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const today = dayOf(c.req.query("today"));
    refreshStock(db, me, today);
    const row = ownItem(db, me, c.req.param("id"));
    const d = row && detail(db, me, row, today);
    return d ? c.json(d) : c.json({ error: "not_found" }, 404);
  })
  // Counted: the difference to the stored count is logged as a correction
  .put("/:id", zodValidator("json", stockCountSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const today = dayOf(c.req.query("today"));
    // Daily use up to today first, so the count corrects the current stock
    refreshStock(db, me, today);
    const row = ownItem(db, me, c.req.param("id"));
    if (!row) return c.json({ error: "not_found" }, 404);
    const { quantity, date } = c.req.valid("json");
    const change = Number((quantity - row.quantity).toFixed(3));
    if (change) db.transaction((tx) => move(tx, me, row, "count", date, change));
    refreshStock(db, me, today);
    return c.json(detail(db, me, ownItem(db, me, row.id)!, today));
  })
  .post("/:id/take", zodValidator("json", stockTakeSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    refreshStock(db, me, dayOf(c.req.query("today")));
    const row = ownItem(db, me, c.req.param("id"));
    if (!row) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    if (input.ledgerId && !db.select({ id: ledger.id }).from(ledger).where(and(eq(ledger.id, input.ledgerId), eq(ledger.userId, me))).get()) {
      return c.json({ error: "not_found" }, 404);
    }
    const item = toDtos(db, me, [row], input.date)[0]!;
    let amount: number | null = null;
    if (input.ledgerId) {
      amount = input.amount ?? (item.packPrice !== null ? Math.round(item.packPrice * input.count) : null);
      if (!amount) return c.json({ error: "stock_no_price" }, 409);
    }
    let listed = false;
    const entryId = db.transaction((tx) => {
      let id: string | null = null;
      if (input.ledgerId && amount) {
        id = tx
          .insert(ledgerEntry)
          .values({
            userId: me,
            ledgerId: input.ledgerId,
            date: input.date,
            kind: "purchase",
            description: input.description || stockTakeText(input.count, item.name),
            // Taken for the person: in the user's favour
            amount: -amount,
          })
          .returning()
          .get().id;
      }
      listed = move(tx, me, row, input.ledgerId ? "take" : "use", input.date, -input.count, id ? { ledgerEntryId: id } : {});
      return id;
    });
    const today = dayOf(c.req.query("today"));
    listed = refreshStock(db, me, today) || listed;
    return c.json({ item: toDtos(db, me, [ownItem(db, me, row.id)!], today)[0]!, entryId, amount, listed } satisfies StockTakeDto);
  })
  // Setting a minimum above the stock, or reorder days it already falls within, lists the item
  // right away. A new daily use is booked from tomorrow on (today's count already reflects today).
  .put("/:id/settings", zodValidator("json", stockSettingsSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const today = dayOf(c.req.query("today"));
    refreshStock(db, me, today);
    const row = ownItem(db, me, c.req.param("id"));
    if (!row) return c.json({ error: "not_found" }, 404);
    const { minQuantity, listName, dailyUse, reorderDays } = c.req.valid("json");
    const updated = db
      .update(stockItem)
      .set({
        minQuantity,
        listName: listName || null,
        ...(dailyUse !== undefined ? { dailyUse, usedThrough: dailyUse ? (row.dailyUse ? row.usedThrough : today) : null } : {}),
        ...(reorderDays !== undefined && reorderDays !== row.reorderDays ? { reorderDays, reorderListed: false } : {}),
      })
      .where(eq(stockItem.id, row.id))
      .returning()
      .get()!;
    const wasLow = row.minQuantity !== null && row.quantity < row.minQuantity;
    if (minQuantity !== null && updated.quantity < minQuantity && !wasLow) putOnList(db, me, updated);
    refreshStock(db, me, today);
    return c.json(detail(db, me, ownItem(db, me, row.id)!, today));
  })
  // No longer kept in stock; the food or product stays
  .delete("/:id", (c) => {
    const res = c.get("db").delete(stockItem).where(and(eq(stockItem.id, c.req.param("id")), eq(stockItem.userId, c.get("user")!.id))).run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });

