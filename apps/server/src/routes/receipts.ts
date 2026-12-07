import { budgetAccount, budgetBooking, food, ledger, ledgerEntry, manualPrice, product, receipt, receiptLine, shop, shoppingItem, type Db } from "@trackalizer/db";
import {
  boughtAmount,
  manualPriceInputSchema,
  priceQuerySchema,
  priceStats,
  receiptLineInputSchema,
  receiptBookingLinkSchema,
  receiptListQuerySchema,
  receiptScanSchema,
  receiptShopKey,
  receiptTextKey,
  receiptUpdateSchema,
  sameArticle,
  shoppingBookingText,
  shoppingKey,
  type FoodUnit,
  type PriceHistoryDto,
  type PriceItemDto,
  type ProductUnit,
  type PurchaseDto,
  type ReceiptDoneDto,
  type ReceiptDto,
  type ReceiptLineDto,
  type ReceiptLineState,
  type ReceiptSuggestionDto,
  type ReceiptSummaryDto,
} from "@trackalizer/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import { AiError, type AiService } from "../ai.ts";
import { bookingCandidates, matchBookings, receiptBookings, categoriseByLinks } from "../bookingMatch.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { aiErrorStatus } from "./ai.ts";
import { visibleTo } from "./foods.ts";
import { addReceiptToStock } from "./stock.ts";

type ReceiptRow = typeof receipt.$inferSelect;
type LineRow = typeof receiptLine.$inferSelect;
interface Target {
  name: string;
  brand: string | null;
  unit: FoodUnit | ProductUnit;
  packageAmount: number | null;
}

/** "food"/"product" lines whose food or product is gone count as open again. */
export function lineState(l: Pick<LineRow, "state" | "foodId" | "productId">): ReceiptLineState {
  if (l.state === "food") return l.foodId ? "food" : "open";
  if (l.state === "product") return l.productId ? "product" : "open";
  return l.state === "ignored" ? "ignored" : "open";
}

function foodTargets(db: Db, ids: string[]): Map<string, Target> {
  if (!ids.length) return new Map();
  return new Map(
    db
      .select({ id: food.id, name: food.name, brand: food.brand, unit: food.unit, packageAmount: food.packageAmount })
      .from(food)
      .where(inArray(food.id, ids))
      .all()
      .map((f) => [f.id, { ...f, unit: f.unit as FoodUnit }]),
  );
}

function productTargets(db: Db, ids: string[]): Map<string, Target> {
  if (!ids.length) return new Map();
  return new Map(
    db
      .select({ id: product.id, name: product.name, brand: product.brand, unit: product.unit, packageAmount: product.packageAmount })
      .from(product)
      .where(inArray(product.id, ids))
      .all()
      .map((p) => [p.id, { ...p, unit: p.unit as ProductUnit }]),
  );
}

const ids = <T>(rows: T[], f: (r: T) => string | null) => [...new Set(rows.map(f).filter((x): x is string => !!x))];

interface Assignment {
  lineId: string;
  state: Exclude<ReceiptLineState, "open">;
  foodId: string | null;
  productId: string | null;
}

const assignmentKey = (a: Pick<Assignment, "state" | "foodId" | "productId">) => `${a.state}:${a.foodId ?? a.productId ?? ""}`;

/**
 * How the user assigned printed texts at a shop before, from the lines of all their receipts
 * there: per text the assignments, most often used first (then most recent). One text can mean
 * several things (one article number for several flavours), so a text is only assigned by itself
 * while it has a single assignment.
 */
function shopHistory(db: Db, me: string, shopKey: string): Map<string, Assignment[]> {
  const receipts = db
    .select({ id: receipt.id, shopId: receipt.shopId, shopName: receipt.shopName })
    .from(receipt)
    .where(eq(receipt.userId, me))
    .all()
    .filter((r) => receiptShopKey(r.shopId, r.shopName) === shopKey);
  const rows = receipts.length
    ? db
        .select({ id: receiptLine.id, text: receiptLine.text, state: receiptLine.state, foodId: receiptLine.foodId, productId: receiptLine.productId })
        .from(receiptLine)
        .innerJoin(receipt, eq(receipt.id, receiptLine.receiptId))
        .where(inArray(receiptLine.receiptId, receipts.map((r) => r.id)))
        .orderBy(desc(receipt.date), desc(receipt.createdAt), asc(receiptLine.position))
        .all()
    : [];
  const byText = new Map<string, Assignment[]>();
  for (const l of rows) {
    const state = lineState(l);
    if (state === "open") continue;
    const key = receiptTextKey(l.text);
    const list = byText.get(key) ?? [];
    list.push({ lineId: l.id, state, foodId: state === "food" ? l.foodId : null, productId: state === "product" ? l.productId : null });
    byText.set(key, list);
  }
  return byText;
}

