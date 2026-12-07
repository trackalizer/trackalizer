import { z } from "zod";

/** Parts of a MyFitnessPal export that can be imported. */
export const MFP_PARTS = ["meals", "weight", "steps", "exercises"] as const;
export type MfpPart = (typeof MFP_PARTS)[number];

/**
 * Options of a MyFitnessPal import (query of `POST /api/import/mfp`, the body is the ZIP or a
 * CSV). `timeZone` decides the local days: weighings at 08:00, steps at midnight, trainings at
 * noon. `dryRun` only counts.
 */
export const mfpImportQuerySchema = z.object({
  timeZone: z.string().min(1).max(64).refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "invalid_time_zone"),
  weightUnit: z.enum(["kg", "lb"]).default("kg"),
  parts: z
    .string()
    .default(MFP_PARTS.join(","))
    .transform((s) => s.split(",").filter((p): p is MfpPart => (MFP_PARTS as readonly string[]).includes(p))),
  dryRun: z
    .enum(["true", "false"])
    .default("false")
    .transform((s) => s === "true"),
});

export type MfpImportQuery = z.input<typeof mfpImportQuerySchema>;

/**
 * Per part: rows found in the file, `added` = new, `existing` = imported before (updated to the
 * file's values), `skipped` = the day already has own data (entries or values from elsewhere).
 */
export interface ImportPartCounts {
  found: number;
  added: number;
  existing: number;
  skipped: number;
}

export interface MfpImportResultDto {
  dryRun: boolean;
  /** First and last day found in the file, null if nothing was found. */
  from: string | null;
  to: string | null;
  /** Days with meals in the file. */
  mealDays: number;
  meals: ImportPartCounts;
  weight: ImportPartCounts;
  steps: ImportPartCounts;
  exercises: ImportPartCounts;
  /** Names of CSV files in the archive that were not recognised. */
  unknownFiles: string[];
}

export interface MfpImportStatusDto {
  /** Last import, null = never. */
  lastImportAt: string | null;
  meals: number;
  weight: number;
  steps: number;
  exercises: number;
}
