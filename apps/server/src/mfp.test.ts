import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { createDb, runMigrations } from "@trackalizer/db";
import type { DiaryDayDto, ExerciseDto, MeasurementDto, MfpImportResultDto, MfpImportStatusDto } from "@trackalizer/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { parseCsv, readMfpExport, zonedTime } from "./mfp.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

/** ZIP archive with deflated files. */
function zip(files: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const data = deflateRawSync(raw);
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, fileName, data);
    centrals.push(central, fileName);
    offset += local.length + fileName.length + data.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, centralDir, end]));
}

const NUTRITION =
  "Datum,Mahlzeit,Kalorien,Fett (g),Gesättigte Fettsäuren,Mehrfach ungesättigte Fettsäuren,Einfach ungesättigte Fettsäuren,Transfettsäuren,Cholesterin,Natrium (mg),Kalium,Kohlenhydrate (g),Ballaststoffe,Zucker,Eiweiß (g),Vitamin A,Vitamin C,Kalzium,Eisen,export_headers.note\n" +
  "2026-11-01,Frühstück,468.7,11.9,2.2,0.0,0.0,0.0,0.0,800.0,0.0,69.0,18.0,10.5,31.7,0.0,0.0,4.5,0.0,\n" +
  "2026-11-01,Abendessen,900,30,10,0,0,0,0,0,0,80,5,10,60,0,0,0,0,\n" +
  "2026-11-02,Mittagessen,1222.5,63.2,27.5,0.0,0.0,0.0,0.0,4006.9,324.0,27.9,2.8,10.4,135.9,1.0,14.8,4.4,3.6,\n" +
  "2026-11-03,Snacks,200,5,1,0,0,0,0,0,0,30,1,20,4,0,0,0,0,\n";
const WEIGHT = "Datum,Gewicht\n2026-11-01,92.3\n2026-11-02,92.0\n";
const TRAINING =
  "Datum,Training,Typ,Kalorien aus Training,Minuten für dieses Training,Serien,Wdh. pro Serie,Kilogramm,Schritte,export_headers.note\n" +
  "2026-11-01,Polar calorie adjustment,Ausdauer,435.0,1,,,,12000,\n" +
  '2026-11-01,"Strength training (weight lifting, weight training)",Ausdauer,313.0,32,,,,,\n' +
  "2026-11-02,Polar calorie adjustment,Ausdauer,0.0,1,,,,9000,\n";

const EXPORT = zip({
  "Nährwerte-Übersicht-2026-11-01-bis-2026-11-03.csv": NUTRITION,
  "Messwerte-Übersicht-2026-11-01-bis-2026-11-03.csv": WEIGHT,
  "Trainingsübersicht-2026-11-01-bis-2026-11-03.csv": TRAINING,
});

const TZ = "Europe/Berlin";

