import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { BudgetAccountDto, BudgetBookingDto, BudgetNetWorthDto, PendingOrdersSyncDto, PortfolioDto, PortfolioTxDto } from "@trackalizer/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});
const IBAN = "DE02120300000000202051";
const DEPOT = "512345678";
const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const german = (d: string) => d.split("-").reverse().join(".");
const BOOKED = day(2);
const full = (order: string) =>
  `Depot 0${DEPOT} Wertp.Abrechn. ${german(day(4))} 00000${order} WKN A12CX1 Gesch.Art KV VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58 Ihr Fondssparplan Preis 125,12500000 EUR Stück 3,9960`;
const statement = (order: string, depot = DEPOT) => ({
  id: Number(order.slice(-4)),
  title: "Abrechnung",
  created: day(4),
  content: `Depotnummer ${depot}\nAuftragsnummer ${order.slice(0, 6)}/${order.slice(6, 8)}.${order.slice(8)}\nWertpapier Abrechnung Kauf\nStück 3,996 VANGUARD FTSE DEV.WORLD IE00BKX55T58 (A12CX1)\nAusführungskurs 125,13 EUR\nKurswert 500,00- EUR\nProvision 1,50- EUR\nAusmachender Betrag 501,50- EUR\n`,
});

async function setup(paperless: { docs: ReturnType<typeof statement>[]; down?: boolean }) {
  const db = createDb(":memory:");
  runMigrations(db);
  // Two savings plans of the same amount on one day, cut off as the bank delivers them
  const bookings = ["1711442700", "1711442800"].map((o) => ({ date: BOOKED, amount: -50150, counterparty: "DKB AG", counterpartyIban: null, purpose: full(o).slice(0, 140).trim() }));
  const queries: URL[] = [];
  const { app, depotOrders } = createApp(db, env, {
    bookingSourceFetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === "/v1/accounts") return Response.json([{ id: "b", name: "Bank", prompt: "PIN", locked: false, lastFetch: null, accounts: [{ id: "2", name: "Giro", iban: IBAN }] }]);
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return Response.json({ bank: "b", state: "done", error: null, accounts: [{ id: "2", balance: null, bookings }] });
    }) as typeof fetch,
    paperlessFetch: (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      queries.push(url);
      if (paperless.down) return new Response("", { status: 503 });
      return Response.json({ count: paperless.docs.length, next: null, results: paperless.docs });
    }) as typeof fetch,
  });
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://track.example.org" },
    body: JSON.stringify({ email: "orders@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
  const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
  const send = (method: string, path: string, body?: unknown) => app.request(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
  const giro = await json<BudgetAccountDto>(send("POST", "/budget/accounts", { name: "Giro", kind: "giro", iban: IBAN, openingBalance: 200_000 }));
  await send("POST", "/budget/portfolios", { name: "Depot", broker: "dkb", accountNumber: DEPOT });
  expect((await send("POST", "/budget/rules", { purposeText: "Wertp.Abrechn", transfer: true })).status).toBe(201);
  await send("PUT", "/booking-source/settings", { url: "http://source.example.org:8080", token: "source-token-0123456789" }); // gitleaks:allow
  await send("PUT", "/paperless/settings", { url: "https://paperless.example.org", token: "paperless-token-0123456789" }); // gitleaks:allow
  const take = async () => expect((await send("POST", "/booking-source/fetches/job-1/import")).status).toBe(200);
  const depot = async () => (await json<PortfolioDto[]>(send("GET", "/budget/portfolios")))[0]!;
  const buys = async () => json<PortfolioTxDto[]>(send("GET", `/budget/portfolios/${(await depot()).id}/transactions`));
  const worth = async () => (await json<BudgetNetWorthDto>(send("GET", `/budget/networth?month=${day(0).slice(0, 7)}&months=1`))).current;
  const list = async () => json<BudgetBookingDto[]>(send("GET", `/budget/bookings?accountId=${giro.id}`));
  const sync = () => json<PendingOrdersSyncDto>(send("POST", "/paperless/orders/sync"));
  return { send, json, giro, take, depot, buys, worth, list, sync, queries, depotOrders };
}

describe("orders waiting for their statement", () => {
  it("wait outside the depot's figures, but keep the net worth", async () => {
    const t = await setup({ docs: [], down: true });
    await t.take();
    const d = await t.depot();
    expect(d.pending).toMatchObject([{ type: "buy", isin: "IE00BKX55T58", amount: -50150, date: BOOKED }, { amount: -50150 }]);
    expect(d).toMatchObject({ holdings: [], value: 0, transactions: 0 });
    expect(await t.buys()).toEqual([]);
    expect(await t.worth()).toMatchObject({ portfolios: 100_300, net: 200_000 });
  });

  it("are completed from Paperless after the fetch, each from its own statement", async () => {
    const paperless = { docs: [statement("1711442700"), statement("1711442800", "999999999")] };
    const t = await setup(paperless);
    await t.take();
    // The second statement belongs to another depot
    expect((await t.depot()).pending).toHaveLength(1);
    expect(await t.buys()).toMatchObject([{ type: "buy", shares: 3_996_000, amount: -50000, fee: 150 }]);
    expect(t.queries.at(-1)!.searchParams.get("content__icontains")).toBe("Wertpapier Abrechnung Kauf");
    // The rule's transfer gets the fee split off, as with a CSV import
    const done = (await t.list()).find((b) => b.purpose.includes("Stück"))!;
    expect(done.splits.map((s) => [s.transfer, s.amount])).toEqual([[true, -50000], [false, -150]]);
    expect(await t.sync()).toEqual({ completed: 0, pending: 1 });
    // Later, by the daily run
    paperless.docs = [statement("1711442800")];
    await t.depotOrders.syncAll();
    expect((await t.depot()).pending).toEqual([]);
    expect(await t.buys()).toHaveLength(2);
    // Fetched again: nothing doubled, nothing cut off again
    await t.take();
    expect(await t.list()).toHaveLength(2);
    expect((await t.depot()).pending).toEqual([]);
  });

  it("are completed by the CSV export without being added again", async () => {
    const t = await setup({ docs: [] });
    await t.take();
    const rows = ["Datum;Betrag;Name;Zweck", ...["1711442700", "1711442800"].map((o) => `${german(BOOKED)};-501,50;DKB AG;${full(o)}`)];
    const input = { fileName: "giro.csv", data: Buffer.from(rows.join("\n")).toString("base64"), mapping: { dateFormat: "dmy", decimal: "comma", date: "Datum", amount: "Betrag", counterparty: ["Name"], purpose: ["Zweck"] } };
    expect(await t.json(t.send("POST", `/budget/accounts/${t.giro.id}/import`, { ...input, dryRun: true }))).toMatchObject({ added: 0, duplicates: 2 });
    expect((await t.depot()).pending).toHaveLength(2);
    expect(await t.json(t.send("POST", `/budget/accounts/${t.giro.id}/import`, { ...input, dryRun: false }))).toMatchObject({ added: 0, duplicates: 2 });
    expect((await t.depot()).pending).toEqual([]);
    expect(await t.buys()).toMatchObject([{ shares: 3_996_000, fee: 150 }, { shares: 3_996_000, fee: 150 }]);
  });

  it("reports a Paperless that does not answer only when asked by hand", async () => {
    const t = await setup({ docs: [], down: true });
    await t.take();
    expect((await t.send("POST", "/paperless/orders/sync")).status).toBeGreaterThanOrEqual(400);
    await expect(t.depotOrders.syncAll()).resolves.toBeUndefined();
  });
});
