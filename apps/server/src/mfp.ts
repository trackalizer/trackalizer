import { dataSource, exercise, foodEntry, measurement, type Db } from "@trackalizer/db";
import type { ImportPartCounts, Meal, MfpImportResultDto, MfpPart, Nutrients } from "@trackalizer/shared";
import { and, eq, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { upsertSourceValues } from "./measurements.ts";
import { rounded } from "./routes/diary.ts";
import { zipEntries } from "./zip.ts";

/**
 * MyFitnessPal export (ZIP with CSV files, German or English headers): per day and meal only the
 * totals, the weighings, and exercises including the daily step count of a connected device.
 */

export const MFP_CONNECTOR = "mfp_import";
const SOURCE_NAME = "MyFitnessPal";

/** Upper limit for an uploaded export (two years are a few hundred KB). */
export const MAX_MFP_BYTES = 30 * 1024 * 1024;
/** Upper limit for all CSVs of an export together, unpacked. */
const MAX_MFP_INFLATED_BYTES = 100 * 1024 * 1024;
/** CSV files read from one export (MyFitnessPal writes three). */
const MAX_MFP_CSV_FILES = 20;
/** Rows and cells of all CSVs of one export together (real exports: a few ten thousand rows). */
const MAX_MFP_ROWS = 300_000;
const MAX_MFP_CELLS = 6_000_000;
/** Header cells are cut to this length before they are matched. */
const MAX_HEADER_CELL = 100;

export interface MfpMeal {
  date: string;
  meal: Meal;
  /** Meal name as in the file, part of the external id (MFP allows own meal names). */
  label: string;
  nutrients: Nutrients;
}

export interface MfpExercise {
  date: string;
  name: string;
  sport: string;
  minutes: number;
  kcal: number | null;
}

export interface MfpData {
  meals: MfpMeal[];
  weights: { date: string; value: number }[];
  steps: { date: string; value: number }[];
  exercises: MfpExercise[];
  unknownFiles: string[];
}

/** What parseCsv may still build: rows and cells, counted down while parsing. */
export interface CsvBudget {
  rows: number;
  cells: number;
}

/**
 * CSV (RFC 4180: quoted fields, doubled quotes, line breaks in quotes). With a budget it stops and
 * returns null as soon as the text has more rows or cells than the budget has left.
 */
export function parseCsv(text: string): string[][];
export function parseCsv(text: string, budget: CsvBudget): string[][] | null;
export function parseCsv(text: string, budget?: CsvBudget): string[][] | null {
  const left = budget ?? { rows: Infinity, cells: Infinity };
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      if (--left.cells < 0) return null;
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      if (--left.cells < 0 || --left.rows < 0) return null;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

/** Header names of the export in German and English, normalised (lower case, no unit). */
const COLUMNS = {
  date: ["datum", "date"],
  meal: ["mahlzeit", "meal"],
  energyKcal: ["kalorien", "calories"],
  fat: ["fett", "fat"],
  saturatedFat: ["gesättigte fettsäuren", "saturated fat"],
  carbs: ["kohlenhydrate", "carbohydrates"],
  sugar: ["zucker", "sugar"],
  fiber: ["ballaststoffe", "fiber"],
  protein: ["eiweiß", "protein"],
  sodium: ["natrium", "sodium"],
  weight: ["gewicht", "weight"],
  exercise: ["training", "exercise"],
  exerciseKcal: ["kalorien aus training", "exercise calories"],
  minutes: ["minuten für dieses training", "exercise minutes"],
  steps: ["schritte", "steps"],
} as const;

type Column = keyof typeof COLUMNS;

function columnIndex(header: string[]): Partial<Record<Column, number>> {
  // Header names are short; the cap keeps the unit pattern below fast on any input
  const normalised = header.map((h) => h.trim().slice(0, MAX_HEADER_CELL).toLowerCase().replace(/\s*\([^)]*\)\s*$/, ""));
  const index: Partial<Record<Column, number>> = {};
  for (const [key, names] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
    const i = normalised.findIndex((h) => names.includes(h));
    if (i >= 0) index[key] = i;
  }
  return index;
}

const MEAL_NAMES: Record<string, Meal> = {
  frühstück: "breakfast",
  breakfast: "breakfast",
  mittagessen: "lunch",
  lunch: "lunch",
  abendessen: "dinner",
  dinner: "dinner",
  snacks: "snacks",
  snack: "snacks",
  getränke: "drinks",
  drinks: "drinks",
};

/** Exercise name → Polar sport code (shown translated); unknown ones become OTHER. */
function sportOf(name: string): string {
  const n = name.toLowerCase();
  if (/strength|weight (lifting|training)|kraft/.test(n)) return "STRENGTH_TRAINING";
  if (/running|jogging|laufen/.test(n)) return "RUNNING";
  if (/walking|spazier|gehen/.test(n)) return "WALKING";
  if (/cycling|bicycl|radfahren/.test(n)) return "CYCLING";
  if (/swimming|schwimmen/.test(n)) return "SWIMMING";
  return "OTHER";
}

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s.trim());

