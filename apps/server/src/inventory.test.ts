import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { BudgetAssetDto, BudgetBookingDto, CalendarDto, InventoryBookingCandidateDto, InventoryDetailDto, InventoryItemDto, OccurrenceDto } from "@trackalizer/shared";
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

// Host names of the fake Paperless resolve to a documentation address (no DNS in tests)
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

async function setup(paperlessFetch?: typeof fetch) {
  const db = createDb(":memory:");
  runMigrations(db);
  const { app } = createApp(db, env, { paperlessFetch });
  const base = { "content-type": "application/json", origin: "https://track.example.org" };
  const auth = (path: string, body: unknown) => app.request(path, { method: "POST", headers: base, body: JSON.stringify(body) });
  const client = (cookie: string) => {
    const headers = { ...base, cookie };
    const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
    const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
    return { get, send, json };
  };
  const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
  const admin = client(cookieOf(await auth("/api/auth/sign-up/email", { email: "inv@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" })));
  /** A second account, created by the admin (sign-up is closed after the first). */
  const other = async () => {
    await admin.send("POST", "/api/auth/admin/create-user", { email: "b@example.com", password: "another-secure-password", name: "Other" });
    return client(cookieOf(await auth("/api/auth/sign-in/email", { email: "b@example.com", password: "another-secure-password" })));
  };
  return { ...admin, other };
}

const T = "?today=2026-12-02";
const mower = { name: "Robot mower", category: "Garden", manufacturer: "Husqvarna", model: "Automower 305", serialNumber: "SN-123", purchaseDate: "2025-03-31", price: 89900, shop: "Garden shop" };

