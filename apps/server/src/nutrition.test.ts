import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { DiaryDayDto, DiaryEntryDto, DishDto, FoodDto, RecipeDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { mapProduct, OpenFoodFacts } from "./openfoodfacts.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
});

const oats = {
  code: "4013200254742",
  product_name: "Oat flakes",
  product_name_de: "Haferflocken",
  brands: ["Rinatura"],
  nutriments: {
    "energy-kj_100g": 1565,
    proteins_100g: 13,
    carbohydrates_100g: 59,
    sugars_100g: 1.1,
    fat_100g: 7,
    "saturated-fat_100g": 1.3,
    fiber_100g: 10,
    salt_100g: 0.2,
  },
  serving_size: "40 g",
  serving_quantity: 40,
};

/** Fake fetch answering like the Open Food Facts search and product APIs. */
function fakeOff(calls: string[]): OpenFoodFacts {
  return new OpenFoodFacts(async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://search.openfoodfacts.org/search")) {
      return Response.json({ hits: [oats, { code: "1", product_name: "No nutrition facts" }] });
    }
    if (url.includes("/api/v2/product/4013200254742")) return Response.json({ status: 1, product: oats });
    return Response.json({ status: 0, status_verbose: "product not found" }, { status: 404 });
  });
}

describe("mapProduct", () => {
  it("converts kJ, picks the name in the UI language and takes the first brand", () => {
    const p = mapProduct(oats, "de")!;
    expect(p).toMatchObject({ code: "4013200254742", name: "Haferflocken", brand: "Rinatura", unit: "g" });
    expect(p.nutrients.energyKcal).toBe(374);
    expect(p.servings).toEqual([{ label: "40 g", amount: 40 }]);
    expect(mapProduct({ ...oats, brands: "A, B" }, "en")).toMatchObject({ name: "Oat flakes", brand: "A" });
  });

  it("knows drinks from the unit, the quantity text or a serving in ml", () => {
    const drink = { code: "1", product_name: "Cola Zero", nutriments: { "energy-kcal_100g": 1 } };
    expect(mapProduct({ ...drink, product_quantity: 500, product_quantity_unit: "ml" }, "de")).toMatchObject({ unit: "ml", packageAmount: 500 });
    // The nutrients' base wins: milk recorded per 100 g is g (no pack size in g), per 100 ml stays ml
    expect(mapProduct({ ...drink, product_quantity: 1000, product_quantity_unit: "ml", nutrition_data_per: "100g" }, "de")).toMatchObject({ unit: "g", unitKnown: true, packageAmount: null });
    expect(mapProduct({ ...drink, quantity: "1 l", nutrition_data_per: "100ml" }, "de")).toMatchObject({ unit: "ml", packageAmount: 1000 });
    // The search API: only the quantity text
    expect(mapProduct({ ...drink, quantity: "1,25 l" }, "de")).toMatchObject({ unit: "ml", packageAmount: 1250 });
    expect(mapProduct({ ...drink, quantity: "0.5l" }, "de")).toMatchObject({ unit: "ml", packageAmount: 500 });
    expect(mapProduct({ ...drink, serving_size: "1 Can (500 ml)" }, "de")).toMatchObject({ unit: "ml", packageAmount: null });
    // Multipacks give the unit but no pack amount
    expect(mapProduct({ ...drink, quantity: "6 x 0,33 l" }, "de")).toMatchObject({ unit: "ml", packageAmount: null });
    expect(mapProduct({ ...drink, quantity: "500 g", serving_size: "250 ml" }, "de")).toMatchObject({ unit: "g", packageAmount: 500 });
    expect(mapProduct(drink, "de")).toMatchObject({ unit: "g", unitKnown: false });
  });

  it("drops products without energy value", () => {
    expect(mapProduct({ code: "1", product_name: "X", nutriments: {} }, "de")).toBeNull();
  });
});

