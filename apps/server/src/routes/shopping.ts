import { food, ledger, ledgerEntry, product, receipt, receiptLine, shop, shoppingItem, shoppingUsual, user, type Db } from "@trackalizer/db";
import {
  SHOPPING_CHECKED_KEEP_MS,
  shopInputSchema,
  shoppingBookSchema,
  shoppingBookingText,
  shopOrderSchema,
  shoppingCheckSchema,
  shoppingItemInputSchema,
  sameArticle,
  shoppingKey,
  shoppingSuggestionQuerySchema,
  type ShopDto,
  type ShoppingItemDto,
  type ShoppingListDto,
  type ShoppingSuggestionDto,
} from "@trackalizer/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { serverToday } from "./goals.ts";
import { refreshStock } from "./stock.ts";

type ItemRow = typeof shoppingItem.$inferSelect;

/**
 * An item for a person checked off after its receipt was done: the receipt already booked it, so
 * it takes that booking – from a line for the same person, done after the item was added, not
 * matched to another item, of the same article.
 */
function linkToReceipt(db: Db, item: ItemRow): ItemRow {
  if (!item.ledgerId || item.ledgerEntryId) return item;
  const lines = db
    .select({ id: receiptLine.id, name: receiptLine.name, text: receiptLine.text, entryId: receiptLine.ledgerEntryId, foodName: food.name, productName: product.name })
    .from(receiptLine)
    .innerJoin(receipt, eq(receipt.id, receiptLine.receiptId))
    .leftJoin(food, eq(food.id, receiptLine.foodId))
    .leftJoin(product, eq(product.id, receiptLine.productId))
    .where(
      and(
        eq(receiptLine.ledgerId, item.ledgerId),
        isNull(receiptLine.shoppingItemId),
        isNotNull(receiptLine.ledgerEntryId),
        gte(receipt.doneAt, item.createdAt),
      ),
    )
    .orderBy(desc(receipt.doneAt))
    .all();
  const line = lines.find((l) => sameArticle(item.name, [l.name, l.text, l.foodName, l.productName]));
  if (!line) return item;
  db.update(receiptLine).set({ shoppingItemId: item.id }).where(eq(receiptLine.id, line.id)).run();
  return db.update(shoppingItem).set({ ledgerEntryId: line.entryId }).where(eq(shoppingItem.id, item.id)).returning().get()!;
}

/** Names of the accounts and ledgers the rows point to. */
interface Names {
  users: Map<string, string>;
  ledgers: Map<string, { name: string; userId: string }>;
}

function namesFor(db: Db, rows: ItemRow[]): Names {
  const userIds = [...new Set(rows.flatMap((r) => [r.addedBy, r.checkedBy]).filter((x): x is string => !!x))];
  const ledgerIds = [...new Set(rows.map((r) => r.ledgerId).filter((x): x is string => !!x))];
  return {
    users: userIds.length ? new Map(db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds)).all().map((u) => [u.id, u.name])) : new Map(),
    ledgers: ledgerIds.length
      ? new Map(db.select({ id: ledger.id, name: ledger.name, userId: ledger.userId }).from(ledger).where(inArray(ledger.id, ledgerIds)).all().map((l) => [l.id, l]))
      : new Map(),
  };
}

function toItemDto(row: ItemRow, names: Names, me: string): ShoppingItemDto {
  const name = (id: string | null) => (id && id !== me ? (names.users.get(id) ?? null) : null);
  const forLedger = row.ledgerId ? names.ledgers.get(row.ledgerId) : undefined;
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    note: row.note,
    shopIds: row.shopIds,
    addedBy: name(row.addedBy),
    ledgerId: row.ledgerId,
    ledgerName: forLedger?.name ?? null,
    ledgerMine: forLedger?.userId === me,
    booked: !!row.ledgerEntryId,
    checkedAt: row.checkedAt?.toISOString() ?? null,
    checkedBy: name(row.checkedBy),
    createdAt: row.createdAt.toISOString(),
  };
}

const dto = (db: Db, row: ItemRow, me: string) => toItemDto(row, namesFor(db, [row]), me);

/** Whether a ledger is the user's own (items can only be marked for one's own people). */
function ownLedger(db: Db, me: string, ledgerId: string): boolean {
  return !!db.select({ id: ledger.id }).from(ledger).where(and(eq(ledger.id, ledgerId), eq(ledger.userId, me))).get();
}

function listShops(db: Db): ShopDto[] {
  return db.select({ id: shop.id, name: shop.name }).from(shop).orderBy(asc(shop.position), asc(shop.createdAt)).all();
}

