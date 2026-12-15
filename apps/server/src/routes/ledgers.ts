import { contact, ledger, ledgerCharge, ledgerEntry, type Db } from "@trackalizer/db";
import {
  addDays,
  chargeDueDays,
  contactName,
  ledgerChargeInputSchema,
  ledgerEntryInputSchema,
  ledgerInputSchema,
  ledgerQuerySchema,
  nextChargeDue,
  withRunningBalance,
  type LedgerChargeDto,
  type LedgerChargeKind,
  type LedgerDetailDto,
  type LedgerDto,
  type LedgerEntryKind,
  type Recurrence,
} from "@trackalizer/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { categoryExists } from "./budget.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { serverToday } from "./goals.ts";
import { clientToday } from "../today.ts";

type LedgerRow = typeof ledger.$inferSelect;
type ChargeRow = typeof ledgerCharge.$inferSelect;
type EntryRow = typeof ledgerEntry.$inferSelect;

const signed = (kind: string, cents: number) => (kind === "payment" ? -cents : cents);

/**
 * Books the due occurrences of the user's recurring entries up to `today` (all ledgers or one).
 * Runs on every read; `bookedThrough` makes it idempotent and keeps deleted bookings deleted.
 */
export function bookDueCharges(db: Db, userId: string, today: string, ledgerId?: string): void {
  const charges = db
    .select()
    .from(ledgerCharge)
    .where(and(eq(ledgerCharge.userId, userId), ledgerId ? eq(ledgerCharge.ledgerId, ledgerId) : undefined))
    .all()
    .filter((c) => !c.bookedThrough || c.bookedThrough < today);
  if (charges.length === 0) return;
  db.transaction((tx) => {
    for (const c of charges) {
      const from = c.bookedThrough && addDays(c.bookedThrough, 1) > c.start ? addDays(c.bookedThrough, 1) : c.start;
      for (const date of chargeDueDays({ start: c.start, recurrence: c.recurrence as Recurrence }, from, today)) {
        tx.insert(ledgerEntry)
          .values({ userId, ledgerId: c.ledgerId, date, kind: c.kind, description: c.description, amount: signed(c.kind, c.amount), chargeId: c.id })
          .onConflictDoNothing()
          .run();
      }
      tx.update(ledgerCharge).set({ bookedThrough: today }).where(eq(ledgerCharge.id, c.id)).run();
    }
  });
}

function toChargeDto(row: ChargeRow, today: string): LedgerChargeDto {
  const recurrence = row.recurrence as Recurrence;
  return {
    id: row.id,
    kind: row.kind as LedgerChargeKind,
    description: row.description,
    amount: row.amount,
    start: row.start,
    recurrence,
    nextDue: nextChargeDue({ start: row.start, recurrence }, today),
  };
}

function toLedgerDtos(db: Db, userId: string, rows: LedgerRow[], today: string): LedgerDto[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const entries = db
    .select({ ledgerId: ledgerEntry.ledgerId, amount: ledgerEntry.amount, date: ledgerEntry.date })
    .from(ledgerEntry)
    .where(inArray(ledgerEntry.ledgerId, ids))
    .all();
  const charges = db.select().from(ledgerCharge).where(inArray(ledgerCharge.ledgerId, ids)).all();
  const contactIds = rows.map((r) => r.contactId).filter((x): x is string => !!x);
  const contacts = contactIds.length
    ? db.select().from(contact).where(and(eq(contact.userId, userId), inArray(contact.id, contactIds))).all()
    : [];
  return rows.map((r) => {
    const own = entries.filter((e) => e.ledgerId === r.id);
    const linked = contacts.find((c) => c.id === r.contactId);
    const dues = charges
      .filter((c) => c.ledgerId === r.id)
      .map((c) => nextChargeDue({ start: c.start, recurrence: c.recurrence as Recurrence }, today))
      .filter((d): d is string => !!d)
      .sort();
    return {
      id: r.id,
      name: r.name,
      contactId: r.contactId,
      contactName: linked ? contactName(linked) : null,
      currency: r.currency,
      notes: r.notes,
      archived: r.archived,
      budgetCategoryId: r.budgetCategoryId,
      balance: own.reduce((s, e) => s + e.amount, 0),
      lastEntryDate: own.reduce<string | null>((m, e) => (!m || e.date > m ? e.date : m), null),
      nextDue: dues[0] ?? null,
    };
  });
}

/** The user's ledgers with balance (active first, then by name). */
export function listLedgers(db: Db, userId: string, today: string): LedgerDto[] {
  bookDueCharges(db, userId, today);
  const rows = db.select().from(ledger).where(eq(ledger.userId, userId)).all();
  return toLedgerDtos(db, userId, rows, today).sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
}

/** One ledger with its recurring entries and all bookings (newest first, with running balance). */
export function ledgerDetail(db: Db, userId: string, id: string, today: string): LedgerDetailDto | null {
  const row = db.select().from(ledger).where(and(eq(ledger.id, id), eq(ledger.userId, userId))).get();
  if (!row) return null;
  bookDueCharges(db, userId, today, id);
  const entries: EntryRow[] = db
    .select()
    .from(ledgerEntry)
    .where(eq(ledgerEntry.ledgerId, id))
    .orderBy(asc(ledgerEntry.date), asc(ledgerEntry.createdAt))
    .all();
  const charges = db.select().from(ledgerCharge).where(eq(ledgerCharge.ledgerId, id)).orderBy(asc(ledgerCharge.createdAt)).all();
  return {
    ...toLedgerDtos(db, userId, [row], today)[0]!,
    charges: charges.map((c) => toChargeDto(c, today)),
    entries: withRunningBalance(
      entries.map((e) => ({ id: e.id, date: e.date, kind: e.kind as LedgerEntryKind, description: e.description, amount: e.amount, chargeId: e.chargeId })),
    ).reverse(),
  };
}

