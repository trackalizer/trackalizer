import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type {
  BookingReceiptCandidateDto,
  BudgetAccountDto,
  BudgetBookingDto,
  DiaryDayDto,
  DiaryEntryDto,
  FoodDto,
  LedgerDetailDto,
  PeriodSummaryDto,
  PriceHistoryDto,
  PriceItemDto,
  ProductDto,
  ReceiptDoneDto,
  ReceiptBookingCandidateDto,
  ReceiptDto,
  ReceiptSummaryDto,
  RecipeDto,
  ShopDto,
  ShoppingListDto,
  StockDetailDto,
  StockItemDto,
  StockTakeDto,
} from "@trackalizer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnthropicFactory } from "./ai.ts";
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

const KEY = "sk-ant-test-key-0000000000001234";
const image = { mediaType: "image/jpeg", data: "aGVsbG8=" };

const line = (text: string, price: number, extra: Record<string, unknown> = {}) => ({
  text,
  name: text,
  quantity: 1,
  weighed: false,
  price,
  deposit: 0,
  other: false,
  shoppingItem: null,
  ...extra,
});

describe("receipts", () => {
  let asOther: (method: string, path: string, body?: unknown) => Promise<Response>;
  let reply: unknown;
  let prompts: string[];
  let send: (method: string, path: string, body?: unknown) => Promise<Response>;
  let get: <T>(path: string) => Promise<T>;

  const factory: AnthropicFactory = () =>
    ({
      beta: {
        messages: {
          parse: async (params: { messages: { content: { type: string; text?: string }[] }[] }) => {
            prompts.push(params.messages[0]!.content.find((b) => b.type === "text")!.text!);
            return { stop_reason: "end_turn", parsed_output: reply };
          },
        },
      },
    }) as unknown as ReturnType<AnthropicFactory>;

  beforeEach(async () => {
    prompts = [];
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env, { anthropic: factory });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
    send = async (method, path, body) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
    // A second account of the household, signed in on first use
    let other: Promise<Record<string, string>> | null = null;
    asOther = async (method, path, body) => {
      other ??= (async () => {
        await send("POST", "/api/auth/admin/create-user", { email: "partner@example.com", password: "another-secure-password", name: "Partner" });
        const login = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "https://track.example.org" },
          body: JSON.stringify({ email: "partner@example.com", password: "another-secure-password" }),
        });
        return { ...headers, cookie: login.headers.get("set-cookie")!.split(";")[0]! };
      })();
      return app.request(path, { method, headers: await other, body: body === undefined ? undefined : JSON.stringify(body) });
    };
    await send("PUT", "/api/ai/settings", { enabled: true, provider: "anthropic", model: "claude-opus-5-5", effort: "medium", promptCaching: false, refusalFallback: false, apiKey: KEY });
  });

  it("keeps an own food while another account has stock or prices for it", async () => {
    const nutrients = { energyKcal: 64, protein: 3.4, carbs: 4.8, fat: 3.5, sugar: null, saturatedFat: null, fiber: null, salt: null };
    const create = async (name: string) => (await (await send("POST", "/api/foods", { name, nutrients, packageAmount: 1000 })).json()) as FoodDto;
    const remove = (id: string) => send("DELETE", `/api/foods/${id}`);
    const refused = async (id: string) => {
      const res = await remove(id);
      expect([res.status, await res.json()]).toEqual([409, { error: "food_in_use" }]);
    };

    // In the other account's stock, even at zero packs (its history)
    const milk = await create("Milch");
    const stock = (await (await asOther("POST", "/api/stock", { foodId: milk.id, quantity: 2, date: "2026-11-01" })).json()) as StockDetailDto;
    await asOther("PUT", `/api/stock/${stock.id}`, { quantity: 0, date: "2026-11-02" });
    await refused(milk.id);
    expect(((await (await asOther("GET", `/api/stock/${stock.id}`)).json()) as StockDetailDto).moves).toHaveLength(2);

    // A price the other account entered by hand
    const butter = await create("Butter");
    const price = (await (await asOther("POST", "/api/receipts/prices", { foodId: butter.id, date: "2026-11-01", price: 199, packs: 1 })).json()) as { id: string };
    await refused(butter.id);
    expect((await asOther("DELETE", `/api/receipts/prices/${price.id}`)).status).toBe(204);
    expect((await remove(butter.id)).status).toBe(204);

    // Bought on a receipt of the other account
    const cheese = await create("Käse");
    await asOther("PUT", "/api/ai/settings", { enabled: true, provider: "anthropic", model: "claude-opus-5-5", effort: "medium", promptCaching: false, refusalFallback: false, apiKey: KEY });
    reply = { readable: true, shop: "Markt", date: "2026-11-01", time: null, total: 2.99, lines: [line("KAESE", 2.99)] };
    const receipt = (await (await asOther("POST", "/api/receipts/scan", { file: image, today: "2026-11-11" })).json()) as ReceiptDto;
    const bought = receipt.lines[0]!;
    expect((await asOther("PUT", `/api/receipts/${receipt.id}/lines/${bought.id}`, { ...bought, state: "food", foodId: cheese.id })).status).toBe(200);
    await refused(cheese.id);

    // Only the own stock and prices: they go with the food
    const quark = await create("Quark");
    expect((await send("POST", "/api/stock", { foodId: quark.id, quantity: 1, date: "2026-11-01" })).status).toBe(201);
    expect((await send("POST", "/api/receipts/prices", { foodId: quark.id, date: "2026-11-01", price: 99, packs: 1 })).status).toBe(201);
    expect((await remove(quark.id)).status).toBe(204);
    expect(await get<StockItemDto[]>("/api/stock")).toEqual([]);
  });

  const scan = (today = "2026-11-11") => send("POST", "/api/receipts/scan", { file: image, today });
  const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;

  it("scans a receipt, matches the shop and items for a person, and refuses it twice", async () => {
    const rewe = await json<ShopDto>(send("POST", "/api/shopping/shops", { name: "Rewe" }));
    const hedi = await json<LedgerDetailDto>(send("POST", "/api/ledgers", { name: "Erika" }));
    const item = (await json<{ item: { id: string } }>(send("POST", "/api/shopping/items", { name: "Milch", quantity: "2", ledgerId: hedi.id }))).item;
    await send("POST", `/api/shopping/items/${item.id}/check`, { checked: true });

    reply = {
      readable: true,
      shop: "REWE Markt GmbH",
      date: "2026-11-10",
      time: "17:42",
      total: 4.95,
      lines: [
        line("JA! H-MILCH 3,5%", 2.18, { quantity: 2, name: "H-Milch 3,5 %", shoppingItem: 1 }),
        line("BANANEN", 1.2, { quantity: 0.6, weighed: true }),
        line("WASSER STILL", 0.49, { deposit: 0.25 }),
        line("LEERGUT", -0.25, { other: true }),
        line("SPUELI", 1.08),
      ],
    };
    const res = await scan();
    expect(res.status).toBe(201);
    const receipt = (await res.json()) as ReceiptDto;
    expect(prompts[0]).toContain("1. Milch 2");
    expect(receipt).toMatchObject({ shopName: "REWE Markt GmbH", shopId: rewe.id, date: "2026-11-10", time: "17:42", total: 495, done: false });
    expect(receipt.lines.map((l) => [l.text, l.quantity, l.weighed, l.price, l.deposit, l.state, l.ledgerName])).toEqual([
      ["JA! H-MILCH 3,5%", 2, false, 218, 0, "open", "Erika"],
      ["BANANEN", 0.6, true, 120, 0, "open", null],
      ["WASSER STILL", 1, false, 49, 25, "open", null],
      ["LEERGUT", 1, false, -25, 0, "ignored", null],
      ["SPUELI", 1, false, 108, 0, "open", null],
    ]);
    expect(await get<ReceiptSummaryDto[]>("/api/receipts")).toMatchObject([{ id: receipt.id, lines: 5, openLines: 4 }]);

    const twice = await scan();
    expect(twice.status).toBe(409);
    expect(await twice.json()).toEqual({ error: "receipt_duplicate", id: receipt.id });
  });

  it("works through the lines, remembers assignments, books for the person and knows prices", async () => {
    const hedi = await json<LedgerDetailDto>(send("POST", "/api/ledgers", { name: "Erika" }));
    const item = (await json<{ item: { id: string } }>(send("POST", "/api/shopping/items", { name: "Milch", ledgerId: hedi.id }))).item;
    await send("POST", `/api/shopping/items/${item.id}/check`, { checked: true });
    const milk = await json<FoodDto>(
      send("POST", "/api/foods", { name: "H-Milch", unit: "ml", nutrients: { energyKcal: 64, fat: 3.5, saturatedFat: null, carbs: 4.8, sugar: null, fiber: null, protein: 3.3, salt: null }, packageAmount: 1000 }),
    );
    expect(milk.packageAmount).toBe(1000);
    const soap = await json<ProductDto>(send("POST", "/api/products", { name: "Pril Original", unit: "ml", packageAmount: 500 }));

    reply = {
      readable: true,
      shop: "Rewe",
      date: "2026-11-01",
      time: "10:00",
      total: 5.44,
      lines: [line("H-MILCH", 2.18, { quantity: 2, shoppingItem: 1 }), line("PRIL", 1.08), line("H-MILCH", 2.18, { quantity: 2 })],
    };
    let receipt = await json<ReceiptDto>(scan());
    const [milkLine, soapLine] = receipt.lines;
    const put = (l: ReceiptDto["lines"][number], change: Record<string, unknown>) =>
      json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${l.id}`, { ...l, ...change }));

    // Not done while lines are open
    expect((await send("POST", `/api/receipts/${receipt.id}/done`)).status).toBe(409);

    // Assigning the milk also assigns the other line with the same text
    receipt = await put(milkLine!, { state: "food", foodId: milk.id });
    expect(receipt.lines.map((l) => l.state)).toEqual(["food", "open", "food"]);
    expect(receipt.lines[0]!.target).toMatchObject({ name: "H-Milch", unit: "ml", packageAmount: 1000 });
    // Someone else's product cannot be used
    expect((await send("PUT", `/api/receipts/${receipt.id}/lines/${soapLine!.id}`, { ...soapLine, state: "product", productId: "nope" })).status).toBe(404);
    receipt = await put(soapLine!, { state: "product", productId: soap.id });

    const done = await json<ReceiptDoneDto>(send("POST", `/api/receipts/${receipt.id}/done`));
    expect(done.bookings).toMatchObject([{ ledgerId: hedi.id, ledgerName: "Erika", amount: 218 }]);
    const ledger = await get<LedgerDetailDto>(`/api/ledgers/${hedi.id}`);
    expect(ledger.entries[0]).toMatchObject({ kind: "purchase", amount: -218, date: "2026-11-01", description: "Rewe: H-MILCH" });
    const list = await get<ShoppingListDto>("/api/shopping");
    expect(list.items.find((i) => i.id === item.id)!.booked).toBe(true);
    expect(await get<ReceiptSummaryDto[]>("/api/receipts")).toEqual([]);
    expect(await get<ReceiptSummaryDto[]>("/api/receipts?status=done")).toMatchObject([{ id: receipt.id, done: true }]);
    expect((await send("PUT", `/api/receipts/${receipt.id}/lines/${soapLine!.id}`, soapLine)).status).toBe(409);

    // The next receipt of the shop assigns known texts itself
    reply = { readable: true, shop: "Rewe", date: "2026-11-08", time: "09:00", total: 1.19, lines: [line("H-MILCH", 1.19)] };
    const next = await json<ReceiptDto>(scan());
    expect(next.lines[0]).toMatchObject({ state: "food", foodId: milk.id });

    // Prices: 2 × 2 l for 4.36 and 1 l for 1.19 → 0.111 €/100 ml (5.55 € / 5 l), 1.11 € per pack
    const prices = await get<PriceItemDto[]>("/api/receipts/prices?today=2026-11-11");
    expect(prices.map((p) => [p.name, p.stats.perUnit, p.stats.perPack, p.stats.count])).toEqual([
      ["H-Milch", 11, 111, 3],
      ["Pril Original", 22, 108, 1],
    ]);
    const history = await get<PriceHistoryDto>(`/api/receipts/prices?foodId=${milk.id}&today=2026-11-11`);
    expect(history.purchases.map((p) => [p.date, p.amount])).toEqual([
      ["2026-11-08", 1000],
      ["2026-11-01", 2000],
      ["2026-11-01", 2000],
    ]);
  });

  it("links a person's item to the receipt's booking whether checked off before or after", async () => {
    const hedi = await json<LedgerDetailDto>(send("POST", "/api/ledgers", { name: "Erika" }));
    const add = async (name: string) => (await json<{ item: { id: string } }>(send("POST", "/api/shopping/items", { name, ledgerId: hedi.id }))).item.id;
    const chicken = await add("Hähnchen-Unterkeulen 1kg");
    const bread = await add("Brot");
    const item = async (id: string) => (await get<ShoppingListDto>("/api/shopping")).items.find((i) => i.id === id);

    // Not checked off yet, so the AI did not match; the person is set by hand on two lines
    reply = { readable: true, shop: "Aldi", date: "2026-11-14", time: "09:27", total: 6.39, lines: [line("Hähn. Unterkeu XXL", 4.39, { name: "Hähnchen-Unterkeulen XXL" }), line("Toast", 2.0)] };
    let receipt = await json<ReceiptDto>(scan("2026-11-14"));
    for (const l of receipt.lines) {
      receipt = await json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${l.id}`, { ...l, state: "ignored", ledgerId: hedi.id }));
    }
    const done = await json<ReceiptDoneDto>(send("POST", `/api/receipts/${receipt.id}/done`));
    expect(done.bookings).toMatchObject([{ ledgerId: hedi.id, amount: 639 }]);

    // The chicken is the same article: booked with the receipt and off the list
    expect(await item(chicken)).toMatchObject({ booked: true });
    expect((await item(chicken))!.checkedAt).not.toBeNull();
    // "Brot" is not "Toast": still open – once it says what was bought, checking it off takes the booking
    expect(await item(bread)).toMatchObject({ booked: false, checkedAt: null });
    await send("PUT", `/api/shopping/items/${bread}`, { name: "Toastbrot", quantity: "", note: "", shopIds: [], ledgerId: hedi.id });
    expect(await json<{ booked: boolean }>(send("POST", `/api/shopping/items/${bread}/check`, { checked: true }))).toMatchObject({ booked: true });
    const ledger = await get<LedgerDetailDto>(`/api/ledgers/${hedi.id}`);
    const purchases = ledger.entries.filter((e) => e.kind === "purchase");
    expect(purchases).toHaveLength(1);
    // The booking can still be deleted (the lines let go of it)
    expect((await send("DELETE", `/api/ledgers/${hedi.id}/entries/${purchases[0]!.id}`)).status).toBe(204);
  });

  it("leaves a text open that meant several foods and suggests them", async () => {
    const n = { energyKcal: 350, fat: 1, saturatedFat: null, carbs: 70, sugar: null, fiber: null, protein: 12, salt: null };
    const penne = await json<FoodDto>(send("POST", "/api/foods", { name: "Penne", nutrients: n, packageAmount: 750 }));
    const fusilli = await json<FoodDto>(send("POST", "/api/foods", { name: "Fusilli", nutrients: n, packageAmount: 750 }));

    reply = { readable: true, shop: "Aldi", date: "2026-11-01", time: "10:00", total: 5.98, lines: [line("PASTA 750G", 2.99), line("PASTA 750G", 2.99)] };
    let receipt = await json<ReceiptDto>(scan());
    const put = (l: ReceiptDto["lines"][number], foodId: string) =>
      json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${l.id}`, { ...l, state: "food", foodId }));
    // First time: the other line follows, then gets its own food
    receipt = await put(receipt.lines[0]!, penne.id);
    expect(receipt.lines.map((l) => l.foodId)).toEqual([penne.id, penne.id]);
    receipt = await put(receipt.lines[1]!, fusilli.id);
    expect(receipt.lines.map((l) => l.foodId)).toEqual([penne.id, fusilli.id]);
    expect(receipt.lines[0]!.suggestions).toMatchObject([{ state: "food", id: fusilli.id, name: "Fusilli", packageAmount: 750 }]);
    await send("POST", `/api/receipts/${receipt.id}/done`);

    // Next receipt: the text meant two foods, so its lines stay open with both suggested
    reply = { readable: true, shop: "Aldi", date: "2026-11-08", time: "09:00", total: 5.98, lines: [line("PASTA 750G", 2.99), line("PASTA 750G", 2.99)] };
    receipt = await json<ReceiptDto>(scan());
    expect(receipt.lines.map((l) => l.state)).toEqual(["open", "open"]);
    expect(receipt.lines[0]!.suggestions.map((s) => s.name).sort()).toEqual(["Fusilli", "Penne"]);
    // Assigning one does not fill the other
    receipt = await put(receipt.lines[0]!, fusilli.id);
    expect(receipt.lines.map((l) => l.state)).toEqual(["food", "open"]);
    // Fusilli twice now: suggested first
    expect(receipt.lines[1]!.suggestions.map((s) => s.name)).toEqual(["Fusilli", "Penne"]);
    // An assigned line suggests only the others
    expect(receipt.lines[0]!.suggestions.map((s) => s.name)).toEqual(["Penne"]);
    // Done receipts suggest nothing
    receipt = await put(receipt.lines[1]!, penne.id);
    await send("POST", `/api/receipts/${receipt.id}/done`);
    expect((await get<ReceiptDto>(`/api/receipts/${receipt.id}`)).lines[0]!.suggestions).toEqual([]);
  });

  it("costs the logged food and recipes from the receipt prices", async () => {
    const n = (energyKcal: number) => ({ energyKcal, fat: 1, saturatedFat: null, carbs: 1, sugar: null, fiber: null, protein: 1, salt: null });
    const milk = await json<FoodDto>(send("POST", "/api/foods", { name: "Milch", unit: "ml", nutrients: n(64), packageAmount: 1000 }));
    const oats = await json<FoodDto>(send("POST", "/api/foods", { name: "Haferflocken", nutrients: n(370), packageAmount: 500 }));
    const salt = await json<FoodDto>(send("POST", "/api/foods", { name: "Salz", nutrients: n(0) }));
    const porridge = await json<RecipeDto>(
      send("POST", "/api/recipes", {
        name: "Porridge",
        servings: 2,
        ingredients: [
          { foodId: milk.id, amount: 300 },
          { foodId: oats.id, amount: 50 },
          { foodId: salt.id, amount: 2 },
        ],
      }),
    );
    expect(porridge.cost).toBeNull();

    reply = { readable: true, shop: "Rewe", date: "2026-11-01", time: "10:00", total: 2.08, lines: [line("MILCH", 1.19), line("HAFER", 0.89)] };
    let receipt = await json<ReceiptDto>(scan());
    for (const [l, foodId] of [[receipt.lines[0]!, milk.id], [receipt.lines[1]!, oats.id]] as const) {
      receipt = await json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${l.id}`, { ...l, state: "food", foodId }));
    }
    await send("POST", `/api/receipts/${receipt.id}/done`);

    // 300 ml milk 35.7 ct + 50 g oats 8.9 ct, salt without price; 352 g in all
    const recipe = await get<RecipeDto>(`/api/recipes/${porridge.food.id}`);
    expect(recipe.cost).toEqual({ total: 45, perServing: 22, per100: 13, unpriced: [salt.id] });
    expect(recipe.ingredients.map((i) => i.cost)).toEqual([35.7, 8.9, null]);

    const entry = await json<DiaryEntryDto>(send("POST", "/api/diary", { date: "2026-11-02", meal: "breakfast", foodId: milk.id, amount: 250 }));
    expect(entry.cost).toBeCloseTo(29.7, 0);
    await send("POST", "/api/diary", { date: "2026-11-02", meal: "breakfast", foodId: porridge.food.id, amount: 176 });
    await send("POST", "/api/diary/quick", { date: "2026-11-02", meal: "lunch", name: "Döner", nutrients: n(700) });
    const day = await get<DiaryDayDto>("/api/diary?date=2026-11-02");
    expect(day.entries.map((e) => e.cost)).toEqual([entry.cost, 22.3, null]);
    // 160 + 189 kcal of 1049 have a price
    expect(day.cost).toEqual({ cents: 52, coverage: 0.33 });

    const summary = await get<PeriodSummaryDto>("/api/diary/summary?from=2026-11-01&to=2026-11-03&today=2026-11-04");
    expect(summary.days.map((d) => d.cost?.cents ?? null)).toEqual([null, 52, null]);
    expect(summary.stats.cost).toEqual({ cents: 52, days: 1, average: 52, coverage: 0.33 });
  });

  it("counts prices entered by hand like purchases, for packs or an amount", async () => {
    const n = (energyKcal: number) => ({ energyKcal, fat: 1, saturatedFat: null, carbs: 1, sugar: null, fiber: null, protein: 1, salt: null });
    const rice = await json<FoodDto>(send("POST", "/api/foods", { name: "Reis", nutrients: n(350), packageAmount: 1000 }));
    const honey = await json<FoodDto>(send("POST", "/api/foods", { name: "Honig", nutrients: n(300) }));
    const paper = await json<ProductDto>(send("POST", "/api/products", { name: "Küchenrolle", unit: "pcs", packageAmount: 4 }));
    const porridge = await json<RecipeDto>(send("POST", "/api/recipes", { name: "Milchreis", servings: 2, ingredients: [{ foodId: rice.id, amount: 100 }] }));

    const add = (body: Record<string, unknown>) => send("POST", "/api/receipts/prices", { date: "2026-11-01", ...body });
    expect((await add({ foodId: rice.id, price: 199, packs: 1 })).status).toBe(201);
    expect((await add({ foodId: honey.id, price: 450, amount: 500, note: "Wochenmarkt" })).status).toBe(201);
    expect((await add({ productId: paper.id, price: 299, packs: 1 })).status).toBe(201);
    // Exactly one of food/product and of packs/amount; recipes are priced from their ingredients
    expect((await add({ foodId: rice.id, price: 199 })).status).toBe(400);
    expect((await add({ foodId: rice.id, productId: paper.id, price: 199, packs: 1 })).status).toBe(400);
    expect((await add({ foodId: porridge.food.id, price: 199, packs: 1 })).status).toBe(409);
    expect((await add({ foodId: "nope", price: 199, packs: 1 })).status).toBe(404);

    const prices = await get<PriceItemDto[]>("/api/receipts/prices?today=2026-11-11");
    expect(prices.map((p) => [p.name, p.stats.perUnit, p.stats.perPack, p.stats.lastShop])).toEqual([
      ["Honig", 90, null, "Wochenmarkt"],
      ["Küchenrolle", 75, 299, ""],
      ["Reis", 20, 199, ""],
    ]);
    const history = await get<PriceHistoryDto>(`/api/receipts/prices?foodId=${honey.id}&today=2026-11-11`);
    expect(history.purchases).toMatchObject([{ receiptId: null, date: "2026-11-01", shopName: "Wochenmarkt", price: 450, amount: 500, weighed: true }]);

    // The diary is costed with it; deleting removes it again
    const entry = await json<DiaryEntryDto>(send("POST", "/api/diary", { date: "2026-11-02", meal: "breakfast", foodId: honey.id, amount: 20 }));
    expect(entry.cost).toBe(18);
    expect((await send("DELETE", `/api/receipts/prices/${history.purchases[0]!.manualId}`)).status).toBe(204);
    expect((await send("DELETE", `/api/receipts/prices/${history.purchases[0]!.manualId}`)).status).toBe(404);
    expect((await get<DiaryDayDto>("/api/diary?date=2026-11-02")).entries[0]!.cost).toBeNull();
  });

  it("keeps stock: initial count, filled by receipts, taken for a person at the average price", async () => {
    const hedi = await json<LedgerDetailDto>(send("POST", "/api/ledgers", { name: "Erika" }));
    const milk = await json<FoodDto>(
      send("POST", "/api/foods", { name: "H-Milch", unit: "ml", nutrients: { energyKcal: 64, fat: null, saturatedFat: null, carbs: null, sugar: null, fiber: null, protein: null, salt: null }, packageAmount: 1000 }),
    );
    const paper = await json<ProductDto>(send("POST", "/api/products", { name: "Küchenrolle", unit: "pcs", packageAmount: 4 }));

    // Initial count before any receipt; a second stock item for the same food is refused
    const stock = await json<StockDetailDto>(send("POST", "/api/stock", { foodId: milk.id, quantity: 3, date: "2026-11-01" }));
    expect(stock).toMatchObject({ kind: "food", name: "H-Milch", quantity: 3, packPrice: null, moves: [{ kind: "count", change: 3 }] });
    expect((await send("POST", "/api/stock", { foodId: milk.id, date: "2026-11-01" })).status).toBe(409);
    const roll = await json<StockDetailDto>(send("POST", "/api/stock", { productId: paper.id, date: "2026-11-01" }));

    // Without a price nothing can be booked for a person – unless the amount is given
    const noPrice = await send("POST", `/api/stock/${stock.id}/take`, { count: 1, date: "2026-11-02", ledgerId: hedi.id }); expect(noPrice.status).toBe(409);

    // A receipt with 12 packs of milk (one more for Erika, not into stock) and a pack of paper
    reply = {
      readable: true,
      shop: "Rewe",
      date: "2026-11-05",
      time: "11:00",
      total: 15.04,
      lines: [line("MILCH", 12.96, { quantity: 12 }), line("MILCH", 1.09), line("KUECHENROLLE", 0.99)],
    };
    let receipt = await json<ReceiptDto>(scan());
    receipt = await json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${receipt.lines[0]!.id}`, { ...receipt.lines[0], state: "food", foodId: milk.id }));
    receipt = await json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${receipt.lines[1]!.id}`, { ...receipt.lines[1], ledgerId: hedi.id }));
    receipt = await json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${receipt.lines[2]!.id}`, { ...receipt.lines[2], state: "product", productId: paper.id }));
    await send("POST", `/api/receipts/${receipt.id}/done`);
    let list = await get<StockItemDto[]>("/api/stock?today=2026-11-11");
    // 3 + 12 packs; price per pack (12.96 + 1.09) / 13 = 1.08
    expect(list.map((i) => [i.name, i.quantity, i.packPrice])).toEqual([
      ["H-Milch", 15, 108],
      ["Küchenrolle", 1, 99],
    ]);

    // Erika takes 2 packs: booked at 2 × 1.08
    const taken = await json<StockTakeDto>(send("POST", `/api/stock/${stock.id}/take`, { count: 2, date: "2026-11-10", ledgerId: hedi.id, description: "Vorrat: 2 × H-Milch" }));
    expect(taken).toMatchObject({ amount: 216, item: { quantity: 13 } });
    const ledger = await get<LedgerDetailDto>(`/api/ledgers/${hedi.id}`);
    expect(ledger.entries.map((e) => [e.description, e.amount])).toContainEqual(["Vorrat: 2 × H-Milch", -216]);

    // Used up oneself, then counted again: the difference is logged
    await send("POST", `/api/stock/${roll.id}/take`, { count: 1, date: "2026-11-10" });
    const counted = await json<StockDetailDto>(send("PUT", `/api/stock/${stock.id}`, { quantity: 10, date: "2026-11-11" }));
    expect(counted.quantity).toBe(10);
    expect(counted.moves.map((m) => [m.kind, m.change])).toEqual([
      ["count", -3],
      ["take", -2],
      ["receipt", 12],
      ["count", 3],
    ]);
    list = await get<StockItemDto[]>("/api/stock");
    expect(list.find((i) => i.name === "Küchenrolle")!.quantity).toBe(0);
  });

  it("puts stock below its minimum on the shopping list, once per drop", async () => {
    const rewe = await json<ShopDto>(send("POST", "/api/shopping/shops", { name: "Rewe" }));
    const milk = await json<FoodDto>(
      send("POST", "/api/foods", { name: "H-Milch 3,5%", unit: "ml", nutrients: { energyKcal: 64, fat: null, saturatedFat: null, carbs: null, sugar: null, fiber: null, protein: null, salt: null }, packageAmount: 1000 }),
    );
    // Bought at Rewe once: the list item gets that shop
    reply = { readable: true, shop: "Rewe", date: "2026-11-01", time: "10:00", total: 1.09, lines: [line("MILCH", 1.09)] };
    const receipt = await json<ReceiptDto>(scan());
    await send("PUT", `/api/receipts/${receipt.id}/lines/${receipt.lines[0]!.id}`, { ...receipt.lines[0], state: "food", foodId: milk.id });

    const stock = await json<StockDetailDto>(send("POST", "/api/stock", { foodId: milk.id, quantity: 8, date: "2026-11-02" }));
    const settings = await json<StockDetailDto>(send("PUT", `/api/stock/${stock.id}/settings`, { minQuantity: 4, listName: "Milch" }));
    expect(settings).toMatchObject({ minQuantity: 4, listName: "Milch" });
    const open = async () => (await get<ShoppingListDto>("/api/shopping")).items.filter((i) => !i.checkedAt);
    expect(await open()).toEqual([]);

    // 8 → 3: below 4, on the list (at Rewe)
    const taken = await json<StockTakeDto>(send("POST", `/api/stock/${stock.id}/take`, { count: 5, date: "2026-11-03" }));
    expect(taken.listed).toBe(true);
    expect((await open()).map((i) => [i.name, i.shopIds])).toEqual([["Milch", [rewe.id]]]);
    // Further down: not again; removed from the list by hand it stays away until the next drop
    await send("POST", `/api/stock/${stock.id}/take`, { count: 1, date: "2026-11-04" });
    expect(await open()).toHaveLength(1);
    await send("DELETE", `/api/shopping/items/${(await open())[0]!.id}`);
    await send("POST", `/api/stock/${stock.id}/take`, { count: 1, date: "2026-11-05" });
    expect(await open()).toEqual([]);

    // Counted up again, then down below the minimum: listed again
    await send("PUT", `/api/stock/${stock.id}`, { quantity: 6, date: "2026-11-06" });
    await send("PUT", `/api/stock/${stock.id}`, { quantity: 2, date: "2026-11-07" });
    expect((await open()).map((i) => i.name)).toEqual(["Milch"]);

    // A minimum set above the stock lists it at once (not twice while it is on the list)
    await send("DELETE", `/api/shopping/items/${(await open())[0]!.id}`);
    await send("PUT", `/api/stock/${stock.id}/settings`, { minQuantity: null, listName: "Milch" });
    await send("PUT", `/api/stock/${stock.id}/settings`, { minQuantity: 5, listName: "Milch" });
    expect((await open()).map((i) => i.name)).toEqual(["Milch"]);
  });
  it("books a fixed daily use and lists the item before it runs out", async () => {
    const food = await json<FoodDto>(
      send("POST", "/api/foods", { name: "Hundefutter", unit: "g", nutrients: { energyKcal: 350, fat: null, saturatedFat: null, carbs: null, sugar: null, fiber: null, protein: null, salt: null }, packageAmount: 12000 }),
    );
    const stock = await json<StockDetailDto>(send("POST", "/api/stock", { foodId: food.id, quantity: 1, date: "2026-11-01" }));
    const open = async (today: string) => (await get<ShoppingListDto>(`/api/shopping?today=${(clock.day = today)}`)).items.filter((i) => !i.checkedAt);

    // 300 g a day of a 12 kg bag, from tomorrow on; on the list 10 days before it runs out
    const set = await json<StockDetailDto>(send("PUT", `/api/stock/${stock.id}/settings?today=${(clock.day = "2026-11-01")}`, { minQuantity: null, listName: "Hundefutter", dailyUse: 0.025, reorderDays: 10 }));
    expect(set).toMatchObject({ quantity: 1, dailyUse: 0.025, reorderDays: 10, usePerDay: 0.025, useSource: "fixed", daysLeft: 40, runsOut: "2026-12-11" });

    // Ten days later: 0.25 packs booked as one daily line, added to on the next day
    let item = await get<StockDetailDto>(`/api/stock/${stock.id}?today=${(clock.day = "2026-11-11")}`);
    expect(item).toMatchObject({ quantity: 0.75, daysLeft: 30 });
    item = await get<StockDetailDto>(`/api/stock/${stock.id}?today=${(clock.day = "2026-11-12")}`);
    expect(item.quantity).toBe(0.725);
    expect(item.moves.map((m) => [m.kind, m.date, m.change])).toEqual([
      ["daily", "2026-11-12", -0.275],
      ["count", "2026-11-01", 1],
    ]);
    // A settings save of an older app (without daily use) keeps it
    await send("PUT", `/api/stock/${stock.id}/settings?today=${(clock.day = "2026-11-12")}`, { minQuantity: null, listName: "Hundefutter" });
    expect(await open("2026-11-12")).toEqual([]);

    // The shopping list brings the stock up to its day: 10 days left → on the list, once
    expect((await open("2026-12-01")).map((i) => i.name)).toEqual(["Hundefutter"]);
    await send("DELETE", `/api/shopping/items/${(await open("2026-12-01"))[0]!.id}`);
    expect(await open("2026-12-02")).toEqual([]);

    // A new bag (counted up) lasts long enough again; the next run-down lists it again
    const counted = await json<StockDetailDto>(send("PUT", `/api/stock/${stock.id}?today=${(clock.day = "2026-12-02")}`, { quantity: 1.2, date: "2026-12-02" }));
    expect(counted).toMatchObject({ quantity: 1.2, daysLeft: 48 });
    expect(counted.moves[0]).toMatchObject({ kind: "count" });
    expect(await open("2027-01-08")).toEqual([]);
    expect((await open("2027-01-09")).map((i) => i.name)).toEqual(["Hundefutter"]);

    // Without a fixed use it is measured from the history
    const measured = await json<StockDetailDto>(send("PUT", `/api/stock/${stock.id}/settings?today=${(clock.day = "2027-01-09")}`, { minQuantity: null, listName: "", dailyUse: null, reorderDays: null }));
    expect(measured).toMatchObject({ dailyUse: null, useSource: "measured" });
    expect(measured.usePerDay).toBeCloseTo(0.025, 3);
  });

  it("links a finished receipt to the card payment and splits the booking by its lines", async () => {
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const hedi = await json<LedgerDetailDto>(send("POST", "/api/ledgers", { name: "Erika" }));
    const bread = await json<FoodDto>(
      send("POST", "/api/foods", { name: "Brot", unit: "g", nutrients: { energyKcal: 250, fat: 1, saturatedFat: null, carbs: 50, sugar: null, fiber: null, protein: 8, salt: null } }),
    );
    // A product with its budget category; an unknown one is refused
    expect((await send("POST", "/api/products", { name: "X", budgetCategoryId: "nope" })).status).toBe(404);
    const soap = await json<ProductDto>(send("POST", "/api/products", { name: "Pril", budgetCategoryId: "preset-drugstore" }));
    expect(soap.budgetCategoryId).toBe("preset-drugstore");

    reply = {
      readable: true,
      shop: "REWE",
      date: "2026-11-07",
      time: "09:04",
      total: 4.96,
      lines: [line("BROT", 2.49), line("PRIL", 1.08), line("TRAGETASCHE", 0.2, { other: true }), line("MILCH", 1.19)],
    };
    let receipt = await json<ReceiptDto>(scan());
    const put = (l: ReceiptDto["lines"][number], change: Record<string, unknown>) =>
      json<ReceiptDto>(send("PUT", `/api/receipts/${receipt.id}/lines/${l.id}`, { ...l, ...change }));
    const [breadLine, soapLine, , milkLine] = receipt.lines;
    receipt = await put(breadLine!, { state: "food", foodId: bread.id });
    receipt = await put(soapLine!, { state: "product", productId: soap.id });
    receipt = await put(milkLine!, { state: "food", foodId: bread.id, ledgerId: hedi.id });

    // The bank books the card payment two days later; the receipt is not done yet
    const purpose = "REWE SAGT DANKE. 12345678/Musterstr./Musterstadt/DE 07.11.2026 um 09:05:38 Uhr 56012345/012345/ECTL/";
    const booking = await json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: giro.id, date: "2026-11-09", amount: -496, counterparty: "REWE Markt GmbH", purpose }));
    expect(booking.receipts).toEqual([]);
    expect((await send("PUT", `/api/receipts/${receipt.id}/booking`, { bookingId: booking.id })).status).toBe(409);
    expect(await get<ReceiptBookingCandidateDto[]>(`/api/receipts/${receipt.id}/bookings`)).toMatchObject([{ id: booking.id, strength: "sure", accountName: "Giro" }]);

    // Done: linked on its own and the booking split (the bag with the largest part, Erika's milk as household help)
    await send("POST", `/api/receipts/${receipt.id}/done`);
    expect((await get<ReceiptDto>(`/api/receipts/${receipt.id}`)).booking).toMatchObject({ id: booking.id, accountName: "Giro", amount: -496 });
    const bookingNow = async () => (await get<BudgetBookingDto[]>(`/api/budget/bookings?month=2026-11`)).find((b) => b.id === booking.id)!;
    let b = await bookingNow();
    expect(b).toMatchObject({ categoryId: null, categorySource: "receipt", receipts: [{ id: receipt.id, shopName: "REWE", total: 496 }] });
    expect(b.splits).toEqual([
      { categoryId: "preset-groceries", transfer: false, amount: -269, note: "" },
      { categoryId: "preset-household_help", transfer: false, amount: -119, note: "Erika" },
      { categoryId: "preset-drugstore", transfer: false, amount: -108, note: "" },
    ]);

    // A category set by hand stays until the split is asked for
    await send("PATCH", `/api/budget/bookings/${booking.id}`, { categoryId: "preset-groceries" });
    expect(await bookingNow()).toMatchObject({ categoryId: "preset-groceries", categorySource: "manual", splits: [] });
    b = await json<BudgetBookingDto>(send("POST", `/api/budget/bookings/${booking.id}/receipt-split`));
    expect(b).toMatchObject({ categorySource: "receipt", splits: [{ amount: -269 }, { amount: -119 }, { amount: -108 }] });

    // Unlinked it goes back to the rules (none here); the receipt is a candidate of the booking again
    await send("PUT", `/api/receipts/${receipt.id}/booking`, { bookingId: null });
    expect(await bookingNow()).toMatchObject({ categoryId: null, categorySource: null, splits: [], receipts: [] });
    expect(await get<BookingReceiptCandidateDto[]>(`/api/budget/bookings/${booking.id}/receipts`)).toMatchObject([{ id: receipt.id, strength: "sure" }]);
    expect(await json<{ linked: number }>(send("POST", "/api/budget/match"))).toEqual({ linked: 1 });
    expect((await bookingNow()).categorySource).toBe("receipt");

    // Deleting the booking or the category clears the links (ON DELETE set null)
    const other = await json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: giro.id, date: "2026-11-20", amount: -100, counterparty: "X" }));
    await send("PUT", `/api/receipts/${receipt.id}/booking`, { bookingId: other.id });
    expect((await send("DELETE", `/api/budget/bookings/${other.id}`)).status).toBe(204);
    expect((await get<ReceiptDto>(`/api/receipts/${receipt.id}`)).booking).toBeNull();
    expect((await send("DELETE", "/api/budget/categories/preset-drugstore")).status).toBe(204);
    expect((await get<ProductDto[]>("/api/products")).find((p) => p.id === soap.id)!.budgetCategoryId).toBeNull();
    await send("POST", "/api/budget/match");

    // Deleting the receipt hands the booking back to the rules
    await send("DELETE", `/api/receipts/${receipt.id}`);
    expect(await bookingNow()).toMatchObject({ categorySource: null, splits: [], receipts: [] });
  });
});
