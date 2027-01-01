import { budgetAccount, budgetBooking, budgetImport, portfolio, portfolioExemption, portfolioImport, portfolioStatement, portfolioTaxYear, portfolioTx, securityCategory, securityDividend, securityPrice, type Db } from "@trackalizer/db";
import {
  advanceLumpSum,
  dividendForecast,
  parseDkbStatement,
  sameAccountNumber,
  type PortfolioStatementKind,
  orderNumber,
  orderPending,
  SOURCE_FORMAT,
  type PendingOrderDto,
  type PortfolioStatementSyncDto,
  BASE_RATES,
  defaultAllowance,
  giroDepotTransactions,
  MICRO,
  positions as positionsOn,
  taxablePart,
  type AdvanceDto,
  type PortfolioKind,
  type PortfolioTaxesDto,
  holdings,
  investedFlow,
  irr,
  monthEnd,
  periodReturn,
  retirementForecast,
  retirementYears,
  securityKind,
  securityPriceAt,
  anchorFetchedPrices,
  bestPrices,
  priceChecks,
  type PriceCheckDto,
  shiftMonth,
  volatility,
  type AnnouncedDividendDto,
  type DashboardPositionDto,
  type PortfolioBroker,
  type PortfolioDashboardDto,
  type PortfolioDto,
  type PortfolioHoldingDto,
  type PortfolioTxDto,
  type PortfolioTxType,
  accountInterest,
  bankCode,
  type TaxDepotDto,
} from "@trackalizer/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, or, sql } from "drizzle-orm";
import type { PaperlessService } from "./paperless.ts";
import { serverToday } from "./routes/goals.ts";
import { getSetting } from "./settings.ts";

type PortfolioRow = typeof portfolio.$inferSelect;

const isRetirement = (r: PortfolioRow) => r.kind === "retirement";
type TxRow = typeof portfolioTx.$inferSelect;

export const ownPortfolios = (db: Db, me: string) => db.select().from(portfolio).where(eq(portfolio.userId, me)).orderBy(asc(portfolio.position), asc(portfolio.createdAt)).all();

export const ownPortfolio = (db: Db, me: string, id: string) => db.select().from(portfolio).where(and(eq(portfolio.id, id), eq(portfolio.userId, me))).get();

type PriceRow = { date: string; price: number; source: string };

/**
 * Stores a price of the account (by hand, MCP, DKB export): one per security, day and source, the
 * same one again replaces it. Fetched prices are shared and stored by the price service.
 */
export function saveOwnPrice(db: Pick<Db, "insert">, me: string, p: { isin: string; date: string; price: number; source: string }) {
  db.insert(securityPrice)
    .values({ ...p, userId: me })
    .onConflictDoUpdate({ target: [securityPrice.isin, securityPrice.date, securityPrice.source, securityPrice.userId], targetWhere: isNotNull(securityPrice.userId), set: { price: p.price } })
    .run();
}

/** All prices per ISIN from the price table, every source: the shared ones and those of `owner`. */
export function allPrices(db: Db, owner: string, isins: string[]): Map<string, PriceRow[]> {
  const out = new Map<string, PriceRow[]>();
  if (!isins.length) return out;
  for (const p of db
    .select({ isin: securityPrice.isin, date: securityPrice.date, price: securityPrice.price, source: securityPrice.source })
    .from(securityPrice)
    .where(and(inArray(securityPrice.isin, isins), or(isNull(securityPrice.userId), eq(securityPrice.userId, owner))))
    .all()) {
    let list = out.get(p.isin);
    if (!list) out.set(p.isin, (list = []));
    list.push({ date: p.date, price: p.price, source: p.source });
  }
  return out;
}

/**
 * Prices per ISIN from the price table: fetched ones aligned to the broker's (adjusted histories),
 * then the best source of each day, oldest first.
 */
export function priceLists(db: Db, owner: string, isins: string[]): Map<string, PriceRow[]> {
  return new Map([...allPrices(db, owner, isins)].map(([isin, rows]) => [isin, bestPrices(anchorFetchedPrices(rows).rows)]));
}

/** The latest day per ISIN a fetched price could be compared with the broker's. */
export function latestPriceChecks(db: Db, owner: string, isins: string[]): Map<string, PriceCheckDto> {
  const out = new Map<string, PriceCheckDto>();
  for (const [isin, rows] of allPrices(db, owner, isins)) {
    const checks = priceChecks(rows);
    if (checks.length) out.set(isin, checks[checks.length - 1]!);
  }
  return out;
}

export const txDto = (t: TxRow): PortfolioTxDto => ({
  id: t.id,
  portfolioId: t.portfolioId,
  date: t.date,
  type: t.type as PortfolioTxType,
  isin: t.isin,
  name: t.name,
  shares: t.shares,
  price: t.price,
  amount: t.amount,
  fee: t.fee,
  tax: t.tax,
  currency: t.currency,
  bookingId: t.bookingId,
});

/**
 * The depots' transactions, oldest first: the stored ones (imports) and, for a depot with a depot
 * number, those read from its owner's bookings that name it (DKB savings plans, orders and
 * dividends on the giro account – read on each call, never copied).
 */
export function depotTransactions(db: Db, rows: PortfolioRow[]): PortfolioTxDto[] {
  return depotActivity(db, rows).transactions;
}

type PendingOrder = PendingOrderDto & { portfolioId: string };