function num(s: string | undefined): number | null {
  if (s === undefined || s.trim() === "") return null;
  const n = Number(s.trim());
  return Number.isFinite(n) ? n : null;
}

/** Reads the export (ZIP with CSVs, or a single CSV); null if no known file was found. */
export function readMfpExport(bytes: Uint8Array): MfpData | null {
  const files: { name: string; text: string }[] = [];
  const entries = zipEntries(bytes);
  if (entries) {
    // Bounds what an archive may unpack to: total size, number of CSVs, each entry's data read once
    let budget = MAX_MFP_INFLATED_BYTES;
    const seen = new Set<number>();
    for (const e of entries) {
      if (!e.name.toLowerCase().endsWith(".csv") || seen.has(e.offset)) continue;
      if (seen.size >= MAX_MFP_CSV_FILES) break;
      seen.add(e.offset);
      const data = e.read();
      if (!data) continue;
      budget -= data.length;
      if (budget < 0) return null;
      files.push({ name: e.name, text: data.toString("utf8") });
    }
  } else {
    files.push({ name: "", text: Buffer.from(bytes).toString("utf8") });
  }

  const data: MfpData = { meals: [], weights: [], steps: [], exercises: [], unknownFiles: [] };
  let recognised = false;
  const stepsByDay = new Map<string, number>();
  const budget: CsvBudget = { rows: MAX_MFP_ROWS, cells: MAX_MFP_CELLS };
  for (const file of files) {
    const parsed = parseCsv(file.text, budget);
    if (!parsed) return null;
    const [header, ...rows] = parsed;
    const col = header ? columnIndex(header) : {};
    const get = (row: string[], key: Column) => (col[key] === undefined ? undefined : row[col[key]!]);
    if (col.date === undefined) {
      if (file.name) data.unknownFiles.push(file.name);
      continue;
    }
    if (col.meal !== undefined && col.energyKcal !== undefined) {
      recognised = true;
      for (const row of rows) {
        const date = get(row, "date")?.trim();
        const label = get(row, "meal")?.trim() ?? "";
        const kcal = num(get(row, "energyKcal"));
        if (!isDate(date) || kcal === null || kcal < 0) continue;
        const sodium = num(get(row, "sodium"));
        const nutrients: Nutrients = {
          energyKcal: kcal,
          fat: num(get(row, "fat")),
          saturatedFat: num(get(row, "saturatedFat")),
          carbs: num(get(row, "carbs")),
          sugar: num(get(row, "sugar")),
          fiber: num(get(row, "fiber")),
          protein: num(get(row, "protein")),
          // Salt = sodium × 2.5
          salt: sodium === null ? null : (sodium / 1000) * 2.5,
        };
        if (Object.values(nutrients).every((v) => !v)) continue;
        data.meals.push({ date, meal: MEAL_NAMES[label.toLowerCase()] ?? "snacks", label, nutrients });
      }
    } else if (col.weight !== undefined) {
      recognised = true;
      for (const row of rows) {
        const date = get(row, "date")?.trim();
        const value = num(get(row, "weight"));
        if (isDate(date) && value !== null && value > 0) data.weights.push({ date, value });
      }
    } else if (col.exercise !== undefined) {
      recognised = true;
      for (const row of rows) {
        const date = get(row, "date")?.trim();
        const name = get(row, "exercise")?.trim() ?? "";
        if (!isDate(date)) continue;
        const steps = num(get(row, "steps"));
        if (steps !== null && steps > 0) stepsByDay.set(date, Math.max(stepsByDay.get(date) ?? 0, steps));
        // "Polar calorie adjustment" and the like: the device's extra calories, not a training
        if (/calorie adjustment|kalorienanpassung/i.test(name)) continue;
        const minutes = num(get(row, "minutes")) ?? 0;
        if (minutes <= 0) continue;
        const kcal = num(get(row, "exerciseKcal"));
        data.exercises.push({ date, name, sport: sportOf(name), minutes, kcal: kcal && kcal > 0 ? kcal : null });
      }
    } else if (file.name) data.unknownFiles.push(file.name);
  }
  data.steps = [...stepsByDay].map(([date, value]) => ({ date, value: Math.round(value) }));
  return recognised ? data : null;
}

