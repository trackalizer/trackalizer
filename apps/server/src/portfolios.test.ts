import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations, securityPrice } from "@trackalizer/db";
import type { BudgetAccountDto, BudgetBookingDto, BudgetNetWorthDto, PortfolioDashboardDto, PortfolioDto, PortfolioImportResult, PortfolioTaxesDto, PortfolioTxDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

// A test can set the server's day
const clock = vi.hoisted(() => ({ today: null as string | null }));
vi.mock("./routes/goals.ts", async (importOriginal) => {
  const goals = await importOriginal<typeof import("./routes/goals.ts")>();
  return { ...goals, serverToday: () => clock.today ?? goals.serverToday() };
});

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

const HEADER = "date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency";
const file = (...rows: string[]) => Buffer.from([HEADER, ...rows].join("\n")).toString("base64");
const DEPOSIT = '2026-06-07;10:00:00;Executed;"D1";"Scalable Capital Broker";Cash;Deposit;;;;5.000,00;0,00;;EUR';
const BUY = '2026-06-08;10:00:00;Executed;"B1";"MSCI World";Security;Buy;LU2903252349;400;11,50;-4.600,00;0,99;0,00;EUR';
const DIVIDEND = '2026-07-01;02:00:00;Executed;"V1";"Coca-Cola";Cash;Distribution;US1912161007;;;9,91;0,00;1,75;EUR';
const FEE = '2026-08-03;10:00:00;Executed;"F1";"Entgelt PRIME Broker";Cash;Fee;;;;-35,88;0,00;;EUR';

/** "YYYY-MM" of the month after `m`. */
function monthAfter(m: string): string {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
}

describe("portfolios", () => {
  let send: (method: string, path: string, body?: unknown) => Promise<Response>;
  let other: (method: string, path: string, body?: unknown) => Promise<Response>;
  const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;

  beforeEach(async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env);
    const auth = (path: string, body: unknown) =>
      app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://track.example.org" }, body: JSON.stringify(body) });
    const client = (res: Response) => {
      const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
      return async (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    };
    send = client(await auth("/api/auth/sign-up/email", { email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }));
    await send("POST", "/api/auth/admin/create-user", { email: "other@example.com", password: "another-secure-password", name: "Other" });
    other = client(await auth("/api/auth/sign-in/email", { email: "other@example.com", password: "another-secure-password" }));
  });

  it("books the subscription price of a rights exercise, also on a later import of the same file", async () => {
    const cash = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Verrechnung", kind: "broker", openingBalance: 2403 }));
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable", cashAccountId: cash.id }));
    const data = file(
      '2021-06-10;10:00:00;Executed;"A";"TUI AG";Security;Buy;DE000TUAG000;130;4,916;-639,08;0,00;0,00;EUR',
      '2021-10-08;10:00:00;Executed;"B";"TUI AG Bezugsrecht";Security;Corporate action;DE000TUAG1D6;130;0,595846;77,46;;;EUR',
      '2021-10-27;10:00:00;Executed;"C";"TUI AG Bezugsrecht";Security;Corporate action;DE000TUAG1D6;-130;0,6143;-79,86;;;EUR',
      '2021-10-27;10:00:00;Executed;"D";"TUI AG";Security;Corporate action;DE000TUAG000;62;3,7155;230,36;;;EUR',
    );
    const dry = await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data }));
    expect(dry).toMatchObject({ added: 4, bookings: 2 });
    await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data, dryRun: false });
    const [p] = await json<PortfolioDto[]>(send("GET", "/api/budget/portfolios"));
    expect(p!.holdings[0]).toMatchObject({ isin: "DE000TUAG000", cost: 63908 + 15050 });
    // The account keeps its balance; the subscription is a transfer into the depot
    expect(p!.cash).toBe(2403);
    const bookings = await json<BudgetBookingDto[]>(send("GET", `/api/budget/bookings?accountId=${cash.id}`));
    const subscription = bookings.find((b) => b.amount === -15050)!;
    expect(subscription).toMatchObject({ date: "2021-10-27", transfer: true, purpose: "Subscription TUI AG DE000TUAG000 62" });

    // Imported before the subscription price was read (no booking): the next import of the file books it
    expect((await send("DELETE", `/api/budget/bookings/${subscription.id}`)).status).toBe(204);
    expect(await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data }))).toMatchObject({ added: 0, bookings: 1 });
    await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data, dryRun: false });
    const after = await json<BudgetBookingDto[]>(send("GET", `/api/budget/bookings?accountId=${cash.id}`));
    expect(after.filter((b) => b.amount === -15050)).toHaveLength(1);
    expect(await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data }))).toMatchObject({ bookings: 0 });
    const txs = await json<PortfolioTxDto[]>(send("GET", `/api/budget/portfolios/${depot.id}/transactions`));
    expect(txs.find((t) => t.isin === "DE000TUAG000" && t.type === "corporate")!.bookingId).toBe(after.find((b) => b.amount === -15050)!.id);
  });

  it("keeps prices entered by hand or through MCP to the account that wrote them", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env);
    const auth = (path: string, body: unknown) =>
      app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://track.example.org" }, body: JSON.stringify(body) });
    const client = (res: Response) => {
      const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
      return async (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    };
    const a = client(await auth("/api/auth/sign-up/email", { email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }));
    await a("POST", "/api/auth/admin/create-user", { email: "other@example.com", password: "another-secure-password", name: "Other" });
    const b = client(await auth("/api/auth/sign-in/email", { email: "other@example.com", password: "another-secure-password" }));
    const cash = await json<BudgetAccountDto>(a("POST", "/api/budget/accounts", { name: "Verrechnung", kind: "broker" }));
    const depot = await json<PortfolioDto>(a("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable", cashAccountId: cash.id }));
    await a("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(DEPOSIT, BUY), dryRun: false });
    const value = async () => (await json<PortfolioDto[]>(a("GET", "/api/budget/portfolios")))[0]!.holdings[0]!.value;
    const day = "2026-08-31";
    // A fetched price is shared by everyone
    db.insert(securityPrice).values({ isin: "LU2903252349", date: day, price: 11_000_000, source: "lstc" }).run();
    expect(await value()).toBe(440000);

    // Another account's prices for the same security do not touch this depot
    expect((await b("PUT", "/api/budget/portfolios/prices", { isin: "LU2903252349", date: day, price: 1 })).status).toBe(204);
    expect((await b("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: day, price: 1 }] })).status).toBe(200);
    expect(await value()).toBe(440000);
    // The own price entered by hand wins over the fetched one
    expect((await a("PUT", "/api/budget/portfolios/prices", { isin: "LU2903252349", date: day, price: 12_000_000 })).status).toBe(204);
    expect(await value()).toBe(480000);
    // Deleting removes only the caller's own price of that day
    expect((await b("DELETE", `/api/budget/portfolios/prices?isin=LU2903252349&date=${day}`)).status).toBe(204);
    expect(await value()).toBe(480000);
    expect((await a("DELETE", `/api/budget/portfolios/prices?isin=LU2903252349&date=${day}`)).status).toBe(204);
    expect(await value()).toBe(440000);
    expect((await a("DELETE", `/api/budget/portfolios/prices?isin=LU2903252349&date=${day}`)).status).toBe(404);
  });

  it("imports a Scalable export into the depot and its settlement account", async () => {
    const cash = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Scalable Verrechnung", kind: "broker", openingBalance: 3277 }));
    const theirs = await json<BudgetAccountDto>(other("POST", "/api/budget/accounts", { name: "Fremd" }));
    expect((await send("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable", cashAccountId: theirs.id })).status).toBe(404);
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable", cashAccountId: cash.id }));
    expect((await other("GET", `/api/budget/portfolios/${depot.id}/transactions`)).status).toBe(404);
    expect((await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data: Buffer.from("a;b\n1;2").toString("base64") })).status).toBe(400);

    const data = file(DEPOSIT, BUY, DIVIDEND, FEE);
    const dry = await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data }));
    expect(dry).toMatchObject({ added: 4, bookings: 4, dryRun: true, first: "2026-06-07", last: "2026-08-03" });
    await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data, fileName: "scalable.csv", dryRun: false });
    // An overlapping export adds only what is new
    const again = await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(FEE), dryRun: false }));
    expect(again).toMatchObject({ added: 0, duplicates: 1 });

    const [p] = await json<PortfolioDto[]>(send("GET", "/api/budget/portfolios"));
    expect(p).toMatchObject({ transactions: 4, cashAccountName: "Scalable Verrechnung", dividends: 991, fees: 99 + 3588, imports: [{ fileName: "scalable.csv", added: 4 }] });
    expect(p!.holdings[0]).toMatchObject({ isin: "LU2903252349", shares: 400_000_000, cost: 460099, value: 460000 });
    // The account keeps the balance it had; its bookings: transfers, the order's fee split off, the fee
    expect(p!.cash).toBe(3277);
    const bookings = await json<BudgetBookingDto[]>(send("GET", `/api/budget/bookings?accountId=${cash.id}`));
    expect(bookings).toHaveLength(4);
    const order = bookings.find((b) => b.amount === -460099)!;
    expect(order.splits).toEqual([
      expect.objectContaining({ transfer: true, amount: -460000 }),
      expect.objectContaining({ categoryId: "preset-fees", amount: -99 }),
    ]);
    expect(bookings.find((b) => b.amount === 500000)).toMatchObject({ transfer: true });
    expect(bookings.find((b) => b.amount === -3588)).toMatchObject({ categoryId: "preset-fees" });
    expect(bookings.find((b) => b.amount === 991)).toMatchObject({ transfer: false, categoryId: null });

    // Net worth: the depot's securities count, its cash is in the accounts
    const worth = await json<BudgetNetWorthDto>(send("GET", "/api/budget/networth?month=2026-08&months=4"));
    expect(worth.history.map((h) => h.portfolios)).toEqual([0, 460000, 460000, 460000]);
    // A price entered by hand values the position
    expect((await send("PUT", "/api/budget/portfolios/prices", { isin: "LU2903252349", date: "2026-08-31", price: 12_000_000 })).status).toBe(204);
    expect((await json<BudgetNetWorthDto>(send("GET", "/api/budget/networth?month=2026-08&months=1"))).history[0]!.portfolios).toBe(480000);
    // Several at once (MCP save_security_prices): kept per source, the one entered by hand wins the day
    expect(await json(send("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: "2026-08-31", price: 12_500_000 }] }))).toEqual({ saved: 1 });
    expect((await json<BudgetNetWorthDto>(send("GET", "/api/budget/networth?month=2026-08&months=1"))).history[0]!.portfolios).toBe(480000);
    expect(await json(send("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: "2026-08-30", price: 12_500_000 }] }))).toEqual({ saved: 1 });
    expect((await json<BudgetNetWorthDto>(send("GET", "/api/budget/networth?month=2026-08&months=1"))).history[0]!.portfolios).toBe(480000);
    expect((await send("PUT", "/api/budget/portfolios/prices", { isin: "LU2903252349", date: "2026-08-31", price: 12_500_000 })).status).toBe(204);
    expect((await json<BudgetNetWorthDto>(send("GET", "/api/budget/networth?month=2026-08&months=1"))).history[0]!.portfolios).toBe(500000);
    expect((await send("POST", "/api/budget/portfolios/prices", { prices: [{ isin: "nope", date: "2026-08-31", price: 1 }] })).status).toBe(400);

    // Removing the import takes its bookings along and restores the opening balance
    const txs = await json<PortfolioTxDto[]>(send("GET", `/api/budget/portfolios/${depot.id}/transactions`));
    expect(txs.map((t) => t.type)).toEqual(["fee", "dividend", "buy", "deposit"]);
    expect((await send("DELETE", `/api/budget/portfolios/${depot.id}/imports/${p!.imports[0]!.id}`)).status).toBe(204);
    const [account] = await json<BudgetAccountDto[]>(send("GET", "/api/budget/accounts"));
    expect(account).toMatchObject({ bookings: 0, openingBalance: 3277, balance: 3277 });
  });

  it("takes a DKB depot export as holdings and continues with the savings plans on the giro account", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "DKB", openingBalance: 100000 }));
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "DKB Depot", broker: "dkb" }));
    const data = Buffer.from(
      [
        "Datum der Erstellung;Depotnummer;Wertpapierbezeichnung;WKN;ISIN;Einstiegskurs;Bewertungskurs;Stückzahl;Absoluter Gewinn;Relativer Gewinn;Assetklasse",
        '15.10.2026;512345678;VANG.FTSE DEV.W.U.ETF DLD;A12CX1;IE00BKX55T58;"100,00 €";"128,00 €";"10";"280,00 €";28%;ETFs',
      ].join("\n"),
    ).toString("base64");
    expect(await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data, dryRun: false }))).toMatchObject({ format: "dkb", added: 1, bookings: 0 });
    // A savings plan before the statement (in it) and one after, on the giro account
    await send("POST", "/api/budget/bookings", {
      accountId: giro.id,
      date: "2026-10-08",
      amount: -13150,
      counterparty: "DKB AG",
      purpose: "Depot 0512345678 Wertp.Abrechn. 05.10.2026 0001 WKN A12CX1 Gesch.Art KV VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58 Ihr Wertpapier-Sparplan Preis 130,00000000 EUR Stück 1,0000",
    });
    await send("POST", "/api/budget/bookings", {
      accountId: giro.id,
      date: "2026-11-06",
      amount: -13150,
      counterparty: "DKB AG",
      purpose: "Depot 0512345678 Wertp.Abrechn. 05.11.2026 0002 WKN A12CX1 Gesch.Art KV VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58 Ihr Wertpapier-Sparplan Preis 130,00000000 EUR Stück 1,0000",
    });
    const [p] = await json<PortfolioDto[]>(send("GET", "/api/budget/portfolios"));
    expect(p).toMatchObject({ accountNumber: "512345678", fees: 300, transactions: 3 });
    expect(p!.holdings[0]).toMatchObject({ shares: 11_000_000, cost: 113150, price: 130_000_000, value: 143000 });
    const txs = await json<PortfolioTxDto[]>(send("GET", `/api/budget/portfolios/${depot.id}/transactions`));
    expect(txs.map((t) => t.type)).toEqual(["buy", "snapshot", "buy"]);
    // Another depot's export is refused
    const other = Buffer.from(Buffer.from(data, "base64").toString().replace(";512345678;", ";111;")).toString("base64");
    expect((await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data: other })).status).toBe(400);
    // Net worth before the statement works back from it
    const worth = await json<BudgetNetWorthDto>(send("GET", "/api/budget/networth?month=2026-10&months=2"));
    // September: 9 shares at no price yet → their cost (1000 € − 131,50 €); October: 10 at the statement's price
    expect(worth.history.map((h) => h.portfolios)).toEqual([86850, 128000]);
  });

  it("builds the dashboard over all depots", async () => {
    const cash = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Verrechnung", kind: "broker" }));
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable", cashAccountId: cash.id }));
    await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(DEPOSIT, BUY, DIVIDEND, FEE), dryRun: false });
    await send("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: "2026-07-31", price: 12_000_000 }] });
    const d = await json<PortfolioDashboardDto>(send("GET", "/api/budget/portfolios/dashboard"));
    expect(d).toMatchObject({ value: 480000, cost: 460099, gain: 19901, dividends: 991, fees: 99 + 3588, cash: 0 }); // the settlement account keeps its balance (0) on the first fill
    // One point per month from the first buy (June 2026) up to today
    const months: string[] = [];
    for (let m = "2026-06"; m <= d.asOf.slice(0, 7); m = monthAfter(m)) months.push(m);
    expect(d.series.map((p) => p.date.slice(0, 7))).toEqual(months);
    expect(d.series[0]).toMatchObject({ value: 460000, invested: 460099 });
    expect(d.positions[0]).toMatchObject({ isin: "LU2903252349", kind: "etf", weight: 1, portfolios: [depot.id] });
    expect(d.irr).not.toBeNull();
    expect(d.dividendsByYear).toEqual([{ year: "2026", amount: 991 }]);
    expect(d.contributions[0]).toEqual({ month: "2026-06", amount: 460099 });
    expect((await send("GET", "/api/budget/portfolios/dashboard?portfolio=nope")).status).toBe(404);
    const txs = await json<PortfolioTxDto[]>(send("GET", "/api/budget/portfolios/transactions"));
    expect(txs.map((t) => t.type)).toEqual(["fee", "dividend", "buy", "deposit"]);
    expect(d.years[0]).toMatchObject({ year: "2026", start: 0, dividends: 991 });
    expect(d.dividendRows).toEqual([{ month: "2026-07", isin: "US1912161007", name: "Coca-Cola", amount: 991, tax: 175 }]);
    expect(d.depotSeries[0]!.returns).toHaveLength(d.series.length);
    // Coca-Cola paid, but the depot does not hold it: nothing expected
    expect(d.dividendForecast).toEqual([]);

    // Own categories
    expect((await send("PUT", "/api/budget/portfolios/categories", { isin: "LU2903252349", category: "Welt" })).status).toBe(204);
    expect((await json<PortfolioDashboardDto>(send("GET", "/api/budget/portfolios/dashboard"))).positions[0]!.category).toBe("Welt");
    await send("PUT", "/api/budget/portfolios/categories", { isin: "LU2903252349", category: null });
    expect((await json<PortfolioDashboardDto>(send("GET", "/api/budget/portfolios/dashboard"))).positions[0]!.category).toBeNull();
  });

  it("estimates the use of the exemption orders and the advance lump sum", async () => {
    const cash = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Verrechnung", kind: "broker" }));
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable", cashAccountId: cash.id }));
    await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(DEPOSIT, BUY, DIVIDEND, FEE), dryRun: false });
    await send("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: "2026-07-31", price: 12_000_000 }] });
    let t = await json<PortfolioTaxesDto>(send("GET", "/api/budget/portfolios/taxes?year=2026"));
    expect(t).toMatchObject({ year: 2026, allowance: 100_000, allowanceIsDefault: true, previousBaseRate: { value: 253, source: "builtin" }, baseRate: { value: 320, source: "builtin" } });
    // Coca-Cola: 9.91 credited + 1.75 tax withheld, a stock: all of it
    expect(t.depots[0]).toMatchObject({ exemption: 0, dividends: 1166, realized: 0, income: 1166, usedEstimate: 0, over: 1166, taxPaid: 175 });
    expect(t.depots[0]!.nextAdvance).toMatchObject({ baseRate: 320, gross: 6011 });

    expect((await send("PUT", `/api/budget/portfolios/${depot.id}/exemptions/2026`, { amount: 43_900, used: null })).status).toBe(204);
    expect((await other("PUT", `/api/budget/portfolios/${depot.id}/exemptions/2026`, { amount: 1, used: null })).status).toBe(404);
    expect((await send("PUT", "/api/budget/portfolios/taxes/2026", { baseRate: 320 })).status).toBe(204);
    expect((await send("PUT", "/api/budget/portfolios/taxes/2026", {})).status).toBe(400);
    t = await json<PortfolioTaxesDto>(send("GET", "/api/budget/portfolios/taxes?year=2026"));
    expect(t.baseRate).toEqual({ value: 320, source: "user" });
    expect(t.depots[0]).toMatchObject({ exemption: 43_900, usedEstimate: 1166, over: 0 });
    // Bought in June: 7/12 of 400 shares at 11.50 € × 3.20 % × 0.7, taxable 70 %
    expect(t.depots[0]!.nextAdvance).toMatchObject({ baseRate: 320, gross: 6011, taxable: 4208 });
    // Setting the allowance keeps the base rate
    await send("PUT", "/api/budget/portfolios/taxes/2026", { allowance: 200_000 });
    t = await json<PortfolioTaxesDto>(send("GET", "/api/budget/portfolios/taxes?year=2026"));
    expect(t).toMatchObject({ allowance: 200_000, allowanceIsDefault: false, baseRate: { value: 320 } });
  });

  it("counts interest on accounts at the depot's bank in the use of its exemption order", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "DKB", iban: "DE45120300001234567890" }));
    const savings = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "DKB Tagesgeld", kind: "instant", iban: "DE50120300009876543210" }));
    const other = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Volksbank", iban: "DE41500105170123456789" }));
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "DKB", broker: "dkb", cashAccountId: giro.id }));
    const settlement = (day: string, gross: string, tax = "") => `Abrechnung ${day} siehe Anlage Zinsen für Guthaben ${gross}+ 1,0000 v.H. Haben-Zins ${tax} Abrechnung ${day}`;
    const credit = (accountId: string, date: string, amount: number, purpose: string) => send("POST", "/api/budget/bookings", { accountId, date, amount, counterparty: "Bank", purpose });
    await credit(savings.id, "2025-12-30", 5549, settlement("30.12.2025", "75,36")); // counts for 2025
    await credit(savings.id, "2026-04-01", 7550, settlement("31.03.2026", "75,50"));
    await credit(savings.id, "2026-10-01", 5586, settlement("30.09.2026", "75,87", "Kapitalertragsteuer 18,97- Solidaritätszuschlag 1,04- 20,01-"));
    await credit(savings.id, "2027-01-02", 7600, settlement("31.12.2026", "76,00")); // settled for 2026
    await credit(other.id, "2026-07-01", 1000, settlement("30.06.2026", "10,00")); // another bank
    await send("PUT", `/api/budget/portfolios/${depot.id}/exemptions/2026`, { amount: 20_000, used: null });

    const t = await json<PortfolioTaxesDto>(send("GET", `/api/budget/portfolios/taxes?year=2026&portfolio=${depot.id}`));
    expect(t.depots[0]).toMatchObject({ interest: { gross: 22737, tax: 2001, accounts: ["DKB Tagesgeld"] }, income: 22737, usedEstimate: 20_000, over: 2737, taxPaid: 2001 });
    const last = await json<PortfolioTaxesDto>(send("GET", `/api/budget/portfolios/taxes?year=2025&portfolio=${depot.id}`));
    expect(last.depots[0]!.interest).toEqual({ gross: 7536, tax: 0, accounts: ["DKB Tagesgeld"] });
  });
  it("leaves a retirement depot out of the taxes and its interest to no other depot", async () => {
    const own = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "AVD Verrechnung", kind: "broker", iban: "DE50120300009876543210" }));
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro", iban: "DE45120300001234567890" }));
    // First in the list: it must not claim the bank's accounts either
    const retirement = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "AVD", broker: "scalable", kind: "retirement", cashAccountId: own.id }));
    expect(retirement.kind).toBe("retirement");
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "Normal", cashAccountId: giro.id }));
    expect(depot.kind).toBe("standard");
    await send("POST", `/api/budget/portfolios/${retirement.id}/import`, { data: file(DEPOSIT, BUY, DIVIDEND, FEE), dryRun: false });
    const interest = (accountId: string, gross: string) => send("POST", "/api/budget/bookings", { accountId, date: "2026-04-01", amount: 1000, counterparty: "Bank", purpose: `Abrechnung 31.03.2026 siehe Anlage Zinsen für Guthaben ${gross}+ 1,0000 v.H. Haben-Zins Abrechnung 31.03.2026` });
    await interest(own.id, "10,00");
    await interest(giro.id, "20,00");

    let t = await json<PortfolioTaxesDto>(send("GET", "/api/budget/portfolios/taxes?year=2026"));
    expect(t.untaxed).toEqual([{ id: retirement.id, name: "AVD" }]);
    expect(t.depots).toHaveLength(1);
    expect(t.depots[0]).toMatchObject({ id: depot.id, dividends: 0, interest: { gross: 2000, accounts: ["Giro"] }, income: 2000 });
    expect(await json<PortfolioTaxesDto>(send("GET", `/api/budget/portfolios/taxes?year=2026&portfolio=${retirement.id}`))).toMatchObject({ depots: [], untaxed: [{ name: "AVD" }] });
    // The value counts as with any depot
    expect((await json<PortfolioDashboardDto>(send("GET", `/api/budget/portfolios/dashboard?portfolio=${retirement.id}`))).cost).toBe(460099);

    // Back to a regular one: taxed again
    await send("PUT", `/api/budget/portfolios/${retirement.id}`, { name: "AVD", broker: "scalable", cashAccountId: own.id });
    t = await json<PortfolioTaxesDto>(send("GET", "/api/budget/portfolios/taxes?year=2026"));
    expect(t.untaxed).toEqual([]);
    expect(t.depots.find((d) => d.id === retirement.id)).toMatchObject({ dividends: 1166 });
  });

  it("names unknown types of an import and shows a retirement depot's contribution years", async () => {
    clock.today = "2027-05-20";
    try {
      const cash = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "AVD Verrechnung", kind: "broker" }));
      const input = { name: "AVD", broker: "scalable", kind: "retirement", cashAccountId: cash.id };
      const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", input));
      expect(depot.retirement).toEqual([{ year: 2027, contribution: 0, allowance: 0, open: 180_000, openAllowance: 54_000 }]);
      const data = file(
        '2027-02-05;10:00:00;Executed;"D1";"Einzahlung";Cash;Deposit;;;;200,00;0,00;;EUR',
        '2027-03-05;10:00:00;Executed;"D2";"Einzahlung";Cash;Deposit;;;;200,00;0,00;;EUR',
        '2027-05-10;10:00:00;Executed;"X1";"Zulage";Cash;Bonus;;;;12,00;0,00;;EUR',
      );
      const unknown = [{ type: "Bonus", count: 1, amount: 1200 }];
      expect(await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data }))).toMatchObject({ added: 2, skipped: 0, unknown, dryRun: true });
      expect(await json<PortfolioImportResult>(send("POST", `/api/budget/portfolios/${depot.id}/import`, { data, dryRun: false }))).toMatchObject({ added: 2, unknown });
      const list = async () => (await json<PortfolioDto[]>(send("GET", "/api/budget/portfolios")))[0]!;
      expect((await list()).retirement).toEqual([{ year: 2027, contribution: 40_000, allowance: 19_000, open: 140_000, openAllowance: 35_000 }]);
      // With a savings rate: 400 € so far, May to December still to come
      expect((await list()).retirementForecast).toBeNull();
      const saved = await json<PortfolioDto>(send("PUT", `/api/budget/portfolios/${depot.id}`, { ...input, monthlyContribution: 10_000 }));
      expect(saved).toMatchObject({ monthlyContribution: 10_000, retirementForecast: { year: 2027, contribution: 120_000, allowance: 39_000, missing: 60_000, neededMonthly: 17_500 } });
      expect((await send("PUT", `/api/budget/portfolios/${depot.id}`, { ...input, monthlyContribution: 0 })).status).toBe(400);
      // A regular depot has none
      await send("PUT", `/api/budget/portfolios/${depot.id}`, { ...input, kind: "standard" });
      expect((await list()).retirement).toEqual([]);
    } finally {
      clock.today = null;
    }
  });
});
