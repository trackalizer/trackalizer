/**
 * Demo data for screenshots: creates a fresh database with one fictional account ("Alex Demo") and
 * fills every area through the app's own HTTP API (in-process, as the server tests do), so derived
 * data (budget rules and splits, stock, warranty, reminders …) stays consistent.
 *
 *   cd apps/server && node scripts/seed-demo.ts <db-path> [--today YYYY-MM-DD]
 *
 * All dates are relative to `--today` (default: the current local date). Nothing is fetched from the
 * network: background jobs (prices, calendars, Polar, Open Food Facts) are never started and every
 * outgoing fetch the app could make is replaced by one that fails.
 */
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type {
  BudgetAccountDto,
  CalendarDto,
  ContractInput,
  ContractsDto,
  ContactDto,
  DiaryEntryDto,
  DishDto,
  FoodDto,
  InventoryBookingCandidateDto,
  InventoryDetailDto,
  LedgerDetailDto,
  LedgerDto,
  PensionClaimDto,
  PensionsDto,
  PensionValueInput,
  PeriodSummaryDto,
  PortfolioDto,
  ProductDto,
  RecipeDto,
  ShopDto,
  ShoppingItemDto,
  ShoppingListDto,
  StockItemDto,
  VehicleDetailDto,
} from "@trackalizer/shared";
import { PENSION_VALUE_KEYS } from "@trackalizer/shared";
import { createApp } from "../src/app.ts";
import { loadEnv } from "../src/env.ts";

const DEMO_EMAIL = "demo@trackalizer.de";
const DEMO_PASSWORD = "demo-password-123";
const PUBLIC_URL = "http://localhost:3000";

// ---------------------------------------------------------------------------------------------
// Arguments

const args = process.argv.slice(2);
const dbPath = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--today");
const todayArg = args.includes("--today") ? args[args.indexOf("--today") + 1] : undefined;
if (!dbPath) {
  console.error("Usage: node scripts/seed-demo.ts <db-path> [--today YYYY-MM-DD]");
  process.exit(1);
}
if (existsSync(dbPath)) {
  console.error(`Refusing to run: ${dbPath} already exists (the demo seed only creates new databases).`);
  process.exit(1);
}
if (todayArg !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(todayArg)) {
  console.error("--today must be YYYY-MM-DD");
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// Dates (local days "YYYY-MM-DD"; arithmetic at noon UTC so daylight saving never shifts a day)

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = todayArg ?? localDay(new Date());
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const daysAgo = (n: number) => addDays(TODAY, -n);
const inDays = (n: number) => addDays(TODAY, n);
/** 0 = Sunday … 6 = Saturday. */
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const monthOf = (day: string) => day.slice(0, 7);
function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
/** A day of a month, clamped to its length. */
function dayOfMonth(month: string, day: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${pad(Math.min(day, last))}`;
}
/** ISO timestamp of a local wall-clock time on a day. */
function at(day: string, hour: number, minute = 0): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, hour, minute).toISOString();
}
/** Same month and day `years` earlier (29 Feb becomes 28 Feb). */
function yearsBefore(day: string, years: number): string {
  const md = day.slice(5) === "02-29" ? "02-28" : day.slice(5);
  return `${Number(day.slice(0, 4)) - years}-${md}`;
}
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

// Deterministic randomness, so the same --today gives the same data
let seed = 20261203;
function rand(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min: number, max: number) => min + rand() * (max - min);
const int = (min: number, max: number) => Math.round(between(min, max));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

// ---------------------------------------------------------------------------------------------
// App and API client

const scratch = mkdtempSync(join(tmpdir(), "trackalizer-demo-"));
const env = loadEnv({
  DATABASE_PATH: dbPath,
  PUBLIC_URL,
  WEB_DIST: "/nonexistent",
  BACKUP_PATH: join(scratch, "backups"),
  APP_PATH: join(scratch, "app"),
});
const offline: typeof fetch = async (input) => {
  throw new Error(`demo seed: network access blocked (${String(input)})`);
};
// Hono's request logger (set up by createApp) would print every call
const print = console.log;
console.log = (...parts: unknown[]) => {
  if (typeof parts[0] === "string" && /^(<--|-->) /.test(parts[0])) return;
  print(...parts);
};
const db = createDb(dbPath);
runMigrations(db);
const { app, setupCode } = createApp(db, env, {
  polarFetch: offline,
  paperlessFetch: offline,
  calendarFetch: offline,
  priceFetch: offline,
  offWriteFetch: offline,
});

let cookie = "";
let calls = 0;

/** Calls the API; any status other than 2xx throws with the path and the response body. */
async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  calls++;
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: PUBLIC_URL, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}\nRequest body: ${JSON.stringify(body)?.slice(0, 2000)}`);
  if (!cookie) {
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
  }
  return (text ? JSON.parse(text) : null) as T;
}
const get = <T>(path: string) => api<T>("GET", path);
const post = <T>(path: string, body?: unknown) => api<T>("POST", path, body);
const put = <T>(path: string, body?: unknown) => api<T>("PUT", path, body);
const T = `today=${TODAY}`;

// ---------------------------------------------------------------------------------------------
// Account and profile

async function seedAccount() {
  await post("/api/auth/sign-up/email", { email: DEMO_EMAIL, password: DEMO_PASSWORD, name: "Alex Demo", setupCode });
  if (!cookie) throw new Error("sign-up returned no session cookie");
  await put("/api/profile/body", { sex: "male", birthDate: "1989-04-17", heightCm: 181, activityLevel: "moderate" });
}

// ---------------------------------------------------------------------------------------------
// 1. Nutrition

type N = [kcal: number, fat: number, sat: number, carbs: number, sugar: number, fiber: number, protein: number, salt: number];
interface FoodSpec {
  key: string;
  name: string;
  n: N;
  unit?: "g" | "ml";
  servings?: { label: string; amount: number }[];
  pack?: number;
  barcode?: string;
}

/** EAN-13 in the 200–299 range (in-store numbers, never assigned to real products). */
function ean(body12: string): string {
  const sum = body12.split("").reduce((a, ch, i) => a + Number(ch) * (i % 2 ? 3 : 1), 0);
  return body12 + ((10 - (sum % 10)) % 10);
}

const FOODS: FoodSpec[] = [
  { key: "oats", name: "Haferflocken, kernig", n: [372, 7, 1.3, 58.7, 0.7, 10, 13.5, 0.01], pack: 500, barcode: ean("200100000001"), servings: [{ label: "1 Portion", amount: 50 }] },
  { key: "skyr", name: "Skyr natur", n: [63, 0.2, 0.1, 4, 4, 0, 11, 0.1], pack: 450, barcode: ean("200100000002") },
  { key: "banana", name: "Banane", n: [93, 0.2, 0.1, 20, 17, 2, 1.1, 0], servings: [{ label: "1 Stück", amount: 120 }] },
  { key: "bread", name: "Vollkornbrot", n: [215, 1.5, 0.3, 39, 3, 8, 7, 1.1], pack: 500, servings: [{ label: "1 Scheibe", amount: 50 }] },
  { key: "chicken", name: "Hähnchenbrustfilet", n: [105, 1.2, 0.3, 0, 0, 0, 23.5, 0.15], pack: 400 },
  { key: "rice", name: "Basmatireis (roh)", n: [350, 0.6, 0.2, 77, 0.2, 1.3, 8, 0.01], pack: 1000 },
  { key: "broccoli", name: "Brokkoli", n: [34, 0.4, 0.1, 2.7, 1.7, 3, 3.8, 0.03] },
  { key: "oil", name: "Olivenöl nativ extra", unit: "ml", n: [824, 91.6, 14, 0, 0, 0, 0, 0], pack: 750, servings: [{ label: "1 EL", amount: 10 }] },
  { key: "cheese", name: "Gouda, mittelalt", n: [356, 27.4, 17.6, 0, 0, 0, 25, 1.8], pack: 250, servings: [{ label: "1 Scheibe", amount: 25 }] },
  { key: "apple", name: "Apfel", n: [54, 0.2, 0, 12, 10, 2.3, 0.3, 0], servings: [{ label: "1 Stück", amount: 160 }] },
  { key: "nuts", name: "Nussmischung", n: [607, 53, 6, 9, 4, 7.5, 20, 0.02], pack: 200, servings: [{ label: "1 Handvoll", amount: 30 }] },
  { key: "salmon", name: "Lachsfilet", n: [197, 13, 2.6, 0, 0, 0, 20, 0.1], pack: 250, servings: [{ label: "1 Filet", amount: 125 }] },
  { key: "egg", name: "Eier (M)", n: [137, 9.3, 2.7, 1.3, 0.7, 0, 12.6, 0.36], servings: [{ label: "1 Ei", amount: 58 }] },
  { key: "potato", name: "Kartoffeln, festkochend", n: [70, 0.1, 0, 15, 0.8, 1.6, 2, 0], pack: 2000 },
  { key: "yoghurt", name: "Naturjoghurt 3,5 %", n: [64, 3.5, 2.3, 4.5, 4.5, 0, 3.6, 0.13], pack: 500, barcode: ean("200100000003") },
  { key: "tomato", name: "Tomaten", n: [18, 0.2, 0, 2.6, 2.6, 1.2, 1, 0.01] },
  { key: "pasta", name: "Vollkornnudeln (roh)", n: [350, 2.5, 0.5, 64, 3, 8, 13, 0.01], pack: 500 },
  { key: "lentils", name: "Rote Linsen (roh)", n: [340, 1.5, 0.2, 50, 2, 11, 25, 0.03], pack: 500 },
  { key: "pepper", name: "Paprika, rot", n: [31, 0.3, 0.1, 6, 4.2, 2.1, 1, 0], servings: [{ label: "1 Stück", amount: 150 }] },
  { key: "milk", name: "Milch 1,5 %", unit: "ml", n: [47, 1.5, 1, 4.9, 4.9, 0, 3.4, 0.13], pack: 1000, barcode: ean("200100000004") },
  { key: "butter", name: "Butter", n: [741, 82, 55, 0.6, 0.6, 0, 0.7, 0.02], pack: 250, servings: [{ label: "1 Portion", amount: 10 }] },
  { key: "honey", name: "Blütenhonig", n: [327, 0, 0, 81, 81, 0, 0.4, 0], pack: 500, servings: [{ label: "1 TL", amount: 8 }] },
  { key: "coffee", name: "Kaffee, schwarz", unit: "ml", n: [2, 0, 0, 0.3, 0, 0, 0.1, 0], servings: [{ label: "1 Tasse", amount: 200 }] },
  { key: "tuna", name: "Thunfisch im eigenen Saft", n: [110, 1, 0.3, 0, 0, 0, 25, 1], pack: 150, servings: [{ label: "1 Dose", amount: 150 }] },
  { key: "mozzarella", name: "Mozzarella", n: [241, 17, 12, 1, 1, 0, 19, 0.5], pack: 125, servings: [{ label: "1 Kugel", amount: 125 }] },
];