describe("nutrition api", () => {
  let app: ReturnType<typeof createApp>["app"];
  let calls: string[];
  let headers: Record<string, string>;

  beforeEach(async () => {
    calls = [];
    const db = createDb(":memory:");
    runMigrations(db);
    app = createApp(db, env, { openFoodFacts: fakeOff(calls) }).app;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
  });

  const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
  const send = (method: string, path: string, body: unknown) =>
    app.request(path, { method, headers, body: JSON.stringify(body) });

  it("rejects unauthenticated access", async () => {
    expect((await app.request("/api/foods")).status).toBe(401);
    expect((await app.request("/api/diary?date=2026-11-07")).status).toBe(401);
  });

  it("searches Open Food Facts and caches the results locally", async () => {
    const found = await get<FoodDto[]>("/api/foods/off?q=haferflocken&lang=de");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ source: "off", name: "Haferflocken", barcode: "4013200254742" });

    // second search returns the same cached row, local search finds it without calling OFF
    const again = await get<FoodDto[]>("/api/foods/off?q=haferflocken&lang=de");
    expect(again[0]!.id).toBe(found[0]!.id);
    calls.length = 0;
    expect((await get<FoodDto[]>("/api/foods?q=hafer")).map((f) => f.id)).toEqual([found[0]!.id]);
    expect(calls).toHaveLength(0);
  });

  it("looks up barcodes locally first, then at Open Food Facts", async () => {
    const res = await app.request("/api/foods/barcode/4013200254742", { headers });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    await app.request("/api/foods/barcode/4013200254742", { headers });
    expect(calls).toHaveLength(1);
    expect((await app.request("/api/foods/barcode/4000000000000", { headers })).status).toBe(404);
    expect((await app.request("/api/foods/barcode/abc", { headers })).status).toBe(400);
  });

  it("prefers an own food over the Open Food Facts product with the same barcode", async () => {
    const off = (await (await app.request("/api/foods/barcode/4013200254742", { headers })).json()) as FoodDto;
    expect(off.source).toBe("off");
    const own = { energyKcal: 380, fat: 7, saturatedFat: 1.2, carbs: 58, sugar: 1, fiber: 10, protein: 14, salt: 0.01 };
    const created = await app.request("/api/foods", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Haferflocken (Packung)", barcode: "4013200254742", nutrients: own }),
    });
    expect(created.status).toBe(201);
    const found = (await (await app.request("/api/foods/barcode/4013200254742", { headers })).json()) as FoodDto;
    expect(found).toMatchObject({ source: "own", name: "Haferflocken (Packung)", nutrients: own });
  });

  it("reports Open Food Facts outages as off_unavailable", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const broken = new OpenFoodFacts(async () => new Response("down", { status: 503 }));
    const offline = createApp(db, env, { openFoodFacts: broken }).app;
    const signUp = await offline.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const cookie = signUp.headers.get("set-cookie")!.split(";")[0]!;
    const res = await offline.request("/api/foods/off?q=hafer", { headers: { cookie } });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "off_unavailable" });
  });

  it("records a day: entries with scaled totals, edits, deletes and recent foods", async () => {
    const created = await send("POST", "/api/foods", {
      name: "Quark",
      brand: "",
      nutrients: { energyKcal: 67, protein: 12, carbs: 4, fat: 0.2, sugar: null, saturatedFat: null, fiber: null, salt: null },
      servings: [{ label: "Becher", amount: 500 }],
    });
    expect(created.status).toBe(201);
    const quark = (await created.json()) as FoodDto;
    expect(quark).toMatchObject({ source: "own", brand: null, unit: "g" });

    const [oatFood] = await get<FoodDto[]>("/api/foods/off?q=hafer");
    const day = "2026-11-07";
    const e1 = (await (
      await send("POST", "/api/diary", { date: day, meal: "breakfast", foodId: oatFood!.id, amount: 80, servingLabel: "40 g", servingCount: 2 })
    ).json()) as DiaryEntryDto;
    expect(e1.nutrients).toMatchObject({ energyKcal: 299, protein: 10.4, carbs: 47.2 });

    const e2 = (await (await send("POST", "/api/diary", { date: day, meal: "breakfast", foodId: quark.id, amount: 250 })).json()) as DiaryEntryDto;
    expect(e2.nutrients).toMatchObject({ energyKcal: 168, protein: 30, sugar: null });

    let diary = await get<DiaryDayDto>(`/api/diary?date=${day}`);
    expect(diary.entries).toHaveLength(2);
    expect(diary.totals).toMatchObject({ energyKcal: 467, protein: 40.4, sugar: 0.88 });

    const patched = (await (await send("PATCH", `/api/diary/${e2.id}`, { amount: 500, meal: "snacks" })).json()) as DiaryEntryDto;
    expect(patched).toMatchObject({ meal: "snacks", amount: 500 });
    expect(patched.nutrients.protein).toBe(60);

    // empty search = recently used foods
    const recent = await get<FoodDto[]>("/api/foods");
    expect(recent.map((f) => f.name).sort()).toEqual(["Haferflocken", "Quark"]);

    expect((await app.request(`/api/diary/${e1.id}`, { method: "DELETE", headers })).status).toBe(204);
    diary = await get<DiaryDayDto>(`/api/diary?date=${day}`);
    expect(diary.entries.map((e) => e.id)).toEqual([e2.id]);

    expect((await send("POST", "/api/diary", { date: "07.11.2026", meal: "breakfast", foodId: quark.id, amount: 1 })).status).toBe(400);
    expect((await send("POST", "/api/diary", { date: day, meal: "breakfast", foodId: "nope", amount: 1 })).status).toBe(404);
  });

  it("manages own foods and favourites", async () => {
    const nutrients = { energyKcal: 100, protein: 1, carbs: 2, fat: 3, sugar: null, saturatedFat: null, fiber: null, salt: null };
    const created = (await (await send("POST", "/api/foods", { name: "Brot", nutrients })).json()) as FoodDto;
    expect(created.favorite).toBe(false);
    const [oat] = await get<FoodDto[]>("/api/foods/off?q=hafer");

    // edit own food; cached products cannot be edited or deleted
    const edited = (await (await send("PUT", `/api/foods/${created.id}`, { name: "Vollkornbrot", nutrients })).json()) as FoodDto;
    expect(edited.name).toBe("Vollkornbrot");
    expect((await send("PUT", `/api/foods/${oat!.id}`, { name: "X", nutrients })).status).toBe(404);
    expect((await app.request(`/api/foods/${oat!.id}`, { method: "DELETE", headers })).status).toBe(404);

    // favourites
    expect((await app.request(`/api/foods/${oat!.id}/favorite`, { method: "PUT", headers })).status).toBe(204);
    expect((await app.request(`/api/foods/${oat!.id}/favorite`, { method: "PUT", headers })).status).toBe(204);
    expect((await get<FoodDto[]>("/api/foods?list=favorites")).map((f) => f.id)).toEqual([oat!.id]);
    expect((await get<FoodDto[]>("/api/foods?q=hafer"))[0]!.favorite).toBe(true);
    expect((await app.request("/api/foods/nope/favorite", { method: "PUT", headers })).status).toBe(404);
    await app.request(`/api/foods/${oat!.id}/favorite`, { method: "DELETE", headers });
    expect(await get<FoodDto[]>("/api/foods?list=favorites")).toEqual([]);

    // own list; deleting keeps diary entries with their values
    expect((await get<FoodDto[]>("/api/foods?list=own")).map((f) => f.name)).toEqual(["Vollkornbrot"]);
    const entry = (await (await send("POST", "/api/diary", { date: "2026-11-07", meal: "lunch", foodId: created.id, amount: 50 })).json()) as DiaryEntryDto;
    expect((await app.request(`/api/foods/${created.id}`, { method: "DELETE", headers })).status).toBe(204);
    const day = await get<DiaryDayDto>("/api/diary?date=2026-11-07");
    expect(day.entries.find((e) => e.id === entry.id)).toMatchObject({ foodId: null, name: "Vollkornbrot", nutrients: { energyKcal: 50 } });
  });

  it("computes recipes from their ingredients and keeps logged entries", async () => {
    const nutrients = (energyKcal: number, protein: number) => ({ energyKcal, protein, carbs: 0, fat: 0, sugar: null, saturatedFat: null, fiber: null, salt: null });
    const pasta = (await (await send("POST", "/api/foods", { name: "Nudeln", nutrients: nutrients(350, 12) })).json()) as FoodDto;
    const sauce = (await (await send("POST", "/api/foods", { name: "Tomatensoße", nutrients: nutrients(40, 1) })).json()) as FoodDto;

    const created = await send("POST", "/api/recipes", {
      name: "Nudeln mit Soße",
      servings: 2,
      cookedWeight: null,
      ingredients: [{ foodId: pasta.id, amount: 200 }, { foodId: sauce.id, amount: 300 }],
    });
    expect(created.status).toBe(201);
    const recipe = (await created.json()) as RecipeDto;
    // 700 + 120 kcal over 500 g; one serving = 250 g
    expect(recipe.food).toMatchObject({ source: "recipe", name: "Nudeln mit Soße", servings: [{ label: null, amount: 250 }] });
    expect(recipe.food.nutrients).toMatchObject({ energyKcal: 164, protein: 5.4 });
    expect(recipe.ingredients.map((i) => [i.food.name, i.amount])).toEqual([["Nudeln", 200], ["Tomatensoße", 300]]);
    expect((await get<FoodDto[]>("/api/foods?list=recipes")).map((f) => f.id)).toEqual([recipe.food.id]);

    // logging a serving, then changing the recipe: the entry keeps its values
    const entry = (await (await send("POST", "/api/diary", { date: "2026-11-07", meal: "dinner", foodId: recipe.food.id, amount: 250, servingLabel: "Portion", servingCount: 1 })).json()) as DiaryEntryDto;
    expect(entry.nutrients.energyKcal).toBe(410);
    const updated = (await (
      await send("PUT", `/api/recipes/${recipe.food.id}`, { name: "Nudeln mit Soße", servings: 4, cookedWeight: 1000, ingredients: [{ foodId: pasta.id, amount: 400 }, { foodId: sauce.id, amount: 300 }] })
    ).json()) as RecipeDto;
    expect(updated.food.servings).toEqual([{ label: null, amount: 250 }]);
    expect(updated.food.nutrients.energyKcal).toBe(152);
    const day = await get<DiaryDayDto>("/api/diary?date=2026-11-07");
    expect(day.entries.find((e) => e.id === entry.id)!.nutrients.energyKcal).toBe(410);

    // no recipes inside recipes, no unknown foods; ingredients cannot be deleted while in use
    const nested = await send("POST", "/api/recipes", { name: "X", servings: 1, ingredients: [{ foodId: recipe.food.id, amount: 100 }] });
    expect(await nested.json()).toEqual({ error: "invalid_ingredient" });
    expect((await send("POST", "/api/recipes", { name: "X", servings: 1, ingredients: [{ foodId: "nope", amount: 1 }] })).status).toBe(400);
    const inUse = await app.request(`/api/foods/${pasta.id}`, { method: "DELETE", headers });
    expect(inUse.status).toBe(409);
    expect(await inUse.json()).toEqual({ error: "food_in_use" });

    // deleting the recipe frees the ingredients
    expect((await app.request(`/api/recipes/${recipe.food.id}`, { method: "DELETE", headers })).status).toBe(204);
    expect((await app.request(`/api/foods/${pasta.id}`, { method: "DELETE", headers })).status).toBe(204);
  });

  it("logs quick entries and copies meals", async () => {
    const day = "2026-11-07";
    const quick = await send("POST", "/api/diary/quick", {
      date: day,
      meal: "lunch",
      name: "Pizza im Restaurant",
      nutrients: { energyKcal: 950, protein: 35, carbs: null, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null },
    });
    expect(quick.status).toBe(201);
    const entry = (await quick.json()) as DiaryEntryDto;
    expect(entry).toMatchObject({ kind: "quick", foodId: null, name: "Pizza im Restaurant", nutrients: { energyKcal: 950, carbs: null } });
    expect((await send("POST", "/api/diary/quick", { date: day, meal: "lunch", name: "X", nutrients: { energyKcal: null } })).status).toBe(400);

    // quick entries are edited by value; food entries only by amount
    const edited = (await (
      await send("PATCH", `/api/diary/${entry.id}`, { name: "Pizza Margherita", nutrients: { ...entry.nutrients, energyKcal: 900 } })
    ).json()) as DiaryEntryDto;
    expect(edited).toMatchObject({ name: "Pizza Margherita", nutrients: { energyKcal: 900, protein: 35 } });

    const [oat] = await get<FoodDto[]>("/api/foods/off?q=hafer");
    const foodEntry = (await (await send("POST", "/api/diary", { date: day, meal: "breakfast", foodId: oat!.id, amount: 60 })).json()) as DiaryEntryDto;
    expect((await send("PATCH", `/api/diary/${foodEntry.id}`, { nutrients: entry.nutrients })).status).toBe(400);

    // copy both to the next day's dinner
    const copied = await send("POST", "/api/diary/copy", { entryIds: [foodEntry.id, entry.id], date: "2026-11-08", meal: "dinner" });
    expect(copied.status).toBe(201);
    const next = await get<DiaryDayDto>("/api/diary?date=2026-11-08");
    expect(next.entries.map((e) => [e.name, e.meal, e.kind])).toEqual([
      ["Pizza Margherita", "dinner", "quick"],
      ["Haferflocken", "dinner", "food"],
    ]);
    expect(next.totals.energyKcal).toBe(foodEntry.nutrients.energyKcal! + 900);
    expect((await send("POST", "/api/diary/copy", { entryIds: ["nope"], date: day, meal: "lunch" })).status).toBe(404);
  });

  it("shares own foods and dishes with the other accounts; only the creator changes them, the rest stays private", async () => {
    const origin = "http://localhost:3000";
    const nutrients = { energyKcal: 250, protein: 8, carbs: 50, fat: 1, sugar: null, saturatedFat: null, fiber: null, salt: null };
    // A second account, created by the admin (the first account)
    await app.request("/api/auth/admin/create-user", {
      method: "POST",
      headers: { ...headers, origin },
      body: JSON.stringify({ email: "partner@example.com", password: "another-secure-password", name: "Partner" }),
    });
    const login = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email: "partner@example.com", password: "another-secure-password" }),
    });
    const other = { cookie: login.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const asOther = (method: string, path: string, body?: unknown) =>
      app.request(path, { method, headers: other, body: body === undefined ? undefined : JSON.stringify(body) });
    const otherGet = async <T>(path: string) => (await (await asOther("GET", path)).json()) as T;

    // Mine: a food, a recipe, a diary entry and a dish
    const bread = (await (await send("POST", "/api/foods", { name: "Bäckerbrot", nutrients })).json()) as FoodDto;
    const recipe = (await (
      await send("POST", "/api/recipes", { name: "Eintopf", servings: 2, cookedWeight: null, ingredients: [{ foodId: bread.id, amount: 200 }] })
    ).json()) as RecipeDto;
    const entry = (await (await send("POST", "/api/diary", { date: "2026-11-08", meal: "dinner", foodId: bread.id, amount: 100 })).json()) as DiaryEntryDto;
    const dish = (await (await send("POST", "/api/dishes", { name: "Abendbrot", entryIds: [entry.id] })).json()) as DishDto;
    expect(dish.mine).toBe(true);

    // The other account sees the food (marked with its creator) and can log it …
    const found = await otherGet<FoodDto[]>("/api/foods?q=bäcker");
    expect(found.map((f) => [f.name, f.mine, f.ownerName])).toEqual([["Bäckerbrot", false, "Test"]]);
    expect((await otherGet<FoodDto[]>("/api/foods?list=own")).map((f) => f.ownerName)).toEqual(["Test"]);
    expect((await asOther("POST", "/api/diary", { date: "2026-11-08", meal: "dinner", foodId: bread.id, amount: 50 })).status).toBe(201);
    // … but neither change nor delete it
    expect((await asOther("PUT", `/api/foods/${bread.id}`, { name: "X", nutrients })).status).toBe(404);
    expect((await asOther("DELETE", `/api/foods/${bread.id}`)).status).toBe(404);
    expect((await asOther("PUT", `/api/foods/${bread.id}/package`, { packageAmount: 500 })).status).toBe(404);
    // A cached Open Food Facts product belongs to nobody: every account may set its package size
    const oats = await otherGet<FoodDto[]>("/api/foods/off?q=haferflocken&lang=de");
    expect((await asOther("PUT", `/api/foods/${oats[0]!.id}/package`, { packageAmount: 500 })).status).toBe(200);

    // Dishes: visible and loggable with an own factor, not changeable
    const dishes = await otherGet<DishDto[]>("/api/dishes");
    expect(dishes.map((d) => [d.name, d.mine, d.ownerName])).toEqual([["Abendbrot", false, "Test"]]);
    const logged = await asOther("POST", `/api/dishes/${dish.id}/log`, { date: "2026-11-08", meal: "dinner", factor: 1.5 });
    expect(logged.status).toBe(201);
    expect(((await logged.json()) as DiaryEntryDto[])[0]!.amount).toBe(150);
    expect((await asOther("PATCH", `/api/dishes/${dish.id}`, { name: "X" })).status).toBe(404);
    expect((await asOther("DELETE", `/api/dishes/${dish.id}`)).status).toBe(404);
    expect((await get<DishDto[]>("/api/dishes")).map((d) => d.name)).toEqual(["Abendbrot"]);
    // … but copied as an own dish, with the same parts, independent of the original
    const copy = (await (await asOther("POST", `/api/dishes/${dish.id}/copy`, { name: "Abendbrot (Kopie)" })).json()) as DishDto;
    expect([copy.name, copy.mine, copy.ownerName, copy.items]).toEqual(["Abendbrot (Kopie)", true, null, dish.items]);
    expect((await asOther("PUT", `/api/dishes/${copy.id}`, { name: "Abendbrot leicht", items: [{ ...dish.items[0]!, amount: 50 }] })).status).toBe(200);
    expect((await get<DishDto[]>("/api/dishes")).find((d) => d.id === dish.id)!.items[0]!.amount).toBe(100);
    expect((await asOther("POST", "/api/dishes/nope/copy", { name: "X" })).status).toBe(404);
    expect((await asOther("DELETE", `/api/dishes/${copy.id}`)).status).toBe(204);

    // Recipes and diaries stay private
    expect((await asOther("GET", `/api/recipes/${recipe.food.id}`)).status).toBe(404);
    expect(await otherGet<FoodDto[]>("/api/foods?q=eintopf")).toEqual([]);
    expect((await asOther("DELETE", `/api/diary/${entry.id}`)).status).toBe(404);
    expect((await get<DiaryDayDto>("/api/diary?date=2026-11-08")).entries).toHaveLength(1);
    expect((await otherGet<DiaryDayDto>("/api/diary?date=2026-11-08")).entries.map((e) => e.amount)).toEqual([50, 150]);
  });

  it("saves entries as a dish and logs it scaled", async () => {
    const day = "2026-11-08";
    const [oat] = await get<FoodDto[]>("/api/foods/off?q=hafer");
    const food = (await (
      await send("POST", "/api/diary", { date: day, meal: "breakfast", foodId: oat!.id, amount: 60, servingLabel: "Portion", servingCount: 1.5 })
    ).json()) as DiaryEntryDto;
    const estimate = (await (
      await send("POST", "/api/diary/quick", {
        date: day,
        meal: "breakfast",
        kind: "estimate",
        name: "Beeren",
        nutrients: { energyKcal: 50, protein: 1, carbs: 10, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null },
      })
    ).json()) as DiaryEntryDto;

    const created = await send("POST", "/api/dishes", { name: " Porridge mit Beeren ", entryIds: [estimate.id, food.id] });
    expect(created.status).toBe(201);
    const dish = (await created.json()) as DishDto;
    expect(dish.name).toBe("Porridge mit Beeren");
    expect(dish.items.map((i) => [i.name, i.kind])).toEqual([
      ["Haferflocken", "food"],
      ["Beeren", "estimate"],
    ]);
    expect(dish.totals.energyKcal).toBe(food.nutrients.energyKcal! + 50);
    expect((await send("POST", "/api/dishes", { name: "X", entryIds: [food.id, "nope"] })).status).toBe(404);

    // deleting the diary entries keeps the dish
    await send("DELETE", `/api/diary/${food.id}`, undefined);
    expect((await get<DishDto[]>("/api/dishes?q=porridge")).map((d) => d.id)).toEqual([dish.id]);
    expect(await get<DishDto[]>("/api/dishes?q=pizza")).toEqual([]);

    const logged = await send("POST", `/api/dishes/${dish.id}/log`, { date: "2026-11-09", meal: "snacks", factor: 0.5 });
    expect(logged.status).toBe(201);
    const entries = (await logged.json()) as DiaryEntryDto[];
    expect(entries.map((e) => [e.name, e.kind, e.meal, e.amount, e.servingCount])).toEqual([
      ["Haferflocken", "food", "snacks", 30, 0.75],
      ["Beeren", "estimate", "snacks", 1, null],
    ]);
    expect(entries[1]!.nutrients).toMatchObject({ energyKcal: 25, protein: 0.5, carbs: 5, fat: null });

    // the saved entries became a group; logged parts form a new one
    const saved = await get<DiaryDayDto>(`/api/diary?date=${day}`);
    expect(saved.entries.find((x) => x.id === estimate.id)).toMatchObject({ groupName: "Porridge mit Beeren" });
    const groupId = entries[0]!.groupId!;
    expect(entries.map((x) => [x.groupId, x.groupName])).toEqual([
      [groupId, "Porridge mit Beeren"],
      [groupId, "Porridge mit Beeren"],
    ]);
    expect(groupId).not.toBe(saved.entries.find((x) => x.id === estimate.id)!.groupId);

    // copying keeps the parts together in a new group
    const copies = (await (
      await send("POST", "/api/diary/copy", { entryIds: entries.map((x) => x.id), date: "2026-11-10", meal: "lunch" })
    ).json()) as DiaryEntryDto[];
    expect(new Set(copies.map((x) => x.groupId)).size).toBe(1);
    expect(copies[0]!.groupId).not.toBe(groupId);

    // a single part can go; the group header deletes the rest
    expect((await send("DELETE", `/api/diary/${entries[1]!.id}`, undefined)).status).toBe(204);
    expect((await send("DELETE", `/api/diary/groups/${groupId}`, undefined)).status).toBe(204);
    expect((await get<DiaryDayDto>("/api/diary?date=2026-11-09")).entries).toEqual([]);
    expect((await send("DELETE", `/api/diary/groups/${groupId}`, undefined)).status).toBe(404);
    expect((await get<DiaryDayDto>("/api/diary?date=2026-11-10")).entries).toHaveLength(2);

    // the editor replaces name and parts
    const part = { ...dish.items[0]!, amount: 80, nutrients: { ...dish.items[0]!.nutrients, energyKcal: 300 } };
    const quick = { kind: "quick", foodId: "ignored", name: "Honig", brand: null, amount: 1, unit: "g", servingLabel: null, servingCount: null, nutrients: { ...dish.items[1]!.nutrients, energyKcal: 60 } };
    const put = await send("PUT", `/api/dishes/${dish.id}`, { name: "Porridge mit Honig", items: [quick, part] });
    expect(put.status).toBe(200);
    const edited = (await put.json()) as DishDto;
    expect(edited.items.map((i) => [i.name, i.kind, i.foodId, i.amount])).toEqual([
      ["Honig", "quick", null, 1],
      ["Haferflocken", "food", oat!.id, 80],
    ]);
    expect(edited.totals.energyKcal).toBe(360);
    expect((await send("PUT", `/api/dishes/${dish.id}`, { name: "X", items: [{ ...part, foodId: "nope" }] })).status).toBe(404);
    expect((await send("PUT", `/api/dishes/${dish.id}`, { name: "X", items: [] })).status).toBe(400);

    const renamed = (await (await send("PATCH", `/api/dishes/${dish.id}`, { name: "Porridge" })).json()) as DishDto;
    expect(renamed.name).toBe("Porridge");
    expect((await send("DELETE", `/api/dishes/${dish.id}`, undefined)).status).toBe(204);
    expect((await send("POST", `/api/dishes/${dish.id}/log`, { date: day, meal: "lunch" })).status).toBe(404);
  });

  it("keeps the price paid for a dish and spreads it over the logged parts", async () => {
    const nutrients = (energyKcal: number) => ({ energyKcal, protein: null, carbs: null, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null });
    const quick = async (name: string, kcal: number) =>
      (await (await send("POST", "/api/diary/quick", { date: "2026-10-01", meal: "lunch", kind: "estimate", name, nutrients: nutrients(kcal) })).json()) as DiaryEntryDto;
    const doener = await quick("Döner", 600);
    const ayran = await quick("Ayran", 200);
    const dish = (await (await send("POST", "/api/dishes", { name: "Döner mit Ayran", entryIds: [doener.id, ayran.id] })).json()) as DishDto;
    expect(dish.price).toBeNull();

    const items = dish.items.map((i) => ({ ...i, nutrients: { ...i.nutrients, energyKcal: i.nutrients.energyKcal ?? 0 } }));
    const priced = (await (await send("PUT", `/api/dishes/${dish.id}`, { name: dish.name, price: 850, items })).json()) as DishDto;
    expect(priced.price).toBe(850);
    expect((await send("PUT", `/api/dishes/${dish.id}`, { name: dish.name, price: -1, items })).status).toBe(400);

    // logged twice the size: 17 € spread by kcal, counted in the day's cost
    const logged = (await (await send("POST", `/api/dishes/${dish.id}/log`, { date: "2026-10-02", meal: "dinner", factor: 2 })).json()) as DiaryEntryDto[];
    expect(logged.map((e) => e.cost)).toEqual([1275, 425]);
    const day = await get<DiaryDayDto>("/api/diary?date=2026-10-02");
    expect(day.cost).toEqual({ cents: 1700, coverage: 1 });

    // copies keep the price; a dish saved from priced entries takes their sum
    const copies = (await (await send("POST", "/api/diary/copy", { entryIds: logged.map((e) => e.id), date: "2026-10-03", meal: "lunch" })).json()) as DiaryEntryDto[];
    expect(copies.map((e) => e.cost)).toEqual([1275, 425]);
    const again = (await (await send("POST", "/api/dishes", { name: "Großer Döner", entryIds: copies.map((e) => e.id) })).json()) as DishDto;
    expect(again.price).toBe(1700);
    expect(((await (await send("POST", `/api/dishes/${dish.id}/copy`, { name: "Kopie" })).json()) as DishDto).price).toBe(850);

    // the price can be removed again
    expect(((await (await send("PUT", `/api/dishes/${dish.id}`, { name: dish.name, price: null, items })).json()) as DishDto).price).toBeNull();
  });
});
