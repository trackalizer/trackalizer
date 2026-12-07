import { jobRun, type Db } from "@trackalizer/db";
import { JOB_LOG_DAYS, type JobName, type JobOutcome, type JobRunDto } from "@trackalizer/shared";
import { and, desc, eq, lt, ne } from "drizzle-orm";

export interface JobRunInput {
  job: JobName;
  startedAt: Date;
  outcome: JobOutcome;
  message?: string;
  details?: Record<string, unknown> | null;
}

/** Writes one run of a background job and drops runs older than JOB_LOG_DAYS; never throws. */
export function writeJobRun(db: Db, run: JobRunInput, now = new Date()): void {
  try {
    db.insert(jobRun)
      .values({
        job: run.job,
        startedAt: run.startedAt,
        durationMs: Math.max(0, now.getTime() - run.startedAt.getTime()),
        outcome: run.outcome,
        message: (run.message ?? "").slice(0, 500),
        details: run.details ?? null,
      })
      .run();
    db.delete(jobRun)
      .where(lt(jobRun.startedAt, new Date(now.getTime() - JOB_LOG_DAYS * 86_400_000)))
      .run();
  } catch (e) {
    console.error(`Job log: ${(e as Error).message}`);
  }
}

/** Outcome of a run made of parts (users, calendars, securities): all fine, some failed, all failed. */
export const outcomeOf = (parts: number, failed: number): JobOutcome => (failed === 0 ? "ok" : failed < parts ? "partial" : "error");

/** Runs newest first, optionally of one job or only the failed ones. */
export function listJobRuns(db: Db, q: { job?: JobName; failed?: boolean; limit: number }): JobRunDto[] {
  const where = and(q.job ? eq(jobRun.job, q.job) : undefined, q.failed ? ne(jobRun.outcome, "ok") : undefined);
  return db
    .select()
    .from(jobRun)
    .where(where)
    .orderBy(desc(jobRun.startedAt), desc(jobRun.id))
    .limit(q.limit)
    .all()
    .map((r) => ({
      id: r.id,
      job: r.job as JobName,
      startedAt: r.startedAt.toISOString(),
      durationMs: r.durationMs,
      outcome: r.outcome as JobOutcome,
      message: r.message,
      details: r.details ?? null,
    }));
}