const food: Record<string, FoodDto> = {};
const recipe: Record<string, RecipeDto> = {};

async function seedFoods() {
  for (const f of FOODS) {
    const [energyKcal, fat, saturatedFat, carbs, sugar, fiber, protein, salt] = f.n;
    food[f.key] = await post<FoodDto>("/api/foods", {
      name: f.name,
      brand: null,
      barcode: f.barcode ?? null,
      unit: f.unit ?? "g",
      nutrients: { energyKcal, fat, saturatedFat, carbs, sugar, fiber, protein, salt },
      servings: f.servings ?? [],
      packageAmount: f.pack ?? null,
    });
  }
  for (const key of ["oats", "skyr", "coffee", "banana"]) await put(`/api/foods/${food[key]!.id}/favorite`);

  const recipes: { key: string; name: string; servings: number; cookedWeight: number | null; items: [string, number][] }[] = [
    { key: "oats", name: "Overnight Oats mit Banane", servings: 1, cookedWeight: null, items: [["oats", 60], ["skyr", 150], ["milk", 100], ["banana", 100], ["honey", 8]] },
    { key: "dal", name: "Linsen-Dal mit Paprika", servings: 4, cookedWeight: 1500, items: [["lentils", 250], ["tomato", 400], ["pepper", 300], ["oil", 15], ["potato", 200]] },
    { key: "traybake", name: "Ofengemüse mit Hähnchen", servings: 4, cookedWeight: 1700, items: [["chicken", 500], ["potato", 800], ["pepper", 300], ["broccoli", 300], ["oil", 30]] },
  ];
  for (const r of recipes) {
    recipe[r.key] = await post<RecipeDto>("/api/recipes", {
      name: r.name,
      servings: r.servings,
      cookedWeight: r.cookedWeight,
      ingredients: r.items.map(([k, amount]) => ({ foodId: food[k]!.id, amount })),
    });
  }

  // Manual targets: 2,000 kcal on average, a bit more on Saturday and Sunday
  await put("/api/goals", { validFrom: daysAgo(120), goal: { mode: "manual", energyKcal: 2000, protein: 140, carbs: 210, fat: 70, weekendExtra: 200 } });
}

type Part = [foodKey: string, amount: number] | [recipeKey: `recipe:${string}`, servings: number];

const BREAKFASTS: Part[][] = [
  [["recipe:oats", 1], ["coffee", 200], ["milk", 30]],
  [["bread", 100], ["butter", 10], ["cheese", 50], ["egg", 58], ["coffee", 200]],
  [["skyr", 250], ["oats", 40], ["banana", 120], ["honey", 8], ["coffee", 200], ["milk", 30]],
];
const LUNCHES: Part[][] = [
  [["recipe:dal", 1.3], ["bread", 50]],
  [["pasta", 100], ["tuna", 150], ["tomato", 200], ["oil", 10]],
  [["rice", 80], ["chicken", 180], ["broccoli", 200], ["oil", 10]],
];
const DINNERS: Part[][] = [
  [["salmon", 125], ["potato", 300], ["broccoli", 200], ["butter", 5]],
  [["recipe:traybake", 1]],
  [["bread", 100], ["mozzarella", 125], ["tomato", 200], ["oil", 5]],
  [["egg", 174], ["pepper", 150], ["bread", 50], ["butter", 10]],
];
const SNACKS: Part[][] = [[["apple", 160]], [["nuts", 30]], [["yoghurt", 150], ["honey", 8]], [["banana", 120]], [["apple", 160], ["nuts", 20]]];

/** Logs the parts of a meal; `factor` scales the amounts. Returns the entries. */
async function logMeal(date: string, meal: string, parts: Part[], factor = 1): Promise<DiaryEntryDto[]> {
  const out: DiaryEntryDto[] = [];
  for (const [key, value] of parts) {
    if (key.startsWith("recipe:")) {
      const r = recipe[key.slice(7)]!;
      const serving = r.food.servings[0]!;
      const count = Math.round(value * factor * 10) / 10;
      out.push(await post<DiaryEntryDto>("/api/diary", { date, meal, foodId: r.food.id, amount: Math.round(serving.amount * count), servingLabel: serving.label, servingCount: count }));
    } else {
      const f = food[key]!;
      const amount = factor === 1 || key === "coffee" || key === "milk" ? value : round5(value * factor);
      const serving = f.servings.find((s) => amount >= s.amount && Math.abs(amount / s.amount - Math.round(amount / s.amount)) < 0.01);
      const count = serving ? Math.round(amount / serving.amount) : null;
      out.push(await post<DiaryEntryDto>("/api/diary", { date, meal, foodId: f.id, amount, servingLabel: serving ? serving.label : null, servingCount: count }));
    }
  }
  return out;
}

const kcalOf = (entries: DiaryEntryDto[]) => entries.reduce((a, e) => a + (e.nutrients.energyKcal ?? 0), 0);

async function seedDiary() {
  let dishSource: { salmon?: string[]; breakfast?: string[] } = {};
  for (let back = 27; back >= 0; back--) {
    const date = daysAgo(back);
    const wd = weekday(date);
    const weekend = wd === 0 || wd === 6;
    const target = weekend ? 2200 : 1920;
    const breakfast = await logMeal(date, "breakfast", BREAKFASTS[(back + (weekend ? 1 : 0)) % BREAKFASTS.length]!);
    const lunch = await logMeal(date, "lunch", LUNCHES[back % LUNCHES.length]!);
    if (back === 0) break; // today: only breakfast and lunch so far
    const snackParts = [pick(SNACKS), ...(rand() < 0.4 ? [pick(SNACKS)] : [])].flat();
    const snacks = await logMeal(date, "snacks", snackParts);
    // Most days a little under the target, some slightly over
    const desired = target * (rand() < 0.22 ? between(1.01, 1.08) : between(0.86, 0.99));
    const dinnerParts = DINNERS[(back * 3 + 1) % DINNERS.length]!;
    const base = kcalOf(breakfast) + kcalOf(lunch) + kcalOf(snacks);
    // Probe the dinner's energy at factor 1 from the foods' values
    const dinnerKcal = dinnerParts.reduce((a, [k, v]) => {
      if (k.startsWith("recipe:")) {
        const r = recipe[k.slice(7)]!;
        return a + ((r.food.nutrients.energyKcal ?? 0) * r.food.servings[0]!.amount * v) / 100;
      }
      return a + ((food[k]!.nutrients.energyKcal ?? 0) * v) / 100;
    }, 0);
    const factor = Math.min(1.6, Math.max(0.6, (desired - base) / dinnerKcal));
    const dinner = await logMeal(date, "dinner", dinnerParts, Math.round(factor * 4) / 4);
    if (dinnerParts === DINNERS[0] && !dishSource.salmon) dishSource.salmon = dinner.map((e) => e.id);
    if (back === 20) dishSource.breakfast = breakfast.map((e) => e.id);
  }
  if (dishSource.salmon) await post<DishDto>("/api/dishes", { name: "Lachs mit Kartoffeln und Brokkoli", entryIds: dishSource.salmon });
  if (dishSource.breakfast) await post<DishDto>("/api/dishes", { name: "Mein Frühstück", entryIds: dishSource.breakfast });
  dishSource = {};
}

// ---------------------------------------------------------------------------------------------
// 2. Body and activity