function ownLedger(db: Db, userId: string, id: string): LedgerRow | undefined {
  return db.select().from(ledger).where(and(eq(ledger.id, id), eq(ledger.userId, userId))).get();
}

function validContact(db: Db, userId: string, contactId: string | null): boolean {
  return !contactId || !!db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, contactId), eq(contact.userId, userId))).get();
}

/** Open items: running accounts per person with recurring charges, payments and purchases. */
export const ledgerRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", zodValidator("query", ledgerQuerySchema), (c) => {
    const today = clientToday(c.req.valid("query").today);
    return c.json(listLedgers(c.get("db"), c.get("user")!.id, today));
  })
  .get("/:id", zodValidator("query", ledgerQuerySchema), (c) => {
    const today = clientToday(c.req.valid("query").today);
    const detail = ledgerDetail(c.get("db"), c.get("user")!.id, c.req.param("id"), today);
    return detail ? c.json(detail) : c.json({ error: "not_found" }, 404);
  })
  .post("/", zodValidator("json", ledgerInputSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!validContact(db, userId, input.contactId) || !categoryExists(db, input.budgetCategoryId)) return c.json({ error: "not_found" }, 404);
    const row = db.insert(ledger).values({ ...input, userId }).returning().get();
    return c.json(ledgerDetail(db, userId, row.id, serverToday()), 201);
  })
  .put("/:id", zodValidator("json", ledgerInputSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!validContact(db, userId, input.contactId) || !categoryExists(db, input.budgetCategoryId)) return c.json({ error: "not_found" }, 404);
    const row = db
      .update(ledger)
      .set(input)
      .where(and(eq(ledger.id, c.req.param("id")), eq(ledger.userId, userId)))
      .returning()
      .get();
    return row ? c.json(toLedgerDtos(db, userId, [row], serverToday())[0]) : c.json({ error: "not_found" }, 404);
  })
  .delete("/:id", (c) => {
    const res = c
      .get("db")
      .delete(ledger)
      .where(and(eq(ledger.id, c.req.param("id")), eq(ledger.userId, c.get("user")!.id)))
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })

  // Bookings
  .post("/:id/entries", zodValidator("json", ledgerEntryInputSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    if (!ownLedger(db, userId, c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    const row = db
      .insert(ledgerEntry)
      .values({ ...c.req.valid("json"), userId, ledgerId: c.req.param("id") })
      .returning()
      .get();
    return c.json({ id: row.id }, 201);
  })
  .put("/:id/entries/:entryId", zodValidator("json", ledgerEntryInputSchema), (c) => {
    const row = c
      .get("db")
      .update(ledgerEntry)
      .set(c.req.valid("json"))
      .where(
        and(eq(ledgerEntry.id, c.req.param("entryId")), eq(ledgerEntry.ledgerId, c.req.param("id")), eq(ledgerEntry.userId, c.get("user")!.id)),
      )
      .returning()
      .get();
    return row ? c.json({ id: row.id }) : c.json({ error: "not_found" }, 404);
  })
  .delete("/:id/entries/:entryId", (c) => {
    const res = c
      .get("db")
      .delete(ledgerEntry)
      .where(
        and(eq(ledgerEntry.id, c.req.param("entryId")), eq(ledgerEntry.ledgerId, c.req.param("id")), eq(ledgerEntry.userId, c.get("user")!.id)),
      )
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })

  // Recurring entries
  .post("/:id/charges", zodValidator("json", ledgerChargeInputSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    if (!ownLedger(db, userId, c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    const row = db
      .insert(ledgerCharge)
      .values({ ...c.req.valid("json"), userId, ledgerId: c.req.param("id") })
      .returning()
      .get();
    return c.json({ id: row.id }, 201);
  })
  .put("/:id/charges/:chargeId", zodValidator("json", ledgerChargeInputSchema), (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const where = and(eq(ledgerCharge.id, c.req.param("chargeId")), eq(ledgerCharge.ledgerId, c.req.param("id")), eq(ledgerCharge.userId, userId));
    const old = db.select().from(ledgerCharge).where(where).get();
    if (!old) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    // Nothing booked yet: a changed start or rhythm is looked at from its start again
    const booked = db.select({ id: ledgerEntry.id }).from(ledgerEntry).where(eq(ledgerEntry.chargeId, old.id)).get();
    db.update(ledgerCharge)
      .set({ ...input, ...(booked ? {} : { bookedThrough: null }) })
      .where(where)
      .run();
    return c.json({ id: old.id });
  })
  .delete("/:id/charges/:chargeId", (c) => {
    // Bookings already made stay (their chargeId becomes null)
    const res = c
      .get("db")
      .delete(ledgerCharge)
      .where(
        and(eq(ledgerCharge.id, c.req.param("chargeId")), eq(ledgerCharge.ledgerId, c.req.param("id")), eq(ledgerCharge.userId, c.get("user")!.id)),
      )
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