describe("inventory", () => {
  it("computes the legal warranty and guarantee and marks cover ending soon", async () => {
    clock.day = "2026-12-02";
    const { send, json, get } = await setup();
    const item = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { ...mower, guaranteeUntil: "2027-01-15" }));
    expect(item.legalWarrantyMonths).toBe(24);
    // 31 March + 24 months, minus a day
    expect(item.legalWarrantyEnd).toBe("2027-03-30");
    expect(item.coveredUntil).toBe("2027-03-30");
    expect(item.coverEndsSoon).toBe(false);
    const soon = await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}?today=${(clock.day = "2027-02-01")}`, { ...mower, guaranteeUntil: "2027-01-15" }));
    expect(soon.coverEndsSoon).toBe(true);
    // Bought used from a private person: no legal warranty
    clock.day = "2026-12-02";
    const used = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { name: "Drill", purchaseDate: "2026-01-01", legalWarrantyMonths: null }));
    expect(used.legalWarrantyEnd).toBeNull();
    expect(used.coveredUntil).toBeNull();
    const list = await get<InventoryItemDto[]>(`/api/inventory${T}`);
    expect(list.map((i) => i.name)).toEqual(["Drill", "Robot mower"]);
    // Sold ones go last and lose the mark
    await send("PUT", `/api/inventory/${used.id}${T}`, { name: "Drill", status: "sold", statusDate: "2026-11-30" });
    expect((await get<InventoryItemDto[]>(`/api/inventory${T}`)).map((i) => i.name)).toEqual(["Robot mower", "Drill"]);
  });

  it("follows a repeating task with the next one and keeps history with costs", async () => {
    const { send, json } = await setup();
    const item = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, mower));
    let d = await json<InventoryDetailDto>(send("POST", `/api/inventory/${item.id}/tasks${T}`, { title: "Replace blades", dueDate: "2026-11-01", intervalMonths: 3 }));
    expect(d.tasks).toEqual([expect.objectContaining({ title: "Replace blades", overdue: true })]);
    expect(d.nextTask?.title).toBe("Replace blades");
    d = await json<InventoryDetailDto>(send("POST", `/api/inventory/${item.id}/tasks/${d.tasks[0]!.id}/done${T}`, { date: "2026-12-01", cost: 1999 }));
    expect(d.tasks).toEqual([expect.objectContaining({ title: "Replace blades", dueDate: "2027-03-01", overdue: false })]);
    expect(d.history).toEqual([expect.objectContaining({ doneAt: "2026-12-01", cost: 1999 })]);
    // A repair entered as done, without a due day
    d = await json<InventoryDetailDto>(send("POST", `/api/inventory/${item.id}/tasks${T}`, { title: "Battery replaced", doneAt: "2026-06-10", cost: 12900 }));
    expect(d.history.map((h) => h.title)).toEqual(["Replace blades", "Battery replaced"]);
    expect(d.historyCost).toBe(14899);
    const doneId = d.history[0]!.id;
    expect((await send("POST", `/api/inventory/${item.id}/tasks/${doneId}/done${T}`, { date: "2026-12-02" })).status).toBe(409);
    expect((await send("POST", `/api/inventory/${item.id}/tasks${T}`, { title: "Nothing" })).status).toBe(400);
  });

  it("links Paperless documents once each", async () => {
    const { send, json, get } = await setup();
    const item = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, mower));
    const d = await json<InventoryDetailDto>(send("POST", `/api/inventory/${item.id}/documents`, { paperlessId: 412, role: "invoice", title: "Rechnung Gartencenter" }));
    expect(d.documentList).toEqual([expect.objectContaining({ paperlessId: 412, role: "invoice", title: "Rechnung Gartencenter" })]);
    expect(d.documents).toBe(1);
    expect(d.hasInvoice).toBe(true);
    const again = await send("POST", `/api/inventory/${item.id}/documents`, { paperlessId: 412, role: "manual" });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "inventory_document_exists" });
    const changed = await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}/documents/${d.documentList[0]!.id}`, { role: "warranty" }));
    expect(changed.documentList[0]!.role).toBe("warranty");
    // A warranty card alone is no invoice
    expect((await get<InventoryItemDto[]>(`/api/inventory${T}`))[0]).toMatchObject({ documents: 1, hasInvoice: false, bookingId: null });
    // Marked as not needed; saving without the fields (older app) keeps the marks
    const marked = await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}${T}`, { ...mower, noInvoiceNeeded: true, noBookingNeeded: true }));
    expect(marked).toMatchObject({ noInvoiceNeeded: true, noBookingNeeded: true });
    expect(await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}${T}`, mower))).toMatchObject({ noInvoiceNeeded: true, noBookingNeeded: true });
    const removed = await json<InventoryDetailDto>(send("DELETE", `/api/inventory/${item.id}/documents/${d.documentList[0]!.id}`));
    expect(removed.documentList).toEqual([]);
  });

  it("offers and links the bank booking and counts the item in the net worth", async () => {
    const { send, json, get } = await setup();
    const item = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, mower));
    const account = await json<{ id: string }>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const book = (date: string, amount: number) => json<{ id: string }>(send("POST", "/api/budget/bookings", { accountId: account.id, date, amount, counterparty: "Garden shop", purpose: "Order" }));
    const paid = await book("2025-04-02", -89900);
    await book("2025-06-01", -89900); // too late
    await book("2025-04-01", -8990); // other amount
    const candidates = await get<InventoryBookingCandidateDto[]>(`/api/inventory/${item.id}/bookings`);
    expect(candidates.map((b) => b.id)).toEqual([paid.id]);
    const linked = await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}/booking${T}`, { bookingId: paid.id }));
    expect(linked.payment).toEqual(expect.objectContaining({ id: paid.id, accountName: "Giro", amount: -89900 }));
    expect(await get<InventoryBookingCandidateDto[]>(`/api/inventory/${item.id}/bookings`)).toEqual([]);

    const counted = await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}/asset${T}`, { counted: true }));
    expect(counted.value).toEqual({ amount: 89900, date: "2025-03-31" });
    const assets = await get<BudgetAssetDto[]>("/api/budget/assets");
    expect(assets).toEqual([expect.objectContaining({ kind: "other", name: "Robot mower", value: 89900 })]);
    // Untouched asset: removed again when switched off
    await send("PUT", `/api/inventory/${item.id}/asset${T}`, { counted: false });
    expect(await get<BudgetAssetDto[]>("/api/budget/assets")).toEqual([]);
    // With a later value of its own the asset stays, archived
    const again = await json<InventoryDetailDto>(send("PUT", `/api/inventory/${item.id}/asset${T}`, { counted: true }));
    await send("POST", `/api/budget/assets/${again.assetId}/values`, { date: "2026-12-01", value: 50000 });
    await send("PUT", `/api/inventory/${item.id}/asset${T}`, { counted: false });
    expect(await get<BudgetAssetDto[]>("/api/budget/assets")).toEqual([expect.objectContaining({ archived: true, value: 50000 })]);
  });

  it("gives a linked booking the item's budget category until it is unlinked", async () => {
    const { send, json, get } = await setup();
    const account = await json<{ id: string }>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const shopping = await json<{ id: string }>(send("POST", "/api/budget/categories", { name: "Amazon", parentId: "preset-shopping" }));
    await send("POST", "/api/budget/rules", { text: "amazon", direction: "out", categoryId: shopping.id });
    const book = (amount: number, note = "") => json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: account.id, date: "2026-06-29", amount, counterparty: "AMAZON EU", purpose: "Order", note }));
    const bookingOf = async (id: string) => (await get<BudgetBookingDto[]>("/api/budget/bookings")).find((b) => b.id === id)!;
    const paid = await book(-49900);
    expect(await bookingOf(paid.id)).toMatchObject({ categoryId: shopping.id, categorySource: "rule" });
    const item = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { ...mower, purchaseDate: "2026-06-25", price: 49900, budgetCategoryId: "preset-electronics" }));
    expect(item.budgetCategoryId).toBe("preset-electronics");
    await send("PUT", `/api/inventory/${item.id}/booking${T}`, { bookingId: paid.id });
    expect(await bookingOf(paid.id)).toMatchObject({ categoryId: "preset-electronics", categorySource: "inventory", note: "Robot mower", inventory: [{ id: item.id, name: "Robot mower" }] });
    // Saved without the field (older app): the category stays
    await send("PUT", `/api/inventory/${item.id}${T}`, { ...mower, purchaseDate: "2026-06-25", price: 49900 });
    expect((await bookingOf(paid.id)).categoryId).toBe("preset-electronics");
    // A new category follows to the booking
    await send("PUT", `/api/inventory/${item.id}${T}`, { ...mower, purchaseDate: "2026-06-25", price: 49900, budgetCategoryId: "preset-household" });
    expect((await bookingOf(paid.id)).categoryId).toBe("preset-household");
    // Unlinked: back to the rule, the note goes
    await send("PUT", `/api/inventory/${item.id}/booking${T}`, { bookingId: null });
    expect(await bookingOf(paid.id)).toMatchObject({ categoryId: shopping.id, categorySource: "rule", note: "", inventory: [] });
    // Categorised by hand: linking leaves it and its note alone
    const manual = await book(-49900, "mine");
    await send("PATCH", `/api/budget/bookings/${manual.id}`, { categoryId: "preset-misc" });
    await send("PUT", `/api/inventory/${item.id}/booking${T}`, { bookingId: manual.id });
    expect(await bookingOf(manual.id)).toMatchObject({ categoryId: "preset-misc", categorySource: "manual", note: "mine" });
    // Deleting the category unlinks it from the item; deleting the item releases the booking
    const other = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { name: "Robot mower", budgetCategoryId: shopping.id }));
    expect((await send("DELETE", `/api/budget/categories/${shopping.id}`)).status).toBeLessThan(300);
    expect((await get<InventoryDetailDto>(`/api/inventory/${other.id}`)).budgetCategoryId).toBeNull();
    expect((await send("POST", `/api/inventory${T}`, { name: "X", budgetCategoryId: "nope" })).status).toBe(400);
    const again = await book(-1000);
    await send("PUT", `/api/inventory/${item.id}/booking${T}`, { bookingId: again.id });
    expect((await bookingOf(again.id)).categorySource).toBe("inventory");
    await send("DELETE", `/api/inventory/${item.id}`);
    expect(await bookingOf(again.id)).toMatchObject({ categorySource: null, note: "", inventory: [] });
  });

  it("offers collective bookings and splits them by the linked items", async () => {
    // Paperless with one invoice naming the Amazon order
    const fake = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/documents/2320/")
        return Response.json({ id: 2320, title: "Rechnung", content: "Bestellnummer 303-2793014-6846715\nSmart Lock 239,99 €", created: "2025-07-10", correspondent: null, document_type: null, tags: [] });
      if (["/api/correspondents/", "/api/document_types/", "/api/tags/"].includes(url.pathname)) return Response.json({ results: [] });
      return Response.json({ detail: "Not found." }, { status: 404 });
    }) as typeof fetch;
    const { send, json, get } = await setup(fake);
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", token: "paperless-token-0123456789" });
    const account = await json<{ id: string }>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const amazon = await json<{ id: string }>(send("POST", "/api/budget/categories", { name: "Amazon", parentId: "preset-shopping" }));
    await send("POST", "/api/budget/rules", { text: "amazon", direction: "out", categoryId: amazon.id });
    const book = (date: string, amount: number, purpose = "AMZN Mktp DE") => json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: account.id, date, amount, counterparty: "AMAZON PAYMENTS", purpose }));
    const bookingOf = async (id: string) => (await get<BudgetBookingDto[]>("/api/budget/bookings")).find((b) => b.id === id)!;
    const collective = await book("2025-07-11", -26994, "303-2793014-6846715 AMZN Mktp DE");
    const bigger = await book("2025-07-20", -30000);
    const exact = await book("2025-07-15", -23999);
    await book("2025-07-12", -1000); // cheaper: never offered
    const lock = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { name: "Smart Lock", purchaseDate: "2025-07-09", price: 23999, budgetCategoryId: "preset-electronics" }));
    // Without the invoice: exact first, then larger ones by closeness
    expect((await get<InventoryBookingCandidateDto[]>(`/api/inventory/${lock.id}/bookings`)).map((b) => [b.id, b.match])).toEqual([
      [exact.id, "exact"],
      [collective.id, "larger"],
      [bigger.id, "larger"],
    ]);
    // With it: the booking naming its order number comes first
    await send("POST", `/api/inventory/${lock.id}/documents`, { paperlessId: 2320, role: "invoice", title: "Rechnung" });
    expect((await get<InventoryBookingCandidateDto[]>(`/api/inventory/${lock.id}/bookings`)).map((b) => b.match)).toEqual(["order", "exact", "larger"]);

    // Linked: a part for the lock, the rest in the rule's category
    await send("PUT", `/api/inventory/${lock.id}/booking${T}`, { bookingId: collective.id });
    expect(await bookingOf(collective.id)).toMatchObject({
      categoryId: null,
      categorySource: "inventory",
      note: "",
      splits: [
        { categoryId: "preset-electronics", amount: -23999, note: "Smart Lock", transfer: false },
        { categoryId: amazon.id, amount: -2995, note: "", transfer: false },
      ],
    });
    // A second item from the same order gets its own part
    const cable = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { name: "Cable", purchaseDate: "2025-07-09", price: 2995, budgetCategoryId: "preset-household" }));
    await send("PUT", `/api/inventory/${cable.id}/booking${T}`, { bookingId: collective.id });
    expect((await bookingOf(collective.id)).splits).toEqual([
      { categoryId: "preset-household", amount: -2995, note: "Cable", transfer: false },
      { categoryId: "preset-electronics", amount: -23999, note: "Smart Lock", transfer: false },
    ]);
    // A changed price moves the parts
    await send("PUT", `/api/inventory/${cable.id}${T}`, { name: "Cable", purchaseDate: "2025-07-09", price: 1995, budgetCategoryId: "preset-household" });
    expect((await bookingOf(collective.id)).splits.map((p) => p.amount)).toEqual([-1995, -23999, -1000]);
    // Both unlinked: the split goes, the rule decides again
    await send("PUT", `/api/inventory/${cable.id}/booking${T}`, { bookingId: null });
    await send("PUT", `/api/inventory/${lock.id}/booking${T}`, { bookingId: null });
    expect(await bookingOf(collective.id)).toMatchObject({ categoryId: amazon.id, categorySource: "rule", splits: [] });
  });

  it("finds a prepayment months before the invoice, by amount and by the shop's order number", async () => {
    const fake = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/documents/2326/")
        return Response.json({ id: 2326, title: "Invoice RSL28133", content: "Rechnungs-Nr: RSL28133\nDatum: 17.06.2026\nAuftrags-Nr: ASL28839\nRechnungsbetrag 1.746,36 €", created: "2026-06-17", correspondent: null, document_type: null, tags: [] });
      if (["/api/correspondents/", "/api/document_types/", "/api/tags/"].includes(url.pathname)) return Response.json({ results: [] });
      return Response.json({ detail: "Not found." }, { status: 404 });
    }) as typeof fetch;
    const { send, json, get } = await setup(fake);
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", token: "paperless-token-0123456789" });
    const account = await json<{ id: string }>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const book = (date: string, amount: number, purpose: string) => json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: account.id, date, amount, counterparty: "Sonnenladen GmbH", purpose }));
    const prepaid = await book("2026-04-07", -174636, "Bestellnr. ASL28839 SecureGo plus");
    const deposit = await book("2026-03-01", -20000, "Anzahlung ASL28839");
    await book("2026-01-01", -174636, "too early"); // more than 120 days before
    await book("2026-05-01", -200000, "larger, but long before the purchase"); // larger only near the purchase
    const solar = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { name: "Solar", purchaseDate: "2026-06-17", price: 174636 }));
    expect((await get<InventoryBookingCandidateDto[]>(`/api/inventory/${solar.id}/bookings`)).map((b) => [b.id, b.match])).toEqual([[prepaid.id, "exact"]]);
    await send("POST", `/api/inventory/${solar.id}/documents`, { paperlessId: 2326, role: "invoice", title: "Invoice RSL28133" });
    expect((await get<InventoryBookingCandidateDto[]>(`/api/inventory/${solar.id}/bookings`)).map((b) => [b.id, b.match])).toEqual([
      [deposit.id, "order"],
      [prepaid.id, "order"],
    ]);
  });

  it("shows tasks and cover ends in a built-in inventory calendar", async () => {
    const { send, json, get } = await setup();
    expect((await get<CalendarDto[]>("/api/calendar/calendars")).some((c) => c.kind === "inventory")).toBe(false);
    const item = await json<InventoryDetailDto>(send("POST", `/api/inventory${T}`, { ...mower, purchaseDate: "2025-12-20", guaranteeUntil: "2027-12-24" }));
    await send("POST", `/api/inventory/${item.id}/tasks${T}`, { title: "Winter storage", dueDate: "2026-12-10", intervalMonths: 12 });
    const cal = (await get<CalendarDto[]>("/api/calendar/calendars")).find((c) => c.kind === "inventory")!;
    expect(cal).toEqual(expect.objectContaining({ name: "", icon: "home", allDay: true, reminders: [7 * 1440 - 540] }));
    expect((await send("DELETE", `/api/calendar/calendars/${cal.id}`)).status).toBe(409);
    const occ = await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-12-01&to=2027-12-31");
    const mine = occ.filter((o) => o.kind === "inventory");
    expect(mine.map((o) => [o.start, o.inventoryKind, o.title])).toEqual([
      ["2026-12-10", "task", "Winter storage"],
      ["2027-12-19", "warranty", "Robot mower"],
      ["2027-12-24", "guarantee", "Robot mower"],
    ]);
    expect(mine[0]!.inventoryId).toBe(item.id);
    // Disposed: nothing left in the calendar
    await send("PUT", `/api/inventory/${item.id}${T}`, { ...mower, status: "disposed", statusDate: "2026-12-02" });
    expect((await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-12-01&to=2027-12-31")).filter((o) => o.kind === "inventory")).toEqual([]);
  });

  it("keeps items to their owner", async () => {
    const a = await setup();
    const b = await a.other();
    const item = await a.json<InventoryDetailDto>(a.send("POST", `/api/inventory${T}`, mower));
    expect((await b.send("GET", `/api/inventory/${item.id}`)).status).toBe(404);
    expect((await b.send("PUT", `/api/inventory/${item.id}`, mower)).status).toBe(404);
    expect((await b.send("DELETE", `/api/inventory/${item.id}`)).status).toBe(404);
    expect(await b.get<InventoryItemDto[]>("/api/inventory")).toEqual([]);
    expect((await a.send("DELETE", `/api/inventory/${item.id}`)).status).toBe(204);
  });
});
