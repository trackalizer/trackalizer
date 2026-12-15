import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { FoodDto, OffCaseDto, OffSendResultDto, OffSettingsDto } from "@trackalizer/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { OpenFoodFacts } from "./openfoodfacts.ts";
import { productFields } from "./offWriter.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001", WEB_DIST: "/nonexistent", DATABASE_PATH: ":memory:", BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")) });

const oatmeal = {
  code: "5607780002245",
  product_name: "Oatmeal",
  brands: "Prozis",
  nutriments: { "energy-kcal_100g": 883, fat_100g: 6.5, "saturated-fat_100g": 1.3, carbohydrates_100g: 54, sugars_100g: 1.1, fiber_100g: 15, proteins_100g: 12 },
  serving_size: "100 g",
  serving_quantity: 100,
  selected_images: { front: { display: { de: "https://images/front.jpg" } } },
};

const JPEG = Buffer.from("fake-jpeg").toString("base64");

function setup() {
  const db = createDb(":memory:");
  runMigrations(db);
  const writes: { url: string; body: string; auth: string | null }[] = [];
  let product: Record<string, unknown> = oatmeal;
  const offRead = new OpenFoodFacts(async (input) => {
    const url = String(input);
    if (url.includes("/api/v2/product/5607780002245")) return Response.json({ status: 1, product: oatmeal });
    return Response.json({ status: 0 }, { status: 404 });
  });
  const offWriteFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization");
    if (url.includes("/api/v2/product/5607780002245")) return Response.json({ status: 1, product });
    if (url.includes("/api/v2/product/")) return Response.json({ status: 0 }, { status: 404 });
    const body = init?.body instanceof FormData ? [...init.body.keys()].join(",") : String(init?.body ?? "");
    writes.push({ url, body, auth });
    if (url.endsWith("/cgi/auth.pl")) {
      return body.includes("password=wrong") ? Response.json({ status: 0, status_verbose: "user not signed-in" }, { status: 403 }) : Response.json({ status: 1, user_id: "me" });
    }
    if (url.endsWith("/cgi/product_jqm2.pl")) {
      // OFF takes the values over
      product = { ...oatmeal, product_name: "Oatmeal Lemon Pie", nutriments: { ...oatmeal.nutriments, "energy-kcal_100g": 353, salt_100g: 0 }, serving_quantity: 80, product_quantity: 1000, product_quantity_unit: "g" };
      return Response.json({ status: 1, status_verbose: "fields saved" });
    }
    if (url.endsWith("/cgi/product_image_upload.pl")) return Response.json({ status: "status ok", imgid: 3 });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const { app, offReports } = createApp(db, env, { openFoodFacts: offRead, offWriteFetch, offLookupGapMs: 0 });
  return { app, writes, offReports, setProduct: (p: Record<string, unknown>) => (product = p), getProduct: () => product };
}

async function signUp(app: ReturnType<typeof createApp>["app"]) {
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
    body: JSON.stringify({ email: "off@example.com", password: "a-very-secure-password", name: "Off", setupCode: "test-setup-code-0001" }),
  });
  const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const r = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: (r.headers.get("content-type")?.includes("json") ? await r.json() : await r.arrayBuffer()) as T };
  };
  return call;
}

const ownOatmeal = {
  name: "Oatmeal Lemon Pie",
  brand: "Prozis",
  barcode: "5607780002245",
  unit: "g",
  nutrients: { energyKcal: 353, fat: 6.5, saturatedFat: 1.3, carbs: 54, sugar: 1.1, fiber: 15, protein: 12, salt: 0 },
  servings: [{ label: null, amount: 80 }],
  packageAmount: 1000,
};

