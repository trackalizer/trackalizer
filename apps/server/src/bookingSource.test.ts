import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { budgetBooking, createDb, runMigrations } from "@trackalizer/db";
import type { BookingSourceBankDto, BookingSourceImportDto, BudgetAccountDto, BudgetImportDto, BudgetImportResultDto } from "@trackalizer/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

// The fake source's host name resolves to a documentation address (no DNS in tests)
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

const TOKEN = "source-token-0123456789"; // gitleaks:allow
const PIN = "s3cret-pin-value";
const IBAN = "DE02120300000000202051";
const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const booking = (date: string, amount: number, counterparty: string, purpose: string) => ({ date, amount, counterparty, counterpartyIban: null, purpose });

interface Fake {
  calls: { method: string; path: string; body: string | null }[];
  bookings: ReturnType<typeof booking>[];
  balance: { amount: number; date: string } | null;
  state: string;
  error: string | null;
  start: Response | null;
}

function fakeSource(fake: Fake) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    fake.calls.push({ method: init?.method ?? "GET", path, body: (init?.body as string | undefined) ?? null });
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${TOKEN}`) return Response.json({ error: "unauthorized" }, { status: 401 });
    if (path === "/v1/accounts") {
      return Response.json([{ id: "vb", name: "Volksbank", prompt: "PIN", locked: false, lastFetch: null, accounts: [{ id: "2", name: "Giro", iban: IBAN }, { id: "3", name: "Other", iban: "DE89370400440532013000" }] }]);
    }
    if (path === "/v1/fetches") return fake.start ?? Response.json({ id: "job-1" }, { status: 202 });
    if (path !== "/v1/fetches/job-1") return Response.json({ error: "unknown_fetch" }, { status: 404 });
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    const done = fake.state === "done";
    return Response.json({ bank: "vb", state: fake.state, error: fake.error, accounts: done ? [{ id: "2", balance: fake.balance, bookings: fake.bookings }, { id: "3", balance: null, bookings: [booking(day(1), -1, "x", "not assigned")] }] : null });
  }) as typeof fetch;
}

async function setup() {
  const db = createDb(":memory:");
  runMigrations(db);
  const fake: Fake = { calls: [], bookings: [], balance: null, state: "done", error: null, start: null };
  const { app } = createApp(db, env, { bookingSourceFetch: fakeSource(fake) });
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://track.example.org" },
    body: JSON.stringify({ email: "source@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
  const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
  const send = (method: string, path: string, body?: unknown) => app.request(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
  const connect = () => send("PUT", "/booking-source/settings", { url: "http://source.example.org:8080", token: TOKEN });
  const account = (input: Record<string, unknown> = {}) => json<BudgetAccountDto>(send("POST", "/budget/accounts", { name: "Giro", kind: "giro", iban: IBAN, openingBalance: 0, ...input }));
  const take = () => json<BookingSourceImportDto>(send("POST", "/booking-source/fetches/job-1/import"));
  const balance = async () => (await json<BudgetAccountDto[]>(send("GET", "/budget/accounts")))[0]!.balance;
  return { db, app, fake, send, json, connect, account, take, balance };
}

const csv = (rows: string[]) => Buffer.from(["Datum;Betrag;Name;Zweck", ...rows].join("\n")).toString("base64");
const mapping = { dateFormat: "dmy", decimal: "comma", date: "Datum", amount: "Betrag", counterparty: ["Name"], purpose: ["Zweck"] };

describe("booking source", () => {
  it("keeps the token write-only and asks for a new one at a new address", async () => {
    const { db, send, json, connect, app } = await setup();
    expect((await app.request("/api/booking-source/settings")).status).toBe(401);
    expect(await json(send("GET", "/booking-source/banks"))).toEqual({ error: "booking_source_not_configured" });
    expect(await json(connect())).toEqual({ url: "http://source.example.org:8080", hasToken: true, tokenHint: "…6789" });
    expect(JSON.stringify(db.$client.prepare("select value from user_setting").all())).not.toContain(TOKEN);
    expect(await json(send("PUT", "/booking-source/settings", { url: "http://elsewhere.example.org" }))).toEqual({ error: "booking_source_token_required" });
  });

  it("assigns the source's accounts by IBAN and refuses a bank without one", async () => {
    const { send, json, connect, account } = await setup();
    await connect();
    expect(await json(send("POST", "/booking-source/fetches", { bank: "vb", secret: PIN }))).toEqual({ error: "booking_source_no_account" });
    const a = await account();
    const [bank] = await json<BookingSourceBankDto[]>(send("GET", "/booking-source/banks"));
    expect(bank!.accounts.map((x) => x.accountId)).toEqual([a.id, null]);
  });

  it("passes the PIN on once and keeps it nowhere", async () => {
    const { db, fake, send, connect, account } = await setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await connect();
    await account();
    const res = await send("POST", "/booking-source/fetches", { bank: "vb", secret: PIN });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ id: "job-1" });
    const withPin = fake.calls.filter((c) => c.body?.includes(PIN));
    expect(withPin).toHaveLength(1);
    expect(JSON.parse(withPin[0]!.body!)).toEqual({ bank: "vb", from: day(89), secret: PIN });
    expect(fake.calls.some((c) => c.path.includes(PIN))).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toContain(PIN);
    log.mockRestore();
    expect(db.$client.serialize().includes(Buffer.from(PIN))).toBe(false);
  });

  it("passes on state and errors, never following a redirect", async () => {
    const { fake, send, json, connect, account } = await setup();
    await connect();
    await account();
    fake.state = "waiting_approval";
    expect(await json(send("GET", "/booking-source/fetches/job-1"))).toEqual({ state: "waiting_approval", error: null });
    expect(await json(send("POST", "/booking-source/fetches/job-1/import"))).toEqual({ error: "booking_source_not_done" });
    Object.assign(fake, { state: "failed", error: "pin_rejected" });
    expect(await json(send("GET", "/booking-source/fetches/job-1"))).toEqual({ state: "failed", error: "booking_source_pin_rejected" });
    fake.error = "something new";
    expect(await json(send("GET", "/booking-source/fetches/job-1"))).toEqual({ state: "failed", error: "booking_source_failed" });
    expect(await json(send("GET", "/booking-source/fetches/gone"))).toEqual({ error: "booking_source_fetch_gone" });
    fake.start = Response.json({ error: "bank_locked" }, { status: 423 });
    expect(await json(send("POST", "/booking-source/fetches", { bank: "vb", secret: PIN }))).toEqual({ error: "booking_source_bank_locked" });
    fake.start = new Response(null, { status: 307, headers: { location: "http://evil.example.org/" } });
    const before = fake.calls.length;
    expect(await json(send("POST", "/booking-source/fetches", { bank: "vb", secret: PIN }))).toEqual({ error: "booking_source_unreachable" });
    expect(fake.calls.slice(before).filter((c) => c.body?.includes(PIN))).toHaveLength(1);
  });

  it("adds bookings once, sets the first opening balance and can be undone", async () => {
    const { fake, send, json, connect, account, take, balance } = await setup();
    await connect();
    const a = await account();
    fake.bookings = [booking(day(3), -420, "Bakery", "Card 1"), booking(day(3), -420, "Bakery", "Card 1"), booking(day(2), 100_000, "Employer", "Salary"), booking(day(2), 0, "Bank", "Info")];
    fake.balance = { amount: 150_000, date: day(1) };
    const first = await take();
    expect(first.accounts).toHaveLength(1);
    expect(first.accounts[0]).toMatchObject({ accountId: a.id, added: 3, duplicates: 0, difference: 0 });
    expect(await balance()).toBe(150_000);
    // Again: nothing twice, no empty import
    expect((await take()).accounts[0]).toMatchObject({ added: 0, duplicates: 3, difference: 0, importId: null });
    // A third one that day and a balance that does not add up
    fake.bookings.push(booking(day(3), -420, "Bakery", "Card 1"));
    fake.balance = { amount: 149_000, date: day(1) };
    const third = (await take()).accounts[0]!;
    expect(third).toMatchObject({ added: 1, duplicates: 3, difference: -580 });
    expect((await json<BudgetImportDto[]>(send("GET", `/budget/accounts/${a.id}/imports`))).map((i) => [i.format, i.fileName, i.added]).sort()).toEqual([["source", "Volksbank", 1], ["source", "Volksbank", 3]]);
    expect((await send("DELETE", `/budget/imports/${third.importId}`)).status).toBe(204);
    expect(await balance()).toBe(150_000);
  });

  it("does not add twice what a CSV file worded differently, in either order", async () => {
    const { db, fake, send, json, connect, account, take } = await setup();
    await connect();
    const a = await account({ openingBalance: 1000 });
    const german = (d: string) => d.split("-").reverse().join(".");
    const load = (rows: string[]) => json<BudgetImportResultDto>(send("POST", `/budget/accounts/${a.id}/import`, { data: csv(rows), mapping, dryRun: false }));
    expect(await load([`${german(day(5))};-4,20;Bakery;Card payment 1`])).toMatchObject({ status: "ok", added: 1 });
    // Two on that day at the bank, one of them known under another text
    fake.bookings = [booking(day(5), -420, "BAKERY LTD", "other text"), booking(day(5), -420, "Bakery", "Card payment 1"), booking(day(4), -999, "Shop", "abc")];
    expect((await take()).accounts[0]).toMatchObject({ added: 2, duplicates: 1, difference: null });
    expect(await load([`${german(day(5))};-4,20;Bakery;Card payment 1`, `${german(day(5))};-4,20;Bakery;Card payment 2`, `${german(day(4))};-9,99;SHOP;xyz`, `${german(day(2))};-1,00;New;one`])).toMatchObject({ added: 1, duplicates: 3 });
    expect(db.select().from(budgetBooking).all().map((b) => b.amount).sort()).toEqual([-100, -420, -420, -999].sort());
  });
});
