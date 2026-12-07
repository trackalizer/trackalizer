import { budgetAsset, budgetAssetValue, budgetBooking, inventoryDocument, inventoryItem, inventoryTask, receipt, type Db } from "@trackalizer/db";
import {
  inventoryAssetSchema,
  inventoryBookingLinkSchema,
  inventoryDocumentInputSchema,
  inventoryDocumentRoleSchema,
  inventoryItemInputSchema,
  inventoryReceiptLinkSchema,
  inventoryTaskDoneSchema,
  inventoryTaskInputSchema,
  nextInventoryTask,
  orderNumbers,
} from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { categoriseByLinks, isOwnBooking } from "../bookingMatch.ts";
import { categoryExists } from "./budget.ts";
import { inventoryBookingCandidates, inventoryDetail, inventoryReceiptCandidates, listInventory, ownItem } from "../inventory.ts";
import { requireUser } from "../middleware.ts";
import { PaperlessError, type PaperlessService } from "../paperless.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { serverToday } from "./goals.ts";

type ItemRow = typeof inventoryItem.$inferSelect;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = Context<any, any, any>;
const dbOf = (c: Ctx) => c.get("db") as Db;
const meOf = (c: Ctx) => (c.get("user") as { id: string }).id;

/** The client's day when it sends one (`?today=`), else the server's. */
const dayOf = (c: Ctx) => {
  const q = c.req.query("today");
  return q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : serverToday();
};

const itemOf = (c: Ctx): ItemRow | null => ownItem(dbOf(c), meOf(c), c.req.param("id") as string) ?? null;
const detail = (c: Ctx, id: string, status: 200 | 201 = 200) => c.json(inventoryDetail(dbOf(c), meOf(c), id, dayOf(c)), status);
const notFound = (c: Ctx) => c.json({ error: "not_found" }, 404);
/**
 * After a booking stopped paying for the item: the rules decide its category again (unless set by
 * hand), and the item's name added as its note goes.
 */
function releaseBooking(db: Db, me: string, bookingId: string, name: string) {
  db.update(budgetBooking).set({ note: "" }).where(and(eq(budgetBooking.id, bookingId), eq(budgetBooking.note, name))).run();
  categoriseByLinks(db, me, bookingId, false);
}

const ownTask = (db: Db, item: ItemRow, id: string) => db.select().from(inventoryTask).where(and(eq(inventoryTask.id, id), eq(inventoryTask.itemId, item.id))).get();

/**
 * Order numbers in the OCR text of the item's Paperless documents (invoices first); Paperless being
 * unreachable or not set up only means none are known.
 */
async function itemOrderNumbers(db: Db, paperless: PaperlessService, me: string, itemId: string): Promise<string[]> {
  const docs = db.select().from(inventoryDocument).where(eq(inventoryDocument.itemId, itemId)).all();
  const out = new Set<string>();
  for (const d of docs.sort((a, b) => Number(b.role === "invoice") - Number(a.role === "invoice")).slice(0, 5)) {
    try {
      for (const o of orderNumbers((await paperless.document(me, d.paperlessId)).content)) out.add(o);
    } catch (err) {
      if (!(err instanceof PaperlessError)) throw err;
    }
  }
  return [...out];
}

