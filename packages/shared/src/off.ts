import { z } from "zod";
import { aiImageSchema } from "./ai.ts";
import { NUTRIENT_KEYS, type FoodUnit, type NutrientKey, type Nutrients, type Serving } from "./nutrition.ts";

/*
 * Reporting own foods back to Open Food Facts: which own foods are a case (new product or a
 * correction), which fields differ, which photos are needed, and the inputs and DTOs.
 */

export const OFF_PHOTO_KINDS = ["front", "nutrition", "ingredients"] as const;
export type OffPhotoKind = (typeof OFF_PHOTO_KINDS)[number];

/** Fields that can be reported; nutrients per 100 g/ml. */
export const OFF_FIELDS = ["name", "brand", "unit", "packageAmount", "serving", ...NUTRIENT_KEYS] as const;
export type OffField = "name" | "brand" | "unit" | "packageAmount" | "serving" | NutrientKey;

/** The values of a food that matter for Open Food Facts. */
export interface OffValues {
  name: string;
  brand: string | null;
  unit: FoodUnit;
  nutrients: Nutrients;
  servings: Serving[];
  packageAmount: number | null;
}

export interface OffFieldDiff {
  field: OffField;
  /** Our value (number or text; serving as its amount, label in `oursLabel`); null = we have none. */
  ours: string | number | null;
  /** Open Food Facts' value; null = missing there (always for a new product). */
  theirs: string | number | null;
  /** Serving only: our label ("1 Portion"). */
  oursLabel?: string | null;
  /** Ours differs beyond rounding (only these can be sent). */
  differs: boolean;
}

const norm = (s: string | null) => (s ?? "").trim().toLocaleLowerCase();
/** Rounding that does not count as a difference (labels round kcal to 1, grams to 0.1, salt to 0.01). */
const tolerance = (key: NutrientKey) => (key === "energyKcal" ? 1 : key === "salt" ? 0.01 : 0.1) + 1e-9;

/**
 * Every field either side knows, ours next to OFF's (`off` null = a new product), with whether
 * ours differs. Our empty values never differ (they are never reported).
 */
export function offCompare(own: OffValues, off: OffValues | null): OffFieldDiff[] {
  const out: OffFieldDiff[] = [];
  const add = (field: OffField, ours: string | number | null, theirs: string | number | null, differs: boolean, oursLabel?: string | null) => {
    if (ours === null && theirs === null) return;
    out.push({ field, ours, theirs, differs: ours !== null && differs, ...(oursLabel !== undefined ? { oursLabel } : {}) });
  };
  const name = own.name.trim() || null;
  add("name", name, off?.name ?? null, !off || norm(own.name) !== norm(off.name));
  const brand = own.brand?.trim() || null;
  add("brand", brand, off?.brand ?? null, !off || norm(own.brand) !== norm(off.brand));
  add("unit", own.unit, off?.unit ?? null, !off || own.unit !== off.unit);
  const pack = own.packageAmount;
  const theirPack = off?.packageAmount ?? null;
  add("packageAmount", pack, theirPack, pack !== null && (theirPack === null || Math.abs(pack - theirPack) > 0.5));
  const serving = own.servings[0] ?? null;
  const theirServing = off?.servings[0] ?? null;
  add("serving", serving?.amount ?? null, theirServing?.amount ?? null, !!serving && (!theirServing || Math.abs(serving.amount - theirServing.amount) > 0.5), serving ? serving.label : undefined);
  for (const key of NUTRIENT_KEYS) {
    const ours = own.nutrients[key];
    const theirs = off?.nutrients[key] ?? null;
    add(key, ours, theirs, ours !== null && (theirs === null || Math.abs(ours - theirs) > tolerance(key)));
  }
  return out;
}

/**
 * Whether a correction has something to report besides the serving. The serving is often one's
 * own amount ("my portion is 60 g"): it is shown and can go along with other changes, but alone
 * it makes no case and reopens none.
 */
export const offReportable = (diffs: OffFieldDiff[]) => diffs.some((d) => d.field !== "serving");

/** Only the fields where ours differs (`off` null = a new product: every field we know). */
export function offDiffs(own: OffValues, off: OffValues | null): OffFieldDiff[] {
  return offCompare(own, off).filter((d) => d.differs);
}

export type OffPhotoNeed = "required" | "recommended" | "optional" | "not_needed";

/**
 * Photos per case: a new product needs front and nutrition table; a correction recommends the
 * evidence. A differing serving alone asks for none (it is unticked by default – often one's own amount).
 */
