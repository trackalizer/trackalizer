import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import { CSV_PRESETS, type BudgetAccountDto, type BudgetAssetDto, type BudgetBookingDto, type BudgetCategoryDto, type BudgetLimitsDto, type BudgetMonthDto, type BudgetNetWorthDto, type BudgetRuleDto, type VehicleDetailDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

const SPARKASSE_HEADER =
  '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"';
const row = (date: string, who: string, purpose: string, amount: string, iban = "") =>
  `"DE11";"${date}";"${date}";"LASTSCHRIFT";"${purpose}";"";"";"";"";"";"";"${who}";"${iban}";"";"${amount}";"EUR";"Umsatz gebucht"`;
// Sparkasse exports Windows-1252: "Bäckerei" with ä = 0xE4
const latin1 = (text: string) => Buffer.from(text, "latin1").toString("base64");

describe("budget", () => {
  let send: (method: string, path: string, body?: unknown) => Promise<Response>;
  let get: <T>(path: string) => Promise<T>;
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
    get = async <T>(path: string) => (await (await send("GET", path)).json()) as T;
  });

  it("lets only admins change or delete the shared categories; everyone may add one", async () => {
    const account = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const booking = await json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: account.id, date: "2026-11-02", amount: -800, counterparty: "Bäcker Beck" }));
    const mine = await json<BudgetCategoryDto>(other("POST", "/api/budget/categories", { name: "Bäckerei", parentId: null }));
    expect(mine.name).toBe("Bäckerei");
    expect((await send("PATCH", `/api/budget/bookings/${booking.id}`, { categoryId: mine.id })).status).toBe(200);
    // Another account (no admin) can neither delete nor change it, not even its own
    expect((await other("DELETE", `/api/budget/categories/${mine.id}`)).status).toBe(403);
    expect((await other("PUT", `/api/budget/categories/${mine.id}`, { name: "Weg", neutral: true })).status).toBe(403);
    const kept = await get<BudgetBookingDto[]>("/api/budget/bookings?month=2026-11");
    expect(kept.map((b) => b.categoryId)).toEqual([mine.id]);
    // The admin may
    expect((await send("PUT", `/api/budget/categories/${mine.id}`, { name: "Bäcker" })).status).toBe(200);
    expect((await send("DELETE", `/api/budget/categories/${mine.id}`)).status).toBe(204);
  });

  it("lets only admins set household budgets; personal ones stay open to everyone", async () => {
    const [category] = await get<BudgetCategoryDto[]>("/api/budget/categories");
    const limit = (household: boolean) => ({ categoryId: category!.id, household, fromMonth: "2026-11", amount: 1 });
    const remove = (household: boolean) => `/api/budget/limits?categoryId=${category!.id}&household=${household}`;
    expect((await send("PUT", "/api/budget/limits", limit(true))).status).toBe(204);
    // Another account can neither set, change nor delete it
    expect((await other("PUT", "/api/budget/limits", limit(true))).status).toBe(403);
    expect((await other("DELETE", remove(true))).status).toBe(403);
    // Its own budget is fine, and the household one stays readable
    expect((await other("PUT", "/api/budget/limits", limit(false))).status).toBe(204);
    const theirs = await json<BudgetLimitsDto>(other("GET", "/api/budget/limits?month=2026-11"));
    expect(theirs.limits.map((l) => l.household).sort()).toEqual([false, true]);
    expect((await other("DELETE", remove(false))).status).toBe(204);
    expect((await send("DELETE", remove(true))).status).toBe(204);
  });

  it("values assets and loans by hand and sums the net worth", async () => {
    const account = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro", openingBalance: 100000 }));
    await send("POST", "/api/budget/bookings", { accountId: account.id, date: "2026-02-10", amount: -20000, counterparty: "Shop" });
    const car = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Passat", plate: "KA-AB 1" }));
    const theirs = await json<VehicleDetailDto>(other("POST", "/api/vehicles", { name: "Fremd" }));

    // Only own vehicles can be linked
    expect((await send("POST", "/api/budget/assets", { kind: "vehicle", name: "X", vehicleId: theirs.id })).status).toBe(404);
    const asset = await json<BudgetAssetDto>(send("POST", "/api/budget/assets", { kind: "vehicle", name: "Passat", vehicleId: car.id }));
    expect(asset).toMatchObject({ vehicleName: "Passat", value: null, values: [] });
    const loan = await json<BudgetAssetDto>(send("POST", "/api/budget/assets", { kind: "loan", name: "Kredit", vehicleId: car.id }));
    expect(loan.vehicleId).toBeNull(); // only vehicles link to one

    await send("POST", `/api/budget/assets/${asset.id}/values`, { date: "2026-01-01", value: 3000000 });
    await send("POST", `/api/budget/assets/${asset.id}/values`, { date: "2026-03-01", value: 2900000 });
    // The same day again replaces the value
    const valued = await json<BudgetAssetDto>(send("POST", `/api/budget/assets/${asset.id}/values`, { date: "2026-03-01", value: 2800000, note: "Schätzung" }));
    expect(valued).toMatchObject({ value: 2800000, valueDate: "2026-03-01" });
    expect(valued.values.map((v) => [v.date, v.value])).toEqual([["2026-03-01", 2800000], ["2026-01-01", 3000000]]);
    await send("POST", `/api/budget/assets/${loan.id}/values`, { date: "2026-01-01", value: 1000000 });
    await send("POST", `/api/budget/assets/${loan.id}/values`, { date: "2026-03-15", value: 900000 });
    expect((await send("POST", `/api/budget/assets/${loan.id}/values`, { date: "2026-03-15", value: -1 })).status).toBe(400);

    const worth = await get<BudgetNetWorthDto>("/api/budget/networth?month=2026-03&months=3");
    expect(worth.history).toEqual([
      { month: "2026-01", accounts: 100000, portfolios: 0, assets: 3000000, liabilities: 1000000, net: 2100000 },
      { month: "2026-02", accounts: 80000, portfolios: 0, assets: 3000000, liabilities: 1000000, net: 2080000 },
      { month: "2026-03", accounts: 80000, portfolios: 0, assets: 2800000, liabilities: 900000, net: 1980000 },
    ]);
    expect(worth.current).toEqual({ accounts: 80000, portfolios: 0, assets: 2800000, liabilities: 900000, net: 1980000 });

    // The vehicle shows its value
    expect((await get<VehicleDetailDto>(`/api/vehicles/${car.id}`)).value).toEqual({ amount: 2800000, date: "2026-03-01", assetId: asset.id });

    // Someone else's assets stay out of reach
    expect(await json<BudgetAssetDto[]>(other("GET", "/api/budget/assets"))).toEqual([]);
    expect((await other("POST", `/api/budget/assets/${asset.id}/values`, { date: "2026-04-01", value: 1 })).status).toBe(404);
    expect((await other("DELETE", `/api/budget/assets/${asset.id}`)).status).toBe(404);

    // Deleting a value, then the asset
    const after = await json<BudgetAssetDto>(send("DELETE", `/api/budget/assets/${asset.id}/values/${valued.values[0]!.id}`));
    expect(after).toMatchObject({ value: 3000000, valueDate: "2026-01-01" });
    expect((await send("DELETE", `/api/budget/assets/${asset.id}`)).status).toBe(204);
    expect((await get<VehicleDetailDto>(`/api/vehicles/${car.id}`)).value).toBeNull();
  });

  it("imports a bank CSV once, applies rules and sums the month", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro", iban: "DE11 0000", openingBalance: 100000 }));
    const cash = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Bargeld", kind: "cash", iban: null }));
    const savings = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Tagesgeld", kind: "savings", iban: "DE99 1234" }));
    expect(cash.iban).toBeNull();

    // The household's built-in categories
    const categories = await get<BudgetCategoryDto[]>("/api/budget/categories");
    expect(categories.find((c) => c.id === "preset-groceries")).toMatchObject({ parentId: "preset-food", preset: "groceries", name: null });

    const rule = await json<{ rule: BudgetRuleDto }>(send("POST", "/api/budget/rules", { counterpartyText: "REWE", direction: "out", categoryId: "preset-groceries" }));
    expect(rule.rule).toMatchObject({ text: "", counterpartyText: "rewe" });

    const file = latin1(
      [
        SPARKASSE_HEADER,
        row("03.11.26", "REWE Markt GmbH", "Einkauf", "-45,10"),
        row("04.11.26", "Bäckerei Mayer", "", "-3,20"),
        row("04.11.26", "Bäckerei Mayer", "", "-3,20"),
        row("05.11.26", "Ich", "Sparen", "-200,00", "DE99 1234"),
        row("06.11.26", "Arbeitgeber", "Lohn", "2.500,00"),
        row("15.10.26", "REWE Markt GmbH", "Einkauf", "-30,00"),
      ].join("\r\n"),
    );
    const dry = await json<Record<string, unknown>>(send("POST", `/api/budget/accounts/${giro.id}/import`, { fileName: "umsatz.csv", data: file }));
    expect(dry).toMatchObject({ status: "ok", format: "sparkasse", from: "2026-10-15", to: "2026-11-06", total: 6, added: 6, duplicates: 0, importId: null });
    expect((dry.preview as { counterparty: string; categoryId: string | null; transfer: boolean }[]).map((p) => [p.counterparty, p.categoryId, p.transfer])).toEqual([
      ["REWE Markt GmbH", "preset-groceries", false],
      ["Bäckerei Mayer", null, false],
      ["Bäckerei Mayer", null, false],
      ["Ich", null, true],
      ["Arbeitgeber", null, false],
      ["REWE Markt GmbH", "preset-groceries", false],
    ]);
    expect(await get<BudgetBookingDto[]>("/api/budget/bookings")).toEqual([]);

    const done = await json<{ importId: string; added: number }>(send("POST", `/api/budget/accounts/${giro.id}/import`, { fileName: "umsatz.csv", data: file, dryRun: false }));
    expect(done.added).toBe(6);
    // The same export again adds nothing; an overlapping one only the new booking
    const again = await json<{ added: number; duplicates: number }>(
      send("POST", `/api/budget/accounts/${giro.id}/import`, { data: latin1([SPARKASSE_HEADER, row("04.11.26", "Bäckerei Mayer", "", "-3,20"), row("07.11.26", "Aral", "Tanken", "-60,00")].join("\n")), dryRun: false }),
    );
    expect(again).toMatchObject({ added: 1, duplicates: 1 });

    let bookings = await get<BudgetBookingDto[]>(`/api/budget/bookings?accountId=${giro.id}`);
    expect(bookings.map((b) => [b.date, b.counterparty, b.amount, b.categoryId, b.transfer])).toEqual([
      ["2026-11-07", "Aral", -6000, null, false],
      ["2026-11-06", "Arbeitgeber", 250000, null, false],
      ["2026-11-05", "Ich", -20000, null, true],
      ["2026-11-04", "Bäckerei Mayer", -320, null, false],
      ["2026-11-04", "Bäckerei Mayer", -320, null, false],
      ["2026-11-03", "REWE Markt GmbH", -4510, "preset-groceries", false],
      ["2026-10-15", "REWE Markt GmbH", -3000, "preset-groceries", false],
    ]);

    // Categorising by hand; a later rule never overrides it
    const aral = bookings[0]!;
    await send("PATCH", `/api/budget/bookings/${aral.id}`, { categoryId: "preset-fuel" });
    await send("POST", "/api/budget/rules", { text: "aral", categoryId: "preset-car" });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=preset-mobility"))[0]).toMatchObject({ id: aral.id, categoryId: "preset-fuel", categorySource: "manual" });
    // Imported bookings keep date, amount and texts
    expect((await send("PATCH", `/api/budget/bookings/${aral.id}`, { amount: -100 })).status).toBe(409);

    // Splitting the salary booking is refused when the parts do not add up
    const salary = bookings[1]!;
    expect((await send("PATCH", `/api/budget/bookings/${salary.id}`, { splits: [{ categoryId: "preset-salary", amount: 200000 }, { categoryId: "preset-refunds", amount: 1 }] })).status).toBe(400);
    await send("PATCH", `/api/budget/bookings/${salary.id}`, { splits: [{ categoryId: "preset-salary", amount: 240000 }, { categoryId: "preset-refunds", amount: 10000, note: "Fahrtkosten" }] });

    // Cash booked by hand; the bakery rule catches the old bookings and the new one
    await send("POST", "/api/budget/bookings", { accountId: cash.id, date: "2026-11-08", amount: -250, counterparty: "Bäckerei Mayer" });
    const bakery = await json<{ changed: number }>(send("POST", "/api/budget/rules", { counterpartyText: "bäckerei", categoryId: "preset-groceries" }));
    expect(bakery.changed).toBe(3);

    const month = await get<BudgetMonthDto>("/api/budget/month?month=2026-11");
    expect(month).toMatchObject({ income: 250000, expenses: -(4510 + 320 + 320 + 6000 + 250), uncategorised: 0, transfers: 1 });
    expect(month.history.map((h) => h.month)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    const year = await get<BudgetMonthDto>("/api/budget/month?month=2026-11&months=12");
    expect(year.history.map((h) => h.month)).toEqual([...Array(12)].map((_, i) => `${i < 1 ? 2025 : 2026}-${String(((i + 11) % 12) + 1).padStart(2, "0")}`));
    expect(year.history.at(-1)).toEqual(month.history.at(-1));
    expect(month.categories).toEqual([
      { categoryId: "preset-fuel", amount: -6000, count: 1 },
      { categoryId: "preset-groceries", amount: -(4510 + 320 + 320 + 250), count: 4 },
      { categoryId: "preset-refunds", amount: 10000, count: 1 },
      { categoryId: "preset-salary", amount: 240000, count: 1 },
    ]);
    expect(month.history.map((h) => [h.month, h.expenses])).toEqual([
      ["2026-06", 0],
      ["2026-07", 0],
      ["2026-08", 0],
      ["2026-09", 0],
      ["2026-10", -3000],
      ["2026-11", month.expenses],
    ]);
    expect(month.accounts.find((a) => a.id === giro.id)).toMatchObject({ balance: 100000 - 4510 - 640 - 20000 + 250000 - 3000 - 6000, bookings: 7 });
    expect(month.accounts.find((a) => a.id === savings.id)!.balance).toBe(0);

    // Nothing left to suggest: everything has a category or is a transfer
    expect(await get<unknown[]>("/api/budget/rules/suggestions")).toEqual([]);

    // Deleting the rule hands its bookings back; deleting the import removes its bookings
    const rules = await get<BudgetRuleDto[]>("/api/budget/rules");
    expect(rules.map((r) => [r.text || r.counterpartyText, r.matches])).toEqual([
      ["bäckerei", 3],
      ["aral", 0],
      ["rewe", 2],
    ]);
    // A rule needs a condition; amounts alone are fine
    expect((await send("POST", "/api/budget/rules", { categoryId: "preset-misc" })).status).toBe(400);
    expect((await send("POST", "/api/budget/rules", { text: "x", categoryId: "preset-misc" })).status).toBe(400);
    expect((await send("POST", "/api/budget/rules", { amountMin: 500, amountMax: 100, categoryId: "preset-misc" })).status).toBe(400);
    await send("DELETE", `/api/budget/rules/${rules[0]!.id}`);
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=none")).map((b) => b.counterparty)).toEqual(["Bäckerei Mayer", "Bäckerei Mayer", "Bäckerei Mayer"]);
    expect(await get<unknown[]>("/api/budget/rules/suggestions")).toMatchObject([{ text: "Bäckerei Mayer", count: 3, amount: -890, direction: "out" }]);
    await send("DELETE", `/api/budget/imports/${done.importId}`);
    bookings = await get<BudgetBookingDto[]>(`/api/budget/bookings?accountId=${giro.id}`);
    expect(bookings.map((b) => b.counterparty)).toEqual(["Aral"]);

    // Someone else sees the household's categories but none of the bookings or accounts
    expect(await (await other("GET", "/api/budget/accounts")).json()).toEqual([]);
    expect((await other("GET", `/api/budget/accounts/${giro.id}/imports`)).status).toBe(404);
    expect((await other("PATCH", `/api/budget/bookings/${aral.id}`, { note: "x" })).status).toBe(404);
    const otherCategories = (await (await other("GET", "/api/budget/categories")).json()) as BudgetCategoryDto[];
    expect(otherCategories.length).toBe(categories.length);
  });

  it("marks bookings to an account's IBAN as transfers when the account comes later", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    await send("POST", `/api/budget/accounts/${giro.id}/import`, {
      data: latin1([SPARKASSE_HEADER, row("03.11.26", "Ich", "Sparen", "-200,00", "DE99 1234"), row("04.11.26", "REWE", "Einkauf", "-20,00")].join("\n")),
      dryRun: false,
    });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=none")).length).toBe(2);
    const savings = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Tagesgeld", kind: "savings" }));
    await send("PUT", `/api/budget/accounts/${savings.id}`, { name: "Tagesgeld", kind: "savings", iban: "DE99 1234" });
    const bookings = await get<BudgetBookingDto[]>("/api/budget/bookings");
    expect(bookings.map((b) => [b.counterparty, b.transfer])).toEqual([
      ["REWE", false],
      ["Ich", true],
    ]);
  });

  it("splits the fee off a securities order a transfer rule catches", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "DKB" }));
    const plan = (price: string, shares: string) => `Depot 05 Wertp.Abrechn. WKN A12CX1 Gesch.Art KV ETF Ihr Wertpapier-Sparplan Preis ${price} EUR Stück ${shares}`;
    await send("POST", `/api/budget/accounts/${giro.id}/import`, {
      data: latin1([SPARKASSE_HEADER, row("06.11.26", "DKB AG", plan("123,40", "1,2156"), "-151,50"), row("06.11.26", "DKB AG", "Depot 05 Wertp.Abrechn. Stück 60,0000", "-6418,80"), row("07.11.26", "REWE", "Einkauf", "-20,00")].join("\n")),
      dryRun: false,
    });
    await send("POST", "/api/budget/rules", { purposeText: "wertp.abrechn", transfer: true });
    const [order, oneOff] = (await get<BudgetBookingDto[]>("/api/budget/bookings?q=Wertp")).sort((a, b) => b.amount - a.amount);
    expect(order).toMatchObject({ categoryId: null, transfer: false, categorySource: "rule" });
    expect(order!.splits).toEqual([
      { categoryId: null, transfer: true, amount: -15000, note: "" },
      { categoryId: "preset-fees", transfer: false, amount: -150, note: "" },
    ]);
    // Without a price in the purpose the whole order stays a transfer
    expect(oneOff).toMatchObject({ transfer: true, splits: [] });
    const month = await get<BudgetMonthDto>("/api/budget/month?month=2026-11");
    expect(month).toMatchObject({ expenses: -2150, transfers: 2, uncategorised: 1 });
    expect(month.categories.find((c) => c.categoryId === "preset-fees")).toEqual({ categoryId: "preset-fees", amount: -150, count: 1 });
    expect(await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=preset-fees")).toHaveLength(1);
    // The same sums for the money flow, by month or calendar year
    const period = await get<{ income: number; expenses: number; categories: { categoryId: string | null; amount: number }[] }>("/api/budget/period?year=2026");
    expect(period).toMatchObject({ from: "2026-01-01", to: "2026-12-31", income: 0, expenses: -2150 });
    expect(period.categories).toContainEqual({ categoryId: "preset-fees", amount: -150, count: 1 });
    expect((await send("GET", "/api/budget/period?year=26")).status).toBe(400);
    expect(period).toMatchObject({ invested: 15000 + 641880 });
    // The bookings behind "invested", also for a quarter or year
    for (const p of ["month=2026-11", "quarter=2026-Q4", "year=2026"]) expect(await get<BudgetBookingDto[]>(`/api/budget/bookings?categoryId=invested&${p}`)).toHaveLength(2);
    expect(await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=invested&quarter=2026-Q3")).toEqual([]);
    expect((await send("GET", "/api/budget/bookings?quarter=2026-Q5")).status).toBe(400);
    const quarter = await get<{ from: string; to: string }>("/api/budget/period?quarter=2026-Q4");
    expect(quarter).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    // A neutral category (and its subcategories) is neither income nor expense
    await send("PUT", "/api/budget/categories/preset-finance", { name: null, neutral: true });
    const without = await get<{ expenses: number; categories: { categoryId: string | null }[] }>("/api/budget/period?month=2026-11");
    expect(without.expenses).toBe(-2000);
    expect(without.categories.find((c) => c.categoryId === "preset-fees")).toBeUndefined();
    expect((await get<BudgetMonthDto>("/api/budget/month?month=2026-11")).expenses).toBe(-2000);
    expect((await get<BudgetCategoryDto[]>("/api/budget/categories")).find((c) => c.id === "preset-finance")).toMatchObject({ neutral: true, name: null });

    // A category for the whole booking replaces the parts; handing it back brings them again
    await send("PATCH", `/api/budget/bookings/${order!.id}`, { categoryId: "preset-savings" });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=preset-savings"))[0]).toMatchObject({ categorySource: "manual", splits: [] });
    await send("PATCH", `/api/budget/bookings/${order!.id}`, { categoryId: null, transfer: false });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=preset-fees"))[0]!.splits).toHaveLength(2);
    // Without the rule the parts go
    const rules = await get<BudgetRuleDto[]>("/api/budget/rules");
    await send("DELETE", `/api/budget/rules/${rules[0]!.id}`);
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=none")).length).toBe(3);
  });

  it("does not count cash paid out at the till as invested", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    await send("POST", "/api/budget/bookings", {
      accountId: giro.id,
      date: "2026-11-09",
      amount: -7000,
      counterparty: "REWE Markt GmbH",
      purpose: "REWE SAGT DANKE. 07.11.2026 um 09:05:38 Uhr Zahlung 20,00 EUR Auszahlung 50,0 0 EUR",
      splits: [
        { categoryId: "preset-groceries", transfer: false, amount: -2000, note: "" },
        { categoryId: null, transfer: true, amount: -5000, note: "" },
      ],
    });
    await send("POST", "/api/budget/bookings", { accountId: giro.id, date: "2026-11-10", amount: -10000, counterparty: "Depot", purpose: "Sparplan", transfer: true });
    const period = () => get<{ expenses: number; invested: number }>("/api/budget/period?month=2026-11");
    expect(await period()).toMatchObject({ expenses: -2000, invested: 10000 });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings?categoryId=invested&month=2026-11")).map((b) => b.counterparty)).toEqual(["Depot"]);
    // With a cash account the money arrives there and both sides cancel out
    const wallet = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Bargeld", kind: "cash" }));
    await send("POST", "/api/budget/bookings", { accountId: wallet.id, date: "2026-11-09", amount: 5000, counterparty: "REWE", transfer: true });
    expect(await period()).toMatchObject({ expenses: -2000, invested: 10000 });
  });

  it("lists what was invested without transfers between everyday accounts", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const second = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro 2" }));
    const add = (accountId: string, date: string, amount: number, counterparty: string) => send("POST", "/api/budget/bookings", { accountId, date, amount, counterparty, transfer: true });
    await add(giro.id, "2026-11-09", -50000, "to Giro 2");
    await add(second.id, "2026-11-10", 50000, "from Giro");
    await add(second.id, "2026-11-10", -50000, "Depot");
    await add(giro.id, "2026-11-30", -20000, "to Giro 2, arrives later");
    await add(second.id, "2026-12-01", 20000, "from Giro, sent earlier");
    const list = async (query: string) => (await get<BudgetBookingDto[]>(`/api/budget/bookings?categoryId=invested&${query}`)).map((b) => b.counterparty);
    const sum = async (query: string) => (await get<{ invested: number }>(`/api/budget/period?${query}`)).invested;
    // The side without its other half in the month counts there, so it is listed
    expect(await list("month=2026-11")).toEqual(["to Giro 2, arrives later", "Depot"]);
    expect(await sum("month=2026-11")).toBe(70000);
    expect(await list("quarter=2026-Q4")).toEqual(["Depot"]);
    expect(await sum("quarter=2026-Q4")).toBe(50000);
  });

  it("takes the opening balance from the file on an account's first import", async () => {
    const vb = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "VR Giro" }));
    const header =
      "Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Gekennzeichneter Umsatz;Glaeubiger ID;Mandatsreferenz";
    const line = (date: string, who: string, amount: string, balance: string) => `Giro;DE1;GENO;VR;${date};${date};${who};DE2;X;Lastschrift;Zweck;${amount};EUR;${balance};;;;`;
    // Newest first: 1.000,00 before, −274,43 → 725,57, −31,00 twice → 663,57
    const file = Buffer.from(`\uFEFF${[header, line("05.12.2025", "Shop", "-31,00", "663,57"), line("05.12.2025", "Shop", "-31,00", "694,57"), line("01.12.2025", "Strom", "-274,43", "725,57")].join("\r\n")}`).toString("base64");
    const dry = await json<{ format: string; added: number; openingBalance: number | null }>(send("POST", `/api/budget/accounts/${vb.id}/import`, { data: file }));
    expect(dry).toMatchObject({ format: "volksbank", added: 3, openingBalance: 100000 });
    await send("POST", `/api/budget/accounts/${vb.id}/import`, { data: file, dryRun: false });
    expect((await get<BudgetAccountDto[]>("/api/budget/accounts"))[0]).toMatchObject({ openingBalance: 100000, balance: 66357, bookings: 3 });
    // Later imports leave it alone
    const next = Buffer.from([header, line("06.12.2025", "Shop", "-10,00", "653,57")].join("\n")).toString("base64");
    expect(await json(send("POST", `/api/budget/accounts/${vb.id}/import`, { data: next }))).toMatchObject({ added: 1, openingBalance: null });
  });

  it("takes no text patterns from a column mapping of the request", async () => {
    const card = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Karte" }));
    const cell = `${"a".repeat(39)}!`;
    const data = Buffer.from(`Datum;Text;Betrag\n01.11.2026;${cell};-1,00\n`).toString("base64");
    const mapping = { date: "Datum", dateFormat: "dmy", amount: "Betrag", decimal: "comma", counterparty: ["Text"], purpose: [], extract: { column: "Text", counterparty: "^(a+)+$" } };
    const start = performance.now();
    const res = await send("POST", `/api/budget/accounts/${card.id}/import`, { data, mapping, dryRun: false });
    expect(performance.now() - start).toBeLessThan(1000);
    expect(res.status).toBe(201);
    // The next file is read with the saved mapping, still without patterns
    const start2 = performance.now();
    expect(await json(send("POST", `/api/budget/accounts/${card.id}/import`, { data }))).toMatchObject({ format: "custom", duplicates: 1 });
    expect(performance.now() - start2).toBeLessThan(1000);
  });

  it("reads a built-in preset's mapping sent in a request as that preset, with its text patterns", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const data = Buffer.from(
      [
        '"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";',
        '"03.11.2026";"03.11.2026";"Lastschrift / Belastung";"Empfänger: Stadtwerke Musterstadt Kto/IBAN: DE2 BLZ/BIC: X Buchungstext: Abschlag 11 Ref. ABC";"-39,95";',
      ].join("\n"),
    ).toString("base64");
    const { extract: _, ...mapping } = CSV_PRESETS.find((p) => p.id === "comdirect")!.mapping;
    expect(await json(send("POST", `/api/budget/accounts/${giro.id}/import`, { data, mapping, dryRun: false }))).toMatchObject({ format: "comdirect", added: 1 });
    expect((await get<BudgetBookingDto[]>(`/api/budget/bookings?accountId=${giro.id}`)).map((b) => [b.counterparty, b.purpose])).toEqual([["Stadtwerke Musterstadt", "Abschlag 11"]]);
  });

  it("asks for a column mapping when no bank preset fits, and remembers it", async () => {
    const card = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Karte", kind: "credit" }));
    const data = Buffer.from("Kartenabrechnung\nDatum;Händler;Betrag\n01.11.2026;Hotel Adler;120,00\n02.11.2026;Gutschrift;-20,00\n").toString("base64");
    const unknown = await json<{ status: string; rows: string[][]; headerRow: number }>(send("POST", `/api/budget/accounts/${card.id}/import`, { data }));
    expect(unknown).toMatchObject({ status: "unknown", headerRow: 1 });
    expect(unknown.rows[1]).toEqual(["Datum", "Händler", "Betrag"]);

    const mapping = { date: "Datum", dateFormat: "dmy", amount: "Betrag", decimal: "comma", counterparty: ["Händler"], purpose: [], invert: true };
    expect((await send("POST", `/api/budget/accounts/${card.id}/import`, { data, mapping: { ...mapping, date: "Tag" } })).status).toBe(400);
    const done = await json<{ format: string; added: number }>(send("POST", `/api/budget/accounts/${card.id}/import`, { data, mapping, dryRun: false }));
    expect(done).toMatchObject({ format: "custom", added: 2 });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings")).map((b) => b.amount)).toEqual([2000, -12000]);
    // The next file of this account is read with the saved mapping
    const next = Buffer.from("Datum;Händler;Betrag\n03.11.2026;Bahn;50,00\n").toString("base64");
    expect(await json(send("POST", `/api/budget/accounts/${card.id}/import`, { data: next }))).toMatchObject({ status: "ok", format: "custom", added: 1 });
    expect((await get<BudgetAccountDto[]>("/api/budget/accounts"))[0]!.csvFormat).toBe("custom");
  });

  it("keeps categories to two levels and lets presets go back to their name", async () => {
    const top = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Hund" }));
    const sub = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Futter", parentId: top.id }));
    expect((await send("POST", "/api/budget/categories", { name: "Zu tief", parentId: sub.id })).status).toBe(400);
    expect(await json(send("PUT", "/api/budget/categories/preset-groceries", { name: "Lebensmittel" }))).toMatchObject({ name: "Lebensmittel", preset: "groceries" });
    expect(await json(send("PUT", "/api/budget/categories/preset-groceries", { name: null }))).toMatchObject({ name: null });
    expect((await send("PUT", `/api/budget/categories/${top.id}`, { name: null })).status).toBe(400);
    // Deleting a top category takes its subcategories with it
    await send("DELETE", `/api/budget/categories/${top.id}`);
    expect((await get<BudgetCategoryDto[]>("/api/budget/categories")).some((c) => c.id === sub.id)).toBe(false);
  });

  it("moves a category under another top category, keeping its bookings", async () => {
    const home = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Wohnen" }));
    const tech = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "IT" }));
    const hosting = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Hosting", parentId: home.id }));
    const account = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    await send("POST", "/api/budget/bookings", { accountId: account.id, date: "2026-03-05", amount: -1188, counterparty: "Muster Hosting", categoryId: hosting.id });
    expect(await json(send("PUT", `/api/budget/categories/${hosting.id}`, { name: "Hosting", parentId: tech.id }))).toMatchObject({ parentId: tech.id, position: 0 });
    expect((await get<BudgetBookingDto[]>("/api/budget/bookings"))[0]!.categoryId).toBe(hosting.id);
    // Left out, the parent stays; a rename alone does not move it
    expect(await json(send("PUT", `/api/budget/categories/${hosting.id}`, { name: "Server" }))).toMatchObject({ parentId: tech.id });
    // Two levels only: not under a subcategory or itself, and a top category with subcategories stays
    const sub = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Domains", parentId: tech.id }));
    expect((await send("PUT", `/api/budget/categories/${hosting.id}`, { name: "Server", parentId: sub.id })).status).toBe(400);
    expect((await send("PUT", `/api/budget/categories/${tech.id}`, { name: "IT", parentId: tech.id })).status).toBe(400);
    expect((await send("PUT", `/api/budget/categories/${tech.id}`, { name: "IT", parentId: home.id })).status).toBe(400);
    expect((await send("PUT", `/api/budget/categories/${hosting.id}`, { name: "Server", parentId: "missing" })).status).toBe(400);
    // Up to a top category of its own, and an empty top category down under another
    expect(await json(send("PUT", `/api/budget/categories/${sub.id}`, { name: "Domains", parentId: null }))).toMatchObject({ parentId: null });
    expect(await json(send("PUT", `/api/budget/categories/${sub.id}`, { name: "Domains", parentId: home.id }))).toMatchObject({ parentId: home.id });
    // Only admins
    expect((await other("PUT", `/api/budget/categories/${hosting.id}`, { name: "Server", parentId: home.id })).status).toBe(403);
  });

  it("plans monthly budgets per category, own and household, against what was spent", async () => {
    const food = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Essen", parentId: null }));
    const groceries = await json<BudgetCategoryDto>(send("POST", "/api/budget/categories", { name: "Lebensmittel", parentId: food.id }));
    const mine = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const theirs = await json<BudgetAccountDto>(other("POST", "/api/budget/accounts", { name: "Konto" }));
    await send("POST", "/api/budget/bookings", { accountId: mine.id, date: "2026-03-05", amount: -12000, counterparty: "Rewe", categoryId: groceries.id });
    await send("POST", "/api/budget/bookings", { accountId: mine.id, date: "2026-03-06", amount: 2000, counterparty: "Rewe", purpose: "Erstattung", categoryId: groceries.id });
    await send("POST", "/api/budget/bookings", { accountId: mine.id, date: "2026-03-07", amount: -5000, counterparty: "Rewe", transfer: true });
    await send("POST", "/api/budget/bookings", { accountId: mine.id, date: "2026-02-10", amount: -40000, counterparty: "Edeka", categoryId: food.id });
    await other("POST", "/api/budget/bookings", { accountId: theirs.id, date: "2026-03-08", amount: -15000, counterparty: "Aldi", categoryId: groceries.id });

    // Own budget on the top category (subcategories count), household budget on the subcategory
    expect((await send("PUT", "/api/budget/limits", { categoryId: food.id, fromMonth: "2026-02", amount: 30000 })).status).toBe(204);
    await send("PUT", "/api/budget/limits", { categoryId: groceries.id, household: true, fromMonth: "2026-03", amount: 20000 });
    // A new amount from March on; February keeps its own
    await send("PUT", "/api/budget/limits", { categoryId: food.id, fromMonth: "2026-03", amount: 25000 });

    const march = await get<BudgetLimitsDto>("/api/budget/limits?month=2026-03&months=2");
    expect(march.elapsed).toBe(1);
    expect(march.limits).toEqual([
      { categoryId: groceries.id, household: true, amount: 20000, fromMonth: "2026-03", spent: 25000, mine: 10000, status: "over", history: [{ month: "2026-02", amount: null, spent: 0 }, { month: "2026-03", amount: 20000, spent: 25000 }] },
      { categoryId: food.id, household: false, amount: 25000, fromMonth: "2026-03", spent: 10000, mine: null, status: "ok", history: [{ month: "2026-02", amount: 30000, spent: 40000 }, { month: "2026-03", amount: 25000, spent: 10000 }] },
    ]);
    // The other user sees the household budget, not my own one
    const theirView = await json<BudgetLimitsDto>(other("GET", "/api/budget/limits?month=2026-03"));
    expect(theirView.limits.map((l) => [l.categoryId, l.mine])).toEqual([[groceries.id, 15000]]);

    // Ending it from April keeps March; deleting removes every month
    await send("PUT", "/api/budget/limits", { categoryId: food.id, fromMonth: "2026-04", amount: null });
    expect((await get<BudgetLimitsDto>("/api/budget/limits?month=2026-04")).limits.map((l) => l.categoryId)).toEqual([groceries.id]);
    expect((await get<BudgetLimitsDto>("/api/budget/limits?month=2026-03")).limits).toHaveLength(2);
    expect((await send("DELETE", `/api/budget/limits?categoryId=${food.id}&household=false`)).status).toBe(204);
    expect((await get<BudgetLimitsDto>("/api/budget/limits?month=2026-02")).limits).toEqual([]);
    expect((await send("PUT", "/api/budget/limits", { categoryId: "nope", fromMonth: "2026-03", amount: 100 })).status).toBe(404);
  });
});