async function setup() {
  const db = createDb(":memory:");
  runMigrations(db);
  const { app } = createApp(db, env);
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://track.example.org" },
    body: JSON.stringify({ email: "mfp@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const headers = { cookie, "content-type": "application/json" };
  const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const upload = async (body: Uint8Array, query = "") =>
    app.request(`/api/import/mfp?timeZone=${encodeURIComponent(TZ)}${query}`, {
      method: "POST",
      headers: { cookie, "content-type": "application/octet-stream" },
      body,
    });
  return { get, send, upload };
}

describe("MyFitnessPal import", () => {
  it("parses quoted CSV fields", () => {
    expect(parseCsv('﻿a,b\r\n1,"x, ""y"""\n\n')).toEqual([
      ["a", "b"],
      ["1", 'x, "y"'],
    ]);
  });

  it("reads meals, weighings, steps and trainings from the German export", () => {
    const data = readMfpExport(EXPORT)!;
    expect(data.meals).toHaveLength(4);
    expect(data.meals[0]).toMatchObject({ date: "2026-11-01", meal: "breakfast", label: "Frühstück" });
    expect(data.meals[0]!.nutrients).toMatchObject({ energyKcal: 468.7, protein: 31.7, fiber: 18, salt: 2 });
    expect(data.weights).toEqual([
      { date: "2026-11-01", value: 92.3 },
      { date: "2026-11-02", value: 92 },
    ]);
    expect(data.steps).toEqual([
      { date: "2026-11-01", value: 12000 },
      { date: "2026-11-02", value: 9000 },
    ]);
    expect(data.exercises).toEqual([
      { date: "2026-11-01", name: "Strength training (weight lifting, weight training)", sport: "STRENGTH_TRAINING", minutes: 32, kcal: 313 },
    ]);
    expect(readMfpExport(zip({ "x.csv": "foo,bar\n1,2\n" }))).toBeNull();
  });

  it("reads English headers and a single CSV", () => {
    const data = readMfpExport(new Uint8Array(Buffer.from("Date,Meal,Calories,Fat (g),Protein (g)\n2026-11-01,Lunch,500,20,30\n")))!;
    expect(data.meals[0]).toMatchObject({ meal: "lunch", nutrients: { energyKcal: 500, fat: 20, protein: 30, salt: null } });
  });

  it("refuses archives that inflate far beyond their size", () => {
    // Three central-directory entries pointing at one deflate stream of 300 MB of "A"
    const data = deflateRawSync(Buffer.alloc(300 * 1024 * 1024, "A"));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(5, 26);
    const centrals = ["a.csv", "b.csv", "c.csv"].map((name) => {
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(8, 10);
      central.writeUInt32LE(data.length, 20);
      central.writeUInt16LE(name.length, 28);
      return Buffer.concat([central, Buffer.from(name)]);
    });
    const centralDir = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(3, 8);
    end.writeUInt16LE(3, 10);
    end.writeUInt32LE(centralDir.length, 12);
    end.writeUInt32LE(local.length + 5 + data.length, 16);
    const bomb = new Uint8Array(Buffer.concat([local, Buffer.from("a.csv"), data, centralDir, end]));
    expect(bomb.length).toBeLessThan(1024 * 1024);

    const rss = process.memoryUsage().rss;
    const started = Date.now();
    expect(readMfpExport(bomb)).toBeNull();
    expect(Date.now() - started).toBeLessThan(5000);
    expect(process.memoryUsage().rss - rss).toBeLessThan(150 * 1024 * 1024);
  }, 15_000);

  it("refuses exports with more rows or cells than an export has", () => {
    const manyRows = "Datum,Gewicht\n" + "a\n".repeat(400_000);
    const manyCells = "Datum,Gewicht\n" + ",".repeat(7_000_000) + "\n";
    for (const text of [manyRows, manyCells]) {
      expect(readMfpExport(new Uint8Array(Buffer.from(text)))).toBeNull();
      expect(readMfpExport(zip({ "Gewicht.csv": text }))).toBeNull();
    }
    // The limits hold for all files of one export together
    const half = "Datum,Gewicht\n" + "a\n".repeat(200_000);
    expect(readMfpExport(zip({ "a.csv": half, "b.csv": half }))).toBeNull();
  });

  it("stops early on an archive entry of tens of MB of short rows", () => {
    const bytes = zip({ "Gewicht.csv": "Datum,Gewicht\n" + "a\n".repeat(20_000_000) });
    expect(bytes.length).toBeLessThan(1024 * 1024);
    const started = Date.now();
    expect(readMfpExport(bytes)).toBeNull();
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 30_000);

  it("reads a header cell full of parentheses quickly", () => {
    const started = Date.now();
    expect(readMfpExport(new Uint8Array(Buffer.from(`Date,${"(".repeat(200_000)}\n2026-11-01,1\n`)))).toBeNull();
    expect(Date.now() - started).toBeLessThan(2500);
  });

  it("finds local times in a time zone", () => {
    expect(zonedTime("2026-11-01", 8, TZ).toISOString()).toBe("2026-11-01T07:00:00.000Z");
    expect(zonedTime("2026-07-01", 0, TZ).toISOString()).toBe("2026-06-30T22:00:00.000Z");
  });

  it("previews, imports once, skips days with own data and can be undone", async () => {
    const { get, send, upload } = await setup();
    // Own data: a diary entry on 2026-11-03, a weighing on 2026-11-02
    await send("POST", "/api/diary/quick", { date: "2026-11-03", meal: "lunch", name: "Own", nutrients: { energyKcal: 300, fat: null, saturatedFat: null, carbs: null, sugar: null, fiber: null, protein: null, salt: null } });
    await send("POST", "/api/measurements", { metric: "body.weight", value: 91.8, measuredAt: "2026-11-02T06:30:00+01:00" });

    const preview = (await (await upload(EXPORT, "&dryRun=true")).json()) as MfpImportResultDto;
    expect(preview).toMatchObject({
      dryRun: true,
      from: "2026-11-01",
      to: "2026-11-03",
      mealDays: 3,
      meals: { found: 4, added: 3, existing: 0, skipped: 1 },
      weight: { found: 2, added: 1, skipped: 1 },
      steps: { found: 2, added: 2 },
      exercises: { found: 1, added: 1 },
    });
    expect((await get<MfpImportStatusDto>("/api/import/mfp")).lastImportAt).toBeNull();

    const first = (await (await upload(EXPORT)).json()) as MfpImportResultDto;
    expect(first.meals).toMatchObject({ added: 3, skipped: 1 });
    const day = await get<DiaryDayDto>("/api/diary?date=2026-11-01");
    expect(day.entries.map((e) => [e.meal, e.name, e.kind, e.nutrients.energyKcal])).toEqual([
      ["breakfast", "MyFitnessPal", "quick", 469],
      ["dinner", "MyFitnessPal", "quick", 900],
    ]);
    const weights = await get<MeasurementDto[]>("/api/measurements?metric=body.weight");
    expect(weights.map((w) => [w.measuredAt, w.value, w.source])).toEqual([
      ["2026-11-02T05:30:00.000Z", 91.8, null],
      ["2026-11-01T07:00:00.000Z", 92.3, "MyFitnessPal"],
    ]);
    const exercises = await get<ExerciseDto[]>("/api/exercises");
    expect(exercises).toMatchObject([{ startTime: "2026-11-01T12:00:00+01:00", durationSec: 1920, sport: "STRENGTH_TRAINING", kcal: 313, timeKnown: false }]);

    // Again: nothing new, nothing doubled
    const second = (await (await upload(EXPORT, "&parts=meals,weight,steps,exercises")).json()) as MfpImportResultDto;
    expect(second.meals).toMatchObject({ added: 0, existing: 3, skipped: 1 });
    expect(second.steps).toMatchObject({ added: 0, existing: 2 });
    const status = await get<MfpImportStatusDto>("/api/import/mfp");
    expect(status).toMatchObject({ meals: 3, weight: 1, steps: 2, exercises: 1 });
    expect(status.lastImportAt).not.toBeNull();

    expect((await send("DELETE", "/api/import/mfp")).status).toBe(204);
    expect(await get<MfpImportStatusDto>("/api/import/mfp")).toMatchObject({ lastImportAt: null, meals: 0 });
    expect((await get<DiaryDayDto>("/api/diary?date=2026-11-01")).entries).toEqual([]);
    expect((await get<DiaryDayDto>("/api/diary?date=2026-11-03")).entries).toHaveLength(1);
    expect(await get<MeasurementDto[]>("/api/measurements?metric=body.weight")).toHaveLength(1);
  });

  it("imports only the chosen parts, converts pounds and rejects unknown files", async () => {
    const { get, upload } = await setup();
    const result = (await (await upload(EXPORT, "&parts=weight&weightUnit=lb")).json()) as MfpImportResultDto;
    expect(result.meals.added).toBe(0);
    expect(result.weight.added).toBe(2);
    expect((await get<MeasurementDto[]>("/api/measurements?metric=body.weight"))[0]!.value).toBeCloseTo(41.73, 2);
    const bad = await upload(zip({ "x.csv": "foo\n1\n" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "mfp_unrecognized" });
    expect((await upload(EXPORT, "&timeZone=Mars/Base")).status).toBe(400);
  });

  it("accepts a 20 MB export", async () => {
    const { upload } = await setup();
    const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + (i % 2000) * 86_400_000).toISOString().slice(0, 10);
    const header = NUTRITION.slice(0, NUTRITION.indexOf("\n") + 1);
    const lines = [header];
    let size = header.length;
    for (let i = 0; size < 20 * 1024 * 1024; i++) {
      const line = `${day(i)},Snacks,${100 + (i % 50)}.5,1.5,0.5,0.0,0.0,0.0,0.0,10.0,0.0,20.0,1.0,5.0,2.0,0.0,0.0,0.0,0.0,\n`;
      lines.push(line);
      size += line.length;
    }
    const res = await upload(new Uint8Array(Buffer.from(lines.join(""))), "&dryRun=true");
    expect(res.status).toBe(200);
  }, 60_000);
});
