import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations, shoppingItem, stockItem } from "@trackalizer/db";
import { inShop, type AddShoppingItemDto, type FoodDto, type StockDetailDto, type LedgerDetailDto, type ShopDto, type ShoppingListDto, type ShoppingSuggestionDto } from "@trackalizer/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { serverToday } from "./routes/goals.ts";
import { loadEnv } from "./env.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

async function setup() {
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
  const auth = (path: string, body: unknown) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://track.example.org" }, body: JSON.stringify(body) });
  const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
  const me = client(cookieOf(await auth("/api/auth/sign-up/email", { email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" })));
  await me.send("POST", "/api/auth/admin/create-user", { email: "partner@example.com", password: "another-secure-password", name: "Partner" });
  const partner = client(cookieOf(await auth("/api/auth/sign-in/email", { email: "partner@example.com", password: "another-secure-password" })));
  return { db, me, partner };
}

describe("shopping list", () => {
  it("is shared by the household, filters by shop and keeps one open item per name", async () => {
    const { me, partner } = await setup();
    const rewe = (await (await me.send("POST", "/api/shopping/shops", { name: "Rewe" })).json()) as ShopDto;
    const dm = (await (await me.send("POST", "/api/shopping/shops", { name: "dm" })).json()) as ShopDto;

    const milk = await me.send("POST", "/api/shopping/items", { name: "Milch", quantity: "2", shopIds: [rewe.id] });
    expect(milk.status).toBe(201);
    await partner.send("POST", "/api/shopping/items", { name: "Zahnpasta", shopIds: [dm.id] });
    await partner.send("POST", "/api/shopping/items", { name: "Brot" });
    // Same name again (other case): no second row
    const again = (await (await partner.send("POST", "/api/shopping/items", { name: " milch " })).json()) as AddShoppingItemDto;
    expect(again.existing).toBe(true);

    const list = await me.get<ShoppingListDto>("/api/shopping");
    expect(list.shops.map((s) => s.name)).toEqual(["Rewe", "dm"]);
    expect(list.items.map((i) => [i.name, i.addedBy])).toEqual([
      ["Milch", null],
      ["Zahnpasta", "Partner"],
      ["Brot", "Partner"],
    ]);
    // At Rewe: its items and those without a shop
    expect(list.items.filter((i) => inShop(i, rewe.id)).map((i) => i.name)).toEqual(["Milch", "Brot"]);

    // The partner ticks the milk off: last in the list, with who did it; undo works
    const milkId = list.items[0]!.id;
    await partner.send("POST", `/api/shopping/items/${milkId}/check`, { checked: true });
    let mine = await me.get<ShoppingListDto>("/api/shopping");
    expect(mine.items.at(-1)).toMatchObject({ name: "Milch", checkedBy: "Partner" });
    await me.send("POST", `/api/shopping/items/${milkId}/check`, { checked: false });
    mine = await me.get<ShoppingListDto>("/api/shopping");
    expect(mine.items[0]).toMatchObject({ name: "Milch", checkedAt: null });

    // Deleting a shop keeps its items, now for any shop
    expect((await me.send("DELETE", `/api/shopping/shops/${dm.id}`)).status).toBe(204);
    mine = await me.get<ShoppingListDto>("/api/shopping");
    expect(mine.items.find((i) => i.name === "Zahnpasta")!.shopIds).toEqual([]);
    expect((await me.send("POST", "/api/shopping/items", { name: "Seife", shopIds: [dm.id] })).status).toBe(404);
  });

  it("brings the shared stock up to the server's day, not to a day the client made up", async () => {
    const { db, me, partner } = await setup();
    const food = (await (
      await me.send("POST", "/api/foods", { name: "Hundefutter", unit: "g", nutrients: { energyKcal: 350, fat: null, saturatedFat: null, carbs: null, sugar: null, fiber: null, protein: null, salt: null }, packageAmount: 12000 })
    ).json()) as FoodDto;
    const today = serverToday();
    const stock = (await (await me.send("POST", "/api/stock", { foodId: food.id, quantity: 1, date: today })).json()) as StockDetailDto;
    await me.send("PUT", `/api/stock/${stock.id}/settings?today=${today}`, { minQuantity: null, listName: "Hundefutter", dailyUse: 0.025, reorderDays: 10 });
    const row = () => db.select({ quantity: stockItem.quantity, usedThrough: stockItem.usedThrough }).from(stockItem).where(eq(stockItem.id, stock.id)).get();

    await partner.get("/api/shopping");
    const plain = row();
    for (const day of ["9999-12-31", "2026-02-30", "2000-01-01"]) {
      await partner.get(`/api/shopping?today=${day}`);
      expect(row(), day).toEqual(plain);
    }
    // The own lists clamp the day as well
    await me.get(`/api/stock/${stock.id}?today=9999-12-31`);
    expect(row()).toEqual(plain);
  });

  it("suggests items bought before that are not on the list", async () => {
    const { db, me } = await setup();
    const rewe = (await (await me.send("POST", "/api/shopping/shops", { name: "Rewe" })).json()) as ShopDto;
    for (const name of ["Milch", "Butter", "Milch", "Mehl"]) {
      const res = (await (await me.send("POST", "/api/shopping/items", { name, quantity: "1", shopIds: [rewe.id] })).json()) as AddShoppingItemDto;
      await me.send("POST", `/api/shopping/items/${res.item.id}/check`, { checked: true });
      await me.send("DELETE", "/api/shopping/items/checked");
    }
    let s = await me.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions");
    expect(s.map((x) => [x.name, x.count])).toEqual([
      ["Milch", 2],
      ["Mehl", 1],
      ["Butter", 1],
    ]);
    expect(s[0]!.shopIds).toEqual([rewe.id]);
    // Typing: names starting with the text first, then those containing it
    s = await me.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions?q=me");
    expect(s.map((x) => x.name)).toEqual(["Mehl"]);
    // On the list: not suggested
    await me.send("POST", "/api/shopping/items", { name: "Milch" });
    s = await me.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions?q=mi");
    expect(s).toEqual([]);
    // Removing a suggestion
    const butter = (await me.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions")).find((x) => x.name === "Butter")!;
    expect((await me.send("DELETE", `/api/shopping/suggestions/${butter.id}`)).status).toBe(204);
    expect((await me.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions")).map((x) => x.name)).not.toContain("Butter");

    // Checked items older than a day disappear
    const milk = (await me.get<ShoppingListDto>("/api/shopping")).items[0]!;
    await me.send("POST", `/api/shopping/items/${milk.id}/check`, { checked: true });
    db.update(shoppingItem).set({ checkedAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(shoppingItem.id, milk.id)).run();
    expect((await me.get<ShoppingListDto>("/api/shopping")).items).toEqual([]);
  });

  it("marks items for a person and books them as one purchase on the ledger", async () => {
    const { me, partner } = await setup();
    const anna = (await (await me.send("POST", "/api/ledgers", { name: "Anna" })).json()) as LedgerDetailDto;
    const rewe = (await (await me.send("POST", "/api/shopping/shops", { name: "Rewe" })).json()) as ShopDto;
    const add = async (name: string, ledgerId: string | null) =>
      ((await (await me.send("POST", "/api/shopping/items", { name, shopIds: [rewe.id], ledgerId })).json()) as AddShoppingItemDto).item;
    const milk = await add("Milch", anna.id);
    const bread = await add("Brot", anna.id);
    const coffee = await add("Kaffee", null);
    expect(milk).toMatchObject({ ledgerName: "Anna", ledgerMine: true, booked: false });

    // The partner sees for whom, but cannot mark items for my ledger or book on it
    const theirs = (await partner.get<ShoppingListDto>("/api/shopping")).items.find((i) => i.name === "Milch")!;
    expect(theirs).toMatchObject({ ledgerName: "Anna", ledgerMine: false });
    expect((await partner.send("POST", "/api/shopping/items", { name: "Eier", ledgerId: anna.id })).status).toBe(404);
    // … but may edit the item and keep the person on it
    expect((await partner.send("PUT", `/api/shopping/items/${milk.id}`, { name: "Milch", quantity: "2", shopIds: [rewe.id], ledgerId: anna.id })).status).toBe(200);
    const book = { ledgerId: anna.id, itemIds: [milk.id, bread.id], amount: 412, date: "2026-11-11" };
    expect((await partner.send("POST", "/api/shopping/book", book)).status).toBe(404);
    // Only items marked for that person
    expect((await me.send("POST", "/api/shopping/book", { ...book, itemIds: [milk.id, coffee.id] })).status).toBe(404);

    expect((await me.send("POST", "/api/shopping/book", book)).status).toBe(201);
    const ledger = await me.get<LedgerDetailDto>(`/api/ledgers/${anna.id}`);
    expect(ledger.balance).toBe(-412);
    expect(ledger.entries[0]).toMatchObject({ kind: "purchase", description: "Milch, Brot", amount: -412, date: "2026-11-11" });
    const list = await me.get<ShoppingListDto>("/api/shopping");
    expect(list.items.filter((i) => i.booked).map((i) => i.name)).toEqual(["Milch", "Brot"]);
    // Not twice, and a booked item keeps its person
    expect((await me.send("POST", "/api/shopping/book", book)).status).toBe(409);
    expect((await me.send("PUT", `/api/shopping/items/${bread.id}`, { name: "Brot", shopIds: [], ledgerId: null })).status).toBe(409);

    // Suggestions remember the person – for me only
    await me.send("POST", `/api/shopping/items/${milk.id}/check`, { checked: true });
    await me.send("DELETE", "/api/shopping/items/checked");
    expect((await me.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions?q=milch"))[0]!.ledgerId).toBe(anna.id);
    expect((await partner.get<ShoppingSuggestionDto[]>("/api/shopping/suggestions?q=milch"))[0]!.ledgerId).toBeNull();

    // Deleting the booking or the ledger leaves the list working
    await me.send("DELETE", `/api/ledgers/${anna.id}/entries/${ledger.entries[0]!.id}`);
    expect((await me.get<ShoppingListDto>("/api/shopping")).items.find((i) => i.name === "Brot")!.booked).toBe(false);
    expect((await me.send("DELETE", `/api/ledgers/${anna.id}`)).status).toBe(204);
    expect((await me.get<ShoppingListDto>("/api/shopping")).items.find((i) => i.name === "Brot")).toMatchObject({ ledgerId: null, ledgerName: null });
  });
});