async function seedBody() {
  let n = 0;
  for (let back = 90; back >= 0; back -= 1) {
    // Every day or every second day, more often lately
    if (back > 0 && rand() < (back > 30 ? 0.42 : 0.25)) continue;
    const progress = (90 - back) / 90;
    const trend = 82.1 - 3.6 * progress + 0.25 * Math.sin(progress * 9);
    const weekendBump = [0, 6].includes(weekday(daysAgo(back))) ? 0.25 : weekday(daysAgo(back)) === 1 ? 0.35 : 0;
    const weight = Math.round((trend + weekendBump + between(-0.3, 0.3)) * 10) / 10;
    const values: { metric: string; value: number }[] = [{ metric: "body.weight", value: weight }];
    if (n % 3 === 0) {
      const fat = 23.4 - 2.2 * progress + between(-0.4, 0.4);
      values.push({ metric: "body.fat_percentage", value: Math.round(fat * 10) / 10 });
      values.push({ metric: "body.muscle_mass", value: Math.round((weight * (1 - fat / 100) * 0.94 + between(-0.2, 0.2)) * 10) / 10 });
      values.push({ metric: "body.water_percentage", value: Math.round(between(54.5, 57) * 10) / 10 });
    }
    await post("/api/measurements/batch", { measuredAt: at(daysAgo(back), 7, int(0, 40)), values });
    n++;
  }

  // Daily activity as the Android app's Health Connect sync sends it (local midnight, one value per day)
  const values: { metric: string; value: number; measuredAt: string; externalId: string }[] = [];
  for (let back = 90; back >= 0; back--) {
    const date = daysAgo(back);
    const wd = weekday(date);
    let steps = wd === 0 || wd === 6 ? int(6000, 14000) : int(4200, 10500);
    if (rand() < 0.12) steps = int(11000, 14000);
    if (back === 0) steps = 5240;
    const active = Math.round(steps * between(0.036, 0.046) + (wd === 3 ? 120 : 0));
    const rest = int(54, 61) - Math.round((90 - back) / 45);
    const sleep = int(390, 470);
    for (const [metric, value] of [
      ["activity.steps", steps],
      ["activity.active_energy", active],
      ["vitals.resting_heart_rate", rest],
      ...(back > 0 ? [["sleep.duration", sleep]] : []),
    ] as [string, number][]) {
      values.push({ metric, value, measuredAt: at(date, 0), externalId: `${metric}:${date}` });
    }
  }
  await post("/api/measurements/sync", { connector: "health_connect", values });
}

// ---------------------------------------------------------------------------------------------
// 3. Contacts and calendar

const contacts: Record<string, ContactDto> = {};

async function seedContacts() {
  const people: { key: string; first: string; last: string; inDays: number; age: number; groups: string[]; favorite?: boolean; company?: string; notes?: string }[] = [
    { key: "laura", first: "Laura", last: "Demo", inDays: 4, age: 31, groups: ["Familie"], favorite: true, notes: "Schwester" },
    { key: "jonas", first: "Jonas", last: "Hoffmann", inDays: 12, age: 36, groups: ["Freunde"], favorite: true },
    { key: "mia", first: "Mia", last: "Schulz", inDays: 26, age: 34, groups: ["Freunde"] },
    { key: "petra", first: "Petra", last: "Schmid", inDays: 58, age: 52, groups: ["Haushalt"], favorite: true, notes: "Haushaltshilfe, freitags" },
    { key: "mama", first: "Renate", last: "Demo", inDays: 97, age: 63, groups: ["Familie"], favorite: true },
    { key: "tobias", first: "Tobias", last: "Wagner", inDays: 151, age: 38, groups: ["Arbeit"], company: "Muster Software GmbH" },
    { key: "sabine", first: "Sabine", last: "Keller", inDays: 214, age: 45, groups: ["Arbeit"], company: "Muster Software GmbH" },
    { key: "felix", first: "Felix", last: "Braun", inDays: 302, age: 29, groups: ["Sport"], notes: "Laufgruppe" },
  ];
  for (const p of people) {
    const next = inDays(p.inDays);
    contacts[p.key] = await post<ContactDto>("/api/contacts", {
      firstName: p.first,
      lastName: p.last,
      company: p.company ?? "",
      phones: [{ label: "mobil", value: `+49 170 0000${String(100 + people.indexOf(p)).padStart(3, "0")}` }],
      emails: [{ label: "privat", value: `${p.first.toLowerCase()}.${p.last.toLowerCase()}@example.org` }],
      addresses: p.key === "mama" ? [{ label: "privat", street: "Lindenweg 7", postalCode: "79098", city: "Freiburg", country: "Deutschland" }] : [],
      birthday: yearsBefore(next, p.age),
      dates: p.key === "laura" ? [{ label: "Hochzeitstag", date: yearsBefore(inDays(180), 3) }] : [],
      notes: p.notes ?? "",
      favorite: p.favorite ?? false,
      groups: p.groups,
    });
  }
}

/** The weekday (0 = Sunday) on or after a day. */
const nextWeekday = (day: string, wd: number) => addDays(day, (wd - weekday(day) + 7) % 7);

async function seedCalendar() {
  const calendars = await get<CalendarDto[]>(`/api/calendar/calendars?timeZone=${encodeURIComponent(TIME_ZONE)}`);
  const local = calendars.find((c) => c.kind === "local");
  if (!local) throw new Error("no local calendar");
  await post("/api/calendar/calendars", { kind: "holidays", name: "Feiertage Baden-Württemberg", color: "stone", holidays: { country: "DE", region: "BW" }, timeZone: TIME_ZONE });
  const work = await post<CalendarDto>("/api/calendar/calendars", { kind: "local", name: "Arbeit", color: "blue", timeZone: TIME_ZONE, reminders: [15] });

  const timed = (calendarId: string, title: string, day: string, from: string, to: string, extra: Record<string, unknown> = {}) =>
    post("/api/calendar/events", { calendarId, title, allDay: false, start: `${day}T${from}`, end: `${day}T${to}`, timeZone: TIME_ZONE, ...extra });
  const allDay = (calendarId: string, title: string, start: string, end: string, extra: Record<string, unknown> = {}) =>
    post("/api/calendar/events", { calendarId, title, allDay: true, start, end, timeZone: TIME_ZONE, ...extra });

  const mondayBefore = nextWeekday(daysAgo(20), 1);
  await timed(work.id, "Team-Meeting", mondayBefore, "09:30", "10:30", { location: "Raum Neckar / Videocall", recurrence: { freq: "weekly", interval: 1, byDay: ["MO"] } });
  await timed(work.id, "Sprint-Review", nextWeekday(inDays(9), 4), "14:00", "15:30", { location: "Raum Neckar" });
  await timed(local.id, "Yoga", nextWeekday(daysAgo(60), 3), "19:00", "20:15", { location: "Yogastudio Lotus", recurrence: { freq: "weekly", interval: 1, byDay: ["WE"] } });
  await timed(local.id, "Laufgruppe", nextWeekday(daysAgo(40), 6), "09:00", "10:15", { location: "Treffpunkt Parkplatz Waldheim", recurrence: { freq: "weekly", interval: 2, byDay: ["SA"] } });
  await timed(local.id, "Zahnarzt – Kontrolle", inDays(5), "08:30", "09:15", { location: "Zahnarztpraxis am Marktplatz", reminders: [1440, 60] });
  await timed(local.id, "Friseur", inDays(13), "17:30", "18:15");
  const dec = TODAY.slice(5, 7) === "11" || TODAY.slice(5, 7) === "12";
  await timed(local.id, dec ? "Weihnachtsmarkt mit Jonas und Mia" : "Biergarten mit Jonas und Mia", nextWeekday(inDays(6), 5), "18:30", "21:30", { location: dec ? "Schlossplatz" : "Biergarten am See" });
  await timed(local.id, "Abendessen bei Mama", nextWeekday(inDays(15), 0), "17:00", "20:00", { location: "Freiburg" });
  await allDay(local.id, "Wochenende in Freiburg", nextWeekday(inDays(17), 5), addDays(nextWeekday(inDays(17), 5), 2), { location: "Freiburg im Breisgau" });
  await timed(local.id, "Steuerberater – Unterlagen abgeben", inDays(24), "16:00", "16:45");
  await allDay(local.id, "Urlaub", inDays(33), inDays(40), { notes: "Skiurlaub im Allgäu" });
  // Past two weeks
  await timed(local.id, "Hausarzt – Blutabnahme", daysAgo(9), "07:45", "08:15");
  await timed(local.id, "Konzert", daysAgo(4), "20:00", "23:00", { location: "Porsche-Arena" });
  await timed(local.id, "Fahrradwerkstatt – Rad abholen", daysAgo(12), "17:00", "17:30");
}

// ---------------------------------------------------------------------------------------------
// 4. Open items

const ledgers: Record<string, LedgerDto> = {};

async function seedLedgers() {
  ledgers.petra = await post<LedgerDto>("/api/ledgers", { name: "Petra (Haushaltshilfe)", contactId: contacts.petra!.id, notes: "Putzt freitags, 3 Stunden à 20 €." });
  const id = ledgers.petra.id;
  const firstFriday = nextWeekday(daysAgo(84), 5);
  await post(`/api/ledgers/${id}/charges`, { kind: "charge", description: "Reinigung (3 Std.)", amount: 6000, start: firstFriday, recurrence: { freq: "weekly", interval: 1, byDay: ["FR"] } });
  // Monthly transfers at the start of the month, a little behind the cleaning
  for (let m = 2; m >= 0; m--) {
    const date = dayOfMonth(addMonths(monthOf(TODAY), -m), 2);
    if (date <= TODAY && date > firstFriday) await post(`/api/ledgers/${id}/entries`, { date, kind: "payment", description: "Überweisung", amount: -24000 });
  }
  await post(`/api/ledgers/${id}/entries`, { date: daysAgo(18), kind: "other", description: "Putzmittel und Schwämme besorgt", amount: 1249 });
  await post(`/api/ledgers/${id}/entries`, { date: daysAgo(11), kind: "purchase", description: "Kaffee für Petra mitgebracht", amount: -699 });

  ledgers.jonas = await post<LedgerDto>("/api/ledgers", { name: "Jonas", contactId: contacts.jonas!.id });
  await post(`/api/ledgers/${ledgers.jonas.id}/entries`, { date: daysAgo(30), kind: "purchase", description: "Konzertkarten (2 ×) für Jonas", amount: -8900 });
  await post(`/api/ledgers/${ledgers.jonas.id}/entries`, { date: daysAgo(4), kind: "charge", description: "Jonas hat die Getränke bezahlt", amount: 2400 });
  await post(`/api/ledgers/${ledgers.jonas.id}/entries`, { date: daysAgo(2), kind: "payment", description: "PayPal von Jonas", amount: 4000 });
}