/** The distinct assignments of a text, most often used first; `except` leaves out one line. */
function distinctAssignments(list: Assignment[] | undefined, except?: string): Assignment[] {
  const counts = new Map<string, { a: Assignment; n: number; first: number }>();
  (list ?? []).forEach((a, i) => {
    if (a.lineId === except) return;
    const key = assignmentKey(a);
    const c = counts.get(key);
    if (c) c.n++;
    else counts.set(key, { a, n: 1, first: i });
  });
  return [...counts.values()].sort((x, y) => y.n - x.n || x.first - y.first).map((c) => c.a);
}

/** The one assignment of a text, if it never meant anything else at the shop. */
function soleAssignment(list: Assignment[] | undefined): Assignment | null {
  const all = distinctAssignments(list);
  return all.length === 1 ? all[0]! : null;
}

function receiptDto(db: Db, row: ReceiptRow): ReceiptDto {
  const lines = db.select().from(receiptLine).where(eq(receiptLine.receiptId, row.id)).orderBy(asc(receiptLine.position)).all();
  // Earlier assignments of the same text other than the line's own, while it can still change
  const history = row.doneAt ? new Map<string, Assignment[]>() : shopHistory(db, row.userId, receiptShopKey(row.shopId, row.shopName));
  const others = new Map(
    lines.map((l) => {
      const own = assignmentKey({ state: lineState(l) as Assignment["state"], foodId: l.foodId, productId: l.productId });
      const list = distinctAssignments(history.get(receiptTextKey(l.text)), l.id).filter((a) => a.state !== "ignored" && assignmentKey(a) !== own);
      return [l.id, list.slice(0, 5)];
    }),
  );
  const suggested = [...others.values()].flat();
  const foods = foodTargets(db, [...ids(lines, (l) => l.foodId), ...ids(suggested, (a) => a.foodId)]);
  const products = productTargets(db, [...ids(lines, (l) => l.productId), ...ids(suggested, (a) => a.productId)]);
  const ledgerIds = ids(lines, (l) => l.ledgerId);
  const ledgers = new Map(
    ledgerIds.length ? db.select({ id: ledger.id, name: ledger.name }).from(ledger).where(inArray(ledger.id, ledgerIds)).all().map((l) => [l.id, l.name]) : [],
  );
  return {
    id: row.id,
    shopName: row.shopName,
    shopId: row.shopId,
    date: row.date,
    time: row.time,
    total: row.total,
    done: !!row.doneAt,
    booking: receiptBookings(db, [row.bookingId]).get(row.bookingId ?? "") ?? null,
    lines: lines.map((l): ReceiptLineDto => {
      const state = lineState(l);
      return {
        id: l.id,
        text: l.text,
        name: l.name,
        quantity: l.quantity,
        weighed: l.weighed,
        price: l.price,
        deposit: l.deposit,
        state,
        foodId: state === "food" ? l.foodId : null,
        productId: state === "product" ? l.productId : null,
        target: (state === "food" ? foods.get(l.foodId!) : state === "product" ? products.get(l.productId!) : undefined) ?? null,
        ledgerId: l.ledgerId,
        ledgerName: l.ledgerId ? (ledgers.get(l.ledgerId) ?? null) : null,
        shoppingItemId: l.shoppingItemId,
        suggestions: others.get(l.id)!.flatMap((a): ReceiptSuggestionDto[] => {
          const target = a.state === "food" ? foods.get(a.foodId!) : products.get(a.productId!);
          return target ? [{ state: a.state as ReceiptSuggestionDto["state"], id: (a.foodId ?? a.productId)!, ...target }] : [];
        }),
      };
    }),
  };
}

