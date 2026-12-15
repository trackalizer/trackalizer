import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { DiaryDayDto, GoalsDto, InsightsDto, PeriodSummaryDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
});

const profile = { sex: "male", birthDate: "1980-06-15", heightCm: 180, activityLevel: "moderate" };
const autoGoal = { mode: "auto", direction: "lose", ratePerWeek: 0.5, proteinPerKg: 1.8, fatPercent: 30 };

describe("goals api", () => {
  let app: ReturnType<typeof createApp>["app"];
  let headers: Record<string, string>;

  beforeEach(async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    app = createApp(db, env).app;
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
  const weigh = (metric: string, value: number, measuredAt: string) =>
    send("POST", "/api/measurements", { metric, value, measuredAt });
  const targets = async (date: string) => (await get<DiaryDayDto>(`/api/diary?date=${date}`)).targets;

  it("explains what is missing for automatic targets", async () => {
    expect(await targets("2026-11-07")).toEqual({ status: "missing", reason: "no_goal" });
    const missing = await send("PUT", "/api/goals", { validFrom: "2026-11-07", goal: autoGoal });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "missing_profile" });

    expect((await send("PUT", "/api/profile/body", profile)).status).toBe(200);
    await send("PUT", "/api/goals", { validFrom: "2026-11-07", goal: autoGoal });
    expect(await targets("2026-11-07")).toEqual({ status: "missing", reason: "no_weight" });
  });

  it("computes targets per day from the weight measured then", async () => {
    await weigh("body.weight", 90, "2026-11-01T07:00:00+01:00");
    await weigh("body.weight", 88, "2026-11-10T07:00:00+01:00");
    await send("PUT", "/api/profile/body", profile);
    expect((await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal: autoGoal })).status).toBe(200);

    const early = await targets("2026-11-07");
    expect(early).toMatchObject({ status: "ok", mode: "auto", targets: { energyKcal: 2240, protein: 162 } });
    const later = await targets("2026-11-12");
    expect(later).toMatchObject({ status: "ok", targets: { protein: 158 } });

    const goals = await get<GoalsDto>("/api/goals?date=2026-11-12");
    expect(goals.profile).toMatchObject({ ...profile, bmrFormula: "mifflin_st_jeor" });
    expect(await get("/api/profile/body")).toMatchObject(profile);
    expect((await send("PUT", "/api/profile/body", { ...profile, heightCm: 20 })).status).toBe(400);
    expect(goals.goal).toMatchObject({ ...autoGoal, validFrom: "2026-11-01" });
    expect(goals.latestWeight?.value).toBe(88);
  });

  it("keeps older goals for past days", async () => {
    const manual = { mode: "manual", energyKcal: 2000, protein: 150, carbs: 200, fat: 70 };
    await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal: manual });
    await send("PUT", "/api/goals", { validFrom: "2026-11-05", goal: { ...manual, energyKcal: 1800 } });
    // a second save on the same day replaces that day's goal
    await send("PUT", "/api/goals", { validFrom: "2026-11-05", goal: { ...manual, energyKcal: 1900 } });

    // before the first goal the first one applies
    expect(await targets("2026-10-31")).toMatchObject({ targets: { energyKcal: 2000 } });
    expect(await targets("2026-11-03")).toMatchObject({ targets: { energyKcal: 2000 } });
    expect(await targets("2026-11-07")).toMatchObject({ mode: "manual", targets: { energyKcal: 1900 } });
  });

  it("uses the body fat for Katch-McArdle", async () => {
    await weigh("body.weight", 90, "2026-11-01T07:00:00+01:00");
    const katch = { ...profile, bmrFormula: "katch_mcardle" };
    await send("PUT", "/api/profile/body", katch);
    await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal: autoGoal });
    expect(await targets("2026-11-07")).toEqual({ status: "missing", reason: "no_body_fat" });

    await weigh("body.fat_percentage", 20, "2026-11-01T07:00:00+01:00");
    expect(await targets("2026-11-07")).toMatchObject({
      status: "ok",
      calculation: { formula: "katch_mcardle", bmr: 1925, bodyFatPercent: 20 },
    });
  });

  it("summarises a period with rating, balance and weight change", async () => {
    await weigh("body.weight", 90, "2026-11-02T07:00:00+01:00");
    await weigh("body.weight", 89.5, "2026-11-08T07:00:00+01:00");
    await send("PUT", "/api/profile/body", profile);
    await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal: autoGoal });
    const food = (await (
      await send("POST", "/api/foods", { name: "Test", nutrients: { energyKcal: 100, protein: 10, carbs: 10, fat: 2, sugar: null, saturatedFat: null, fiber: null, salt: null } })
    ).json()) as { id: string };
    const eat = (date: string, kcal: number) =>
      send("POST", "/api/diary", { date, meal: "lunch", foodId: food.id, amount: kcal });
    await eat("2026-11-02", 2200); // target 2240 → within
    await eat("2026-11-03", 3000); // over
    await eat("2026-11-04", 1500); // under

    await eat("2026-11-05", 500); // today: still open
    const res = await app.request("/api/diary/summary?from=2026-11-02&to=2026-11-08&today=2026-11-05", { headers });
    const summary = (await res.json()) as PeriodSummaryDto;
    expect(summary.days).toHaveLength(7);
    expect(summary.days.map((d) => d.status)).toEqual(["within", "over", "under", "open", "none", "none", "none"]);
    expect(summary.days[0]).toMatchObject({ entries: 1, totals: { energyKcal: 2200, protein: 220 }, tdee: 2790 });
    expect(summary.stats).toMatchObject({ loggedDays: 3, withinDays: 1, overDays: 1, underDays: 1 });
    expect(summary.stats.average?.energyKcal).toBe(2233);
    expect(summary.stats.energyBalance).toBe(2200 + 3000 + 1500 - 3 * 2790);
    expect(summary.stats.weight).toEqual({ start: 90, end: 89.5, change: -0.5 });

    expect((await app.request("/api/diary/summary?from=2026-01-01&to=2026-12-31", { headers })).status).toBe(400);
  });

  it("uses measured active calories: the day itself once over, today the 7-day average or more", async () => {
    await send("PUT", "/api/profile/body", profile);
    await weigh("body.weight", 90, "2026-11-01T07:00:00Z");
    const goal = { ...autoGoal, direction: "maintain", ratePerWeek: 0, activity: "measured", activeShare: 75 };
    await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal });
    const day = (date: string, kcal: number) => ({
      metric: "activity.active_energy",
      value: kcal,
      measuredAt: `${date}T12:00:00Z`,
      externalId: `activity.active_energy:${date}`,
    });
    const at = async (date: string, today: string) => (await get<DiaryDayDto>(`/api/diary?date=${date}&today=${today}`)).targets;

    // Too few days for an average: the factor applies and the calculation says why
    const none = await at("2026-11-08", "2026-11-08");
    expect(none).toMatchObject({ status: "ok", calculation: { active: null, activeMissing: true } });

    await send("POST", "/api/measurements/sync", {
      connector: "health_connect",
      values: [day("2026-11-05", 1000), day("2026-11-06", 1200), day("2026-11-07", 1400)],
    });
    const today = await at("2026-11-08", "2026-11-08");
    if (today.status !== "ok" || today.mode !== "auto") throw new Error("expected auto targets");
    expect(today.calculation.active).toEqual({ counted: 900, measured: 1200, share: 75, basis: "average" });
    expect(today.calculation.tdee).toBe(today.calculation.bmr + 900);

    const past = await at("2026-11-07", "2026-11-08");
    expect(past).toMatchObject({ calculation: { active: { measured: 1400, counted: 1050, basis: "day" } } });

    expect((await get<GoalsDto>("/api/goals?date=2026-11-08")).activeAverage).toEqual({ kcal: 1200, days: 3 });

    // Today below the average: the average stays
    await send("POST", "/api/measurements/sync", { connector: "health_connect", values: [day("2026-11-08", 500)] });
    expect(await at("2026-11-08", "2026-11-08")).toMatchObject({ calculation: { active: { measured: 1200, basis: "average" } } });
    // A big training takes today above it: today's value so far counts
    await send("POST", "/api/measurements/sync", { connector: "health_connect", values: [day("2026-11-08", 1800)] });
    expect(await at("2026-11-08", "2026-11-08")).toMatchObject({ calculation: { active: { measured: 1800, counted: 1350, basis: "today" } } });
    // A later day still plans with the average
    expect(await at("2026-11-09", "2026-11-08")).toMatchObject({ calculation: { active: { basis: "average" } } });
  });

  it("estimates the expenditure from intake and weight trend (adaptive)", async () => {
    await send("PUT", "/api/profile/body", profile);
    // 4 weighings, 0.5 kg less per week; 16 logged days at 2400 kcal in the 84 days before 9 Nov
    for (const [i, day] of ["2026-10-13", "2026-10-20", "2026-10-27", "2026-11-03"].entries()) {
      await weigh("body.weight", 92 - i * 0.5, `${day}T07:00:00+01:00`);
    }
    const kcal = (energyKcal: number) => ({ energyKcal, protein: null, carbs: null, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null });
    const days = Array.from({ length: 16 }, (_, i) => `2026-10-${String(15 + i).padStart(2, "0")}`);
    for (const date of days) {
      await send("POST", "/api/diary/quick", { date, meal: "lunch", name: "Essen", nutrients: kcal(1400) });
      await send("POST", "/api/diary/quick", { date, meal: "dinner", name: "Essen", nutrients: kcal(1000) });
    }
    // a day before the window does not count for 9 Nov
    await send("POST", "/api/diary/quick", { date: "2026-08-01", meal: "lunch", name: "Fest", nutrients: kcal(9000) });

    const goals = await get<GoalsDto>("/api/goals?date=2026-11-09");
    expect(goals.adaptive).toEqual({
      status: "ok",
      from: "2026-08-17",
      to: "2026-11-08",
      tdee: 2950,
      intakeAverage: 2400,
      loggedDays: 16,
      weighings: 4,
      weightChangePerWeek: -0.5,
    });

    await send("PUT", "/api/goals", { validFrom: "2026-11-09", goal: { ...autoGoal, activity: "adaptive" } });
    const today = await targets("2026-11-09");
    expect(today).toMatchObject({ status: "ok", targets: { energyKcal: 2400 }, calculation: { tdee: 2950, adaptive: { status: "ok" } } });
    // a past day uses the 84 days before it (28 Jul – 19 Oct: 1 Aug and 15–19 Oct): too few, the factor applies
    const early = await targets("2026-10-20");
    expect(early).toMatchObject({ status: "ok", calculation: { adaptive: { status: "missing", reason: "few_days", loggedDays: 6 } } });
  });
  it("shows insights over whole weeks with the goals' balance against the scale", async () => {
    await send("PUT", "/api/profile/body", profile);
    await send("PUT", "/api/goals", { validFrom: "2026-09-01", goal: autoGoal });
    const kcal = (energyKcal: number) => ({ energyKcal, protein: null, carbs: null, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null });
    for (let i = 0; i < 28; i++) {
      const date = new Date(Date.UTC(2026, 9, 19 + i)).toISOString().slice(0, 10);
      await send("POST", "/api/diary/quick", { date, meal: "lunch", name: "Essen", nutrients: kcal(2100) });
    }
    for (const [day, kg] of [["2026-10-18", 90], ["2026-10-25", 90.2], ["2026-11-01", 90.3], ["2026-11-08", 90.5], ["2026-11-14", 90.6]] as const) {
      await weigh("body.weight", kg, `${day}T07:00:00+01:00`);
    }
    expect((await app.request("/api/insights?weeks=9&today=2026-11-16", { headers })).status).toBe(400);
    const r = await get<InsightsDto>("/api/insights?weeks=8&today=2026-11-16");
    expect(r).toMatchObject({ weeks: 8, from: "2026-09-28", to: "2026-11-15" });
    expect(r.intake).toMatchObject({ average: 2100, loggedDays: 28 });
    expect(r.weight).toMatchObject({ start: { date: "2026-10-18", kg: 90 }, end: { date: "2026-11-14", kg: 90.6 }, change: 0.6 });
    expect(r.weekList.at(-1)).toMatchObject({ start: "2026-11-09", intakeAverage: 2100, loggedDays: 7, weight: 90.6 });
    expect(r.maintenance).toMatchObject({ status: "ok" });
    // The automatic goals assume a far higher expenditure than the rising weight shows
    expect(r.balance!.expectedKg).toBeLessThan(-1);
    expect(r.balance!.measuredKg).toBe(0.6);
    expect(r.weekdays.every((d) => d.average === 2100 && d.days === 4)).toBe(true);
  });
  it("splits the week with a weekend extra and shows the week's budget", async () => {
    const manual = { mode: "manual", energyKcal: 1810, protein: 150, carbs: 150, fat: 60, weekendExtra: 400 };
    await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal: manual });
    const kcal = (energyKcal: number) => ({ energyKcal, protein: null, carbs: null, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null });
    for (const [date, k] of [["2026-11-09", 2216], ["2026-11-10", 1891], ["2026-11-11", 1824], ["2026-11-12", 1717], ["2026-11-13", 1879], ["2026-11-14", 2745]] as const) {
      await send("POST", "/api/diary/quick", { date, meal: "lunch", name: "Essen", nutrients: kcal(k) });
    }
    const monday = await get<DiaryDayDto>("/api/diary?date=2026-11-09&today=2026-11-15");
    expect(monday.targets).toMatchObject({ status: "ok", targets: { energyKcal: 1650 }, split: { average: 1810, extra: 400, weekend: false } });
    expect(monday.week).toEqual({ from: "2026-11-09", to: "2026-11-15", target: 12670, eatenBefore: 0, plannedBefore: 0, budget: 1650 });
    const sunday = await get<DiaryDayDto>("/api/diary?date=2026-11-15&today=2026-11-15");
    expect(sunday.targets).toMatchObject({ targets: { energyKcal: 2210 }, split: { weekend: true } });
    expect(sunday.week).toMatchObject({ eatenBefore: 12272, plannedBefore: 10460, budget: 398 });
    // Days are rated against their own target: Saturday's 2,745 is over 2,210, but Friday's 1,879 is over 1,650 too
    const summary = await get<PeriodSummaryDto>("/api/diary/summary?from=2026-11-09&to=2026-11-14&today=2026-11-15");
    expect(summary.days.map((d) => d.targets?.energyKcal)).toEqual([1650, 1650, 1650, 1650, 1650, 2210]);
  });

  it("counts withdrawals into the cash category against the days over the target", async () => {
    await send("PUT", "/api/goals", { validFrom: "2026-11-01", goal: { mode: "manual", energyKcal: 2000, protein: 150, carbs: 200, fat: 70 } });
    const kcal = (energyKcal: number) => ({ energyKcal, protein: null, carbs: null, fat: null, sugar: null, saturatedFat: null, fiber: null, salt: null });
    for (const [date, k] of [["2026-11-09", 2500], ["2026-11-10", 2500], ["2026-11-16", 1900]] as const) {
      await send("POST", "/api/diary/quick", { date, meal: "lunch", name: "Essen", nutrients: kcal(k) });
    }
    const cash = (await (await send("POST", "/api/budget/categories", { name: "Bargeld" })).json()) as { id: string };
    const other = (await (await send("POST", "/api/budget/categories", { name: "Döner" })).json()) as { id: string };
    const account = (await (await send("POST", "/api/budget/accounts", { name: "Giro", openingBalance: 100000 })).json()) as { id: string };
    const booking = (await (await send("POST", "/api/budget/bookings", { accountId: account.id, date: "2026-11-10", amount: -5000, counterparty: "Automat" })).json()) as { id: string };
    expect((await send("PATCH", `/api/budget/bookings/${booking.id}`, { categoryId: cash.id })).status).toBe(200);

    const insights = () => get<InsightsDto>("/api/insights?weeks=8&today=2026-11-23");
    // Found by its name until another one is chosen
    let r = await insights();
    expect(r.cash.category).toMatchObject({ id: cash.id, name: "Bargeld" });
    expect(r.cash.weeks.at(-2)).toMatchObject({ start: "2026-11-09", withdrawn: 5000, overDays: 2 });
    expect(r.cash.weeks.at(-1)).toMatchObject({ start: "2026-11-16", withdrawn: 0, overDays: 0 });
    expect(r.cash).toMatchObject({ withWithdrawal: 2, without: 0 });

    expect((await send("PUT", "/api/insights/settings", { cashCategoryId: "missing" })).status).toBe(404);
    expect((await send("PUT", "/api/insights/settings", { cashCategoryId: other.id })).status).toBe(200);
    r = await insights();
    expect(r.cash.category?.id).toBe(other.id);
    expect(r.cash.weeks.every((w) => w.withdrawn === 0)).toBe(true);
  });
});
