import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { BudgetAccountDto, BudgetBookingDto, ContractDto, ContractsDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

// A fixed day, so the bookings below stay recent
vi.mock("./routes/goals.ts", async (importOriginal) => ({ ...(await importOriginal<typeof import("./routes/goals.ts")>()), serverToday: () => "2026-06-10" }));

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

const debit = (mandate: string) => `Beitrag EREF: X1 MREF: ${mandate} CRED: DE00ZZZ00000000001 IBAN: DE00 BIC: TESTDEFF`;

describe("contracts", () => {
  let send: (method: string, path: string, body?: unknown) => Promise<Response>;
  let other: (method: string, path: string, body?: unknown) => Promise<Response>;
  const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;
  let account: BudgetAccountDto;
  const book = (date: string, amount: number, counterparty: string, purpose = "") => json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: account.id, date, amount, counterparty, purpose }));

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
    account = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
  });

  it("suggests a recurring debit, takes it over and links new bookings by its mandate", async () => {
    for (const d of ["2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01"]) await book(d, -1999, "Muster Telefon", debit("TEL-1"));
    await book("2026-05-03", -4500, "Muster Markt");
    const first = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect(first.contracts).toEqual([]);
    expect(first.suggestions).toHaveLength(1);
    const s = first.suggestions[0]!;
    expect(s).toMatchObject({ provider: "Muster Telefon", interval: 1, amount: 1999, count: 4, mandateRef: "TEL-1", creditorId: "DE00ZZZ00000000001" });

    expect(s.bookings.map((b) => [b.date, b.amount, b.counterparty])).toEqual([["2026-05-01", -1999, "Muster Telefon"], ["2026-04-01", -1999, "Muster Telefon"], ["2026-03-01", -1999, "Muster Telefon"], ["2026-02-01", -1999, "Muster Telefon"]]);
    const { key, bookingIds, interval, amount, mandateRef, creditorId } = s;
    const created = await send("POST", "/api/budget/contracts", { name: "Handy", kind: "telecom", accountId: account.id, interval, amount, mandateRef, creditorId, bookingIds, suggestionKey: key, noticeMonths: 3, minTermUntil: "2026-12-31", autoRenewMonths: 12 });
    expect(created.status).toBe(201);
    const contract = await json<ContractDto>(Promise.resolve(created));
    expect(contract).toMatchObject({ startDate: "2026-02-01", bookingCount: 4, prices: [{ fromDate: "2026-02-01", amount: 1999 }] });
    expect(contract.status).toMatchObject({ monthly: 1999, yearly: 23988, lastDate: "2026-05-01", nextDue: "2026-06-01", missing: false, priceChange: null });
    expect(contract.status.cancellation).toEqual({ cancelBy: "2026-09-30", endsAt: "2026-12-31", deadline: true, soon: false });

    // A new debit under the mandate is linked; the suggestion is gone
    const june = await book("2026-06-01", -2299, "Muster Telefon", debit("TEL-1"));
    expect(june.contract).toEqual({ id: contract.id, name: "Handy" });
    expect(june.contractSource).toBe("match");
    await book("2026-06-02", -2299, "Muster Telefon", debit("TEL-1"));
    let list = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect(list.suggestions).toEqual([]);
    expect(list.totals).toEqual({ monthly: 1999, yearly: 23988, count: 1 });
    // Two debits at the new price: shown, but the amount waits for confirmation
    expect(list.contracts[0]!.status.priceChange).toEqual({ date: "2026-06-02", from: 1999, to: 2299 });
    const confirmed = await json<ContractDto>(send("POST", `/api/budget/contracts/${contract.id}/price`, { date: "2026-06-01", amount: 2299 }));
    expect(confirmed).toMatchObject({ amount: 2299, status: { priceChange: null }, prices: [{ fromDate: "2026-06-01", amount: 2299 }, { amount: 1999 }] });

    // Unlinked by hand: matching leaves it alone; "auto" hands it back
    expect(await json(send("PUT", `/api/budget/contracts/bookings/${june.id}`, { contractId: null }))).toEqual({ contractId: null, contractSource: "manual" });
    list = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect(list.contracts[0]!.bookingCount).toBe(5);
    expect(await json(send("PUT", `/api/budget/contracts/bookings/${june.id}`, { contractId: null, auto: true }))).toEqual({ contractId: contract.id, contractSource: "match" });

    // Another account sees none of it and cannot touch it
    expect((await json<ContractsDto>(other("GET", "/api/budget/contracts"))).contracts).toEqual([]);
    expect((await other("PUT", `/api/budget/contracts/bookings/${june.id}`, { contractId: null })).status).toBe(404);
    expect((await other("DELETE", `/api/budget/contracts/${contract.id}`)).status).toBe(404);

    // Deleting the contract frees its bookings, the suggestion stays dismissed
    expect((await send("DELETE", `/api/budget/contracts/${contract.id}`)).status).toBe(204);
    const after = await json<BudgetBookingDto[]>(send("GET", "/api/budget/bookings?month=2026-06"));
    expect(after.filter((b) => b.counterparty === "Muster Telefon").map((b) => [b.contract, b.contractSource])).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it("dismisses a suggestion and keeps contracts entered by hand", async () => {
    for (const d of ["2026-03-15", "2026-04-15", "2026-05-15"]) await book(d, -999, "StreamCo");
    const [s] = (await json<ContractsDto>(send("GET", "/api/budget/contracts"))).suggestions;
    expect((await send("POST", "/api/budget/contracts/dismiss", { key: s!.key })).status).toBe(204);
    expect((await json<ContractsDto>(send("GET", "/api/budget/contracts"))).suggestions).toEqual([]);

    const manual = await json<ContractDto>(send("POST", "/api/budget/contracts", { name: "Verein", kind: "membership", amount: 6000, interval: 12, startDate: "2025-09-01" }));
    expect(manual).toMatchObject({ bookingCount: 0, status: { yearly: 6000, monthly: 500, nextDue: "2026-09-01", missing: false } });
    expect((await send("POST", "/api/budget/contracts", { name: "", amount: 1 })).status).toBe(400);
    expect((await send("POST", "/api/budget/contracts", { name: "X", amount: 1, categoryId: "nope" })).status).toBe(404);
    // A year typed with three digits ("0227" for 2027) is refused
    expect((await send("POST", "/api/budget/contracts", { name: "X", amount: 1, minTermUntil: "0227-01-17" })).status).toBe(400);
  });

  it("takes the price history from the bookings, a raise long ago included", async () => {
    for (const d of ["2026-01-02", "2026-02-02", "2026-03-02", "2026-04-01", "2026-05-04", "2026-06-01"]) await book(d, d < "2026-03" ? -8450 : -9375, "Muster Kasse", debit("KV-1"));
    const [s] = (await json<ContractsDto>(send("GET", "/api/budget/contracts"))).suggestions;
    const { key, bookingIds, mandateRef, creditorId } = s!;
    const created = await json<ContractDto>(send("POST", "/api/budget/contracts", { name: "KV", kind: "insurance", interval: 1, amount: 9375, mandateRef, creditorId, bookingIds, suggestionKey: key }));
    expect(created.prices.map(({ fromDate, amount }) => ({ fromDate, amount }))).toEqual([
      { fromDate: "2026-03-02", amount: 9375 },
      { fromDate: "2026-01-02", amount: 8450 },
    ]);
    expect(created.startDate).toBe("2026-01-02");

    // Read again after the history was changed by hand
    await send("DELETE", `/api/budget/contracts/${created.id}/prices/${created.prices[1]!.id}`);
    const rebuilt = await json<ContractDto>(send("POST", `/api/budget/contracts/${created.id}/prices/rebuild`));
    expect(rebuilt.prices).toHaveLength(2);
  });
});
