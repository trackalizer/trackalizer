import { budgetAccount, budgetBooking, budgetSplit, portfolio, portfolioExemption, portfolioImport, portfolioTaxYear, portfolioTx, securityCategory, securityPrice, type Db } from "@trackalizer/db";
import {
  cashEffect,
  FEE_CATEGORY_ID,
  MICRO,
  parseDkbDepotCsv,
  exemptionInputSchema,
  portfolioDashboardQuerySchema,
  portfolioTaxesQuerySchema,
  securityCategoryInputSchema,
  taxYearInputSchema,
  parseScalableCsv,
  sameAccountNumber,
  subscriptionPayments,
  portfolioInputSchema,
  securityPriceDeleteSchema,
  securityPriceInputSchema,
  securityPricesInputSchema,
  type ParsedPortfolioTx,
  type PortfolioImportResult,
  type PortfolioTxDto,
  type PortfolioTxType,
} from "@trackalizer/shared";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../middleware.ts";
import { depotTransactions, ownPortfolio, ownPortfolios, portfolioDashboard, portfolioDtos, portfolioTaxes, removeTxBookings, saveOwnPrice } from "../portfolios.ts";
import { serverToday } from "./goals.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { applyRules, decodeCsv } from "./budget.ts";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const TAX_CATEGORY_ID = "preset-taxes";

const importSchema = z.object({
  fileName: z.string().max(200).default(""),
  /** The file, base64. */
  data: z.string().min(1).max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 4),
  dryRun: z.boolean().default(true),
});

/** A year in the path, or null. */
const yearParam = (s: string) => {
  const n = Number(s);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null;
};

const ownAccount = (db: Db, me: string, id: string) => db.select().from(budgetAccount).where(and(eq(budgetAccount.id, id), eq(budgetAccount.userId, me))).get();

const categoryExists = (db: Db, id: string) => !!db.get(sql`select 1 from budget_category where id = ${id}`);

const number = (micro: number) => String(micro / MICRO);

/** The booking text of a transaction on the settlement account (data, in the export's words). */
function purpose(t: ParsedPortfolioTx): string {
  const label: Record<PortfolioTxType, string> = { buy: "Buy", sell: "Sell", dividend: "Distribution", fee: "Fee", deposit: "Deposit", withdrawal: "Withdrawal", corporate: "Corporate action", transfer: "Security transfer", snapshot: "Holdings" };
  const shares = t.shares ? ` ${number(Math.abs(t.shares))}${t.price ? ` × ${number(t.price)}` : ""}` : "";
  return [label[t.type], t.name, t.isin].filter(Boolean).join(" ") + shares;
}

/**
 * The settlement-account booking of a transaction: deposits, withdrawals and orders move money
 * between own accounts (transfers; an order's fee and tax split off as expenses), fees are fees,
 * dividends go through the user's rules; a rights exercise's subscription price (`amount`, on the
 * incoming share leg) is a transfer into the depot like a buy.
 */
function bookingOf(t: ParsedPortfolioTx, amount: number, accountId: string, counterparty: string, feeCategory: boolean, taxCategory: boolean) {
  const label = t.type === "corporate" ? `Subscription ${t.name} ${t.isin ?? ""}`.trim() + (t.shares ? ` ${number(t.shares)}` : "") : purpose(t);
  const base = { accountId, date: t.date, amount, counterparty, purpose: label, importKey: t.importKey };
  if (t.type === "fee") return { booking: { ...base, categoryId: feeCategory ? FEE_CATEGORY_ID : null, categorySource: feeCategory ? "manual" : null }, splits: [] };
  if (t.type === "dividend") return { booking: { ...base, categorySource: null }, splits: [] };
  const splits =
    (t.type === "buy" || t.type === "sell") && ((t.fee && feeCategory) || (t.tax && taxCategory))
      ? [
          { categoryId: null, transfer: true, amount: t.amount - (feeCategory ? 0 : t.fee) - (taxCategory ? 0 : t.tax) },
          ...(t.fee && feeCategory ? [{ categoryId: FEE_CATEGORY_ID, transfer: false, amount: -t.fee }] : []),
          ...(t.tax && taxCategory ? [{ categoryId: TAX_CATEGORY_ID, transfer: false, amount: -t.tax }] : []),
        ]
      : [];
  return { booking: { ...base, transfer: !splits.length, categorySource: "manual" }, splits };
}


/** "all" = the user's depots that are not archived; else the one depot (null when not the user's). */
function selected(db: Db, me: string, portfolio: string) {
  if (portfolio === "all") return ownPortfolios(db, me).filter((p) => !p.archived);
  const own = ownPortfolio(db, me, portfolio);
  return own ? [own] : null;
}