// ---------------------------------------------------------------------------------------------
// 5. Shopping, products, prices, stock

const products: Record<string, ProductDto> = {};

async function seedShopping() {
  const shops: Record<string, ShopDto> = {};
  for (const [key, name] of [["rewe", "REWE"], ["aldi", "Aldi"], ["dm", "dm"], ["market", "Wochenmarkt"]] as const) shops[key] = await post<ShopDto>("/api/shopping/shops", { name });

  for (const [key, name, unit, pack] of [
    ["tabs", "Spülmaschinentabs", "pcs", 40],
    ["paper", "Toilettenpapier", "pcs", 8],
    ["detergent", "Waschmittel", "ml", 1500],
    ["toothpaste", "Zahnpasta", "ml", 75],
    ["beans", "Kaffeebohnen", "g", 1000],
  ] as const) {
    products[key] = await post<ProductDto>("/api/products", { name, unit, packageAmount: pack, budgetCategoryId: key === "toothpaste" ? "preset-drugstore" : key === "beans" ? "preset-groceries" : "preset-household" });
  }

  const items: [string, string, string[], boolean, string?][] = [
    ["Milch", "2 l", ["rewe", "aldi"], false],
    ["Bananen", "1 Bund", ["aldi"], false],
    ["Brokkoli", "2", ["market"], false],
    ["Skyr", "2 Becher", ["rewe"], false],
    ["Zahnpasta", "", ["dm"], false],
    ["Vollkornbrot", "", ["market"], true],
    ["Haferflocken", "1 kg", ["aldi"], true],
    ["Backpapier", "", ["rewe"], true],
    ["Geschenkpapier", "", [], false, "für Lauras Geburtstag"],
  ];
  for (const [name, quantity, shopKeys, checked, note] of items) {
    const { item } = await post<{ item: ShoppingItemDto }>("/api/shopping/items", { name, quantity, note: note ?? "", shopIds: shopKeys.map((k) => shops[k]!.id) });
    if (checked) await post(`/api/shopping/items/${item.id}/check`, { checked: true });
  }

  // Prices by hand over the last four months (the note is shown as the shop)
  const priced: [kind: "food" | "product", key: string, cents: number, shops: string[]][] = [
    ["food", "oats", 89, ["Aldi", "REWE"]],
    ["food", "skyr", 179, ["REWE", "Aldi"]],
    ["food", "milk", 115, ["Aldi", "REWE"]],
    ["food", "bread", 289, ["Wochenmarkt"]],
    ["food", "chicken", 549, ["REWE", "Aldi"]],
    ["food", "rice", 299, ["REWE"]],
    ["food", "salmon", 499, ["Aldi"]],
    ["food", "cheese", 229, ["REWE", "Aldi"]],
    ["food", "pasta", 129, ["Aldi", "REWE"]],
    ["food", "lentils", 189, ["REWE"]],
    ["food", "tuna", 179, ["Aldi"]],
    ["food", "mozzarella", 99, ["Aldi", "REWE"]],
    ["food", "yoghurt", 119, ["REWE"]],
    ["food", "oil", 899, ["REWE"]],
    ["food", "butter", 239, ["Aldi"]],
    ["product", "tabs", 649, ["dm"]],
    ["product", "paper", 425, ["dm", "REWE"]],
    ["product", "detergent", 895, ["dm"]],
    ["product", "toothpaste", 195, ["dm"]],
    ["product", "beans", 1399, ["REWE", "Aldi"]],
  ];
  for (const [kind, key, cents, shopNames] of priced) {
    for (let i = 0; i < 4; i++) {
      const date = daysAgo(int(4, 20) + i * 28);
      const price = Math.round(cents * between(0.93, 1.07));
      await post("/api/receipts/prices", {
        foodId: kind === "food" ? food[key]!.id : null,
        productId: kind === "product" ? products[key]!.id : null,
        date,
        price,
        packs: 1,
        amount: null,
        note: shopNames[i % shopNames.length]!,
      });
    }
  }
  // Loose produce bought by weight
  for (const [key, centsPerKg] of [["banana", 199], ["apple", 279], ["tomato", 349], ["broccoli", 299], ["potato", 149]] as const) {
    for (let i = 0; i < 3; i++) {
      const grams = int(6, 14) * 100;
      await post("/api/receipts/prices", { foodId: food[key]!.id, productId: null, date: daysAgo(int(2, 25) + i * 30), price: Math.round((centsPerKg * grams * between(0.95, 1.05)) / 1000), packs: null, amount: grams, note: key === "potato" ? "Wochenmarkt" : "Aldi" });
    }
  }

  // Stock: some with a fixed daily use, some measured from counts
  const fixed: [kind: "food" | "product", key: string, packs: number, perDay: number, reorder: number | null][] = [
    ["food", "oats", 3, 0.1, 7],
    ["food", "milk", 4, 0.25, 3],
    ["food", "tuna", 5, 0.15, null],
    ["product", "beans", 1.5, 0.05, 10],
    ["product", "tabs", 0.3, 0.025, 14],
  ];
  for (const [kind, key, packs, perDay, reorder] of fixed) {
    const item = await post<StockItemDto>("/api/stock", { foodId: kind === "food" ? food[key]!.id : null, productId: kind === "product" ? products[key]!.id : null, quantity: packs, date: TODAY });
    await put(`/api/stock/${item.id}/settings`, { minQuantity: kind === "food" ? 1 : null, listName: "", dailyUse: perDay, reorderDays: reorder });
  }
  const measured: [kind: "food" | "product", key: string, counts: [number, number][]][] = [
    ["food", "lentils", [[60, 4], [38, 3], [17, 2], [3, 2]]],
    ["food", "pasta", [[55, 6], [35, 4], [14, 3], [2, 2]]],
    ["product", "paper", [[70, 3], [42, 2], [20, 1.5], [1, 1]]],
    ["product", "detergent", [[80, 2], [45, 1.6], [10, 1.2]]],
  ];
  for (const [kind, key, counts] of measured) {
    const [[firstBack, firstQty], ...rest] = counts as [[number, number], ...[number, number][]];
    const item = await post<StockItemDto>("/api/stock", { foodId: kind === "food" ? food[key]!.id : null, productId: kind === "product" ? products[key]!.id : null, quantity: firstQty, date: daysAgo(firstBack) });
    for (const [back, quantity] of rest) await put(`/api/stock/${item.id}`, { quantity, date: daysAgo(back) });
    await put(`/api/stock/${item.id}/settings`, { minQuantity: 1, listName: "", dailyUse: null, reorderDays: 10 });
  }
}

// ---------------------------------------------------------------------------------------------
// 7. Vehicles

let carId = "";
const fuelStops: { date: string; amount: number }[] = [];

async function seedVehicle() {
  const car = await post<{ id: string }>("/api/vehicles", { name: "VW Golf Variant", plate: "S-AD 2024", model: "Golf VIII Variant 1.5 TSI", fuel: "petrol", notes: "Gekauft als Jahreswagen." });
  carId = car.id;
  const startKm = 41_230;
  let km = startKm;
  const start = daysAgo(182);
  await post(`/api/vehicles/${car.id}/readings`, { date: start, km, note: "Stand bei Übernahme der Daten" });
  for (let d = 13; d <= 182; d += int(12, 17)) {
    const date = addDays(start, d);
    if (date > TODAY) break;
    km += int(560, 780);
    const litres = Math.round(between(38, 46) * 100) / 100;
    const pricePerLitre = between(1.66, 1.82);
    const amount = Math.round(litres * pricePerLitre * 100);
    await post(`/api/vehicles/${car.id}/costs`, { date, kind: "fuel", amount, km, quantity: litres, fullTank: true, note: pick(["ARAL", "Shell", "JET"]) });
    fuelStops.push({ date, amount });
  }
  for (let m = 5; m >= 0; m--) {
    const date = dayOfMonth(addMonths(monthOf(TODAY), -m), 1);
    if (date > start && date <= TODAY) await post(`/api/vehicles/${car.id}/readings`, { date, km: Math.round(startKm + ((km - startKm) * dayDiff(start, date)) / 182), note: "" });
  }
  await post(`/api/vehicles/${car.id}/costs`, { date: daysAgo(160), kind: "insurance", amount: 52_840, km: null, quantity: null, fullTank: false, note: "Kfz-Versicherung (Haftpflicht + Teilkasko), jährlich" });
  await post(`/api/vehicles/${car.id}/costs`, { date: daysAgo(150), kind: "tax", amount: 9_800, km: null, quantity: null, fullTank: false, note: "Kfz-Steuer" });
  await post(`/api/vehicles/${car.id}/costs`, { date: daysAgo(101), kind: "service", amount: 38_960, km: startKm + 2_700, quantity: null, fullTank: false, note: "Inspektion mit Ölwechsel" });
  await post(`/api/vehicles/${car.id}/costs`, { date: daysAgo(48), kind: "tyres", amount: 6_000, km: km - 900, quantity: null, fullTank: false, note: "Wechsel auf Winterreifen" });
  await post(`/api/vehicles/${car.id}/costs`, { date: daysAgo(22), kind: "wash", amount: 1_490, km: null, quantity: null, fullTank: false, note: "Waschstraße" });
  await post(`/api/vehicles/${car.id}/reminders`, { kind: "hu", title: "HU", dueDate: inDays(23), intervalMonths: 24, notes: "TÜV-Termin noch vereinbaren" });
  await post(`/api/vehicles/${car.id}/reminders`, { kind: "service", title: "Inspektion", dueDate: addDays(daysAgo(101), 365), dueKm: startKm + 2_700 + 15_000, intervalMonths: 12, intervalKm: 15_000 });
  await post(`/api/vehicles/${car.id}/reminders`, { kind: "tyres", title: "Sommerreifen", dueDate: inDays(125), notes: "" });
}