export function listReceipts(db: Db, me: string, status: "open" | "done"): ReceiptSummaryDto[] {
  const rows = db
    .select()
    .from(receipt)
    .where(and(eq(receipt.userId, me), status === "open" ? isNull(receipt.doneAt) : isNotNull(receipt.doneAt)))
    .orderBy(desc(receipt.date), desc(receipt.createdAt))
    .limit(status === "open" ? 1000 : 100)
    .all();
  const lines = rows.length
    ? db
        .select({ receiptId: receiptLine.receiptId, state: receiptLine.state, foodId: receiptLine.foodId, productId: receiptLine.productId })
        .from(receiptLine)
        .where(inArray(receiptLine.receiptId, rows.map((r) => r.id)))
        .all()
    : [];
  const bookings = receiptBookings(db, rows.map((r) => r.bookingId));
  return rows.map((r) => {
    const mine = lines.filter((l) => l.receiptId === r.id);
    return {
      id: r.id,
      shopName: r.shopName,
      shopId: r.shopId,
      date: r.date,
      time: r.time,
      total: r.total,
      done: !!r.doneAt,
      lines: mine.length,
      openLines: mine.filter((l) => lineState(l) === "open").length,
      booking: bookings.get(r.bookingId ?? "") ?? null,
    };
  });
}

const ownReceipt = (db: Db, me: string, id: string) => db.select().from(receipt).where(and(eq(receipt.id, id), eq(receipt.userId, me))).get();
const ownLedger = (db: Db, me: string, id: string) => !!db.select({ id: ledger.id }).from(ledger).where(and(eq(ledger.id, id), eq(ledger.userId, me))).get();
const ownProduct = (db: Db, me: string, id: string) => !!db.select({ id: product.id }).from(product).where(and(eq(product.id, id), eq(product.userId, me))).get();
const seenFood = (db: Db, me: string, id: string) => !!db.select({ id: food.id }).from(food).where(and(eq(food.id, id), visibleTo(me))).get();

/** The shop whose name appears in the name read from the receipt (or the other way round). */
function matchShop(db: Db, name: string): string | null {
  const key = shoppingKey(name);
  if (!key) return null;
  const shops = db.select({ id: shop.id, name: shop.name }).from(shop).all();
  return shops.find((s) => shoppingKey(s.name) === key)?.id ?? shops.find((s) => key.includes(shoppingKey(s.name)) || shoppingKey(s.name).includes(key))?.id ?? null;
}

/** Whether the line's food, product and person may be used by the user. */
function lineAllowed(db: Db, me: string, l: z.output<typeof receiptLineInputSchema>, old?: LineRow): boolean {
  if (l.foodId && l.foodId !== old?.foodId && !seenFood(db, me, l.foodId)) return false;
  if (l.productId && !ownProduct(db, me, l.productId)) return false;
  return !l.ledgerId || ownLedger(db, me, l.ledgerId);
}

/** Assigns the other open lines of the receipt with the same text – while the text never meant anything else at the shop. */
function fillSame(db: Db, me: string, r: ReceiptRow, line: LineRow) {
  if (lineState(line) === "open") return;
  const textKey = receiptTextKey(line.text);
  const sole = soleAssignment(shopHistory(db, me, receiptShopKey(r.shopId, r.shopName)).get(textKey));
  if (!sole) return;
  const set = { state: sole.state, foodId: sole.foodId, productId: sole.productId };
  for (const other of db.select().from(receiptLine).where(eq(receiptLine.receiptId, r.id)).all()) {
    if (other.id !== line.id && lineState(other) === "open" && receiptTextKey(other.text) === textKey) {
      db.update(receiptLine).set(set).where(eq(receiptLine.id, other.id)).run();
    }
  }
}