export const portfolioRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(portfolioDtos(c.get("db"), ownPortfolios(c.get("db"), c.get("user")!.id))))
  // All depots (not archived) or one: key figures, history, returns, positions
  .get("/dashboard", zodValidator("query", portfolioDashboardQuerySchema), (c) => {
    const db = c.get("db");
    const rows = selected(db, c.get("user")!.id, c.req.valid("query").portfolio);
    if (!rows) return c.json({ error: "not_found" }, 404);
    return c.json(portfolioDashboard(db, rows, serverToday()));
  })
  // Transactions of all depots (not archived) or one, newest first
  .get("/transactions", zodValidator("query", portfolioDashboardQuerySchema), (c) => {
    const db = c.get("db");
    const rows = selected(db, c.get("user")!.id, c.req.valid("query").portfolio);
    if (!rows) return c.json({ error: "not_found" }, 404);
    return c.json(depotTransactions(db, rows).reverse());
  })
  // Prices by hand: one per security and day (they win over all other sources), the caller's own
  .put("/prices", zodValidator("json", securityPriceInputSchema), (c) => {
    const input = c.req.valid("json");
    saveOwnPrice(c.get("db"), c.get("user")!.id, { ...input, source: "manual" });
    return c.body(null, 204);
  })
  // Several prices at once (MCP save_security_prices); the same security and day is replaced
  .post("/prices", zodValidator("json", securityPricesInputSchema), (c) => {
    const { source, prices } = c.req.valid("json");
    const me = c.get("user")!.id;
    c.get("db").transaction((tx) => {
      for (const p of prices) saveOwnPrice(tx, me, { ...p, source });
    });
    return c.json({ saved: prices.length });
  })
  // The caller's own prices of a security on a day (by hand, MCP, DKB export); fetched ones stay
  .delete("/prices", zodValidator("query", securityPriceDeleteSchema), (c) => {
    const { isin, date } = c.req.valid("query");
    const res = c
      .get("db")
      .delete(securityPrice)
      .where(and(eq(securityPrice.userId, c.get("user")!.id), eq(securityPrice.isin, isin), eq(securityPrice.date, date)))
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // Taxes of a year (default: the current one) for all depots (not archived) or one
  .get("/taxes", zodValidator("query", portfolioTaxesQuerySchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const q = c.req.valid("query");
    const rows = selected(db, me, q.portfolio);
    if (!rows) return c.json({ error: "not_found" }, 404);
    const today = serverToday();
    return c.json(portfolioTaxes(db, me, rows, q.year ?? Number(today.slice(0, 4)), today));
  })
  // Saver's allowance and base rate of a year (null: the default / built-in one)
  .put("/taxes/:year", zodValidator("json", taxYearInputSchema), (c) => {
    const year = yearParam(c.req.param("year"));
    if (year === null) return c.json({ error: "invalid_input" }, 400);
    const input = c.req.valid("json");
    c.get("db")
      .insert(portfolioTaxYear)
      .values({ userId: c.get("user")!.id, year, ...input })
      .onConflictDoUpdate({ target: [portfolioTaxYear.userId, portfolioTaxYear.year], set: input })
      .run();
    return c.body(null, 204);
  })
  // The user's own category of a security (null removes it)
  .put("/categories", zodValidator("json", securityCategoryInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const { isin, category } = c.req.valid("json");
    if (!category) db.delete(securityCategory).where(and(eq(securityCategory.userId, me), eq(securityCategory.isin, isin))).run();
    else db.insert(securityCategory).values({ userId: me, isin, category }).onConflictDoUpdate({ target: [securityCategory.userId, securityCategory.isin], set: { category } }).run();
    return c.body(null, 204);
  })
  .post("/", zodValidator("json", portfolioInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (input.cashAccountId && !ownAccount(db, me, input.cashAccountId)) return c.json({ error: "not_found" }, 404);
    const row = db
      .insert(portfolio)
      .values({ userId: me, position: ownPortfolios(db, me).length, ...input })
      .returning()
      .get();
    return c.json(portfolioDtos(db, [row])[0], 201);
  })
  .put("/:id", zodValidator("json", portfolioInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const own = ownPortfolio(db, me, c.req.param("id"));
    const input = c.req.valid("json");
    if (!own || (input.cashAccountId && !ownAccount(db, me, input.cashAccountId))) return c.json({ error: "not_found" }, 404);
    const row = db.update(portfolio).set(input).where(eq(portfolio.id, own.id)).returning().get();
    return c.json(portfolioDtos(db, [row])[0]);
  })
  .delete("/:id", (c) => {
    const db = c.get("db");
    const own = ownPortfolio(db, c.get("user")!.id, c.req.param("id"));
    if (!own) return c.json({ error: "not_found" }, 404);
    db.transaction((tx) => {
      removeTxBookings(tx as unknown as Db, tx.select({ bookingId: portfolioTx.bookingId }).from(portfolioTx).where(eq(portfolioTx.portfolioId, own.id)).all());
      tx.delete(portfolio).where(eq(portfolio.id, own.id)).run();
    });
    return c.body(null, 204);
  })
  // A depot's exemption order of a year and its use as the bank states it (null: estimated)
  .put("/:id/exemptions/:year", zodValidator("json", exemptionInputSchema), (c) => {
    const db = c.get("db");
    const year = yearParam(c.req.param("year"));
    if (year === null) return c.json({ error: "invalid_input" }, 400);
    const own = ownPortfolio(db, c.get("user")!.id, c.req.param("id"));
    if (!own) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    db.insert(portfolioExemption)
      .values({ portfolioId: own.id, year, ...input })
      .onConflictDoUpdate({ target: [portfolioExemption.portfolioId, portfolioExemption.year], set: input })
      .run();
    return c.body(null, 204);
  })
  .get("/:id/transactions", (c) => {
    const db = c.get("db");
    const own = ownPortfolio(db, c.get("user")!.id, c.req.param("id"));
    if (!own) return c.json({ error: "not_found" }, 404);
    return c.json(depotTransactions(db, [own]).reverse());
  })
  // Broker export (Scalable Capital CSV); a dry run tells what an import would add
  .post("/:id/import", zodValidator("json", importSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const own = ownPortfolio(db, me, c.req.param("id"));
    if (!own) return c.json({ error: "not_found" }, 404);
    const input = c.req.valid("json");
    const bytes = Buffer.from(input.data, "base64");
    if (bytes.length > MAX_FILE_BYTES) return c.json({ error: "file_too_large" }, 413);
    const text = decodeCsv(bytes);
    const scalable = parseScalableCsv(text);
    const dkb = scalable ? null : parseDkbDepotCsv(text);
    const parsed = scalable ?? dkb;
    if (!parsed) return c.json({ error: "portfolio_format" }, 400);
    const format = scalable ? "scalable" : "dkb";
    // A holdings statement belongs to one depot: its number must match (and is taken over when none is set)
    if (dkb?.accountNumber && own.accountNumber && !sameAccountNumber(dkb.accountNumber, own.accountNumber)) return c.json({ error: "portfolio_account_mismatch" }, 400);
    const stored = new Map(
      db
        .select({ id: portfolioTx.id, key: portfolioTx.importKey, bookingId: portfolioTx.bookingId })
        .from(portfolioTx)
        .where(eq(portfolioTx.portfolioId, own.id))
        .all()
        .map((t) => [t.key, t]),
    );
    const fresh = parsed.transactions.filter((t) => !stored.has(t.importKey));
    // Subscription prices of rights exercises: the export has no cash line for them
    const paid = new Map([...subscriptionPayments(parsed.transactions)].map(([t, cents]) => [t.importKey, cents]));
    const cashOf = (t: ParsedPortfolioTx) => cashEffect(t) - (paid.get(t.importKey) ?? 0);
    const account = own.cashAccountId ? ownAccount(db, me, own.cashAccountId) : undefined;
    const booked = account
      ? new Set(
          db
            .select({ key: budgetBooking.importKey })
            .from(budgetBooking)
            .where(eq(budgetBooking.accountId, account.id))
            .all()
            .map((b) => b.key),
        )
      : new Set<string | null>();
    const toBook = account ? fresh.filter((t) => cashOf(t) !== 0 && !booked.has(t.importKey)) : [];
    // Imported before subscription prices were read: booked on the next import of the file
    const catchUp = account ? parsed.transactions.filter((t) => paid.has(t.importKey) && stored.get(t.importKey)?.bookingId === null && !booked.has(t.importKey)) : [];
    const dates = parsed.transactions.map((t) => t.date).sort();
    const result: PortfolioImportResult = {
      format,
      added: fresh.length,
      duplicates: parsed.transactions.length - fresh.length,
      skipped: parsed.skipped,
      unknown: scalable?.unknown ?? [],
      first: dates[0] ?? null,
      last: dates.at(-1) ?? null,
      bookings: toBook.length + catchUp.length,
      dryRun: input.dryRun,
    };
    if (input.dryRun || (!fresh.length && !catchUp.length)) return c.json(result);

    const feeCategory = categoryExists(db, FEE_CATEGORY_ID);
    const taxCategory = categoryExists(db, TAX_CATEGORY_ID);
    const dividendBookings: string[] = [];
    db.transaction((tx) => {
      for (const t of catchUp) {
        const { booking } = bookingOf(t, cashOf(t), account!.id, own.name, feeCategory, taxCategory);
        const bookingId = tx.insert(budgetBooking).values(booking).returning({ id: budgetBooking.id }).get().id;
        tx.update(portfolioTx).set({ bookingId }).where(eq(portfolioTx.id, stored.get(t.importKey)!.id)).run();
      }
      if (!fresh.length) return;
      const imp = tx
        .insert(portfolioImport)
        .values({ portfolioId: own.id, fileName: input.fileName, format, added: fresh.length, skipped: parsed.transactions.length - fresh.length })
        .returning({ id: portfolioImport.id })
        .get();
      if (account) {
        // The first fill keeps the balance the account had (entered by hand): exports lack some cash movements
        const hasBookings = !!tx.select({ id: budgetBooking.id }).from(budgetBooking).where(eq(budgetBooking.accountId, account.id)).limit(1).get();
        if (!hasBookings && toBook.length) {
          tx.update(budgetAccount)
            .set({ openingBalance: account.openingBalance - toBook.reduce((s, t) => s + cashOf(t), 0) })
            .where(eq(budgetAccount.id, account.id))
            .run();
        }
      }
      for (const t of fresh) {
        let bookingId: string | null = null;
        if (account && toBook.includes(t)) {
          const { booking, splits } = bookingOf(t, cashOf(t), account.id, own.name, feeCategory, taxCategory);
          bookingId = tx.insert(budgetBooking).values(booking).returning({ id: budgetBooking.id }).get().id;
          if (splits.length) tx.insert(budgetSplit).values(splits.map((s, position) => ({ bookingId: bookingId!, ...s, position }))).run();
          if (t.type === "dividend") dividendBookings.push(bookingId);
        }
        const { importKey, ...rest } = t;
        tx.insert(portfolioTx)
          .values({ portfolioId: own.id, ...rest, importKey, importId: imp.id, bookingId })
          .run();
      }
    });
    if (dkb) {
      // The statement's valuation prices are prices of that day; its depot number identifies the depot
      for (const t of dkb.transactions) {
        if (t.price) saveOwnPrice(db, me, { isin: t.isin!, date: t.date, price: t.price, source: "dkb" });
      }
      if (!own.accountNumber && dkb.accountNumber) db.update(portfolio).set({ accountNumber: dkb.accountNumber }).where(eq(portfolio.id, own.id)).run();
    }
    if (dividendBookings.length) applyRules(db, me, dividendBookings);
    return c.json(result);
  })
  .delete("/:id/imports/:importId", (c) => {
    const db = c.get("db");
    const own = ownPortfolio(db, c.get("user")!.id, c.req.param("id"));
    const imp = own && db.select().from(portfolioImport).where(and(eq(portfolioImport.id, c.req.param("importId")), eq(portfolioImport.portfolioId, own.id))).get();
    if (!own || !imp) return c.json({ error: "not_found" }, 404);
    db.transaction((tx) => {
      const txs = tx.select({ bookingId: portfolioTx.bookingId }).from(portfolioTx).where(eq(portfolioTx.importId, imp.id)).all();
      if (own.cashAccountId) {
        // Undo the first fill's opening balance when the account ends up empty again
        const removed = txs.length
          ? (tx.get<{ s: number | null }>(sql`select sum(amount) as s from budget_booking where id in (select booking_id from portfolio_tx where import_id = ${imp.id})`)?.s ?? 0)
          : 0;
        const left = tx.get<{ n: number }>(
          sql`select count(*) as n from budget_booking where account_id = ${own.cashAccountId} and id not in (select booking_id from portfolio_tx where import_id = ${imp.id} and booking_id is not null)`,
        )!.n;
        if (!left && removed) tx.update(budgetAccount).set({ openingBalance: sql`${budgetAccount.openingBalance} + ${removed}` }).where(eq(budgetAccount.id, own.cashAccountId)).run();
      }
      removeTxBookings(tx as unknown as Db, txs);
      tx.delete(portfolioImport).where(eq(portfolioImport.id, imp.id)).run();
    });
    return c.body(null, 204);
  });
