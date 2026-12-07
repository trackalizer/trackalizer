import { z } from "zod";

/** Background jobs that write to the job log. */
export const JOB_NAMES = ["backup", "polar", "calendar", "prices", "off"] as const;
export type JobName = (typeof JOB_NAMES)[number];
export const JOB_OUTCOMES = ["ok", "partial", "error"] as const;
export type JobOutcome = (typeof JOB_OUTCOMES)[number];
/** Job runs are kept this long. */
export const JOB_LOG_DAYS = 90;

/** One run of a background job. */
export interface JobRunDto {
  id: number;
  job: JobName;
  startedAt: string;
  durationMs: number;
  outcome: JobOutcome;
  /** Short summary or error (English). */
  message: string;
  /** Figures and failed parts. */
  details: Record<string, unknown> | null;
}

export const jobLogQuerySchema = z.object({
  job: z.enum(JOB_NAMES).optional(),
  /** Only runs that failed in part or in full. */
  failed: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
