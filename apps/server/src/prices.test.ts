import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { JobRunDto, PortfolioDashboardDto, PortfolioDto } from "@trackalizer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { dueDay, type PriceFetchStatus, type PriceService } from "./prices.ts";

/** The server's day as the routes see it (null = the real one), so dates in the fixtures stay ahead. */
const clock = vi.hoisted(() => ({ day: null as string | null }));
vi.mock("./routes/goals.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./routes/goals.ts")>();
  return { ...actual, serverToday: () => clock.day ?? actual.serverToday() };
});
afterEach(() => {
  clock.day = null;
  vi.useRealTimers();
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
const ROWS = [
  '2026-06-07;10:00:00;Executed;"D1";"Scalable Capital Broker";Cash;Deposit;;;;5.000,00;0,00;;EUR',
  '2026-06-08;10:00:00;Executed;"B1";"MSCI ACWI";Security;Buy;LU2903252349;400;11,50;-4.600,00;0,00;0,00;EUR',
  '2026-06-08;10:00:00;Executed;"B2";"TUI";Security;Buy;DE000TUAG505;10;7,50;-75,00;0,00;0,00;EUR',
];
const day = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Lang & Schwarz knows the ACWI (Saturday's quote must be left out), not TUI; Tradegate does. */
const fakeFetch = (async (input: string | URL | Request) => {
  const url = String(input);
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  if (url.includes("/instrument/search/main")) {
    return json(url.includes("LU2903252349") ? [{ isin: "LU2903252349", instrumentId: 3497035 }] : []);
  }
  if (url.includes("dataForInstrument?instrumentId=3497035")) {
    return json({
      series: {
        history: {
          data: [
            [day("2026-06-05"), 11.4],
            [day("2026-06-08"), 11.52],
            [day("2026-11-12"), 12.1],
            [day("2026-11-13"), 12.198],
            [day("2026-11-14"), 12.3],
          ],
        },
      },
    });
  }
  if (url.includes("tradegatebsx.com/refresh.php?isin=DE000TUAG505")) return json({ last: "7,52", close: 7.54 });
  if (url.includes("ecb.europa.eu")) return new Response(`<gesmes:Envelope><Cube><Cube time='2026-11-13'><Cube currency='USD' rate='1.25'/><Cube currency='JPY' rate='160.1'/></Cube></Cube></gesmes:Envelope>`);
  // DivvyDiary lists TUI (an old payment, a paid one, an announced one in USD for the test, its own estimate), not the ACWI
  if (url.includes("api.divvydiary.com/symbols/DE000TUAG505")) {
    return json({
      isin: "DE000TUAG505",
      dividends: [
        { id: 1, exDate: "2024-02-12", payDate: "2024-02-14", amount: 0.05, currency: "EUR", forecast: false, special: false },
        { id: 2, exDate: "2026-02-11", payDate: "2026-02-13", amount: 0.1, currency: "EUR", forecast: false, special: false },
        { id: 3, exDate: "2026-12-01", payDate: "2026-12-15", amount: 0.2, currency: "USD", forecast: false, special: false },
        { id: 4, exDate: "2027-02-10", payDate: "2027-02-12", amount: 0.3, currency: "EUR", forecast: true, special: false },
      ],
    });
  }
  return new Response("not found", { status: 404 });
}) as typeof fetch;

describe("price fetching", () => {
  let send: (method: string, path: string, body?: unknown) => Promise<Response>;
  let prices: PriceService;
  let app: ReturnType<typeof createApp>["app"];
  const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;
  const sunday = new Date("2026-11-15T11:00:00Z");

  beforeEach(async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const created = createApp(db, env, { priceFetch: fakeFetch });
    prices = created.prices;
    app = created.app;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
    send = async (method, path, body) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable" }));
    await send("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(...ROWS), dryRun: false });
  });

  it("starts a price fetch on demand at most once in five minutes", async () => {
    expect((await send("POST", "/api/budget/portfolios/price-fetch")).status).toBe(200);
    const again = await send("POST", "/api/budget/portfolios/price-fetch");
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ error: "price_fetch_too_soon" });
  });

  it("knows the weekday whose prices are due", () => {
    expect(dueDay(sunday)).toBe("2026-11-13");
    expect(dueDay(new Date("2026-11-16T20:00:00Z"))).toBe("2026-11-13"); // Monday 21:00 in Berlin
    expect(dueDay(new Date("2026-11-16T22:30:00Z"))).toBe("2026-11-16"); // Monday 23:30
  });

  it("fetches weekday prices for the days held, falls back to Tradegate and checks against the broker", async () => {
    expect(await prices.sync(sunday)).toEqual({ saved: 4 });
    const [p] = await json<PortfolioDto[]>(send("GET", "/api/budget/portfolios"));
    const acwi = p!.holdings.find((h) => h.isin === "LU2903252349")!;
    // Not the Saturday quote; before the purchase nothing
    expect(acwi).toMatchObject({ price: 12_198_000, priceDate: "2026-11-13", priceSource: "lstc", priceCheck: null });
    expect(p!.holdings.find((h) => h.isin === "DE000TUAG505")).toMatchObject({ price: 7_520_000, priceDate: "2026-11-13", priceSource: "tradegate" });

    // Scalable's price of the same day wins and is compared; a far-off one is flagged
    await send("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: "2026-11-13", price: 12_202_000 }] });
    await send("POST", "/api/budget/portfolios/prices", { source: "mcp", prices: [{ isin: "LU2903252349", date: "2026-11-12", price: 11_000_000 }] });
    const dash = await json<PortfolioDashboardDto>(send("GET", "/api/budget/portfolios/dashboard"));
    expect(dash.positions.find((x) => x.isin === "LU2903252349")).toMatchObject({
      price: 12_202_000,
      priceSource: "mcp",
      priceCheck: { date: "2026-11-13", fetched: 12_198_000, referenceSource: "mcp", deviation: -0.0003, flagged: false },
    });
    const status = await json<PriceFetchStatus>(send("GET", "/api/budget/portfolios/price-fetch"));
    expect(status.securities.find((s) => s.isin === "LU2903252349")).toMatchObject({
      held: true,
      instrumentId: 3497035,
      latestFetched: "2026-11-13",
      flagged: [{ date: "2026-11-12", deviation: 0.1, flagged: true }],
    });
    expect(status.securities.find((s) => s.isin === "DE000TUAG505")).toMatchObject({ instrumentId: null, latestSource: "tradegate", error: null });

    // A second run only refreshes the last days (late corrections), the depot stays the same
    expect(await prices.sync(sunday)).toEqual({ saved: 3 });
    expect((await json<PortfolioDto[]>(send("GET", "/api/budget/portfolios")))[0]!.holdings.find((h) => h.isin === "LU2903252349")).toMatchObject({ price: 12_202_000 });
  });

  it("fetches dividends of held securities from DivvyDiary, in EUR at the ECB rate", async () => {
    // The run's Sunday: the announced payment (2026-12-15) is still ahead
    clock.day = "2026-11-15";
    // The fetch status takes its day from the real clock: hold it there too (only Date, the fetches keep their timers)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
    await prices.sync(sunday);
    const status = await json<PriceFetchStatus>(send("GET", "/api/budget/portfolios/price-fetch"));
    expect(status.dividendsEnabled).toBe(true);
    // Not listed there: no error for the run, noted at the security
    expect(status.securities.find((s) => s.isin === "LU2903252349")!.dividends).toEqual({ rows: 0, next: null, error: "http_404" });
    expect(status.securities.find((s) => s.isin === "DE000TUAG505")!.dividends).toEqual({
      rows: 2,
      next: { exDate: "2026-12-01", payDate: "2026-12-15", amount: 200_000, currency: "USD", amountEur: 160_000 },
      error: null,
    });
    // The forecast takes the announced one: 10 shares × 0.16 €
    const dash = await json<PortfolioDashboardDto>(send("GET", "/api/budget/portfolios/dashboard"));
    expect(dash.dividendForecast).toEqual([
      expect.objectContaining({ isin: "DE000TUAG505", date: "2026-12-15", exDate: "2026-12-01", announced: true, late: false, gross: 160, perShare: 160_000 }),
    ]);
    // A second run replaces the rows instead of adding to them
    await prices.sync(sunday);
    expect((await json<PriceFetchStatus>(send("GET", "/api/budget/portfolios/price-fetch"))).securities.find((s) => s.isin === "DE000TUAG505")!.dividends.rows).toBe(2);

    // Switched off in the system settings: the forecast no longer uses them, runs skip them
    expect(await json(send("GET", "/api/budget/portfolios/price-fetch/settings"))).toEqual({ prices: true, dividends: true });
    expect(await json(send("PUT", "/api/budget/portfolios/price-fetch/settings", { prices: true, dividends: false }))).toEqual({ prices: true, dividends: false });
    expect((await json<PortfolioDashboardDto>(send("GET", "/api/budget/portfolios/dashboard"))).dividendForecast).toEqual([]);
    await prices.sync(sunday);
    expect((await json<JobRunDto[]>(send("GET", "/api/jobs?job=prices")))[0]!.message).toBe("3 price(s) saved for 2 securities");

    // Prices switched off: the due check does not run at all
    await send("PUT", "/api/budget/portfolios/price-fetch/settings", { prices: false, dividends: true });
    const runs = (await json<JobRunDto[]>(send("GET", "/api/jobs?job=prices"))).length;
    await prices.syncDue(new Date("2026-11-17T23:30:00Z"));
    expect(await json<JobRunDto[]>(send("GET", "/api/jobs?job=prices"))).toHaveLength(runs);
    expect((await json<PriceFetchStatus>(send("GET", "/api/budget/portfolios/price-fetch"))).enabled).toBe(false);
  });

  it("shows each account only the days and holdings of its own depots, while a run fetches for all", async () => {
    await send("POST", "/api/auth/admin/create-user", { email: "other@example.com", password: "another-secure-password", name: "Other" });
    const signIn = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "other@example.com", password: "another-secure-password" }),
    });
    const headers = { cookie: signIn.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
    const asOther = async (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const depot = await json<PortfolioDto>(asOther("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable" }));
    // Bought and sold off again; the first account still holds both, bought on 2026-06-08
    const imported = await asOther("POST", `/api/budget/portfolios/${depot.id}/import`, {
      data: file(
        '2026-06-05;10:00:00;Executed;"X1";"MSCI ACWI";Security;Buy;LU2903252349;5;11,40;-57,00;0,00;0,00;EUR',
        '2026-06-05;10:00:00;Executed;"X2";"TUI";Security;Buy;DE000TUAG505;5;7,40;-37,00;0,00;0,00;EUR',
        '2026-06-08;10:00:00;Executed;"X3";"MSCI ACWI";Security;Sell;LU2903252349;5;11,50;57,50;0,00;0,00;EUR',
        '2026-06-08;10:00:00;Executed;"X4";"TUI";Security;Sell;DE000TUAG505;5;7,50;37,50;0,00;0,00;EUR',
      ),
      dryRun: false,
    });
    expect(imported.status).toBe(200);
    // The run covers both: ACWI from the other account's first day until the first account's last
    expect(await prices.sync(sunday)).toEqual({ saved: 5 });

    const theirs = (await json<PriceFetchStatus>(asOther("GET", "/api/budget/portfolios/price-fetch"))).securities;
    expect(theirs).toHaveLength(2);
    const none = { rows: 0, next: null, error: null };
    expect(theirs.find((s) => s.isin === "LU2903252349")).toMatchObject({ held: false, from: "2026-06-05", to: "2026-06-08", latestFetched: "2026-06-08", dividends: none });
    expect(theirs.find((s) => s.isin === "DE000TUAG505")).toMatchObject({ held: false, from: "2026-06-05", to: "2026-06-08", latestFetched: null, dividends: none });

    const mine = (await json<PriceFetchStatus>(send("GET", "/api/budget/portfolios/price-fetch"))).securities;
    expect(mine.find((s) => s.isin === "LU2903252349")).toMatchObject({ held: true, from: "2026-06-08", latestFetched: "2026-11-13" });
    expect(mine.find((s) => s.isin === "DE000TUAG505")).toMatchObject({ held: true, from: "2026-06-08", latestSource: "tradegate" });
  });

  it("logs each run in the job log, failed parts included (admins only)", async () => {
    await prices.sync(sunday);
    const runs = await json<JobRunDto[]>(send("GET", "/api/jobs?job=prices"));
    expect(runs[0]).toMatchObject({ job: "prices", outcome: "ok", message: "4 price(s) saved for 2 securities, 2 dividend(s)", details: { securities: 2, saved: 4, dividends: 2, failed: [] } });
    expect(await json<JobRunDto[]>(send("GET", "/api/jobs?failed=true"))).toEqual([]);
  });

  it("logs failed securities as a partial run", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    let tgCalls = 0;
    const tgDown = (async (input: string | URL | Request) => {
      if (!String(input).includes("tradegatebsx")) return fakeFetch(input);
      tgCalls++;
      return new Response("down", { status: 503 });
    }) as typeof fetch;
    const { app, prices: svc } = createApp(db, env, { priceFetch: tgDown });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
    const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const depot = (await (await call("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable" })).json()) as PortfolioDto;
    await call("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(...ROWS), dryRun: false });
    await svc.sync(sunday);
    const [run] = (await (await call("GET", "/api/jobs?failed=true")).json()) as JobRunDto[];
    expect(run).toMatchObject({ job: "prices", outcome: "partial", details: { failed: [{ isin: "DE000TUAG505", error: "http_503" }] } });
    // Tried twice before giving up
    expect(tgCalls).toBe(2);

    // Other accounts cannot read the instance log
    await call("POST", "/api/auth/admin/create-user", { email: "other@example.com", password: "another-secure-password", name: "Other" });
    const signIn = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "other@example.com", password: "another-secure-password" }),
    });
    const other = { cookie: signIn.headers.get("set-cookie")!.split(";")[0]!, origin: "https://track.example.org" };
    expect((await app.request("/api/jobs", { headers: other })).status).toBe(403);
  });

  it("tries a request again after a network error", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    let failures = 0;
    const flaky = (async (input: string | URL | Request) => {
      if (String(input).includes("dataForInstrument") && failures++ === 0) throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
      return fakeFetch(input);
    }) as typeof fetch;
    const { app, prices: svc } = createApp(db, env, { priceFetch: flaky });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
    const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const depot = (await (await call("POST", "/api/budget/portfolios", { name: "Scalable", broker: "scalable" })).json()) as PortfolioDto;
    await call("POST", `/api/budget/portfolios/${depot.id}/import`, { data: file(...ROWS), dryRun: false });
    await svc.sync(sunday);
    expect(failures).toBe(2);
    expect((await (await call("GET", "/api/jobs?failed=true")).json()) as JobRunDto[]).toEqual([]);
  });
});