/** Minutes east of UTC of a time zone at a moment. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  );
  const local = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
  return Math.round((local - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** The moment of a local time (day + hour) in a time zone. */
export function zonedTime(date: string, hour: number, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, hour);
  let t = guess - offsetMinutes(new Date(guess), timeZone) * 60_000;
  t = guess - offsetMinutes(new Date(t), timeZone) * 60_000;
  return new Date(t);
}

/** Local calendar day of a moment in a time zone. */
export function localDay(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

const LB = 0.45359237;

/** Rows not written by this import (entered by hand or by other connectors). */
function notFrom(column: SQLiteColumn, sourceId: string | undefined): SQL | undefined {
  return sourceId ? or(isNull(column), ne(column, sourceId)) : undefined;
}

export function findMfpSource(db: Pick<Db, "select">, userId: string) {
  return db
    .select()
    .from(dataSource)
    .where(and(eq(dataSource.userId, userId), eq(dataSource.connector, MFP_CONNECTOR)))
    .get();
}

/**
 * Imports (or with `dryRun` only counts) the export. Everything is written under one data
 * source "MyFitnessPal" with stable external ids, so a second import updates instead of
 * duplicating. Days that already have own data are left alone: diary days with entries,
 * weighings and steps of that day, trainings of that day from elsewhere.
 */
export function importMfp(
  db: Db,
  userId: string,
  data: MfpData,
  options: { timeZone: string; weightUnit: "kg" | "lb"; parts: MfpPart[]; dryRun: boolean },
): MfpImportResultDto {
  const { timeZone, parts, dryRun } = options;
  const empty = (found: number): ImportPartCounts => ({ found, added: 0, existing: 0, skipped: 0 });
  const allDates = [...data.meals, ...data.weights, ...data.steps, ...data.exercises].map((r) => r.date).sort();
  const result: MfpImportResultDto = {
    dryRun,
    from: allDates[0] ?? null,
    to: allDates.at(-1) ?? null,
    mealDays: new Set(data.meals.map((m) => m.date)).size,
    meals: empty(data.meals.length),
    weight: empty(data.weights.length),
    steps: empty(data.steps.length),
    exercises: empty(data.exercises.length),
    unknownFiles: data.unknownFiles,
  };

  db.transaction((tx) => {
    let source = findMfpSource(tx, userId);
    if (!dryRun && !source) {
      source = tx.insert(dataSource).values({ userId, connector: MFP_CONNECTOR, name: SOURCE_NAME }).returning().get();
    }
    const sourceId = source?.id;

    if (parts.includes("meals")) {
      const ownDays = new Set(
        tx
          .selectDistinct({ date: foodEntry.date })
          .from(foodEntry)
          .where(and(eq(foodEntry.userId, userId), notFrom(foodEntry.sourceId, sourceId)))
          .all()
          .map((r) => r.date),
      );
      const known = new Map(
        sourceId
          ? tx
              .select({ id: foodEntry.id, externalId: foodEntry.externalId })
              .from(foodEntry)
              .where(eq(foodEntry.sourceId, sourceId))
              .all()
              .map((r) => [r.externalId, r.id])
          : [],
      );
      for (const m of data.meals) {
        if (ownDays.has(m.date)) {
          result.meals.skipped++;
          continue;
        }
        const externalId = `meal:${m.date}:${m.label}`;
        const id = known.get(externalId);
        if (id) result.meals.existing++;
        else result.meals.added++;
        if (dryRun) continue;
        const values = { date: m.date, meal: m.meal, kind: "quick", name: SOURCE_NAME, amount: 1, unit: "g", ...rounded(m.nutrients) };
        if (id) tx.update(foodEntry).set(values).where(eq(foodEntry.id, id)).run();
        else tx.insert(foodEntry).values({ ...values, userId, sourceId, externalId }).run();
      }
    }

    /** Daily values: skip days that already have the metric from elsewhere. */
    const importValues = (
      metric: "body.weight" | "activity.steps",
      rows: { date: string; value: number }[],
      hour: number,
      counts: ImportPartCounts,
      convert: (v: number) => number,
    ) => {
      const ownDays = new Set(
        tx
          .select({ at: measurement.measuredAt })
          .from(measurement)
          .where(and(eq(measurement.userId, userId), eq(measurement.metric, metric), notFrom(measurement.sourceId, sourceId)))
          .all()
          .map((r) => localDay(r.at, timeZone)),
      );
      const known = new Set(
        sourceId
          ? tx
              .select({ externalId: measurement.externalId })
              .from(measurement)
              .where(and(eq(measurement.sourceId, sourceId), eq(measurement.metric, metric)))
              .all()
              .map((r) => r.externalId)
          : [],
      );
      const values = [];
      for (const r of rows) {
        if (ownDays.has(r.date)) {
          counts.skipped++;
          continue;
        }
        const externalId = `${metric}:${r.date}`;
        if (known.has(externalId)) counts.existing++;
        else counts.added++;
        values.push({ metric, value: convert(r.value), measuredAt: zonedTime(r.date, hour, timeZone), externalId });
      }
      if (!dryRun && sourceId) upsertSourceValues(tx, userId, sourceId, values);
    };

    if (parts.includes("weight")) {
      const toKg = (v: number) => Math.round((options.weightUnit === "lb" ? v * LB : v) * 100) / 100;
      // Values outside the metric's range (20–400 kg) are not weighings
      const weights = data.weights.filter((w) => toKg(w.value) >= 20 && toKg(w.value) <= 400);
      result.weight.found = weights.length;
      importValues("body.weight", weights, 8, result.weight, toKg);
    }
    if (parts.includes("steps")) importValues("activity.steps", data.steps, 0, result.steps, (v) => Math.min(v, 200_000));

    if (parts.includes("exercises")) {
      const ownDays = new Set(
        tx
          .select({ start: exercise.startTime, offset: exercise.utcOffset })
          .from(exercise)
          .where(and(eq(exercise.userId, userId), notFrom(exercise.sourceId, sourceId)))
          .all()
          .map((r) => new Date(r.start.getTime() + r.offset * 60_000).toISOString().slice(0, 10)),
      );
      const known = new Set(
        sourceId
          ? tx
              .select({ externalId: exercise.externalId })
              .from(exercise)
              .where(and(eq(exercise.sourceId, sourceId), isNotNull(exercise.externalId)))
              .all()
              .map((r) => r.externalId)
          : [],
      );
      const seen = new Map<string, number>();
      for (const e of data.exercises) {
        if (ownDays.has(e.date)) {
          result.exercises.skipped++;
          continue;
        }
        const key = `exercise:${e.date}:${e.name}`;
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        const externalId = `${key}:${n}`;
        if (known.has(externalId)) result.exercises.existing++;
        else result.exercises.added++;
        if (dryRun) continue;
        const startTime = zonedTime(e.date, 12, timeZone);
        const row = {
          userId,
          sourceId,
          externalId,
          startTime,
          utcOffset: offsetMinutes(startTime, timeZone),
          durationSec: Math.round(e.minutes * 60),
          sport: e.sport,
          detailedSport: null,
          kcal: e.kcal,
        };
        tx.insert(exercise)
          .values(row)
          .onConflictDoUpdate({ target: [exercise.sourceId, exercise.externalId], set: row })
          .run();
      }
    }

    if (!dryRun && sourceId) tx.update(dataSource).set({ lastSyncAt: new Date() }).where(eq(dataSource.id, sourceId)).run();
  });
  return result;
}

/** What earlier imports wrote (counts per part, time of the last import). */
export function mfpImportStatus(db: Db, userId: string) {
  const source = findMfpSource(db, userId);
  if (!source) return { lastImportAt: null, meals: 0, weight: 0, steps: 0, exercises: 0 };
  const countOf = (table: typeof foodEntry | typeof measurement | typeof exercise, where?: SQL) =>
    db
      .select({ n: sql<number>`count(*)` })
      .from(table)
      .where(and(eq(table.sourceId, source.id), where))
      .get()!.n;
  return {
    lastImportAt: source.lastSyncAt?.toISOString() ?? null,
    meals: countOf(foodEntry),
    weight: countOf(measurement, eq(measurement.metric, "body.weight")),
    steps: countOf(measurement, eq(measurement.metric, "activity.steps")),
    exercises: countOf(exercise),
  };
}

/** Removes everything the import wrote, and its data source. */
export function deleteMfpImport(db: Db, userId: string): boolean {
  const source = findMfpSource(db, userId);
  if (!source) return false;
  db.transaction((tx) => {
    tx.delete(foodEntry).where(eq(foodEntry.sourceId, source.id)).run();
    tx.delete(measurement).where(eq(measurement.sourceId, source.id)).run();
    tx.delete(exercise).where(eq(exercise.sourceId, source.id)).run();
    tx.delete(dataSource).where(eq(dataSource.id, source.id)).run();
  });
  return true;
}