/** The depots' transactions and, apart from them, the orders whose shares are not known yet. */
function depotActivity(db: Db, rows: PortfolioRow[]): { transactions: PortfolioTxDto[]; pending: PendingOrder[] } {
  if (!rows.length) return { transactions: [], pending: [] };
  const pending: PendingOrder[] = [];
  const stored = db
    .select()
    .from(portfolioTx)
    .where(inArray(portfolioTx.portfolioId, rows.map((r) => r.id)))
    .all()
    .map(txDto);
  const derived: PortfolioTxDto[] = [];
  const numbered = rows.filter((r) => r.accountNumber);
  for (const userId of new Set(numbered.map((r) => r.userId))) {
    const accounts = db.select({ id: budgetAccount.id }).from(budgetAccount).where(eq(budgetAccount.userId, userId)).all().map((a) => a.id);
    if (!accounts.length) continue;
    const bookings = db
      .select({ id: budgetBooking.id, date: budgetBooking.date, amount: budgetBooking.amount, purpose: budgetBooking.purpose, format: budgetImport.format })
      .from(budgetBooking)
      .leftJoin(budgetImport, eq(budgetImport.id, budgetBooking.importId))
      .where(and(inArray(budgetBooking.accountId, accounts), like(budgetBooking.purpose, "%Depot%")))
      .all()
      .map(({ format, ...b }) => ({ ...b, fetched: format === SOURCE_FORMAT }));
    for (const r of numbered.filter((x) => x.userId === userId)) {
      // The bank's statements give the tax the giro booking leaves out (it has only the net credit)
      const taxes = new Map(
        db
          .select({ number: portfolioStatement.number, tax: portfolioStatement.tax })
          .from(portfolioStatement)
          .where(and(eq(portfolioStatement.portfolioId, r.id), eq(portfolioStatement.kind, "distribution")))
          .all()
          .map((x) => [x.number, x.tax]),
      );
      for (const t of giroDepotTransactions(bookings, r.accountNumber!)) {
        if (t.pending) {
          pending.push({ portfolioId: r.id, bookingId: t.bookingId, date: t.date, type: t.type === "sell" ? "sell" : "buy", isin: t.isin!, name: t.name, amount: t.amount });
          continue;
        }
        const tax = t.type === "dividend" && t.reference ? (taxes.get(t.reference) ?? t.tax) : t.tax;
        derived.push({ id: t.importKey, portfolioId: r.id, date: t.date, type: t.type, isin: t.isin, name: t.name, shares: t.shares, price: t.price, amount: t.amount, fee: t.fee, tax, currency: t.currency, bookingId: t.bookingId });
      }
      // A tax-effective fund merger: the old fund sold and the new one bought at the tax value
      const mergers = db
        .select()
        .from(portfolioStatement)
        .where(and(eq(portfolioStatement.portfolioId, r.id), eq(portfolioStatement.kind, "merger")))
        .all();
      for (const m of mergers) {
        if (!m.newIsin || m.shares <= 0 || m.newShares <= 0) continue;
        const priced = (shares: number) => Math.round((m.gross / 100 / (shares / MICRO)) * MICRO);
        const base = { portfolioId: r.id, date: m.date, name: "", fee: 0, currency: "EUR", bookingId: null };
        derived.push({ ...base, id: `merger:${m.id}:out`, type: "sell", isin: m.isin, shares: -m.shares, price: priced(m.shares), amount: m.gross, tax: m.tax });
        derived.push({ ...base, id: `merger:${m.id}:in`, type: "buy", isin: m.newIsin, shares: m.newShares, price: priced(m.newShares), amount: -m.gross, tax: 0 });
      }
      // The merger names neither fund: the names the depot's other transactions give
      const named = new Map([...stored, ...derived].flatMap((t) => (t.isin && t.name ? [[t.isin, t.name] as const] : [])));
      for (const t of derived) if (!t.name && t.isin) t.name = named.get(t.isin) ?? t.isin;
      for (const t of pending) if (!t.name) t.name = named.get(t.isin) ?? t.isin;
    }
  }
  const byDate = (a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return { transactions: [...stored, ...derived].sort(byDate), pending: pending.sort(byDate) };
}

/** The user's fetched giro bookings that are securities orders without their shares. */
export function pendingBookings(db: Db, me: string): { id: string; accountId: string; date: string; amount: number; purpose: string }[] {
  return db
    .select({ id: budgetBooking.id, accountId: budgetBooking.accountId, date: budgetBooking.date, amount: budgetBooking.amount, purpose: budgetBooking.purpose })
    .from(budgetBooking)
    .innerJoin(budgetAccount, eq(budgetAccount.id, budgetBooking.accountId))
    .innerJoin(budgetImport, eq(budgetImport.id, budgetBooking.importId))
    .where(and(eq(budgetAccount.userId, me), eq(budgetImport.format, SOURCE_FORMAT), like(budgetBooking.purpose, "%Abrechn.%")))
    .all()
    .filter((b) => orderPending(b.purpose));
}

/** Gives waiting orders their full text, matched by order number and amount; returns the bookings completed. */
export function completeOrders(db: Db, me: string, known: { number: string; amount: number; purpose: (cut: string) => string }[]): string[] {
  if (!known.length) return [];
  const byNumber = new Map(known.map((k) => [`${k.number}|${k.amount}`, k]));
  const done: string[] = [];
  for (const b of pendingBookings(db, me)) {
    const k = byNumber.get(`${orderNumber(b.purpose)}|${b.amount}`);
    if (!k) continue;
    db.update(budgetBooking).set({ purpose: k.purpose(b.purpose) }).where(eq(budgetBooking.id, b.id)).run();
    done.push(b.id);
  }
  return done;
}

/** A position's value for sums: its market value, or its cost basis while no price is known. */
export const valueOrCost = (h: PortfolioHoldingDto) => h.value ?? h.cost;

export function portfolioDtos(db: Db, rows: PortfolioRow[]): PortfolioDto[] {
  if (!rows.length) return [];
  const { transactions: txs, pending } = depotActivity(db, rows);
  const isins = [...new Set(txs.flatMap((t) => (t.isin ? [t.isin] : [])))];
  // All rows are depots of one account (the caller's)
  const owner = rows[0]!.userId;
  const prices = priceLists(db, owner, isins);
  const checks = latestPriceChecks(db, owner, isins);
  const cashIds = rows.flatMap((r) => (r.cashAccountId ? [r.cashAccountId] : []));
  const accounts = new Map(
    cashIds.length
      ? db
          .select({ id: budgetAccount.id, name: budgetAccount.name, opening: budgetAccount.openingBalance, sum: sql<number>`coalesce((select sum(b.amount) from budget_booking b where b.account_id = budget_account.id), 0)` })
          .from(budgetAccount)
          .where(inArray(budgetAccount.id, cashIds))
          .all()
          .map((a) => [a.id, a])
      : [],
  );
  const imports = db
    .select()
    .from(portfolioImport)
    .where(inArray(portfolioImport.portfolioId, rows.map((r) => r.id)))
    .orderBy(desc(portfolioImport.createdAt))
    .all();
  return rows.map((r) => {
    const own = txs.filter((t) => t.portfolioId === r.id);
    const { open, closed } = holdings(own, prices);
    for (const h of open) h.priceCheck = checks.get(h.isin) ?? null;
    const all = [...open, ...closed];
    const cash = r.cashAccountId ? accounts.get(r.cashAccountId) : undefined;
    return {
      id: r.id,
      name: r.name,
      broker: r.broker as PortfolioBroker,
      kind: r.kind as PortfolioKind,
      accountNumber: r.accountNumber,
      cashAccountId: r.cashAccountId,
      cashAccountName: cash?.name ?? null,
      cash: cash ? cash.opening + cash.sum : null,
      archived: r.archived,
      holdings: open,
      closed,
      value: open.reduce((s, h) => s + valueOrCost(h), 0),
      cost: open.reduce((s, h) => s + h.cost, 0),
      dividends: all.reduce((s, h) => s + h.dividends, 0),
      realized: all.reduce((s, h) => s + h.realized, 0),
      fees: own.reduce((s, t) => s + t.fee + (t.type === "fee" ? -t.amount : 0), 0),
      transactions: own.length,
      lastDate: own.at(-1)?.date ?? null,
      imports: imports
        .filter((i) => i.portfolioId === r.id)
        .map((i) => ({ id: i.id, fileName: i.fileName, format: i.format, added: i.added, skipped: i.skipped, createdAt: i.createdAt.toISOString() })),
      pending: pending.filter((p) => p.portfolioId === r.id).map(({ portfolioId: _, ...p }) => p),
      retirement: isRetirement(r) ? retirementYears(own, serverToday()) : [],
      monthlyContribution: r.monthlyContribution,
      retirementForecast: isRetirement(r) && r.monthlyContribution ? retirementForecast(own, r.monthlyContribution, serverToday()) : null,
    };
  });
}

/**
 * The value of all the user's depots (securities only – the cash is on their settlement accounts)
 * on each of the given days: market value with the latest price on or before the day, cost basis
 * for positions without one. An order still waiting for its statement counts with the amount booked,
 * so the money does not go missing meanwhile.
 */
export function portfolioValues(db: Db, me: string, days: string[]): Map<string, number> {
  const { transactions: txs, pending } = depotActivity(db, ownPortfolios(db, me));
  const out = new Map(days.map((d) => [d, 0]));
  if (!txs.length && !pending.length) return out;
  const prices = priceLists(db, me, [...new Set(txs.flatMap((t) => (t.isin ? [t.isin] : [])))]);
  const byPortfolio = new Map<string, typeof txs>();
  for (const t of txs) byPortfolio.set(t.portfolioId, [...(byPortfolio.get(t.portfolioId) ?? []), t]);
  for (const day of days) {
    let sum = pending.reduce((s, p) => (p.date <= day ? s - p.amount : s), 0);
    for (const own of byPortfolio.values()) sum += holdings(own, prices, day).open.reduce((s, h) => s + valueOrCost(h), 0);
    out.set(day, sum);
  }
  return out;
}

/** Removes cash bookings put on a settlement account by depot transactions. */
export function removeTxBookings(db: Db, txs: Pick<TxRow, "bookingId">[]) {
  const ids = txs.flatMap((t) => (t.bookingId ? [t.bookingId] : []));
  for (let i = 0; i < ids.length; i += 500) db.delete(budgetBooking).where(inArray(budgetBooking.id, ids.slice(i, i + 500))).run();
}

/**
 * The dashboard of the given depots (one or all): key figures, value and invested capital at each
 * month end since the first transaction, time-weighted monthly returns, IRR, volatility, the
 * positions merged over the depots (by ISIN), dividends per year and contributions per month.
 */
export function portfolioDashboard(db: Db, rows: PortfolioRow[], today: string): PortfolioDashboardDto {
  const txs = depotTransactions(db, rows);
  const owner = rows[0]?.userId ?? "";
  const prices = priceLists(db, owner, [...new Set(txs.flatMap((t) => (t.isin ? [t.isin] : [])))]);
  const byDepot = new Map(rows.map((r) => [r.id, txs.filter((t) => t.portfolioId === r.id)]));
  // A depot counts from its first known transaction; what it held before then counts as paid in that day
  const dayBefore = (date: string) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
  const starts = rows.flatMap((r) => {
    const own = byDepot.get(r.id)!;
    if (!own.length) return [];
    const open = holdings(own, prices, dayBefore(own[0]!.date)).open;
    return [{ id: r.id, date: own[0]!.date, value: open.reduce((s, h) => s + valueOrCost(h), 0) }];
  });
  const startOf = new Map(starts.map((x) => [x.id, x.date]));
  const at = (date: string | null) => {
    let value = 0;
    let invested = 0;
    const perDepot: number[] = [];
    for (const r of rows) {
      const start = startOf.get(r.id);
      if (!start || (date && date < start)) {
        perDepot.push(0);
        continue;
      }
      const open = holdings(byDepot.get(r.id)!, prices, date).open;
      const v = open.reduce((s, h) => s + valueOrCost(h), 0);
      perDepot.push(v);
      value += v;
      invested += open.reduce((s, h) => s + h.cost, 0);
    }
    return { value, invested, perDepot };
  };
  const startsIn = (from: string, to: string) => starts.filter((x) => x.date > from && x.date <= to).reduce((s, x) => s + x.value, 0);

  // Month ends from the first month with a transaction; the last point is today
  const months: string[] = [];
  const first = txs[0]?.date.slice(0, 7);
  if (first) for (let m = first; m <= today.slice(0, 7); m = shiftMonth(m, 1)) months.push(m);
  const ends = months.map((m) => (monthEnd(m) < today ? monthEnd(m) : today));
  const points = ends.map((d) => ({ date: d, ...at(d) }));

  const flowIn = (from: string, to: string) => txs.filter((t) => t.date > from && t.date <= to);
  const sum = (list: PortfolioTxDto[], f: (t: PortfolioTxDto) => number) => list.reduce((s, t) => s + f(t), 0);
  const dividendOf = (t: PortfolioTxDto) => (t.type === "dividend" ? t.amount : 0);

  // Time-weighted returns per month (Modified Dietz); the month before the first is empty
  const returnsOf = (value: (i: number) => number, depot: string | null) =>
    points.map((p, i) => {
      const from = i ? points[i - 1]!.date : "0000-00-00";
      const list = flowIn(from, p.date).filter((t) => !depot || t.portfolioId === depot);
      const started = starts.filter((x) => (!depot || x.id === depot) && x.date > from && x.date <= p.date).reduce((s, x) => s + x.value, 0);
      return periodReturn(i ? value(i - 1) : 0, value(i), sum(list, investedFlow) + started, sum(list, dividendOf));
    });
  const monthlyReturns = returnsOf((i) => points[i]!.value, null).map((r, i) => ({ month: months[i]!, r }));
  const twr = monthlyReturns.length ? monthlyReturns.reduce((a, m) => a * (1 + m.r), 1) - 1 : null;

  // IRR: each depot's holdings before its first transaction count as paid in that day
  const now = points.at(-1) ?? { date: today, value: 0 };
  const flows = [
    ...starts.filter((x) => x.value > 0).map((x) => ({ date: x.date, amount: -x.value })),
    ...txs.filter((t) => t.type === "buy" || t.type === "sell" || t.type === "dividend").map((t) => ({ date: t.date, amount: t.type === "dividend" ? t.amount : -investedFlow(t) })),
    { date: today, amount: now.value },
  ]
    .filter((f) => f.amount !== 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // Positions merged over the depots
  const merged = new Map<string, DashboardPositionDto & { open: boolean }>();
  for (const r of rows) {
    const { open, closed } = holdings(byDepot.get(r.id)!, prices);
    for (const h of [...open, ...closed]) {
      const isOpen = h.shares > 0;
      const p = merged.get(h.isin) ?? { isin: h.isin, name: h.name, kind: securityKind(h.isin, h.name), shares: 0, cost: 0, value: 0, price: null, priceDate: null, priceSource: null, priceCheck: null, gain: 0, gainPct: null, weight: 0, dividends: 0, realized: 0, portfolios: [], volatility: null, category: null, open: false } as DashboardPositionDto & { open: boolean };
      p.shares += h.shares;
      p.cost += h.cost;
      p.value += isOpen ? valueOrCost(h) : 0;
      p.dividends += h.dividends;
      p.realized += h.realized;
      if (h.priceDate && (!p.priceDate || h.priceDate > p.priceDate)) {
        p.price = h.price;
        p.priceDate = h.priceDate;
        p.priceSource = h.priceSource ?? null;
      }
      if (isOpen) {
        p.open = true;
        if (!p.portfolios.includes(r.id)) p.portfolios.push(r.id);
      }
      merged.set(h.isin, p);
    }
  }
  const value = now.value;
  const checks = latestPriceChecks(db, owner, [...merged.keys()]);
  const all = [...merged.values()].map(({ open, ...p }) => ({ ...p, priceCheck: open ? (checks.get(p.isin) ?? null) : null, open, gain: p.value - p.cost, gainPct: p.cost > 0 ? (p.value - p.cost) / p.cost : null, weight: value > 0 && open ? p.value / value : 0 }));
  const positions = all.filter((p) => p.open).map(({ open: _, ...p }) => p).sort((a, b) => b.value - a.value);
  const closed = all.filter((p) => !p.open).map(({ open: _, ...p }) => p).sort((a, b) => a.name.localeCompare(b.name));

  const cost = positions.reduce((s, p) => s + p.cost, 0);
  const dividends = sum(txs, dividendOf);
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const accountFees = sum(txs, (t) => (t.type === "fee" ? -t.amount : 0));
  const realized = all.reduce((s, p) => s + p.realized, 0);
  const cashIds = rows.flatMap((r) => (r.cashAccountId ? [r.cashAccountId] : []));
  const cash = cashIds.length
    ? (db.get<{ s: number }>(
        sql`select coalesce(sum(a.opening_balance + coalesce((select sum(b.amount) from budget_booking b where b.account_id = a.id), 0)), 0) as s from budget_account a where a.kind = 'broker' and a.id in (${sql.join(cashIds.map((id) => sql`${id}`), sql`, `)})`,
      )?.s ?? 0)
    : 0;
  const dividendYears = new Map<string, number>();
  for (const t of txs) if (t.type === "dividend") dividendYears.set(t.date.slice(0, 4), (dividendYears.get(t.date.slice(0, 4)) ?? 0) + t.amount);
  const contributions = months.map((m) => ({ month: m, amount: sum(txs.filter((t) => t.date.startsWith(m)), investedFlow) }));
  const recent = monthlyReturns.slice(-36).map((m) => m.r);

  // Calendar years: start and end value, money in, dividends, gain, time- and money-weighted return
  const valueOn = (date: string) => {
    let v = 0;
    for (const p of points) if (p.date <= date) v = p.value;
    return v;
  };
  const yearList = [...new Set(months.map((m) => m.slice(0, 4)))];
  const years = yearList.map((y) => {
    const from = `${Number(y) - 1}-12-31`;
    const to = `${y}-12-31` < today ? `${y}-12-31` : today;
    const list = flowIn(from, to);
    const start = valueOn(from);
    const end = valueOn(to);
    const invested = sum(list, investedFlow) + startsIn(from, to);
    const dividendsY = sum(list, dividendOf);
    const yearFlows = [
      ...(start > 0 ? [{ date: from, amount: -start }] : []),
      ...starts.filter((x) => x.value > 0 && x.date > from && x.date <= to).map((x) => ({ date: x.date, amount: -x.value })),
      ...list.filter((t) => t.type === "buy" || t.type === "sell" || t.type === "dividend").map((t) => ({ date: t.date, amount: t.type === "dividend" ? t.amount : -investedFlow(t) })),
      { date: to, amount: end },
    ]
      .filter((f) => f.amount !== 0)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const rate = yearFlows.length > 1 ? irr(yearFlows) : null;
    // The rate over the year's span (a full year: the yearly rate; the running one: so far)
    const span = yearFlows.length ? (Date.parse(to) - Date.parse(yearFlows[0]!.date)) / (365.25 * 86_400_000) : 0;
    return {
      year: y,
      start,
      end,
      invested,
      dividends: dividendsY,
      gain: end - start - invested + dividendsY,
      twr: monthlyReturns.filter((m) => m.month.startsWith(y)).reduce((a, m) => a * (1 + m.r), 1) - 1,
      irr: rate === null ? null : (1 + rate) ** Math.min(1, span) - 1,
    };
  });

  // Volatility per position from its month-end prices (months with a split or merger left out)
  const corporateMonths = new Set(txs.filter((t) => t.type === "corporate" && t.isin).map((t) => `${t.isin}:${t.date.slice(0, 7)}`));
  const positionVolatility = (isin: string) => {
    const list = [...(prices.get(isin) ?? []), ...txs.filter((t) => t.isin === isin && t.price && (t.type === "buy" || t.type === "sell")).map((t) => ({ date: t.date, price: t.price! }))];
    const recentMonths = months.slice(-37);
    const returns: number[] = [];
    for (let i = 1; i < recentMonths.length; i++) {
      const a = securityPriceAt(list, ends[months.length - recentMonths.length + i - 1]!);
      const b = securityPriceAt(list, ends[months.length - recentMonths.length + i]!);
      // Only fresh prices: one within each month
      if (!a || !b || a.date.slice(0, 7) !== recentMonths[i - 1] || b.date.slice(0, 7) !== recentMonths[i] || corporateMonths.has(`${isin}:${recentMonths[i]}`)) continue;
      returns.push(b.price / a.price - 1);
    }
    return returns.length >= 6 ? volatility(returns) : null;
  };
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const categories = new Map(
    userIds.length ? db.select({ isin: securityCategory.isin, category: securityCategory.category }).from(securityCategory).where(inArray(securityCategory.userId, userIds)).all().map((c) => [c.isin, c.category]) : [],
  );

  const dividendMap = new Map<string, { month: string; isin: string; name: string; amount: number; tax: number }>();
  for (const t of txs) {
    if (t.type !== "dividend" || !t.isin) continue;
    const key = `${t.date.slice(0, 7)}:${t.isin}`;
    const row = dividendMap.get(key) ?? { month: t.date.slice(0, 7), isin: t.isin, name: merged.get(t.isin)?.name ?? t.name, amount: 0, tax: 0 };
    row.amount += t.amount;
    row.tax += t.tax;
    dividendMap.set(key, row);
  }

  return {
    asOf: today,
    portfolios: rows.map((r) => ({ id: r.id, name: r.name, broker: r.broker as PortfolioBroker })),
    value,
    cost,
    gain: value - cost,
    gainPct: cost > 0 ? (value - cost) / cost : null,
    realized,
    dividends,
    dividends12m: sum(txs.filter((t) => t.date > yearAgo), dividendOf),
    fees: sum(txs, (t) => t.fee) + accountFees,
    taxes: sum(txs, (t) => (t.type === "sell" || t.type === "dividend" ? t.tax : 0)),
    cash,
    totalReturn: value - cost + realized + dividends - accountFees,
    irr: flows.length > 1 ? irr(flows) : null,
    twr,
    volatility: volatility(recent),
    series: points.map((p) => ({ date: p.date, value: p.value, invested: p.invested })),
    depotSeries: rows.map((r, i) => ({ id: r.id, values: points.map((p) => p.perDepot[i]!), returns: returnsOf((j) => points[j]!.perDepot[i]!, r.id) })),
    years,
    dividendRows: [...dividendMap.values()].sort((a, b) => a.month.localeCompare(b.month) || b.amount - a.amount),
    monthlyReturns,
    positions: positions.map((p) => ({ ...p, volatility: positionVolatility(p.isin), category: categories.get(p.isin) ?? null })),
    closed: closed.map((p) => ({ ...p, category: categories.get(p.isin) ?? null })),
    dividendsByYear: [...dividendYears].sort(([a], [b]) => a.localeCompare(b)).map(([year, amount]) => ({ year, amount })),
    contributions,
    dividendForecast: dividendForecast(txs, today, allowanceLeft(db, rows, today), announcedDividends(db, getSetting<{ dividends?: boolean }>(db, "security_data")?.dividends === false ? [] : positions.map((p) => p.isin), new Date(Date.parse(today) - 45 * 86_400_000).toISOString().slice(0, 10)), new Set(rows.filter(isRetirement).map((r) => r.id))),
  };
}

/**
 * What is left of each depot's exemption order: this year's after the use (as the bank states it,
 * else from its latest statement, else estimated), next year's in full (as entered, else this year's).
 */
function allowanceLeft(db: Db, rows: PortfolioRow[], today: string): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  const me = rows[0]?.userId;
  if (!me) return out;
  const year = Number(today.slice(0, 4));
  const taxes = portfolioTaxes(db, me, rows, year, today);
  const next = new Map(
    db
      .select()
      .from(portfolioExemption)
      .where(and(inArray(portfolioExemption.portfolioId, rows.map((r) => r.id)), eq(portfolioExemption.year, year + 1)))
      .all()
      .map((e) => [e.portfolioId, e.amount]),
  );
  for (const d of taxes.depots) {
    const used = d.usedManual ?? d.usedStatement?.used ?? d.usedEstimate;
    out.set(d.id, new Map([[year, Math.max(0, d.exemption - used)], [year + 1, next.get(d.id) ?? d.exemption]]));
  }
  return out;
}

const dayBefore = (date: string) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

/** The advance lump sum of `year` for one depot's funds (prices at the year's end: today while it runs). */
function advanceOf(own: PortfolioTxDto[], prices: Map<string, { date: string; price: number }[]>, year: number, baseRate: number | null, today: string): AdvanceDto {
  if (baseRate === null) return { baseRate, statement: null, gross: 0, taxable: 0, funds: [] };
  const from = `${year - 1}-12-31`;
  const to = `${year}-12-31` < today ? `${year}-12-31` : today;
  if (to <= from) return { baseRate, statement: null, gross: 0, taxable: 0, funds: [] };
  const atStart = new Map(holdings(own, prices, from).open.map((h) => [h.isin, h]));
  const atEnd = new Map([...holdings(own, prices, to).open].map((h) => [h.isin, h]));
  const inYear = own.filter((t) => t.date > from && t.date <= to);
  const isins = new Set([...atStart.keys(), ...inYear.filter((t) => t.type === "buy" && t.isin).map((t) => t.isin!)]);
  const funds = [];
  for (const isin of isins) {
    const start = atStart.get(isin);
    const end = atEnd.get(isin);
    const name = end?.name ?? start?.name ?? isin;
    if (securityKind(isin, name) !== "etf") continue;
    const buys = inYear.filter((t) => t.isin === isin && t.type === "buy").map((t) => ({ month: Number(t.date.slice(5, 7)) - 1, shares: t.shares }));
    const firstBuy = inYear.find((t) => t.isin === isin && t.type === "buy" && t.price);
    const startPrice = start?.price ?? securityPriceAt(prices.get(isin) ?? [], from)?.price ?? firstBuy?.price ?? null;
    const endPrice = end?.price ?? null;
    const distributions = inYear.filter((t) => t.isin === isin && t.type === "dividend").reduce((s, t) => s + t.amount + t.tax, 0);
    if (startPrice === null || endPrice === null || !end) continue;
    const r = advanceLumpSum({ sharesStart: start?.shares ?? 0, buys, sharesEnd: end.shares, startPrice, endPrice, distributions, rate: baseRate / 10_000 });
    funds.push({ isin, name, ...r, distributions, taxable: taxablePart("etf", r.gross) });
  }
  funds.sort((a, b) => b.gross - a.gross);
  return { baseRate, statement: null, gross: funds.reduce((s, f) => s + f.gross, 0), taxable: funds.reduce((s, f) => s + f.taxable, 0), funds };
}

/**
 * Taxes of the given depots in a year: the saver's allowance, each depot's exemption order and
 * its estimated use (taxable dividends, realised gains and the year before's advance lump sum –
 * equity funds 70 %), and this year's advance lump sum. Retirement depots are only named.
 */
export function portfolioTaxes(db: Db, me: string, selected: PortfolioRow[], year: number, today: string): PortfolioTaxesDto {
  const rows = selected.filter((r) => !isRetirement(r));
  const txs = depotTransactions(db, rows);
  const prices = priceLists(db, me, [...new Set(txs.flatMap((t) => (t.isin ? [t.isin] : [])))]);
  const current = Number(today.slice(0, 4));
  const firstYear = txs.length ? Number(txs[0]!.date.slice(0, 4)) : current;
  const years = Array.from({ length: Math.max(1, current - firstYear + 1) }, (_, i) => current - i);
  const settings = new Map(db.select().from(portfolioTaxYear).where(eq(portfolioTaxYear.userId, me)).all().map((r) => [r.year, r]));
  const rateOf = (y: number) => {
    const own = settings.get(y)?.baseRate;
    if (own !== null && own !== undefined) return { value: own, source: "user" as const };
    return y in BASE_RATES ? { value: BASE_RATES[y]!, source: "builtin" as const } : { value: null, source: null };
  };
  const rate = rateOf(year);
  const previousRate = rateOf(year - 1);
  const exemptions = new Map(
    rows.length
      ? db
          .select()
          .from(portfolioExemption)
          .where(and(inArray(portfolioExemption.portfolioId, rows.map((r) => r.id)), eq(portfolioExemption.year, year)))
          .all()
          .map((e) => [e.portfolioId, e])
      : [],
  );
  const from = `${year - 1}-12-31`;
  const to = `${year}-12-31`;
  const statementRows = rows.length
    ? db
        .select()
        .from(portfolioStatement)
        .where(and(inArray(portfolioStatement.portfolioId, rows.map((r) => r.id)), sql`${portfolioStatement.date} > ${from} and ${portfolioStatement.date} <= ${to}`))
        .orderBy(asc(portfolioStatement.date), asc(portfolioStatement.number))
        .all()
    : [];
  // Interest on accounts at the depot's bank (same bank code as its settlement account) uses the
  // same exemption order; each account counts for one depot only. A retirement depot's own
  // settlement account is untaxed like the depot, unless a taxed depot settles there, too
  const all = ownPortfolios(db, me);
  const settles = (retirement: boolean) => new Set(all.filter((r) => isRetirement(r) === retirement).map((r) => r.cashAccountId));
  const [untaxedCash, taxedCash] = [settles(true), settles(false)];
  const accounts = db
    .select({ id: budgetAccount.id, name: budgetAccount.name, iban: budgetAccount.iban })
    .from(budgetAccount)
    .where(eq(budgetAccount.userId, me))
    .all()
    .filter((a) => !untaxedCash.has(a.id) || taxedCash.has(a.id));
  const claimed = new Set<string>();
  const interestOf = (r: PortfolioRow): TaxDepotDto["interest"] => {
    const out = { gross: 0, tax: 0, accounts: [] as string[] };
    const code = bankCode(accounts.find((a) => a.id === r.cashAccountId)?.iban);
    const same = code ? accounts.filter((a) => !claimed.has(a.id) && bankCode(a.iban) === code) : [];
    for (const a of same) claimed.add(a.id);
    if (!same.length) return out;
    const credits = db
      .select({ accountId: budgetBooking.accountId, date: budgetBooking.date, purpose: budgetBooking.purpose })
      .from(budgetBooking)
      .where(
        and(
          inArray(budgetBooking.accountId, same.map((a) => a.id)),
          sql`${budgetBooking.amount} > 0`,
          // The last quarter's settlement may be booked early in the next year
          sql`${budgetBooking.date} between ${`${year}-01-01`} and ${`${year + 1}-01-31`}`,
          like(budgetBooking.purpose, "%Guthaben%"),
        ),
      )
      .all();
    const names = new Set<string>();
    for (const b of credits) {
      const i = accountInterest(b.purpose, b.date);
      if (!i || !i.date.startsWith(String(year))) continue;
      out.gross += i.gross;
      out.tax += i.tax;
      names.add(same.find((a) => a.id === b.accountId)!.name);
    }
    out.accounts = [...names];
    return out;
  };
  const depots = rows.map((r) => {
    const own = txs.filter((t) => t.portfolioId === r.id);
    const inYear = own.filter((t) => t.date > from && t.date <= to);
    const interest = interestOf(r);
    const kindOf = (t: PortfolioTxDto) => securityKind(t.isin!, t.name);
    const dividends = inYear.filter((t) => t.type === "dividend" && t.isin).reduce((s, t) => s + taxablePart(kindOf(t), t.amount + t.tax), 0);
    let realized = 0;
    for (const t of inYear.filter((x) => x.type === "sell" && x.isin)) {
      const p = positionsOn(own, dayBefore(t.date)).get(t.isin!);
      const part = p && p.shares > 0 ? (p.cost * Math.min(1, -t.shares / p.shares)) : 0;
      realized += taxablePart(kindOf(t), t.amount - t.fee - part);
    }
    const statements = statementRows.filter((x) => x.portfolioId === r.id);
    const advanceStatements = statements.filter((x) => x.kind === "advance");
    const advance = {
      ...advanceOf(own, prices, year - 1, previousRate.value === null ? null : Math.max(0, previousRate.value), today),
      statement: advanceStatements.length
        ? { gross: advanceStatements.reduce((a, x) => a + x.gross, 0), taxable: advanceStatements.reduce((a, x) => a + x.taxable, 0), tax: advanceStatements.reduce((a, x) => a + x.tax, 0) }
        : null,
    };
    const nextAdvance = advanceOf(own, prices, year, rate.value === null ? null : Math.max(0, rate.value), today);
    const exemption = exemptions.get(r.id);
    const income = dividends + realized + interest.gross + (advance.statement?.taxable ?? advance.taxable);
    const allowed = exemption?.amount ?? 0;
    // The latest statement of the year shows what is left of the allowance at this bank
    const latest = [...statements].reverse().find((x) => x.potYear === year && x.allowanceLeft !== null);
    const names = new Map(own.flatMap((t) => (t.isin && t.name ? [[t.isin, t.name] as const] : [])));
    return {
      id: r.id,
      name: r.name,
      broker: r.broker as PortfolioBroker,
      exemption: allowed,
      usedManual: exemption?.used ?? null,
      dividends,
      realized,
      interest,
      advance,
      income,
      usedEstimate: Math.min(allowed, Math.max(0, income)),
      over: Math.max(0, income - allowed),
      taxPaid: inYear.reduce((s, t) => s + (t.type === "sell" || t.type === "dividend" ? t.tax : 0), 0) + (advance.statement?.tax ?? 0) + interest.tax,
      nextAdvance,
      usedStatement: latest && allowed > 0 ? { used: Math.max(0, allowed - latest.allowanceLeft!), date: latest.date } : null,
      statements: statements.map((x) => ({
        documentId: x.documentId,
        kind: x.kind as PortfolioStatementKind,
        date: x.date,
        isin: x.isin,
        name: names.get(x.isin) ?? x.isin,
        shares: x.shares,
        gross: x.gross,
        taxable: x.taxable,
        allowanceUsed: x.allowanceUsed,
        tax: x.tax,
        net: x.net,
        newName: x.newIsin ? (names.get(x.newIsin) ?? x.newIsin) : null,
      })),
    };
  });
  const own = settings.get(year)?.allowance;
  return {
    year,
    years,
    allowance: own ?? defaultAllowance(year),
    allowanceIsDefault: own === null || own === undefined,
    baseRate: rate,
    previousBaseRate: previousRate,
    depots,
    untaxed: selected.filter(isRetirement).map((r) => ({ id: r.id, name: r.name })),
  };
}

/**
 * Reads the user's DKB income statements ("Ertragsabrechnung": distributions and advance lump
 * sums) from Paperless-ngx into `portfolio_statement`, each to the depot with its depot number;
 * a document read before is updated.
 */
export async function syncStatements(db: Db, paperless: PaperlessService, me: string): Promise<PortfolioStatementSyncDto> {
  const depots = ownPortfolios(db, me).filter((r) => r.accountNumber);
  const income = await paperless.allDocuments(me, { title__icontains: "Ertragsabrechnung" });
  // Fund mergers: by their text (their titles vary); announcements without the bookings are no statement
  const incomeIds = new Set(income.map((d) => d.id));
  const mergers = (await paperless.allDocuments(me, { content__icontains: "Steuerwirksame Fondsverschmelzung" })).filter((d) => !incomeIds.has(d.id));
  const documents = [...income, ...mergers];
  let saved = 0;
  let otherDepot = 0;
  let unreadable = 0;
  db.transaction((tx) => {
    for (const d of documents) {
      const s = parseDkbStatement(d.content);
      if (!s) {
        if (incomeIds.has(d.id)) unreadable++;
        continue;
      }
      const depot = depots.find((r) => sameAccountNumber(r.accountNumber, s.accountNumber));
      if (!depot) {
        otherDepot++;
        continue;
      }
      const { accountNumber: _, ...values } = s;
      tx.insert(portfolioStatement)
        .values({ portfolioId: depot.id, documentId: d.id, ...values })
        .onConflictDoUpdate({ target: [portfolioStatement.portfolioId, portfolioStatement.documentId], set: values })
        .run();
      saved++;
    }
  });
  return { documents: documents.length, saved, otherDepot, unreadable };
}

/** The stored dividends per ISIN with pay day from `from` on, oldest first. */
export function announcedDividends(db: Db, isins: string[], from: string): Map<string, AnnouncedDividendDto[]> {
  const out = new Map<string, AnnouncedDividendDto[]>();
  if (!isins.length) return out;
  for (const r of db.select().from(securityDividend).where(and(inArray(securityDividend.isin, isins), gte(securityDividend.payDate, from))).orderBy(asc(securityDividend.payDate)).all()) {
    let list = out.get(r.isin);
    if (!list) out.set(r.isin, (list = []));
    list.push({ exDate: r.exDate, payDate: r.payDate, amount: r.amount, currency: r.currency, amountEur: r.amountEur, special: r.special });
  }
  return out;
}