// ---------------------------------------------------------------------------------------------
// 8. Household budget

const accounts: Record<string, BudgetAccountDto> = {};
let bookingCount = 0;

async function booking(account: string, date: string, amount: number, counterparty: string, purpose = "", extra: Record<string, unknown> = {}) {
  if (date > TODAY) return;
  await post("/api/budget/bookings", { accountId: accounts[account]!.id, date, amount, counterparty, purpose, ...extra });
  bookingCount++;
}

async function seedBudget() {
  const startMonth = addMonths(monthOf(TODAY), -3);
  const start = `${startMonth}-01`;
  accounts.giro = await post<BudgetAccountDto>("/api/budget/accounts", { name: "Girokonto", kind: "giro", iban: "DE89 3704 0044 0532 0130 00", openingBalance: 241_870 });
  accounts.savings = await post<BudgetAccountDto>("/api/budget/accounts", { name: "Tagesgeld", kind: "instant", openingBalance: 865_000 });
  accounts.card = await post<BudgetAccountDto>("/api/budget/accounts", { name: "Kreditkarte", kind: "credit", openingBalance: 0 });
  accounts.broker = await post<BudgetAccountDto>("/api/budget/accounts", { name: "Verrechnungskonto Depot", kind: "broker", openingBalance: 18_342 });

  // Own subcategories next to the built-in ones
  const cat = await post<{ id: string }>("/api/budget/categories", { name: "Haustier", parentId: "preset-other" });

  const rules: [text: string, category: string | null, direction?: "in" | "out", account?: string][] = [
    ["REWE", "preset-groceries"],
    ["ALDI", "preset-groceries"],
    ["Wochenmarkt", "preset-groceries"],
    ["Muster Software GmbH", "preset-salary", "in"],
    ["Hausverwaltung Keller", "preset-rent"],
    ["Stadtwerke", "preset-utilities"],
    ["NetzPlus", "preset-internet_phone"],
    ["Petra Schmid", "preset-household_help"],
    ["ARAL", "preset-fuel"],
    ["Shell", "preset-fuel"],
    ["JET Tankstelle", "preset-fuel"],
    ["Spotify", "preset-subscriptions"],
    ["Netflix", "preset-subscriptions"],
    ["Muster Versicherung", "preset-insurance"],
    ["Beispiel Leben", "preset-insurance"],
    ["Yogastudio Lotus", "preset-sports"],
    ["dm-drogerie", "preset-drugstore"],
    ["Apotheke", "preset-pharmacy"],
    ["Pizzeria", "preset-restaurants"],
    ["Deutsche Bahn", "preset-public_transport"],
    ["Fressnapf", cat.id],
    ["BAUHAUS", "preset-household"],
    ["Amazon", "preset-other_shopping"],
    ["Kreditkartenabrechnung", null],
    ["Sparrate Tagesgeld", null],
    ["Sparplan Depot", null],
  ];
  for (const [text, categoryId, direction] of rules) {
    await post("/api/budget/rules", { text, categoryId, transfer: categoryId === null, direction: direction ?? "any" });
  }
  // Distributions and interest the depot import books on the settlement account
  await post("/api/budget/rules", { counterpartyText: "Depot", direction: "in", accountId: accounts.broker.id, categoryId: "preset-other_income" });

  const months = [0, 1, 2, 3].map((i) => addMonths(startMonth, i));
  const cardByMonth = new Map<string, number>();
  const card = async (date: string, amount: number, counterparty: string, purpose = "") => {
    if (date > TODAY) return;
    cardByMonth.set(monthOf(date), (cardByMonth.get(monthOf(date)) ?? 0) + amount);
    await booking("card", date, amount, counterparty, purpose);
  };
  for (const month of months) {
    const label = `${month.slice(5)}/${month.slice(0, 4)}`;
    await booking("giro", dayOfMonth(month, 1), -98_000, "Hausverwaltung Keller", `Miete ${label} Wohnung 3. OG links`);
    await booking("giro", dayOfMonth(month, 1), -4_850, "Muster Versicherung AG", "Beitrag Hausrat/Haftpflicht");
    await booking("giro", dayOfMonth(month, 1), -9_000, "Beispiel Leben AG", "Beitrag MUSTERRENTE 77-123456-1");
    await booking("giro", dayOfMonth(month, 2), -24_000, "Petra Schmid", "Reinigung");
    await booking("giro", dayOfMonth(month, 5), -9_200, "Stadtwerke Stuttgart", "Abschlag Strom/Gas");
    await booking("giro", dayOfMonth(month, 10), -3_999, "NetzPlus GmbH", "Internet und Festnetz");
    await booking("giro", dayOfMonth(month, 2), -4_900, "Yogastudio Lotus", "Mitgliedsbeitrag");
    await booking("giro", dayOfMonth(month, 15), -30_000, "Scalable Capital", "Sparplan Depot", { transfer: true });
    await booking("giro", dayOfMonth(month, 27), -40_000, "Alex Demo", "Sparrate Tagesgeld");
    await booking("savings", dayOfMonth(month, 27), 40_000, "Alex Demo", "Sparrate Tagesgeld");
    await booking("giro", dayOfMonth(month, 27), 348_250, "Muster Software GmbH", `Gehalt ${label}`);
    await card(dayOfMonth(month, 15), -1_199, "Spotify", "Premium Family");
    await card(dayOfMonth(month, 18), -1_399, "Netflix", "Standard-Abo");
    // Groceries twice a week, alternating shops
    for (let d = 1; d <= 31; d += int(2, 5)) {
      const date = dayOfMonth(month, d);
      if (monthOf(date) !== month) break;
      const shop = pick(["REWE Markt GmbH", "ALDI SUED", "REWE Markt GmbH", "Wochenmarkt Stand Huber"]);
      await booking("giro", date, -int(shop.startsWith("Wochen") ? 1_200 : 2_400, shop.startsWith("Wochen") ? 2_800 : 7_900), shop, "Kartenzahlung");
    }
    await booking("giro", dayOfMonth(month, int(6, 12)), -int(1_800, 3_600), "dm-drogerie markt", "Kartenzahlung");
    await card(dayOfMonth(month, int(8, 25)), -int(3_200, 6_400), "Pizzeria Da Marco", "Kartenzahlung");
    if (rand() < 0.6) await booking("giro", dayOfMonth(month, int(3, 26)), -int(800, 2_400), "Apotheke am Markt", "Kartenzahlung");
    await card(dayOfMonth(month, int(4, 24)), -int(1_900, 4_900), "Deutsche Bahn", "Fahrkarte");
    await booking("giro", dayOfMonth(month, int(10, 20)), -int(2_200, 3_400), "Fressnapf", "Katzenfutter");
  }
  await card(daysAgo(66), -2_999, "Amazon EU", "Bestellung 302-0000000-0000001");
  // The card is settled on the 3rd of the next month
  for (const [month, sum] of cardByMonth) {
    const date = dayOfMonth(addMonths(month, 1), 3);
    await booking("giro", date, sum, "Kreditkartenabrechnung", `Abrechnung ${month}`);
    await booking("card", date, -sum, "Kreditkartenabrechnung", `Ausgleich ${month}`);
  }
  // Fuel stops of the car (matched to the fuel costs automatically where they agree)
  for (const stop of fuelStops) if (stop.date >= start) await booking("giro", stop.date, -stop.amount, pick(["ARAL Station", "Shell Deutschland", "JET Tankstelle"]), "Kartenzahlung Tankstelle");
  // Purchases that belong to inventory items
  await booking("giro", daysAgo(41), -8_999, "BAUHAUS", "Kartenzahlung Filiale 0815");

  // Monthly budgets from the first month on
  for (const [categoryId, amount] of [
    ["preset-groceries", 45_000],
    ["preset-restaurants", 8_000],
    ["preset-fuel", 20_000],
    ["preset-drugstore", 5_000],
    ["preset-public_transport", 6_000],
    ["preset-subscriptions", 3_000],
  ] as const) {
    await put("/api/budget/limits", { categoryId, household: false, fromMonth: startMonth, amount });
  }

  // Assets: the car with its value over time
  const asset = await post<{ id: string }>("/api/budget/assets", { kind: "vehicle", name: "VW Golf Variant", vehicleId: carId, notes: "" });
  await post(`/api/budget/assets/${asset.id}/values`, { date: daysAgo(400), value: 2_350_000, note: "Kaufpreis" });
  await post(`/api/budget/assets/${asset.id}/values`, { date: daysAgo(180), value: 2_100_000, note: "Schätzung" });
  await post(`/api/budget/assets/${asset.id}/values`, { date: daysAgo(20), value: 1_950_000, note: "Schätzung DAT" });
}

