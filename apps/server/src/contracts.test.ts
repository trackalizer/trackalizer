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
    expect(list.dismissed).toEqual([]); // taken over, not hidden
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
    // Without a mandate the counterparty alone is too weak: an amount range keeps other payments out
    expect(s).toMatchObject({ counterpartyText: "streamco", amountMin: 799, amountMax: 1199 });
    expect((await send("POST", "/api/budget/contracts/dismiss", { key: s!.key })).status).toBe(204);
    const hidden = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect(hidden.suggestions).toEqual([]);
    expect(hidden.dismissed.map((x) => x.key)).toEqual([s!.key]);
    // Another account restores nothing here
    await other("POST", "/api/budget/contracts/restore", { key: s!.key });
    expect((await json<ContractsDto>(send("GET", "/api/budget/contracts"))).dismissed).toHaveLength(1);
    expect((await send("POST", "/api/budget/contracts/restore", { key: s!.key })).status).toBe(204);
    const back = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect([back.suggestions.map((x) => x.key), back.dismissed]).toEqual([[s!.key], []]);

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

  it("finds the contracts of a collective debit from its split parts", async () => {
    // One mandate for two contracts: a monthly one alone, and both together each quarter, split by hand
    const months = ["2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
    for (const m of months) {
      const quarter = ["2025-09", "2025-12", "2026-03", "2026-06"].includes(m);
      const body = quarter
        ? { amount: -12500, purpose: `11-111 Hausrat 45,00E / 22-222 Rente 80,00E ${debit("SAMMEL-1")}`, splits: [{ categoryId: null, amount: -4500, note: "11-111 Hausrat" }, { categoryId: null, amount: -8000, note: "22-222 Rente" }] }
        : { amount: -8000, purpose: `22-222 Rente ${debit("SAMMEL-1")}` };
      expect((await send("POST", "/api/budget/bookings", { accountId: account.id, date: `${m}-01`, counterparty: "Muster Versicherung", ...body })).status).toBe(201);
    }
    const { suggestions } = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect(suggestions.map((s) => [s.name, s.interval, s.amount, s.count, s.mandateRef, s.purposeText])).toEqual([
      ["22-222 Rente", 1, 8000, 11, "SAMMEL-1", "22-222 rente"],
      ["11-111 Hausrat", 3, 4500, 4, "SAMMEL-1", "11-111 hausrat"],
    ]);
    const [rente, hausrat] = suggestions as [ContractsDto["suggestions"][number], ContractsDto["suggestions"][number]];
    expect(rente.bookingIds).toHaveLength(7);
    expect(rente.bookings.filter((b) => b.splitId)).toHaveLength(4);
    expect(hausrat.bookingIds).toEqual([]);

    const take = (s: typeof rente, name: string) => {
      const { key, bookingIds, interval, amount, mandateRef, creditorId, purposeText } = s;
      return json<ContractDto>(send("POST", "/api/budget/contracts", { name, interval, amount, mandateRef, creditorId, purposeText, bookingIds, suggestionKey: key }));
    };
    const h = await take(hausrat, "Hausrat");
    expect(h).toMatchObject({ bookingCount: 4, startDate: "2025-09-01", status: { monthly: 1500, nextDue: "2026-09-01", missing: false } });
    expect(h.bookings.every((b) => b.splitId && b.amount === -4500)).toBe(true);
    const r = await take(rente, "Rente");
    expect(r).toMatchObject({ bookingCount: 11, status: { monthly: 8000, priceChange: null } });
    expect((await json<ContractsDto>(send("GET", "/api/budget/contracts"))).suggestions).toEqual([]);

    // The booking list names the contract of each part
    const june = (await json<BudgetBookingDto[]>(send("GET", "/api/budget/bookings?month=2026-06"))).find((b) => b.amount === -12500)!;
    expect(june.contract).toBeNull();
    expect(june.splits.map((s) => s.contract?.name)).toEqual(["Hausrat", "Rente"]);

    // Linked by hand, the whole booking counts and its parts no longer
    await send("PUT", `/api/budget/contracts/bookings/${june.id}`, { contractId: r.id });
    const after = await json<ContractsDto>(send("GET", "/api/budget/contracts"));
    expect(after.contracts.find((c) => c.name === "Hausrat")!.bookingCount).toBe(3);
    expect(after.contracts.find((c) => c.name === "Rente")!.bookings[0]).toMatchObject({ date: "2026-06-01", amount: -12500 });
  });

  it("plans a price for later and lists a contract's bookings", async () => {
    for (const d of ["2026-03-15", "2026-04-15", "2026-05-15"]) await book(d, -999, "StreamCo");
    const [s] = (await json<ContractsDto>(send("GET", "/api/budget/contracts"))).suggestions;
    const { key, bookingIds, counterpartyText, amountMin, amountMax } = s!;
    const created = await json<ContractDto>(send("POST", "/api/budget/contracts", { name: "Stream", interval: 1, amount: 999, counterpartyText, amountMin, amountMax, bookingIds, suggestionKey: key }));

    // A cheaper first year: from December the full price, outside the range found so far
    const planned = await json<ContractDto>(send("POST", `/api/budget/contracts/${created.id}/price`, { date: "2026-12-01", amount: 1999 }));
    expect(planned).toMatchObject({ amount: 999, amountMin: 799, amountMax: 2399, status: { monthly: 999, upcomingPrice: { date: "2026-12-01", from: 999, to: 1999, soon: false } } });
    expect(planned.status.yearly).toBeGreaterThan(999 * 12);

    // A price from a day already past applies at once
    const now = await json<ContractDto>(send("POST", `/api/budget/contracts/${created.id}/price`, { date: "2026-06-01", amount: 1099 }));
    expect(now).toMatchObject({ amount: 1099, status: { upcomingPrice: { to: 1999 } } });

    // Reading the history from the bookings keeps the planned price
    const rebuilt = await json<ContractDto>(send("POST", `/api/budget/contracts/${created.id}/prices/rebuild`));
    expect(rebuilt.prices[0]).toMatchObject({ fromDate: "2026-12-01", amount: 1999 });
    expect(rebuilt.status.upcomingPrice).toMatchObject({ date: "2026-12-01", to: 1999 });

    // Several announced raises stay side by side; the same day again replaces its price
    await send("POST", `/api/budget/contracts/${created.id}/price`, { date: "2027-12-01", amount: 2299 });
    const raised = await json<ContractDto>(send("POST", `/api/budget/contracts/${created.id}/price`, { date: "2027-12-01", amount: 2199 }));
    expect(raised.prices.filter((p) => p.fromDate > "2026-06-10").map((p) => [p.fromDate, p.amount])).toEqual([
      ["2027-12-01", 2199],
      ["2026-12-01", 1999],
    ]);
    expect(raised.status.upcomingPrice).toMatchObject({ date: "2026-12-01", to: 1999 });

    // A price added to the history before the current one leaves the amount alone
    const older = await json<ContractDto>(send("POST", `/api/budget/contracts/${created.id}/price`, { date: "2026-01-01", amount: 899 }));
    expect(older.amount).toBe(1099);

    const listed = await json<BudgetBookingDto[]>(send("GET", `/api/budget/bookings?contractId=${created.id}`));
    expect(listed.map((b) => b.date)).toEqual(["2026-05-15", "2026-04-15", "2026-03-15"]);
  });

  it("lets a debit settle or replace the price planned for its payment", async () => {
    const yearly = async (mandate: string) => {
      await book("2025-06-02", -48000, "Muster Tierversicherung", debit(mandate));
      return json<ContractDto>(send("POST", "/api/budget/contracts", { name: mandate, interval: 12, amount: 48000, mandateRef: mandate, creditorId: "DE00ZZZ00000000001" }));
    };
    const contractOf = async (id: string) => (await json<ContractsDto>(send("GET", "/api/budget/contracts"))).contracts.find((c) => c.id === id)!;
    const prices = (c: ContractDto) => c.prices.map((p) => [p.fromDate, p.amount, p.source]);

    // Debited at the planned amount two days late: the planned price becomes that debit's price
    const late = await yearly("TIER-A");
    await send("POST", `/api/budget/contracts/${late.id}/price`, { date: "2026-06-01", amount: 52000 });
    await book("2026-06-03", -52000, "Muster Tierversicherung", debit("TIER-A"));
    const settled = await contractOf(late.id);
    expect(prices(settled)).toEqual([
      ["2026-06-03", 52000, "booking"],
      ["2025-06-02", 48000, "booking"],
    ]);
    expect(settled).toMatchObject({ amount: 52000, status: { priceChange: null, upcomingPrice: null } });

    // Debited early at another amount: confirming it replaces the planned price, which no longer takes over
    const early = await yearly("TIER-B");
    await send("POST", `/api/budget/contracts/${early.id}/price`, { date: "2026-06-15", amount: 52000 });
    await book("2026-06-08", -53000, "Muster Tierversicherung", debit("TIER-B"));
    const asked = await contractOf(early.id);
    expect(asked.status.priceChange).toEqual({ date: "2026-06-08", from: 48000, to: 53000 });
    await send("POST", `/api/budget/contracts/${early.id}/price`, { date: "2026-06-08", amount: 53000, fromBooking: true });
    const confirmed = await contractOf(early.id);
    expect(prices(confirmed)).toEqual([
      ["2026-06-08", 53000, "booking"],
      ["2025-06-02", 48000, "booking"],
    ]);
    expect(confirmed).toMatchObject({ amount: 53000, status: { priceChange: null, upcomingPrice: null } });

    // Prices entered by hand: a later one is planned, an earlier one without a debit stays by hand;
    // a price added by hand replaces no planned one
    await send("POST", `/api/budget/contracts/${early.id}/price`, { date: "2027-06-15", amount: 56000 });
    const manual = await json<ContractDto>(send("POST", `/api/budget/contracts/${early.id}/price`, { date: "2024-06-01", amount: 45000 }));
    expect(prices(manual)).toEqual([
      ["2027-06-15", 56000, "planned"],
      ["2026-06-08", 53000, "booking"],
      ["2025-06-02", 48000, "booking"],
      ["2024-06-01", 45000, "manual"],
    ]);
  });
});