export const inventoryRoutes = (paperless: PaperlessService) => new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(listInventory(c.get("db"), c.get("user")!.id, dayOf(c))))
  .post("/", zodValidator("json", inventoryItemInputSchema), (c) => {
    const input = c.req.valid("json");
    if (!categoryExists(dbOf(c), input.budgetCategoryId)) return c.json({ error: "invalid_input" }, 400);
    const row = c.get("db").insert(inventoryItem).values({ ...input, userId: c.get("user")!.id }).returning().get();
    return detail(c, row.id, 201);
  })
  .get("/:id", (c) => (itemOf(c) ? detail(c, c.req.param("id")) : notFound(c)))
  .put("/:id", zodValidator("json", inventoryItemInputSchema), (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    const db = dbOf(c);
    const input = c.req.valid("json");
    if (!categoryExists(db, input.budgetCategoryId)) return c.json({ error: "invalid_input" }, 400);
    // Back in use: the status day no longer applies
    const statusDate = input.status === "in_use" ? null : input.statusDate;
    const budgetCategoryId = input.budgetCategoryId === undefined ? item.budgetCategoryId : input.budgetCategoryId;
    const noInvoiceNeeded = input.noInvoiceNeeded ?? item.noInvoiceNeeded;
    const noBookingNeeded = input.noBookingNeeded ?? item.noBookingNeeded;
    db.update(inventoryItem).set({ ...input, statusDate, budgetCategoryId, noInvoiceNeeded, noBookingNeeded }).where(eq(inventoryItem.id, item.id)).run();
    // The linked booking follows a new category, price or name (or goes back to the rules without a category)
    if (item.bookingId && (budgetCategoryId !== item.budgetCategoryId || input.price !== item.price || input.name !== item.name)) {
      if (budgetCategoryId) categoriseByLinks(db, meOf(c), item.bookingId, false);
      else if (item.budgetCategoryId) releaseBooking(db, meOf(c), item.bookingId, item.name);
    }
    return detail(c, item.id);
  })
  // Deleting leaves a linked asset in the net worth (it is unlinked)
  .delete("/:id", (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    dbOf(c).delete(inventoryItem).where(eq(inventoryItem.id, item.id)).run();
    if (item.bookingId) releaseBooking(dbOf(c), meOf(c), item.bookingId, item.name);
    return c.body(null, 204);
  })

  // Paperless documents (only the id and the title are kept)
  .post("/:id/documents", zodValidator("json", inventoryDocumentInputSchema), (c) => {
    const db = dbOf(c);
    const item = itemOf(c);
    if (!item) return notFound(c);
    const input = c.req.valid("json");
    const exists = db.select({ id: inventoryDocument.id }).from(inventoryDocument).where(and(eq(inventoryDocument.itemId, item.id), eq(inventoryDocument.paperlessId, input.paperlessId))).get();
    if (exists) return c.json({ error: "inventory_document_exists" }, 409);
    db.insert(inventoryDocument).values({ ...input, itemId: item.id }).run();
    return detail(c, item.id, 201);
  })
  .put("/:id/documents/:did", zodValidator("json", inventoryDocumentRoleSchema), (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    const res = dbOf(c).update(inventoryDocument).set(c.req.valid("json")).where(and(eq(inventoryDocument.id, c.req.param("did")), eq(inventoryDocument.itemId, item.id))).run();
    return res.changes ? detail(c, item.id) : notFound(c);
  })
  .delete("/:id/documents/:did", (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    const res = dbOf(c).delete(inventoryDocument).where(and(eq(inventoryDocument.id, c.req.param("did")), eq(inventoryDocument.itemId, item.id))).run();
    return res.changes ? detail(c, item.id) : notFound(c);
  })

  // Purchase proof: a finished receipt and/or the bank booking that paid it
  .get("/:id/receipts", (c) => {
    const item = itemOf(c);
    return item ? c.json(inventoryReceiptCandidates(dbOf(c), meOf(c), item)) : notFound(c);
  })
  .put("/:id/receipt", zodValidator("json", inventoryReceiptLinkSchema), (c) => {
    const db = dbOf(c);
    const item = itemOf(c);
    if (!item) return notFound(c);
    const { receiptId } = c.req.valid("json");
    if (receiptId && !db.select({ id: receipt.id }).from(receipt).where(and(eq(receipt.id, receiptId), eq(receipt.userId, meOf(c)))).get()) return notFound(c);
    db.update(inventoryItem).set({ receiptId }).where(eq(inventoryItem.id, item.id)).run();
    return detail(c, item.id);
  })
  .get("/:id/bookings", async (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    const orders = await itemOrderNumbers(dbOf(c), paperless, meOf(c), item.id);
    return c.json(inventoryBookingCandidates(dbOf(c), meOf(c), item, orders));
  })
  .put("/:id/booking", zodValidator("json", inventoryBookingLinkSchema), (c) => {
    const db = dbOf(c);
    const item = itemOf(c);
    if (!item) return notFound(c);
    const { bookingId } = c.req.valid("json");
    if (bookingId && !isOwnBooking(db, meOf(c), bookingId)) return notFound(c);
    db.update(inventoryItem).set({ bookingId }).where(eq(inventoryItem.id, item.id)).run();
    if (item.bookingId && item.bookingId !== bookingId) releaseBooking(db, meOf(c), item.bookingId, item.name);
    if (bookingId && bookingId !== item.bookingId) categoriseByLinks(db, meOf(c), bookingId, false);
    return detail(c, item.id);
  })

  // Net worth: an asset (kind other) valued at the price on the purchase date; off unlinks it and
  // removes it when nothing but that first value was entered, else it stays (archived)
  .put("/:id/asset", zodValidator("json", inventoryAssetSchema), (c) => {
    const db = dbOf(c);
    const item = itemOf(c);
    if (!item) return notFound(c);
    const { counted } = c.req.valid("json");
    if (counted && !item.assetId) {
      db.transaction((tx) => {
        const asset = tx.insert(budgetAsset).values({ userId: meOf(c), kind: "other", name: item.name }).returning().get();
        if (item.price !== null) tx.insert(budgetAssetValue).values({ assetId: asset.id, date: item.purchaseDate ?? dayOf(c), value: item.price }).run();
        tx.update(inventoryItem).set({ assetId: asset.id }).where(eq(inventoryItem.id, item.id)).run();
      });
    } else if (!counted && item.assetId) {
      const assetId = item.assetId;
      db.transaction((tx) => {
        tx.update(inventoryItem).set({ assetId: null }).where(eq(inventoryItem.id, item.id)).run();
        const values = tx.select().from(budgetAssetValue).where(eq(budgetAssetValue.assetId, assetId)).all();
        const untouched = values.length === 0 || (values.length === 1 && values[0]!.value === item.price);
        if (untouched) tx.delete(budgetAsset).where(eq(budgetAsset.id, assetId)).run();
        else tx.update(budgetAsset).set({ archived: true }).where(eq(budgetAsset.id, assetId)).run();
      });
    }
    return detail(c, item.id);
  })

  // Maintenance tasks and history entries
  .post("/:id/tasks", zodValidator("json", inventoryTaskInputSchema), (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    dbOf(c).insert(inventoryTask).values({ ...c.req.valid("json"), itemId: item.id }).run();
    return detail(c, item.id, 201);
  })
  .put("/:id/tasks/:tid", zodValidator("json", inventoryTaskInputSchema), (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    const res = dbOf(c).update(inventoryTask).set(c.req.valid("json")).where(and(eq(inventoryTask.id, c.req.param("tid")), eq(inventoryTask.itemId, item.id))).run();
    return res.changes ? detail(c, item.id) : notFound(c);
  })
  .delete("/:id/tasks/:tid", (c) => {
    const item = itemOf(c);
    if (!item) return notFound(c);
    const res = dbOf(c).delete(inventoryTask).where(and(eq(inventoryTask.id, c.req.param("tid")), eq(inventoryTask.itemId, item.id))).run();
    return res.changes ? detail(c, item.id) : notFound(c);
  })
  // Done: kept as history; a repeating one is followed by the next, from the day it was done
  .post("/:id/tasks/:tid/done", zodValidator("json", inventoryTaskDoneSchema), (c) => {
    const db = dbOf(c);
    const item = itemOf(c);
    if (!item) return notFound(c);
    const task = ownTask(db, item, c.req.param("tid"));
    if (!task) return notFound(c);
    if (task.doneAt) return c.json({ error: "task_done" }, 409);
    const done = c.req.valid("json");
    db.transaction((tx) => {
      tx.update(inventoryTask).set({ doneAt: done.date, cost: done.cost, note: done.note || task.note }).where(eq(inventoryTask.id, task.id)).run();
      const dueDate = nextInventoryTask(task, done.date);
      if (dueDate) tx.insert(inventoryTask).values({ itemId: item.id, title: task.title, intervalMonths: task.intervalMonths, dueDate }).run();
    });
    return detail(c, item.id);
  });