// ---------------------------------------------------------------------------------------------
// 6. Inventory

async function seedInventory() {
  const items: { name: string; category: string; manufacturer: string; model: string; serial: string; location: string; bought: string; price: number; shop: string; guarantee?: string; notes?: string; tasks?: { title: string; due?: string; every?: number; done?: [string, number | null, string?][] }[]; link?: number }[] = [
    { name: "Notebook", category: "Elektronik", manufacturer: "Lenovo", model: "ThinkPad T14 Gen 5", serial: "PF4X9K2M", location: "Arbeitszimmer", bought: daysAgo(420), price: 129_900, shop: "notebooksbilliger.de", guarantee: addDays(daysAgo(420), 3 * 365), notes: "3 Jahre Vor-Ort-Garantie vom Hersteller." },
    { name: "Smartphone", category: "Elektronik", manufacturer: "Google", model: "Pixel 8", serial: "35-209900-176148-1", location: "", bought: addDays(yearsBefore(TODAY, 2), 26), price: 69_900, shop: "MediaMarkt", notes: "Gewährleistung endet bald – Akku prüfen lassen." },
    {
      name: "Waschmaschine", category: "Haushaltsgeräte", manufacturer: "Bosch", model: "Serie 6 WGG244A40", serial: "FD 0312 400127", location: "Bad", bought: daysAgo(980), price: 64_900, shop: "Elektro Maier", guarantee: addDays(daysAgo(980), 5 * 365),
      tasks: [
        { title: "Flusensieb reinigen", due: daysAgo(6), every: 3, done: [[addDays(daysAgo(6), -92), null]] },
        { title: "Maschinenpflege (Kochwäsche 90 °C)", due: inDays(40), every: 6 },
        { title: "Türdichtung getauscht", done: [[daysAgo(310), 4_590, "Ersatzteil + Einbau selbst"]] },
      ],
    },
    {
      name: "E-Bike", category: "Fahrzeuge", manufacturer: "Cube", model: "Kathmandu Hybrid Pro 750", serial: "WCU22B004417", location: "Keller", bought: daysAgo(610), price: 329_900, shop: "Radhaus Süd",
      tasks: [{ title: "Inspektion", due: inDays(48), every: 12, done: [[daysAgo(12), 14_900, "Bremsbeläge vorne neu"], [daysAgo(377), 8_900]] }],
    },
    {
      name: "Mähroboter", category: "Garten", manufacturer: "Husqvarna", model: "Automower 310 Mark II", serial: "A310-2219-0045", location: "Garage", bought: daysAgo(560), price: 109_900, shop: "Gartencenter Blum",
      tasks: [
        { title: "Messer wechseln", due: inDays(110), every: 2, done: [[daysAgo(70), 1_999], [daysAgo(130), 1_999]] },
        { title: "Winterwartung beim Händler", due: daysAgo(3), every: 12, done: [[daysAgo(368), 7_900]] },
      ],
    },
    {
      name: "Kaffeevollautomat", category: "Küche", manufacturer: "De'Longhi", model: "Magnifica Evo ECAM290", serial: "18-2205-3341", location: "Küche", bought: daysAgo(300), price: 42_900, shop: "Amazon",
      tasks: [
        { title: "Entkalken", due: inDays(3), every: 2, done: [[daysAgo(57), 899], [daysAgo(118), 899]] },
        { title: "Brühgruppe reinigen", due: inDays(12), every: 1 },
      ],
    },
    { name: "Fernseher", category: "Elektronik", manufacturer: "LG", model: "OLED55C4", serial: "405MAZX1A223", location: "Wohnzimmer", bought: daysAgo(260), price: 139_900, shop: "Saturn" },
    { name: "Akkuschrauber", category: "Werkzeug", manufacturer: "Bosch", model: "GSR 12V-35", serial: "3 601 JH8 000-882", location: "Keller", bought: daysAgo(41), price: 8_999, shop: "BAUHAUS", link: -8_999, tasks: [{ title: "Akku einlagern (halb geladen)", due: inDays(90) }] },
  ];
  for (const it of items) {
    let d = await post<InventoryDetailDto>(`/api/inventory?${T}`, {
      name: it.name,
      category: it.category,
      manufacturer: it.manufacturer,
      model: it.model,
      serialNumber: it.serial,
      location: it.location,
      purchaseDate: it.bought,
      price: it.price,
      shop: it.shop,
      guaranteeUntil: it.guarantee ?? null,
      notes: it.notes ?? "",
      noInvoiceNeeded: true,
      noBookingNeeded: it.link === undefined,
    });
    for (const task of it.tasks ?? []) {
      for (const [doneAt, cost, note] of task.done ?? []) {
        await post(`/api/inventory/${d.id}/tasks?${T}`, { title: task.title, doneAt, cost, note: note ?? "" });
      }
      if (task.due) await post(`/api/inventory/${d.id}/tasks?${T}`, { title: task.title, dueDate: task.due, intervalMonths: task.every ?? null });
    }
    if (it.link !== undefined) {
      const candidates = await get<InventoryBookingCandidateDto[]>(`/api/inventory/${d.id}/bookings?${T}`);
      const match = candidates.find((b) => b.amount === it.link);
      if (!match) throw new Error(`no booking found for inventory item ${it.name}`);
      d = await put<InventoryDetailDto>(`/api/inventory/${d.id}/booking?${T}`, { bookingId: match.id });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// 9. Depot

interface Security {
  isin: string;
  name: string;
  start: number;
  end: number;
  vol: number;
  monthly: number | null;
  /** Distribution per share and quarter (EUR), for distributing ETFs. */
  quarterly?: number;
}
const SECURITIES: Security[] = [
  { isin: "IE00B3RBWM25", name: "Vanguard FTSE All-World UCITS ETF (Dist)", start: 108.4, end: 131.9, vol: 0.018, monthly: 150, quarterly: 0.62 },
  { isin: "IE00B4L5Y983", name: "iShares Core MSCI World UCITS ETF (Acc)", start: 86.2, end: 108.7, vol: 0.02, monthly: 100 },
  { isin: "IE00BKM4GZ66", name: "iShares Core MSCI EM IMI UCITS ETF (Acc)", start: 30.1, end: 34.6, vol: 0.024, monthly: 50 },
  { isin: "DE0008404005", name: "Allianz SE", start: 262.5, end: 351.2, vol: 0.028, monthly: null },
];

/** Weekly prices from `from` to today: a seeded random walk bent to end at the target. */
function priceSeries(s: Security, from: string): { date: string; price: number }[] {
  const weeks = Math.ceil(dayDiff(from, TODAY) / 7);
  const walk = [0];
  for (let i = 1; i <= weeks; i++) walk.push(walk[i - 1]! + (rand() - 0.5) * 2 * s.vol);
  const drift = Math.log(s.end / s.start);
  return walk.map((w, i) => {
    const t = i / weeks;
    const date = i === weeks ? TODAY : addDays(from, i * 7);
    return { date, price: Math.round(s.start * Math.exp(drift * t + w - walk[weeks]! * t) * 100) / 100 };
  });
}

const de = (n: number, decimals: number) => n.toFixed(decimals).replace(".", ",");

async function seedDepot() {
  const depot = await post<PortfolioDto>("/api/budget/portfolios", { name: "Depot", broker: "scalable", cashAccountId: accounts.broker!.id });
  const startMonth = addMonths(monthOf(TODAY), -24);
  const from = `${startMonth}-01`;
  const series = new Map(SECURITIES.map((s) => [s.isin, priceSeries(s, from)]));
  const priceOn = (isin: string, day: string) => {
    const list = series.get(isin)!;
    let last = list[0]!.price;
    for (const p of list) {
      if (p.date > day) break;
      last = p.price;
    }
    return last;
  };

  const rows: string[] = [];
  const shares = new Map<string, number>();
  let ref = 0;
  const row = (date: string, time: string, description: string, assetType: string, type: string, isin: string, sh: string, price: string, amount: number, fee: string, tax: string) =>
    rows.push(`${date};${time};Executed;"REF-${String(++ref).padStart(5, "0")}";"${description}";${assetType};${type};${isin};${sh};${price};${de(amount, 2)};${fee};${tax};EUR`);

  for (let i = 0; i <= 24; i++) {
    const month = addMonths(startMonth, i);
    const depositDay = dayOfMonth(month, 15);
    if (depositDay > TODAY) break;
    row(depositDay, "09:12:00", "Einzahlung", "Cash", "Deposit", "", "", "", 300, "0,00", "");
    const planDay = dayOfMonth(month, 17);
    if (planDay > TODAY) continue;
    for (const s of SECURITIES) {
      if (!s.monthly) continue;
      const price = Math.round(priceOn(s.isin, planDay) * between(0.995, 1.005) * 100) / 100;
      const sh = Math.floor((s.monthly / price) * 1e6) / 1e6;
      shares.set(s.isin, (shares.get(s.isin) ?? 0) + sh);
      row(planDay, "08:05:00", s.name, "Security", "Savings plan", s.isin, de(sh, 6), de(price, 2), -s.monthly, "0,00", "0,00");
    }
  }
  // One-off purchases
  const startDeposit = addDays(from, 2);
  row(startDeposit, "10:00:00", "Einzahlung", "Cash", "Deposit", "", "", "", 5_000, "0,00", "");
  const allianz = SECURITIES[3]!;
  const buyDay = addDays(from, 4);
  const allianzPrice = priceOn(allianz.isin, buyDay);
  row(buyDay, "11:41:00", allianz.name, "Security", "Buy", allianz.isin, "12", de(allianzPrice, 2), -Math.round(12 * allianzPrice * 100) / 100, "0,99", "0,00");
  const extraDay = addDays(from, 380);
  const vwrl = SECURITIES[0]!;
  const extraPrice = priceOn(vwrl.isin, extraDay);
  const extraShares = 20;
  shares.set(vwrl.isin, (shares.get(vwrl.isin) ?? 0) + extraShares);
  row(addDays(extraDay, -1), "18:20:00", "Einzahlung", "Cash", "Deposit", "", "", "", 2_500, "0,00", "");
  row(extraDay, "09:03:00", vwrl.name, "Security", "Buy", vwrl.isin, String(extraShares), de(extraPrice, 2), -Math.round(extraShares * extraPrice * 100) / 100, "0,99", "0,00");
  // Distributions: quarterly for the FTSE All-World (shares held then), yearly dividend of Allianz in May
  for (let i = 1; i <= 24; i++) {
    const month = addMonths(startMonth, i);
    const m = Number(month.slice(5));
    if ([3, 6, 9, 12].includes(m)) {
      const day = dayOfMonth(month, 27);
      if (day > TODAY) continue;
      const held = rows
        .filter((r) => r.includes(vwrl.isin) && r.split(";")[0]! < day && (r.includes("Savings plan") || r.includes(";Buy;")))
        .reduce((a, r) => a + Number(r.split(";")[8]!.replace(",", ".")), 0);
      const gross = held * vwrl.quarterly!;
      const tax = Math.round(gross * 0.7 * 0.26375 * 100) / 100;
      row(day, "02:00:00", vwrl.name, "Cash", "Distribution", vwrl.isin, "", "", Math.round((gross - tax) * 100) / 100, "0,00", de(tax, 2));
    }
    if (m === 5) {
      const day = dayOfMonth(month, 13);
      if (day > TODAY || day < buyDay) continue;
      const gross = 12 * 15.4;
      const tax = Math.round(gross * 0.26375 * 100) / 100;
      row(day, "02:00:00", allianz.name, "Cash", "Distribution", allianz.isin, "", "", Math.round((gross - tax) * 100) / 100, "0,00", de(tax, 2));
    }
  }
  rows.push(`${dayOfMonth(addMonths(monthOf(TODAY), -1), 30)};10:00:00;Executed;"REF-FEE";"Zinsen";Cash;Interest;;;;4,12;0,00;;EUR`);
  rows.sort();
  const csv = ["date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency", ...rows.filter((r) => r.split(";")[0]! <= TODAY)].join("\n");
  const result = await post<{ added: number }>(`/api/budget/portfolios/${depot.id}/import`, { data: Buffer.from(csv).toString("base64"), fileName: "Demo-Broker-Transactions.csv", dryRun: false });
  if (!result.added) throw new Error("depot import added nothing");

  // Prices by hand (weekly; micro-euros per share as the API stores them)
  for (const s of SECURITIES) {
    await post("/api/budget/portfolios/prices", { source: "manual", prices: series.get(s.isin)!.map((p) => ({ isin: s.isin, date: p.date, price: Math.round(p.price * 1e6) })) });
  }
  await put("/api/budget/portfolios/categories", { isin: "DE0008404005", category: "Einzelaktien" });
  for (const s of SECURITIES.slice(0, 3)) await put("/api/budget/portfolios/categories", { isin: s.isin, category: "ETF" });
  // A demo instance should not fetch real prices or dividends once it is started as a server
  await put("/api/budget/portfolios/price-fetch/settings", { prices: false, dividends: false });
}

// ---------------------------------------------------------------------------------------------
// Contracts: the suggestions found in the recurring bookings, taken over with term and notice,
// plus one kept by hand without bookings.

async function seedContracts() {
  const { suggestions } = await get<ContractsDto>("/api/budget/contracts");
  const endOfMonth = (n: number) => dayOfMonth(addMonths(monthOf(TODAY), n), 31);
  // By counterparty: name, kind and the facts from the contract papers (none for salary, savings, household help)
  const facts: [string, Partial<ContractInput>][] = [
    ["hausverwaltung", { name: "Miete Wohnung", kind: "housing", startDate: yearsBefore(TODAY, 4), noticeMonths: 3, noticeTo: "month" }],
    ["muster versicherung", { name: "Hausrat und Haftpflicht", kind: "insurance", contractNumber: "HV-2210-55", minTermUntil: endOfMonth(2), noticeMonths: 1, autoRenewMonths: 12 }],
    ["beispiel leben", { name: "MUSTERRENTE", kind: "insurance", contractNumber: "77-123456-1", startDate: yearsBefore(TODAY, 4) }],
    ["stadtwerke", { name: "Strom und Gas", kind: "energy", noticeMonths: 1, noticeTo: "month" }],
    ["netzplus", { name: "Internet und Festnetz", kind: "telecom", minTermUntil: endOfMonth(7), noticeMonths: 1, autoRenewMonths: 1 }],
    ["yogastudio", { name: "Yoga", kind: "membership", noticeMonths: 1, noticeTo: "month" }],
    // The children have moved out by then: a single plan in retirement
    ["spotify", { name: "Spotify Premium Family", kind: "subscription", retirementMonthly: 699 }],
    ["netflix", { name: "Netflix", kind: "subscription" }],
  ];
  for (const sg of suggestions) {
    const match = facts.find(([key]) => `${sg.provider} ${sg.name}`.toLowerCase().includes(key));
    if (!match) continue;
    const { key, first, last, count, yearly, bookings, ...rest } = sg;
    await post("/api/budget/contracts", { ...rest, ...match[1], suggestionKey: key });
  }
  // Paid in cash once a quarter, so no booking to find it from
  await post("/api/budget/contracts", { name: "Rundfunkbeitrag", provider: "Beitragsservice", kind: "tax", amount: 5_508, interval: 3, notes: "Quartalsweise, Beitragsnummer 000 000 000" });
}

// ---------------------------------------------------------------------------------------------
// Pensions: the newest statements as a CSV of the Digitale Rentenübersicht (with the yes/no facts),
// older ones entered by hand. Providers, numbers and amounts are invented.

const PENSION_CSV_HEADER = [
  "Unternehmensbezeichnung", "Kontakt-Straße", "Kontakt-Hausnummer", "Kontakt-Ort", "Kontakt-PLZ", "Kontakt-Postfach",
  "Kontakt-Staat", "Kontakt-URL", "Anspruch", "Ansprechpartner-E-Mail", "Ansprechpartner-Telefon",
  "Bezeichnung der Gesellschaft / Marke / Firma", "Aktenzeichen / Ordnungsbegriff", "Produktart", "Produktbezeichnung", "URL",
  "Leistungsbeginn Einmalbetrag", "Leistungsbeginn Rente", "Leistungsende Rente", "Intervall Rentenangabe", "Leistungsart",
  "Ratenzahlung", "Stichtag Wertangaben", "Garantiert erreichter Einmalbetrag", "Garantiert erreichte Rente",
  "Prognostiziert erreichter Einmalbetrag", "Prognostiziert erreichte Rente", "Garantiert erreichbarer Einmalbetrag",
  "Garantiert erreichbare Rente", "Prognostiziert erreichbarer Einmalbetrag", "Prognostiziert erreichbare Rente",
  "Garantiert erreichter Kapitalwert", "Prognostiziert erreichter Kapitalwert", "Garantiert erreichbarer Kapitalwert",
  "Prognostiziert erreichbarer Kapitalwert", "Stand Kapital", "Rentenanpassung", "Noch kein Anspruch", "Keine Beitragszahlung",
  "Invaliditätsabsicherung", "Hinterbliebenenabsicherung", "Sozialabgabenpflicht", "Steuerpflicht", "Anrechnung",
];
/** Cents as the portal writes them ("1.234,56"). */
const deAmount = (cents: number) => (cents / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const deDate = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

async function seedPensions() {
  const year = Number(TODAY.slice(0, 4));
  const statutoryAsOf = daysAgo(45);
  const occupationalAsOf = `${year - 1}-12-31`;
  const privateAsOf = dayOfMonth(addMonths(monthOf(TODAY), -3), 1);
  const yes = "Ja";
  const no = "Nein";
  const rows: Record<string, string>[] = [
    {
      Unternehmensbezeichnung: "Muster Rentenkasse",
      "Aktenzeichen / Ordnungsbegriff": "12 150385 D 123",
      Produktart: "Gesetzliche Rentenversicherung",
      Produktbezeichnung: "Regelaltersrente",
      "Leistungsbeginn Rente": "01.07.2052",
      "Intervall Rentenangabe": "Monatsrente",
      Anspruch: "Nur Rentenzahlung",
      "Stichtag Wertangaben": deDate(statutoryAsOf),
      "Garantiert erreichte Rente": deAmount(118_240),
      "Garantiert erreichbare Rente": deAmount(241_060),
      "Prognostiziert erreichbare Rente": deAmount(385_000),
      Rentenanpassung: yes,
      Invaliditätsabsicherung: yes,
      Hinterbliebenenabsicherung: yes,
      Sozialabgabenpflicht: yes,
      Steuerpflicht: yes,
    },
    {
      Unternehmensbezeichnung: "Beispiel Direkt Lebensversicherung AG",
      "Aktenzeichen / Ordnungsbegriff": "BD-4711-0815",
      Produktart: "Direktversicherung",
      "Leistungsbeginn Einmalbetrag": "01.07.2052",
      "Leistungsbeginn Rente": "01.07.2052",
      "Intervall Rentenangabe": "Monatsrente",
      Anspruch: "Kombination oder Wahlrecht",
      Leistungsart: "Wahlrecht Vorauswahl Rente",
      "Stichtag Wertangaben": deDate(occupationalAsOf),
      "Prognostiziert erreichbare Rente": deAmount(41_200),
      "Prognostiziert erreichbarer Kapitalwert": deAmount(9_650_000),
      "Stand Kapital": deAmount(1_884_000),
      Rentenanpassung: yes,
      "Noch kein Anspruch": no,
      "Keine Beitragszahlung": no,
      Invaliditätsabsicherung: no,
      Hinterbliebenenabsicherung: yes,
      Sozialabgabenpflicht: yes,
      Steuerpflicht: yes,
      Anrechnung: no,
    },
    {
      Unternehmensbezeichnung: "Beispiel Leben AG",
      "Aktenzeichen / Ordnungsbegriff": "77-123456-1",
      Produktart: "Fonds- oder Indexgebundene private Altersvorsorge mit Garantieleistung",
      Produktbezeichnung: "MUSTERRENTE",
      "Leistungsbeginn Einmalbetrag": "01.10.2050",
      "Leistungsbeginn Rente": "01.10.2050",
      "Intervall Rentenangabe": "Monatsrente",
      Anspruch: "Kombination oder Wahlrecht",
      Leistungsart: "Wahlrecht keine Vorauswahl",
      "Stichtag Wertangaben": deDate(privateAsOf),
      "Garantiert erreichte Rente": deAmount(1_420),
      "Garantiert erreichbare Rente": deAmount(5_210),
      "Prognostiziert erreichbare Rente": deAmount(17_130),
      "Garantiert erreichter Einmalbetrag": deAmount(410_000),
      "Garantiert erreichbarer Einmalbetrag": deAmount(1_850_000),
      "Prognostiziert erreichbarer Einmalbetrag": deAmount(3_990_000),
      "Stand Kapital": deAmount(495_000),
      Rentenanpassung: yes,
      "Keine Beitragszahlung": no,
      Invaliditätsabsicherung: no,
      Hinterbliebenenabsicherung: yes,
      Sozialabgabenpflicht: no,
      Steuerpflicht: yes,
      Anrechnung: no,
    },
  ];
  const csv = [PENSION_CSV_HEADER.join(";"), ...rows.map((r) => PENSION_CSV_HEADER.map((h) => r[h] ?? "").join(";"))].join("\n");
  await post("/api/budget/pensions/import", { csv, dryRun: false });

  const { claims } = await get<PensionsDto>("/api/budget/pensions");
  const claimOf = (pillar: PensionClaimDto["pillar"]) => claims.find((c) => c.pillar === pillar)!;
  const empty = Object.fromEntries(PENSION_VALUE_KEYS.map((k) => [k, null]));
  const statement = (claim: PensionClaimDto, asOf: string, values: Partial<PensionValueInput>) =>
    post(`/api/budget/pensions/${claim.id}/values`, { ...empty, currentCapital: null, ...values, asOf });

  // The private one has the number of a contract: link it, as the card offers
  const linked = claims.find((c) => c.suggestedContract);
  if (linked) {
    const { id, values, contract, suggestedContract, flags, ...claim } = linked;
    await put(`/api/budget/pensions/${id}`, { ...claim, contractId: suggestedContract!.id });
  }

  // Statutory: one information a year, the reached pension growing with every year of contributions
  const statutory = claimOf("statutory");
  for (let n = 1; n <= 5; n++) {
    await statement(statutory, yearsBefore(statutoryAsOf, n), {
      pensionGuaranteedReached: 118_240 - n * 10_900,
      pensionGuaranteedReachable: 241_060 - n * 6_300,
      pensionProjectedReachable: 385_000 - n * 9_000,
    });
  }
  // Occupational: yearly statements; the two oldest only state the capital
  const occupational = claimOf("occupational");
  for (let n = 1; n <= 4; n++) {
    const capital = 1_884_000 - n * 268_000;
    await statement(occupational, `${year - 1 - n}-12-31`, n <= 2 ? { pensionProjectedReachable: 41_200 - n * 1_500, capitalProjectedReachable: 9_650_000 - n * 120_000, currentCapital: capital } : { currentCapital: capital });
  }
  // Private: the fund's projection moves with the market
  const privat = claimOf("private");
  const privateHistory: [number, number, number][] = [[1_270, 18_020, 412_000], [1_110, 15_480, 330_500], [960, 16_230, 251_000]];
  for (const [i, [reached, projected, capital]] of privateHistory.entries()) {
    await statement(privat, yearsBefore(privateAsOf, i + 1), {
      pensionGuaranteedReached: reached,
      pensionGuaranteedReachable: 5_210 - (i + 1) * 230,
      pensionProjectedReachable: projected,
      currentCapital: capital,
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Summary

async function summary() {
  const month = monthOf(TODAY);
  const count = async (path: string) => {
    const data = await get<unknown>(path);
    return Array.isArray(data) ? data.length : 0;
  };
  const diary = await get<PeriodSummaryDto>(`/api/diary/summary?from=${daysAgo(27)}&to=${TODAY}&${T}`);
  const loggedDays = diary.days.filter((d) => d.entries > 0).length;
  const shopping = await get<ShoppingListDto>("/api/shopping");
  const ledgerDetails = await Promise.all(Object.values(ledgers).map((l) => get<LedgerDetailDto>(`/api/ledgers/${l.id}?${T}`)));
  const vehicle = await get<VehicleDetailDto>(`/api/vehicles/${carId}?${T}`);
  const portfolios = await get<PortfolioDto[]>("/api/budget/portfolios");
  const occurrences = await count(`/api/calendar/occurrences?from=${daysAgo(14)}&to=${inDays(42)}&timeZone=${encodeURIComponent(TIME_ZONE)}`);
  const rows: [string, string][] = [
    ["Nutrition", `${await count("/api/foods?list=own")} own foods, ${await count("/api/foods?list=recipes")} recipes, ${await count("/api/dishes")} dishes, diary summary ${loggedDays} days`],
    ["Body", `${await count(`/api/measurements?daily=false&limit=5000`)} body values, ${await count(`/api/measurements?daily=true&limit=5000`)} daily activity values`],
    ["Contacts", `${await count("/api/contacts")} contacts`],
    ["Calendar", `${await count(`/api/calendar/calendars?timeZone=${encodeURIComponent(TIME_ZONE)}`)} calendars, ${occurrences} occurrences from −14 to +42 days`],
    ["Open items", ledgerDetails.map((l) => `${l.name}: ${l.entries.length} entries, ${l.charges.length} recurring, balance ${(l.balance / 100).toFixed(2)} €`).join("; ")],
    ["Shopping", `${shopping.items.length} list items (${shopping.items.filter((i) => i.checkedAt).length} checked) in ${shopping.shops.length} shops, ${await count("/api/products")} products, ${await count(`/api/receipts/prices?${T}`)} priced foods/products, ${await count(`/api/stock?${T}`)} stock items`],
    ["Inventory", `${await count(`/api/inventory?${T}`)} items`],
    ["Vehicles", `${vehicle.readings.length} readings, ${vehicle.costs.length} costs, ${vehicle.reminders.length} open reminders`],
    ["Budget", `${await count("/api/budget/accounts")} accounts, ${bookingCount} bookings created, ${await count(`/api/budget/bookings?month=${month}&limit=1000`)} this month, ${await count("/api/budget/rules")} rules, ${await count("/api/budget/assets")} assets`],
    ["Depot", portfolios.map((p) => `${p.name}: ${p.transactions} transactions, ${p.holdings.length} holdings`).join("; ")],
    ["Contracts", `${(await get<ContractsDto>("/api/budget/contracts")).contracts.length} contracts`],
    ["Pensions", (await get<PensionsDto>("/api/budget/pensions")).claims.map((c) => `${c.product || c.provider}: ${c.values.length} statements`).join("; ")],
  ];
  return rows;
}

// ---------------------------------------------------------------------------------------------

const steps: [string, () => Promise<void>][] = [
  ["account", seedAccount],
  ["foods", seedFoods],
  ["diary", seedDiary],
  ["body", seedBody],
  ["contacts", seedContacts],
  ["calendar", seedCalendar],
  ["ledgers", seedLedgers],
  ["shopping", seedShopping],
  ["vehicle", seedVehicle],
  ["budget", seedBudget],
  ["inventory", seedInventory],
  ["depot", seedDepot],
  ["contracts", seedContracts],
  ["pensions", seedPensions],
];

try {
  console.log(`Seeding demo data into ${dbPath} (today = ${TODAY}, time zone ${TIME_ZONE})`);
  for (const [name, step] of steps) {
    await step();
    console.log(`  ✓ ${name}`);
  }
  console.log(`\n${calls} API calls. Per area:`);
  for (const [area, text] of await summary()) console.log(`  ${area.padEnd(11)} ${text}`);
  console.log(`\nDemo login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  db.sqlite.close();
}
