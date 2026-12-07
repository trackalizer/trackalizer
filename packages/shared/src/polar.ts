import { z } from "zod";

/** Client of this instance at Polar AccessLink (admin.polaraccesslink.com); the secret is write-only. */
export const polarClientSchema = z.object({
  clientId: z.string().trim().min(1).max(200),
  /** Empty = keep the stored secret. */
  clientSecret: z.string().trim().max(500).default(""),
});
export type PolarClientInput = z.input<typeof polarClientSchema>;

export interface PolarStatusDto {
  /** Client ID and secret are set under System → Polar. */
  configured: boolean;
  clientId: string | null;
  hasSecret: boolean;
  /** Callback URL to register with the client at Polar. */
  redirectUri: string;
  /** The signed-in user's connection. */
  connected: boolean;
  polarUserId: number | null;
  lastSyncAt: string | null;
  /** Error of the last sync, if it failed. */
  lastError: string | null;
}

export interface PolarSyncResultDto {
  values: number;
  exercises: number;
  lastSyncAt: string;
}

export interface ExerciseDto {
  id: string;
  /** Start as ISO timestamp with the offset of the place it was recorded. */
  startTime: string;
  durationSec: number;
  /** Polar sport code, e.g. RUNNING, CYCLING, STRENGTH_TRAINING. */
  sport: string;
  /** More precise code if Polar has one, e.g. ROAD_RUNNING. */
  detailedSport: string | null;
  kcal: number | null;
  heartRateAvg: number | null;
  heartRateMax: number | null;
  /** Meters. */
  distance: number | null;
  source: string | null;
  /** False for imports that only know the day (MyFitnessPal): the time is a placeholder. */
  timeKnown: boolean;
}

/**
 * Start of a session in the local time it was recorded: weekday and date, the year only when it
 * is not the current one, the time when known and wanted.
 */
export function formatExerciseStart(
  e: Pick<ExerciseDto, "startTime" | "timeKnown">,
  locale: string,
  options: { time?: boolean; now?: Date } = {},
): string {
  const start = new Date(e.startTime.slice(0, 19));
  const thisYear = start.getFullYear() === (options.now ?? new Date()).getFullYear();
  return start.toLocaleString(locale, {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    ...(thisYear ? {} : { year: "numeric" }),
    ...(options.time !== false && e.timeKnown ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export const listExercisesQuerySchema = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(50),
});