/** The whole list; checked items older than a day are removed first. */
export function shoppingList(db: Db, me: string, now = new Date()): ShoppingListDto {
  db.delete(shoppingItem)
    .where(and(isNotNull(shoppingItem.checkedAt), lt(shoppingItem.checkedAt, new Date(now.getTime() - SHOPPING_CHECKED_KEEP_MS))))
    .run();
  const open = db.select().from(shoppingItem).where(isNull(shoppingItem.checkedAt)).orderBy(asc(shoppingItem.createdAt)).all();
  const checked = db.select().from(shoppingItem).where(isNotNull(shoppingItem.checkedAt)).orderBy(desc(shoppingItem.checkedAt)).all();
  const rows = [...open, ...checked];
  const names = namesFor(db, rows);
  return { shops: listShops(db), items: rows.map((r) => toItemDto(r, names, me)) };
}

/**
 * Remembers an item for suggestions with name, quantity and shops of the last time; `added`
 * counts it as bought once more (false when only an item on the list was edited).
 */
function rememberUsual(db: Db, item: { name: string; quantity: string; shopIds: string[]; ledgerId: string | null }, added = true): void {
  const set = { name: item.name, quantity: item.quantity, shopIds: item.shopIds, ledgerId: item.ledgerId };
  db.insert(shoppingUsual)
    .values({ key: shoppingKey(item.name), ...set, count: 1 })
    .onConflictDoUpdate({
      target: shoppingUsual.key,
      set: added ? { ...set, count: sql`${shoppingUsual.count} + 1`, lastAddedAt: new Date() } : set,
    })
    .run();
}

/** Usual items not on the open list: matching `q` (anywhere in the name), else the most frequent. */
export function shoppingSuggestions(db: Db, me: string, q = "", limit = 20): ShoppingSuggestionDto[] {
  const mine = new Set(db.select({ id: ledger.id }).from(ledger).where(and(eq(ledger.userId, me), eq(ledger.archived, false))).all().map((l) => l.id));
  const onList = new Set(db.select({ name: shoppingItem.name }).from(shoppingItem).where(isNull(shoppingItem.checkedAt)).all().map((r) => shoppingKey(r.name)));
  const needle = shoppingKey(q);
  const knownShops = new Set(listShops(db).map((s) => s.id));
  return db
    .select()
    .from(shoppingUsual)
    .orderBy(desc(shoppingUsual.count), desc(shoppingUsual.lastAddedAt))
    .all()
    .filter((u) => !onList.has(u.key) && (!needle || u.key.includes(needle)))
    .sort((a, b) => (needle ? Number(!a.key.startsWith(needle)) - Number(!b.key.startsWith(needle)) : 0))
    .slice(0, limit)
    .map((u) => ({
      id: u.id,
      name: u.name,
      quantity: u.quantity,
      shopIds: u.shopIds.filter((id) => knownShops.has(id)),
      ledgerId: u.ledgerId && mine.has(u.ledgerId) ? u.ledgerId : null,
      count: u.count,
    }));
}

function validShops(db: Db, ids: string[]): boolean {
  return ids.length === 0 || db.select({ id: shop.id }).from(shop).where(inArray(shop.id, ids)).all().length === ids.length;
}