export function offPhotoNeeds(kind: "new" | "correction", diffs: OffFieldDiff[]): Record<OffPhotoKind, OffPhotoNeed> {
  if (kind === "new") return { front: "required", nutrition: "required", ingredients: "optional" };
  const fields = new Set(diffs.map((d) => d.field));
  const nutrition = (NUTRIENT_KEYS as readonly string[]).some((k) => fields.has(k as OffField)) || fields.has("unit");
  const front = fields.has("name") || fields.has("brand") || fields.has("packageAmount");
  return { front: front ? "recommended" : "not_needed", nutrition: nutrition ? "recommended" : "not_needed", ingredients: "not_needed" };
}

/** FNV-1a, 32 bit, as 8 hex digits. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * Short hash of the values a case is about (ours, or OFF's after a send): a change after sending
 * or dismissing reopens the case. Without the serving (see `offReportable`); "2:" marks this form.
 */
export function offValuesHash(v: OffValues): string {
  return `2:${fnv(JSON.stringify([v.name.trim(), v.brand?.trim() ?? null, v.unit, NUTRIENT_KEYS.map((k) => v.nutrients[k]), v.packageAmount]))}`;
}

/** Whether stored values are still the same; hashes stored before "2:" included the serving. */
export function offValuesSame(stored: string, v: OffValues): boolean {
  if (stored.startsWith("2:")) return stored === offValuesHash(v);
  return stored === fnv(JSON.stringify([v.name.trim(), v.brand?.trim() ?? null, v.unit, NUTRIENT_KEYS.map((k) => v.nutrients[k]), v.servings[0]?.amount ?? null, v.packageAmount]));
}

// ---------------------------------------------------------------------------------------------
// Inputs and DTOs

export const OFF_SERVERS = ["production", "staging"] as const;
export type OffServer = (typeof OFF_SERVERS)[number];

export const offSettingsInputSchema = z.object({
  /** OFF user name; null removes the account. */
  username: z.string().trim().min(1).max(100).nullable(),
  /** New password; missing = keep, null = remove. */
  password: z.string().min(1).max(200).nullable().optional(),
  /** "staging" writes to OFF's test server (world.openfoodfacts.net). */
  server: z.enum(OFF_SERVERS).default("production"),
});
export type OffSettingsInput = z.input<typeof offSettingsInputSchema>;

export interface OffSettingsDto {
  username: string | null;
  hasPassword: boolean;
  server: OffServer;
}

export const offPhotoInputSchema = z.object({ kind: z.enum(OFF_PHOTO_KINDS), image: aiImageSchema });
export type OffPhotoInput = z.input<typeof offPhotoInputSchema>;

export const offSendInputSchema = z.object({
  /** Fields to send (a subset of the differing ones). */
  fields: z.array(z.enum(OFF_FIELDS)).max(OFF_FIELDS.length),
  /** Our photos to upload. */
  photos: z.array(z.enum(OFF_PHOTO_KINDS)).max(3),
  /** Language of the name and the photos (the UI language). */
  lang: z.enum(["de", "en"]).default("de"),
});
export type OffSendInput = z.input<typeof offSendInputSchema>;

export type OffCaseStatus = "open" | "sent" | "dismissed";

export interface OffPhotoStateDto {
  kind: OffPhotoKind;
  need: OffPhotoNeed;
  /** We have this photo. */
  ours: boolean;
  /** OFF has one selected (known after a check). */
  atOff: boolean;
}

export interface OffCaseDto {
  foodId: string;
  name: string;
  brand: string | null;
  barcode: string;
  unit: FoodUnit;
  /** "new": OFF does not know the barcode (as far as we know); "correction": values differ. */
  kind: "new" | "correction";
  status: OffCaseStatus;
  /** Last lookup at OFF; a new product is only ready after one. */
  checkedAt: string | null;
  diffs: OffFieldDiff[];
  photos: OffPhotoStateDto[];
  /** Every field either side knows, ours next to OFF's (`differs` marks what can be sent). */
  fields: OffFieldDiff[];
  /** Open, checked if new, something differs and every required photo is there. */
  ready: boolean;
  sentAt: string | null;
  /** The monthly lookup found OFF's values changed since the send and opened the case again. */
  changedAtOff: string | null;
  sent: { fields: string[]; photos: string[] } | null;
  /** Error code of the last failed send. */
  error: string | null;
  /** The product's page at OFF (production or staging). */
  offUrl: string;
}

export interface OffSendResultDto {
  case: OffCaseDto | null;
  /** Fields and photos OFF accepted. */
  fields: string[];
  photos: string[];
  /** Our food now matches OFF's values (it could be removed). */
  matches: boolean;
}
