import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import { parseMoney, type ContactDto, type LedgerDetailDto, type LedgerDto } from "@trackalizer/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

/** The server's day as the routes see it (null = the real one); tests move it with their `?today=`. */
const clock = vi.hoisted(() => ({ day: null as string | null }));
vi.mock("./routes/goals.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./routes/goals.ts")>();
  return { ...actual, serverToday: () => clock.day ?? actual.serverToday() };
});
afterEach(() => {
  clock.day = null;
});

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

async function setup(email = "ledger@example.com") {
  const db = createDb(":memory:");
  runMigrations(db);
  const { app } = createApp(db, env);
  const client = (cookie: string) => {
    const headers = { cookie, "content-type": "application/json", origin: "https://track.example.org" };
    const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
    const send = (method: string, path: string, body?: unknown) =>
      app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { get, send };
  };
  const auth = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org", ...headers },
      body: JSON.stringify(body),
    });
  const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
  const admin = client(cookieOf(await auth("/api/auth/sign-up/email", { email, password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" })));
  /** A second account, created by the admin (sign-up is closed after the first). */
  const signUp = async (mail: string) => {
    await admin.send("POST", "/api/auth/admin/create-user", { email: mail, password: "another-secure-password", name: "Other" });
    return client(cookieOf(await auth("/api/auth/sign-in/email", { email: mail, password: "another-secure-password" })));
  };
  return { ...admin, signUp };
}

const weekly = { freq: "weekly", interval: 1, byDay: ["TH"], until: null, count: null };

describe("open items", () => {
  it("books due entries up to the server's day, not to a day the client made up", async () => {
    const { get, send } = await setup();
    const { id } = (await (await send("POST", "/api/ledgers", { name: "Anna", contactId: null })).json()) as LedgerDetailDto;
    await send("POST", `/api/ledgers/${id}/charges`, { kind: "charge", description: "Putzen", amount: 4500, start: "2026-10-01", recurrence: weekly });
    const plain = (await get<LedgerDetailDto>(`/api/ledgers/${id}`)).entries.length;
    for (const day of ["9999-12-31", "2099-01-01"]) {
      expect((await get<LedgerDetailDto>(`/api/ledgers/${id}?today=${day}`)).entries, day).toHaveLength(plain);
      expect((await get<LedgerDto[]>(`/api/ledgers?today=${day}`))[0]!.balance, day).toBe(plain * 4500);
    }
  });

  it("books due recurring entries once, keeps deleted ones deleted and sums the balance", async () => {
    const { get, send } = await setup();
    const contact = (await (await send("POST", "/api/contacts", { firstName: "Anna", lastName: "Hilfe" })).json()) as ContactDto;
    const created = (await (await send("POST", "/api/ledgers", { name: "Anna", contactId: contact.id })).json()) as LedgerDetailDto;
    expect(created).toMatchObject({ name: "Anna", contactName: "Anna Hilfe", balance: 0, currency: "EUR" });
    const id = created.id;

    // Cleaning every Thursday 45 €, laundry fee monthly on the 1st 20 €, from 1 October
    expect((await send("POST", `/api/ledgers/${id}/charges`, { kind: "charge", description: "Putzen", amount: 4500, start: "2026-10-01", recurrence: weekly })).status).toBe(201);
    await send("POST", `/api/ledgers/${id}/charges`, {
      kind: "charge",
      description: "Wäsche",
      amount: 2000,
      start: "2026-10-01",
      recurrence: { freq: "monthly", interval: 1, byDay: [], until: null, count: null },
    });
    // Saturday shopping for her, and a payment
    await send("POST", `/api/ledgers/${id}/entries`, { date: "2026-10-10", kind: "purchase", description: "Rewe", amount: -3250 });
    await send("POST", `/api/ledgers/${id}/entries`, { date: "2026-10-31", kind: "payment", amount: -20000 });

    // Up to 15 Oct: Thursdays 1, 8, 15 Oct + 1 Oct laundry
    let d = await get<LedgerDetailDto>(`/api/ledgers/${id}?today=${(clock.day = "2026-10-15")}`);
    expect(d.entries.filter((e) => e.chargeId).map((e) => e.date)).toEqual(["2026-10-15", "2026-10-08", "2026-10-01", "2026-10-01"]);
    expect(d.balance).toBe(3 * 4500 + 2000 - 3250 - 20000);
    // Running balance: newest first, the last entry's balance is the total
    expect(d.entries[0]!.balance).toBe(d.balance);
    expect(d.charges.map((c) => c.nextDue)).toEqual(["2026-10-22", "2026-11-01"]);

    // Cleaning cancelled on 8 Oct: delete the booking; it must not come back
    const cancelled = d.entries.find((e) => e.date === "2026-10-08")!;
    expect((await send("DELETE", `/api/ledgers/${id}/entries/${cancelled.id}`)).status).toBe(204);
    d = await get<LedgerDetailDto>(`/api/ledgers/${id}?today=${(clock.day = "2026-10-16")}`);
    expect(d.entries.some((e) => e.date === "2026-10-08")).toBe(false);

    // Price rise from now on: already booked entries keep 45 €
    const cleaning = d.charges.find((c) => c.description === "Putzen")!;
    await send("PUT", `/api/ledgers/${id}/charges/${cleaning.id}`, { kind: "charge", description: "Putzen", amount: 5000, start: "2026-10-01", recurrence: weekly });
    const list = await get<LedgerDto[]>(`/api/ledgers?today=${(clock.day = "2026-11-05")}`);
    // Booked up to 16 Oct: 1 and 15 Oct à 45; after that 22, 29 Oct and 5 Nov à 50; laundry 1 Oct + 1 Nov
    expect(list[0]!.balance).toBe(2 * 4500 + 3 * 5000 + 2 * 2000 - 3250 - 20000);
    expect(list[0]!.nextDue).toBe("2026-11-12");

    // Deleting a recurring entry keeps its bookings
    await send("DELETE", `/api/ledgers/${id}/charges/${cleaning.id}`);
    d = await get<LedgerDetailDto>(`/api/ledgers/${id}?today=${(clock.day = "2026-11-20")}`);
    expect(d.charges).toHaveLength(1);
    expect(d.entries.filter((e) => e.kind === "charge" && e.chargeId === null)).toHaveLength(5);
  });

  it("starts over when an unbooked recurring entry gets an earlier start", async () => {
    const { get, send } = await setup();
    const { id } = (await (await send("POST", "/api/ledgers", { name: "Bob" })).json()) as LedgerDetailDto;
    const res = await send("POST", `/api/ledgers/${id}/charges`, { kind: "payment", description: "Dauerauftrag", amount: 10000, start: "2026-12-01", recurrence: { ...weekly, freq: "monthly", byDay: [] } });
    const { id: chargeId } = (await res.json()) as { id: string };
    expect((await get<LedgerDetailDto>(`/api/ledgers/${id}?today=${(clock.day = "2026-11-10")}`)).entries).toHaveLength(0);
    await send("PUT", `/api/ledgers/${id}/charges/${chargeId}`, { kind: "payment", description: "Dauerauftrag", amount: 10000, start: "2026-10-01", recurrence: { ...weekly, freq: "monthly", byDay: [] } });
    const d = await get<LedgerDetailDto>(`/api/ledgers/${id}?today=${(clock.day = "2026-11-10")}`);
    expect(d.entries.map((e) => [e.date, e.amount])).toEqual([
      ["2026-11-01", -10000],
      ["2026-10-01", -10000],
    ]);
  });

  it("rejects invalid input and other users' ledgers and contacts", async () => {
    const { send, signUp } = await setup();
    const { id } = (await (await send("POST", "/api/ledgers", { name: "Anna" })).json()) as LedgerDetailDto;
    expect((await send("POST", `/api/ledgers/${id}/entries`, { date: "2026-10-10", kind: "payment", amount: 0 })).status).toBe(400);
    expect((await send("POST", `/api/ledgers/${id}/charges`, { kind: "charge", description: "x", amount: 100, start: "2026-10-01", recurrence: { ...weekly, freq: "daily" } })).status).toBe(400);
    const other = await signUp("other@example.com");
    expect((await other.send("GET", `/api/ledgers/${id}`)).status).toBe(404);
    expect((await other.send("POST", `/api/ledgers/${id}/entries`, { date: "2026-10-10", kind: "payment", amount: -100 })).status).toBe(404);
    expect((await other.get<LedgerDto[]>("/api/ledgers"))).toEqual([]);
    const contact = (await (await send("POST", "/api/contacts", { firstName: "X" })).json()) as ContactDto;
    expect((await other.send("POST", "/api/ledgers", { name: "Y", contactId: contact.id })).status).toBe(404);
  });
});

describe("parseMoney", () => {
  it("reads German and English numbers", () => {
    expect(parseMoney("12,50")).toBe(1250);
    expect(parseMoney("12.5")).toBe(1250);
    expect(parseMoney("-3")).toBe(-300);
    expect(parseMoney("1.234,56 €")).toBe(123456);
    expect(parseMoney("1,234.56")).toBe(123456);
    expect(parseMoney("0,05")).toBe(5);
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("1,2,3")).toBeNull();
  });
});