/** Shopping list of the household: every signed-in account sees and edits the same list. */
export const shoppingRoutes = new Hono<AppEnv>()
  .use(requireUser)
  // The list is shared: everyone's stock is brought up to today first (daily use, reorder reminders)
  .get("/", (c) => {
    const today = c.req.query("today");
    refreshStock(c.get("db"), null, today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : serverToday());
    return c.json(shoppingList(c.get("db"), c.get("user")!.id));
  })
  .get("/suggestions", zodValidator("query", shoppingSuggestionQuerySchema), (c) => c.json(shoppingSuggestions(c.get("db"), c.get("user")!.id, c.req.valid("query").q)))
  .delete("/suggestions/:id", (c) => {
    const res = c.get("db").delete(shoppingUsual).where(eq(shoppingUsual.id, c.req.param("id"))).run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })

  .post("/items", zodValidator("json", shoppingItemInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!validShops(db, input.shopIds) || (input.ledgerId && !ownLedger(db, me, input.ledgerId))) return c.json({ error: "not_found" }, 404);
    // Already open under that name: no second row, the client says so
    const existing = db
      .select()
      .from(shoppingItem)
      .where(isNull(shoppingItem.checkedAt))
      .all()
      .find((r) => shoppingKey(r.name) === shoppingKey(input.name));
    if (existing) return c.json({ item: dto(db, existing, me), existing: true });
    const row = db.insert(shoppingItem).values({ ...input, addedBy: me }).returning().get();
    rememberUsual(db, input);
    return c.json({ item: dto(db, row, me), existing: false }, 201);
  })
  .put("/items/:id", zodValidator("json", shoppingItemInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    const old = db.select().from(shoppingItem).where(eq(shoppingItem.id, c.req.param("id"))).get();
    if (!old) return c.json({ error: "not_found" }, 404);
    // Another account's person may stay on the item, but only one's own can be set
    const ledgerOk = !input.ledgerId || input.ledgerId === old.ledgerId || ownLedger(db, me, input.ledgerId);
    if (!validShops(db, input.shopIds) || !ledgerOk) return c.json({ error: "not_found" }, 404);
    // A booked item stays with its ledger
    if (old.ledgerEntryId && input.ledgerId !== old.ledgerId) return c.json({ error: "shopping_booked" }, 409);
    const row = db.update(shoppingItem).set(input).where(eq(shoppingItem.id, old.id)).returning().get()!;
    rememberUsual(db, input, false);
    return c.json(dto(db, row, me));
  })
  .post("/items/:id/check", zodValidator("json", shoppingCheckSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const { checked } = c.req.valid("json");
    let row = db
      .update(shoppingItem)
      .set(checked ? { checkedAt: new Date(), checkedBy: me } : { checkedAt: null, checkedBy: null })
      .where(eq(shoppingItem.id, c.req.param("id")))
      .returning()
      .get();
    if (!row) return c.json({ error: "not_found" }, 404);
    if (checked) row = linkToReceipt(db, row);
    return c.json(dto(db, row, me));
  })
  .post("/book", zodValidator("json", shoppingBookSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!ownLedger(db, me, input.ledgerId)) return c.json({ error: "not_found" }, 404);
    const items = db.select().from(shoppingItem).where(inArray(shoppingItem.id, input.itemIds)).all();
    if (items.length !== new Set(input.itemIds).size || items.some((i) => i.ledgerId !== input.ledgerId)) return c.json({ error: "not_found" }, 404);
    if (items.some((i) => i.ledgerEntryId)) return c.json({ error: "shopping_booked" }, 409);
    const ordered = input.itemIds.map((id) => items.find((i) => i.id === id)!);
    const entry = db.transaction((tx) => {
      const row = tx
        .insert(ledgerEntry)
        .values({
          userId: me,
          ledgerId: input.ledgerId,
          date: input.date,
          kind: "purchase",
          description: input.description || shoppingBookingText(ordered.map((i) => i.name)),
          // Bought for the person: in the user's favour
          amount: -input.amount,
        })
        .returning()
        .get();
      tx.update(shoppingItem).set({ ledgerEntryId: row.id }).where(inArray(shoppingItem.id, input.itemIds)).run();
      return row;
    });
    return c.json({ entryId: entry.id }, 201);
  })
  .delete("/items/checked", (c) => {
    c.get("db").delete(shoppingItem).where(isNotNull(shoppingItem.checkedAt)).run();
    return c.body(null, 204);
  })
  .delete("/items/:id", (c) => {
    const res = c.get("db").delete(shoppingItem).where(eq(shoppingItem.id, c.req.param("id"))).run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })

  .post("/shops", zodValidator("json", shopInputSchema), (c) => {
    const db = c.get("db");
    const last = db.select({ position: shop.position }).from(shop).orderBy(desc(shop.position)).get();
    const row = db.insert(shop).values({ name: c.req.valid("json").name, position: (last?.position ?? -1) + 1 }).returning().get();
    return c.json({ id: row.id, name: row.name } satisfies ShopDto, 201);
  })
  .put("/shops/order", zodValidator("json", shopOrderSchema), (c) => {
    const db = c.get("db");
    db.transaction((tx) => c.req.valid("json").forEach((id, position) => tx.update(shop).set({ position }).where(eq(shop.id, id)).run()));
    return c.json(listShops(db));
  })
  .put("/shops/:id", zodValidator("json", shopInputSchema), (c) => {
    const row = c.get("db").update(shop).set(c.req.valid("json")).where(eq(shop.id, c.req.param("id"))).returning().get();
    return row ? c.json({ id: row.id, name: row.name } satisfies ShopDto) : c.json({ error: "not_found" }, 404);
  })
  .delete("/shops/:id", (c) => {
    // Items of that shop stay; they lose the shop (and with none left belong to any shop)
    const db = c.get("db");
    const id = c.req.param("id");
    const res = db.transaction((tx) => {
      for (const table of [shoppingItem, shoppingUsual] as const) {
        for (const r of tx.select({ id: table.id, shopIds: table.shopIds }).from(table).all()) {
          if (r.shopIds.includes(id)) tx.update(table).set({ shopIds: r.shopIds.filter((x) => x !== id) }).where(eq(table.id, r.id)).run();
        }
      }
      return tx.delete(shop).where(eq(shop.id, id)).run();
    });
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
