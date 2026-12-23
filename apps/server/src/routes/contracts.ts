import { budgetAccount, budgetBooking, contract, contractPrice, budgetSplit } from "@trackalizer/db";
import { contractDismissSchema, contractInputSchema, contractLinkSchema, contractPriceInputSchema, priceOn, replacedByDebit, widenRange } from "@trackalizer/shared";
import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { contractDtos, contractsOverview, dismissSuggestion, matchContracts, ownContract, rebuildPrices, restoreSuggestion, linkedBookings } from "../contracts.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { categoryExists } from "./budget.ts";
import { serverToday } from "./goals.ts";

/** Contracts (mounted at /budget/contracts): list with suggestions, add, change, price changes, links to bookings. */
export const contractRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(contractsOverview(c.get("db"), c.get("user")!.id, serverToday())))
  .post("/", zodValidator("json", contractInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const { bookingIds, suggestionKey, ...input } = c.req.valid("json");
    if (!categoryExists(db, input.categoryId)) return c.json({ error: "not_found" }, 404);
    if (input.accountId && !db.select({ id: budgetAccount.id }).from(budgetAccount).where(and(eq(budgetAccount.id, input.accountId), eq(budgetAccount.userId, me))).get()) return c.json({ error: "not_found" }, 404);
    const row = db.transaction((tx) => {
      const r = tx.insert(contract).values({ ...input, userId: me }).returning().get();
      tx.insert(contractPrice).values({ contractId: r.id, fromDate: input.startDate ?? serverToday(), amount: input.amount }).run();
      if (bookingIds?.length) {
        const own = tx
          .select({ id: budgetBooking.id })
          .from(budgetBooking)
          .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
          .where(and(inArray(budgetBooking.id, bookingIds), eq(budgetAccount.userId, me)))
          .all()
          .map((b) => b.id);
        // Linked as found; matching may take them over later, as for any other booking
        if (own.length) tx.update(budgetBooking).set({ contractId: r.id, contractSource: "match" }).where(inArray(budgetBooking.id, own)).run();
      }
      return r;
    });
    if (suggestionKey) dismissSuggestion(db, me, suggestionKey);
    matchContracts(db, me);
    // The prices the bookings show (a raise years ago included); else the one price counts from the first booking
    const rebuilt = rebuildPrices(db, row.id, serverToday());
    // The first booking gives the start when none is set
    if (!row.startDate) {
      const oldest = linkedBookings(db, [row.id]).at(-1);
      if (oldest) {
        db.update(contract).set({ startDate: oldest.date }).where(eq(contract.id, row.id)).run();
        if (!rebuilt) db.update(contractPrice).set({ fromDate: oldest.date }).where(eq(contractPrice.contractId, row.id)).run();
      }
    }
    return c.json(contractDtos(db, me, serverToday(), [ownContract(db, me, row.id)!])[0], 201);
  })
  .put("/:id", zodValidator("json", contractInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const current = ownContract(db, me, c.req.param("id"));
    if (!current) return c.json({ error: "not_found" }, 404);
    const { bookingIds: _, suggestionKey: __, ...input } = c.req.valid("json");
    if (!categoryExists(db, input.categoryId)) return c.json({ error: "not_found" }, 404);
    if (input.accountId && !db.select({ id: budgetAccount.id }).from(budgetAccount).where(and(eq(budgetAccount.id, input.accountId), eq(budgetAccount.userId, me))).get()) return c.json({ error: "not_found" }, 404);
    db.transaction((tx) => {
      tx.update(contract)
        .set({ ...input, ...(input.amount !== current.amount ? widenRange({ amountMin: input.amountMin ?? null, amountMax: input.amountMax ?? null }, input.amount) : {}) })
        .where(eq(contract.id, current.id))
        .run();
      // An amount changed by hand counts as a price from today
      if (input.amount !== current.amount) tx.insert(contractPrice).values({ contractId: current.id, fromDate: serverToday(), amount: input.amount }).run();
    });
    matchContracts(db, me);
    return c.json(contractDtos(db, me, serverToday(), [ownContract(db, me, current.id)!])[0]);
  })
  .delete("/:id", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const current = ownContract(db, me, c.req.param("id"));
    if (!current) return c.json({ error: "not_found" }, 404);
    db.transaction((tx) => {
      // Its bookings go back to matching (also those linked by hand)
      tx.update(budgetBooking).set({ contractId: null, contractSource: null }).where(eq(budgetBooking.contractId, current.id)).run();
      tx.delete(contract).where(eq(contract.id, current.id)).run();
    });
    matchContracts(db, me);
    return c.body(null, 204);
  })
  .post("/:id/price", zodValidator("json", contractPriceInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const current = ownContract(db, me, c.req.param("id"));
    if (!current) return c.json({ error: "not_found" }, 404);
    const { date, amount, fromBooking } = c.req.valid("json");
    // A confirmed debit replaces the price planned for its payment (which came at another amount)
    const replaced = fromBooking
      ? replacedByDebit(
          db.select().from(contractPrice).where(eq(contractPrice.contractId, current.id)).all(),
          linkedBookings(db, [current.id]),
          current.interval,
          date,
        )
      : [];
    // A price from a later day is planned: the amount changes when the day has come. A price of a
    // day that has one already replaces it; one of an earlier day (added to the history) becomes the
    // amount only when no later price is in force today
    db.transaction((tx) => {
      tx.delete(contractPrice).where(and(eq(contractPrice.contractId, current.id), eq(contractPrice.fromDate, date))).run();
      if (replaced.length)
        tx.delete(contractPrice)
          .where(
            inArray(
              contractPrice.id,
              replaced.map((p) => p.id),
            ),
          )
          .run();
      tx.insert(contractPrice).values({ contractId: current.id, fromDate: date, amount }).run();
      const prices = tx.select().from(contractPrice).where(eq(contractPrice.contractId, current.id)).all();
      const now = priceOn(prices, serverToday());
      tx.update(contract)
        .set({ ...(now ? { amount: now.amount } : {}), ...widenRange(current, amount) })
        .where(eq(contract.id, current.id))
        .run();
    });
    matchContracts(db, me);
    return c.json(contractDtos(db, me, serverToday(), [ownContract(db, me, current.id)!])[0]);
  })
  // Reads the price history again from the linked bookings
  .post("/:id/prices/rebuild", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const current = ownContract(db, me, c.req.param("id"));
    if (!current) return c.json({ error: "not_found" }, 404);
    rebuildPrices(db, current.id, serverToday());
    return c.json(contractDtos(db, me, serverToday(), [current])[0]);
  })
  .delete("/:id/prices/:priceId", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const current = ownContract(db, me, c.req.param("id"));
    if (!current) return c.json({ error: "not_found" }, 404);
    const res = db.delete(contractPrice).where(and(eq(contractPrice.id, c.req.param("priceId")), eq(contractPrice.contractId, current.id))).run();
    if (!res.changes) return c.json({ error: "not_found" }, 404);
    return c.json(contractDtos(db, me, serverToday(), [current])[0]);
  })
  .post("/dismiss", zodValidator("json", contractDismissSchema), (c) => {
    dismissSuggestion(c.get("db"), c.get("user")!.id, c.req.valid("json").key);
    return c.body(null, 204);
  })
  // Shows a hidden suggestion again
  .post("/restore", zodValidator("json", contractDismissSchema), (c) => {
    restoreSuggestion(c.get("db"), c.get("user")!.id, c.req.valid("json").key);
    return c.body(null, 204);
  })
  .put("/bookings/:bookingId", zodValidator("json", contractLinkSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const booking = db
      .select({ id: budgetBooking.id })
      .from(budgetBooking)
      .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
      .where(and(eq(budgetBooking.id, c.req.param("bookingId")), eq(budgetAccount.userId, me)))
      .get();
    if (!booking) return c.json({ error: "not_found" }, 404);
    const { contractId, auto } = c.req.valid("json");
    if (contractId && !ownContract(db, me, contractId)) return c.json({ error: "not_found" }, 404);
    if (auto) {
      db.update(budgetBooking).set({ contractId: null, contractSource: null }).where(eq(budgetBooking.id, booking.id)).run();
      matchContracts(db, me, [booking.id]);
    } else {
      // By hand the whole booking counts, its parts no longer
      db.transaction((tx) => {
        tx.update(budgetBooking).set({ contractId, contractSource: "manual" }).where(eq(budgetBooking.id, booking.id)).run();
        tx.update(budgetSplit).set({ contractId: null }).where(eq(budgetSplit.bookingId, booking.id)).run();
      });
    }
    const row = db.select({ contractId: budgetBooking.contractId, contractSource: budgetBooking.contractSource }).from(budgetBooking).where(eq(budgetBooking.id, booking.id)).get()!;
    return c.json(row);
  });