/** Purchases of the user's receipts and the prices entered by hand, grouped by food or product (newest first). */
export function purchases(db: Db, me: string, filter?: { foodId?: string; productId?: string; foodIds?: string[] }) {
  const rows = db
    .select({ line: receiptLine, date: receipt.date, shopName: receipt.shopName, createdAt: receipt.createdAt })
    .from(receiptLine)
    .innerJoin(receipt, eq(receipt.id, receiptLine.receiptId))
    .where(
      and(
        eq(receipt.userId, me),
        filter?.foodId ? and(eq(receiptLine.state, "food"), eq(receiptLine.foodId, filter.foodId)) : undefined,
        filter?.productId ? and(eq(receiptLine.state, "product"), eq(receiptLine.productId, filter.productId)) : undefined,
        filter?.foodIds ? and(eq(receiptLine.state, "food"), inArray(receiptLine.foodId, filter.foodIds)) : undefined,
        inArray(receiptLine.state, ["food", "product"]),
      ),
    )
    .orderBy(desc(receipt.date), desc(receipt.createdAt), asc(receiptLine.position))
    .all()
    .filter((r) => lineState(r.line) !== "open");
  const manual = db
    .select()
    .from(manualPrice)
    .where(
      and(
        eq(manualPrice.userId, me),
        filter?.foodId ? eq(manualPrice.foodId, filter.foodId) : undefined,
        filter?.productId ? eq(manualPrice.productId, filter.productId) : undefined,
        filter?.foodIds ? inArray(manualPrice.foodId, filter.foodIds) : undefined,
      ),
    )
    .all();
  const foods = foodTargets(db, [
    ...ids(rows, (r) => (r.line.state === "food" ? r.line.foodId : null)),
    ...ids(manual, (m) => m.foodId),
  ]);
  const products = productTargets(db, [...ids(rows, (r) => (r.line.state === "product" ? r.line.productId : null)), ...ids(manual, (m) => m.productId)]);
  const groups = new Map<string, { item: Omit<PriceItemDto, "stats">; purchases: (PurchaseDto & { createdAt: number })[] }>();
  const add = (kind: "food" | "product", id: string, p: (target: Target) => PurchaseDto & { createdAt: number }) => {
    const target = (kind === "food" ? foods : products).get(id);
    if (!target) return;
    const key = `${kind}:${id}`;
    if (!groups.has(key)) groups.set(key, { item: { kind, id, ...target }, purchases: [] });
    groups.get(key)!.purchases.push(p(target));
  };
  for (const { line, date, shopName, createdAt } of rows) {
    const kind = line.state as "food" | "product";
    add(kind, (kind === "food" ? line.foodId : line.productId)!, (target) => ({
      receiptId: line.receiptId,
      manualId: null,
      date,
      shopName,
      text: line.text,
      quantity: line.quantity,
      weighed: line.weighed,
      price: line.price,
      amount: boughtAmount(line, target),
      createdAt: createdAt.getTime(),
    }));
  }
  // A price for an amount counts like a weighed line (no price per pack), one for packs like packs.
  for (const m of manual) {
    add(m.foodId ? "food" : "product", (m.foodId ?? m.productId)!, (target) => ({
      receiptId: null,
      manualId: m.id,
      date: m.date,
      shopName: m.note ?? "",
      text: "",
      quantity: m.packs ?? m.amount!,
      weighed: m.packs === null,
      price: m.price,
      amount: m.packs !== null ? (target.packageAmount ? m.packs * target.packageAmount : null) : m.amount,
      createdAt: m.createdAt.getTime(),
    }));
  }
  return [...groups.values()].map((g) => ({
    item: g.item,
    purchases: g.purchases
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .map(({ createdAt: _, ...p }) => p),
  }));
}

const localToday = () => new Date().toISOString().slice(0, 10);