describe("Open Food Facts reports", () => {
  it("maps fields for the write API", () => {
    expect(productFields({ ...ownOatmeal, unit: "ml", brand: "Prozis" } as never, ["name", "brand", "energyKcal", "salt", "serving", "packageAmount"], "de")).toEqual({
      product_name_de: "Oatmeal Lemon Pie",
      brands: "Prozis",
      quantity: "1000 ml",
      serving_size: "80 ml",
      nutrition_data_per: "100ml",
      "nutriment_energy-kcal": "353",
      "nutriment_energy-kcal_unit": "kcal",
      nutriment_salt: "0",
      nutriment_salt_unit: "g",
    });
  });

  it("finds corrections and new products, keeps photos, sends and dismisses", async () => {
    const { app, writes, offReports, setProduct, getProduct } = setup();
    const call = await signUp(app);
    // OFF's product is cached by a barcode lookup, then an own food with other values
    expect((await call("GET", "/api/foods/barcode/5607780002245")).status).toBe(200);
    const own = (await call<FoodDto>("POST", "/api/foods", ownOatmeal)).body;
    const nuggets = (await call<FoodDto>("POST", "/api/foods", { ...ownOatmeal, name: "Nuggets", barcode: "4069366255826" })).body;
    await call("POST", "/api/foods", { ...ownOatmeal, name: "No barcode", barcode: null });

    let cases = (await call<OffCaseDto[]>("GET", "/api/off/cases")).body;
    expect(cases.map((c) => [c.name, c.kind, c.ready])).toEqual([
      ["Nuggets", "new", false],
      ["Oatmeal Lemon Pie", "correction", true],
    ]);
    const oat = cases[1]!;
    expect(oat.diffs.map((d) => d.field)).toEqual(["name", "packageAmount", "serving", "energyKcal", "salt"]);
    expect(oat.photos.find((p) => p.kind === "nutrition")).toMatchObject({ need: "recommended", ours: false });

    // A new product: checked at OFF, then the two required photos
    let nug = (await call<OffCaseDto>("POST", `/api/off/cases/${nuggets.id}/check`)).body;
    expect(nug).toMatchObject({ kind: "new", ready: false });
    expect(nug.checkedAt).not.toBeNull();
    await call("POST", `/api/off/cases/${nuggets.id}/photos`, { kind: "front", image: { mediaType: "image/jpeg", data: JPEG } });
    nug = (await call<OffCaseDto>("POST", `/api/off/cases/${nuggets.id}/photos`, { kind: "nutrition", image: { mediaType: "image/jpeg", data: JPEG } })).body;
    expect(nug.ready).toBe(true);
    expect((await call("GET", `/api/off/cases/${nuggets.id}/photos/front`)).status).toBe(200);

    // Sending needs the account
    expect((await call("POST", `/api/off/cases/${own.id}/send`, { fields: ["energyKcal"], photos: [] })).body).toEqual({ error: "off_not_configured" });
    await call("PUT", "/api/off/settings", { username: "me", password: "wrong", server: "staging" });
    expect((await call("POST", "/api/off/settings/test")).body).toEqual({ error: "off_invalid_login" });
    const settings = (await call<OffSettingsDto>("PUT", "/api/off/settings", { username: "me", password: "secret", server: "staging" })).body;
    expect(settings).toEqual({ username: "me", hasPassword: true, server: "staging" });
    expect((await call("POST", "/api/off/settings/test")).body).toEqual({ ok: true });
    expect(writes.at(-1)!.auth).toMatch(/^Basic /);
    expect(writes.at(-1)!.url).toBe("https://world.openfoodfacts.net/cgi/auth.pl");

    await call("POST", `/api/off/cases/${own.id}/photos`, { kind: "nutrition", image: { mediaType: "image/jpeg", data: JPEG } });
    const sent = (await call<OffSendResultDto>("POST", `/api/off/cases/${own.id}/send`, { fields: ["name", "energyKcal", "salt", "serving", "packageAmount"], photos: ["nutrition"], lang: "de" })).body;
    expect(sent).toMatchObject({ fields: ["name", "energyKcal", "salt", "serving", "packageAmount"], photos: ["nutrition"], matches: true });
    expect(sent.case).toMatchObject({ status: "sent", sent: { photos: ["nutrition"] } });
    const write = writes.find((w) => w.url.endsWith("product_jqm2.pl"))!;
    expect(write.body).toContain("nutriment_energy-kcal=353");
    expect(write.body).toContain("product_name_de=Oatmeal+Lemon+Pie");
    expect(write.body).toContain("lc=de");
    expect(writes.some((w) => w.url.endsWith("product_image_upload.pl") && w.body.includes("imgupload_nutrition_de"))).toBe(true);
    // The photo is gone after sending
    expect((await call("GET", `/api/off/cases/${own.id}/photos/nutrition`)).status).toBe(404);

    // Monthly lookup: nothing changed at OFF – stays sent; a change there opens it again
    // (on production, so the lookup also refreshes the cached product)
    await call("PUT", "/api/off/settings", { username: "me", server: "production" });
    const month = new Date(Date.now() + 31 * 86_400_000);
    await offReports.recheckDue(month);
    expect((await call<OffCaseDto>("GET", `/api/off/cases/${own.id}`)).body).toMatchObject({ status: "sent", changedAtOff: null });
    setProduct({ ...getProduct(), nutriments: { ...(getProduct().nutriments as object), "energy-kcal_100g": 400 } });
    await offReports.recheckDue(new Date(month.getTime() + 31 * 86_400_000));
    const reopened = (await call<OffCaseDto>("GET", `/api/off/cases/${own.id}`)).body;
    expect(reopened).toMatchObject({ status: "open", ready: true });
    expect(reopened.changedAtOff).not.toBeNull();
    expect(reopened.diffs.map((d) => d.field)).toEqual(["energyKcal"]);
    expect((await call<{ job: string; message: string }[]>("GET", "/api/jobs?job=off")).body[0]!.message).toBe("1 product(s) looked up, 1 changed at Open Food Facts");

    // Dismissed: photos dropped; a change of the own values reopens the case
    const dismissed = (await call<OffCaseDto>("POST", `/api/off/cases/${nuggets.id}/dismiss`)).body;
    expect(dismissed).toMatchObject({ status: "dismissed", ready: false });
    expect(dismissed.photos.every((p) => !p.ours)).toBe(true);
    await call("PUT", `/api/foods/${nuggets.id}`, { ...ownOatmeal, name: "Nuggets", barcode: "4069366255826", packageAmount: 750 });
    cases = (await call<OffCaseDto[]>("GET", "/api/off/cases")).body;
    expect(cases.find((c) => c.foodId === nuggets.id)!.status).toBe("open");
    // Only one's own serving changed: stays dismissed
    await call("POST", `/api/off/cases/${nuggets.id}/dismiss`);
    await call("PUT", `/api/foods/${nuggets.id}`, { ...ownOatmeal, name: "Nuggets", barcode: "4069366255826", packageAmount: 750, servings: [{ label: null, amount: 60 }] });
    expect((await call<OffCaseDto>("GET", `/api/off/cases/${nuggets.id}`)).body.status).toBe("dismissed");
  });
});