export function priceList(db: Db, me: string, today = localToday()): PriceItemDto[] {
  return purchases(db, me)
    .map((g) => ({ ...g.item, stats: priceStats(g.purchases, g.item.unit, today)! }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function priceHistory(db: Db, me: string, filter: { foodId?: string; productId?: string }, today = localToday()): PriceHistoryDto | null {
  const g = purchases(db, me, filter)[0];
  return g ? { ...g.item, stats: priceStats(g.purchases, g.item.unit, today)!, purchases: g.purchases } : null;
}

export function receiptRoutes(ai: AiService) {
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/", zodValidator("query", receiptListQuerySchema), (c) => c.json(listReceipts(c.get("db"), c.get("user")!.id, c.req.valid("query").status)))
    .get("/prices", zodValidator("query", priceQuerySchema), (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const { foodId, productId, today } = c.req.valid("query");
      if (!foodId && !productId) return c.json(priceList(db, me, today));
      const history = priceHistory(db, me, { foodId, productId }, today);
      return history ? c.json(history) : c.json({ error: "not_found" }, 404);
    })
    .post("/prices", zodValidator("json", manualPriceInputSchema), (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const input = c.req.valid("json");
      if (input.foodId) {
        const f = db.select({ source: food.source }).from(food).where(and(eq(food.id, input.foodId), visibleTo(me))).get();
        if (!f) return c.json({ error: "not_found" }, 404);
        // A recipe's price comes from its ingredients
        if (f.source === "recipe") return c.json({ error: "price_recipe" }, 409);
      } else if (!db.select({ id: product.id }).from(product).where(and(eq(product.id, input.productId!), eq(product.userId, me))).get()) {
        return c.json({ error: "not_found" }, 404);
      }
      const row = db.insert(manualPrice).values({ ...input, userId: me }).returning().get();
      return c.json({ id: row.id }, 201);
    })
    .delete("/prices/:id", (c) => {
      const db = c.get("db");
      const res = db.delete(manualPrice).where(and(eq(manualPrice.id, c.req.param("id")), eq(manualPrice.userId, c.get("user")!.id))).run();
      return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
    })
    .post("/scan", zodValidator("json", receiptScanSchema), async (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const input = c.req.valid("json");
      // Items for one of the user's people, not booked yet – checked off or not (the receipt may come
      // first): the AI may match lines to them
      const forPeople = db
        .select({ id: shoppingItem.id, name: shoppingItem.name, quantity: shoppingItem.quantity, ledgerId: shoppingItem.ledgerId })
        .from(shoppingItem)
        .innerJoin(ledger, eq(ledger.id, shoppingItem.ledgerId))
        .where(and(eq(ledger.userId, me), isNull(shoppingItem.ledgerEntryId)))
        .all();
      let read;
      try {
        read = await ai.readReceipt(me, { file: input.file, lang: input.lang, items: forPeople.map((i) => [i.name, i.quantity].filter(Boolean).join(" ")) });
      } catch (err) {
        if (err instanceof AiError) return c.json({ error: err.code }, aiErrorStatus(err.code));
        throw err;
      }
      const date = read.date ?? input.today;
      const total = read.total ?? read.lines.reduce((a, l) => a + l.price + l.deposit, 0);
      const twin = db
        .select()
        .from(receipt)
        .where(and(eq(receipt.userId, me), eq(receipt.date, date), eq(receipt.total, total)))
        .all()
        .find((r) => receiptTextKey(r.shopName) === receiptTextKey(read.shopName) && r.time === read.time);
      if (twin) return c.json({ error: "receipt_duplicate", id: twin.id }, 409);
      const shopId = matchShop(db, read.shopName);
      const history = shopHistory(db, me, receiptShopKey(shopId, read.shopName));
      const row = db.transaction((tx) => {
        const r = tx.insert(receipt).values({ userId: me, shopName: read.shopName, shopId, date, time: read.time, total }).returning().get();
        read.lines.forEach((l, position) => {
          const known = soleAssignment(history.get(receiptTextKey(l.text)));
          const item = l.shoppingItem === null ? undefined : forPeople[l.shoppingItem];
          tx.insert(receiptLine)
            .values({
              receiptId: r.id,
              position,
              text: l.text,
              name: l.name,
              quantity: l.quantity,
              weighed: l.weighed,
              price: l.price,
              deposit: l.deposit,
              state: known?.state ?? (l.other ? "ignored" : "open"),
              foodId: known?.foodId ?? null,
              productId: known?.productId ?? null,
              ledgerId: item?.ledgerId ?? null,
              shoppingItemId: item?.id ?? null,
            })
            .run();
        });
        return r;
      });
      return c.json(receiptDto(db, row), 201);
    })
    .get("/:id", (c) => {
      const db = c.get("db");
      const row = ownReceipt(db, c.get("user")!.id, c.req.param("id"));
      return row ? c.json(receiptDto(db, row)) : c.json({ error: "not_found" }, 404);
    })
    .put("/:id", zodValidator("json", receiptUpdateSchema), (c) => {
      const db = c.get("db");
      const old = ownReceipt(db, c.get("user")!.id, c.req.param("id"));
      if (!old) return c.json({ error: "not_found" }, 404);
      if (old.doneAt) return c.json({ error: "receipt_done" }, 409);
      const input = c.req.valid("json");
      if (input.shopId && !db.select({ id: shop.id }).from(shop).where(eq(shop.id, input.shopId)).get()) return c.json({ error: "not_found" }, 404);
      const row = db.update(receipt).set(input).where(eq(receipt.id, old.id)).returning().get()!;
      return c.json(receiptDto(db, row));
    })
    .delete("/:id", (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const row = ownReceipt(db, me, c.req.param("id"));
      if (!row) return c.json({ error: "not_found" }, 404);
      db.delete(receipt).where(eq(receipt.id, row.id)).run();
      // Its booking is split again by the receipts left (or goes back to the rules)
      if (row.bookingId) categoriseByLinks(db, me, row.bookingId, false);
      return c.body(null, 204);
    })
    // Bookings that may have paid it
    .get("/:id/bookings", (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const row = ownReceipt(db, me, c.req.param("id"));
      return row ? c.json(bookingCandidates(db, me, row)) : c.json({ error: "not_found" }, 404);
    })
    // Links the booking that paid it (finished receipts only), or unlinks it
    .put("/:id/booking", zodValidator("json", receiptBookingLinkSchema), (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const row = ownReceipt(db, me, c.req.param("id"));
      if (!row) return c.json({ error: "not_found" }, 404);
      if (!row.doneAt) return c.json({ error: "receipt_not_done" }, 409);
      const { bookingId } = c.req.valid("json");
      if (bookingId) {
        const own = db
          .select({ id: budgetBooking.id })
          .from(budgetBooking)
          .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
          .where(and(eq(budgetBooking.id, bookingId), eq(budgetAccount.userId, me)))
          .get();
        if (!own) return c.json({ error: "not_found" }, 404);
      }
      db.update(receipt).set({ bookingId }).where(eq(receipt.id, row.id)).run();
      for (const id of new Set([row.bookingId, bookingId])) if (id) categoriseByLinks(db, me, id, false);
      return c.json(receiptDto(db, ownReceipt(db, me, row.id)!));
    })
    .post("/:id/lines", zodValidator("json", receiptLineInputSchema), (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const r = ownReceipt(db, me, c.req.param("id"));
      if (!r) return c.json({ error: "not_found" }, 404);
      if (r.doneAt) return c.json({ error: "receipt_done" }, 409);
      const input = c.req.valid("json");
      if (!lineAllowed(db, me, input)) return c.json({ error: "not_found" }, 404);
      const last = db.select({ position: receiptLine.position }).from(receiptLine).where(eq(receiptLine.receiptId, r.id)).orderBy(desc(receiptLine.position)).get();
      const line = db.insert(receiptLine).values({ ...input, receiptId: r.id, position: (last?.position ?? -1) + 1 }).returning().get();
      fillSame(db, me, r, line);
      return c.json(receiptDto(db, r), 201);
    })
    .put("/:id/lines/:lineId", zodValidator("json", receiptLineInputSchema), (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const r = ownReceipt(db, me, c.req.param("id"));
      const old = r && db.select().from(receiptLine).where(and(eq(receiptLine.id, c.req.param("lineId")), eq(receiptLine.receiptId, r.id))).get();
      if (!r || !old) return c.json({ error: "not_found" }, 404);
      if (r.doneAt) return c.json({ error: "receipt_done" }, 409);
      const input = c.req.valid("json");
      if (!lineAllowed(db, me, input, old)) return c.json({ error: "not_found" }, 404);
      // Another person than the matched shopping item's: the match no longer holds
      const shoppingItemId = input.ledgerId === old.ledgerId ? old.shoppingItemId : null;
      const line = db.update(receiptLine).set({ ...input, shoppingItemId }).where(eq(receiptLine.id, old.id)).returning().get()!;
      const assigned = lineState(line) !== lineState(old) || line.foodId !== old.foodId || line.productId !== old.productId;
      if (assigned) fillSame(db, me, r, line);
      return c.json(receiptDto(db, r));
    })
    .delete("/:id/lines/:lineId", (c) => {
      const db = c.get("db");
      const r = ownReceipt(db, c.get("user")!.id, c.req.param("id"));
      if (!r) return c.json({ error: "not_found" }, 404);
      if (r.doneAt) return c.json({ error: "receipt_done" }, 409);
      const res = db.delete(receiptLine).where(and(eq(receiptLine.id, c.req.param("lineId")), eq(receiptLine.receiptId, r.id))).run();
      return res.changes ? c.json(receiptDto(db, r)) : c.json({ error: "not_found" }, 404);
    })
    .post("/:id/done", (c) => {
      const db = c.get("db");
      const me = c.get("user")!.id;
      const r = ownReceipt(db, me, c.req.param("id"));
      if (!r) return c.json({ error: "not_found" }, 404);
      if (r.doneAt) return c.json({ error: "receipt_done" }, 409);
      const lines = db.select().from(receiptLine).where(eq(receiptLine.receiptId, r.id)).orderBy(asc(receiptLine.position)).all();
      if (lines.some((l) => lineState(l) === "open")) return c.json({ error: "receipt_open_lines" }, 409);
      const people = new Map<string, LineRow[]>();
      for (const l of lines) if (l.ledgerId) people.set(l.ledgerId, [...(people.get(l.ledgerId) ?? []), l]);
      const ledgers = new Map(
        people.size
          ? db
              .select({ id: ledger.id, name: ledger.name })
              .from(ledger)
              .where(and(eq(ledger.userId, me), inArray(ledger.id, [...people.keys()])))
              .all()
              .map((l) => [l.id, l.name])
          : [],
      );
      const shopName = (r.shopId && db.select({ name: shop.name }).from(shop).where(eq(shop.id, r.shopId)).get()?.name) || r.shopName;
      // Lines for a person without a matched item: the person's unbooked item of the same article
      const unbooked = people.size
        ? db.select().from(shoppingItem).where(and(inArray(shoppingItem.ledgerId, [...people.keys()]), isNull(shoppingItem.ledgerEntryId))).all()
        : [];
      const targets = foodTargets(db, ids(lines, (l) => l.foodId));
      const productNames = productTargets(db, ids(lines, (l) => l.productId));
      const used = new Set(ids(lines, (l) => l.shoppingItemId));
      for (const l of lines) {
        if (!l.ledgerId || l.shoppingItemId) continue;
        const target = l.state === "food" ? targets.get(l.foodId!) : l.state === "product" ? productNames.get(l.productId!) : undefined;
        const item = unbooked.find((i) => i.ledgerId === l.ledgerId && !used.has(i.id) && sameArticle(i.name, [l.name, l.text, target?.name]));
        if (item) {
          l.shoppingItemId = item.id;
          used.add(item.id);
        }
      }
      const bookings = db.transaction((tx) => {
        const out: ReceiptDoneDto["bookings"] = [];
        for (const [ledgerId, own] of people) {
          const amount = own.reduce((a, l) => a + l.price + l.deposit, 0);
          if (!ledgers.has(ledgerId) || amount <= 0) continue;
          const entry = tx
            .insert(ledgerEntry)
            .values({
              userId: me,
              ledgerId,
              date: r.date,
              kind: "purchase",
              description: shoppingBookingText(own.map((l) => l.name || l.text), shopName),
              // Bought for the person: in the user's favour
              amount: -amount,
            })
            .returning()
            .get();
          for (const l of own) tx.update(receiptLine).set({ shoppingItemId: l.shoppingItemId, ledgerEntryId: entry.id }).where(eq(receiptLine.id, l.id)).run();
          const itemIds = ids(own, (l) => l.shoppingItemId);
          if (itemIds.length) {
            const mine = and(inArray(shoppingItem.id, itemIds), eq(shoppingItem.ledgerId, ledgerId), isNull(shoppingItem.ledgerEntryId));
            // Bought, so off the list if not checked yet
            tx.update(shoppingItem).set({ checkedAt: new Date(), checkedBy: me }).where(and(mine, isNull(shoppingItem.checkedAt))).run();
            tx.update(shoppingItem).set({ ledgerEntryId: entry.id }).where(mine).run();
          }
          out.push({ ledgerId, ledgerName: ledgers.get(ledgerId)!, amount, entryId: entry.id });
        }
        addReceiptToStock(tx, me, r.id, r.date, lines);
        tx.update(receipt).set({ doneAt: new Date() }).where(eq(receipt.id, r.id)).run();
        return out;
      });
      matchBookings(db, me);
      return c.json({ bookings } satisfies ReceiptDoneDto);
    });
}
