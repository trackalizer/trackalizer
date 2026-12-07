import { useQuery } from "@tanstack/react-query";
import { JOB_NAMES, type JobName, type JobOutcome, type JobRunDto } from "@trackalizer/shared";
import { useState } from "react";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { DayGroups } from "./DayGroups.tsx";
import { Icon } from "./Icon.tsx";
import { Segmented } from "./Segmented.tsx";

const OUTCOME_STYLE: Record<JobOutcome, string> = {
  ok: "bg-brand-50 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500",
  partial: "bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300",
  error: "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400",
};

/** Failed parts of a run (accounts, calendars, securities) as lines. */
function failures(run: JobRunDto): string[] {
  const failed = run.details?.failed;
  if (!Array.isArray(failed)) return [];
  return failed.map((f: Record<string, unknown>) => {
    const part = f.user ?? f.calendar ?? f.isin;
    return `${part ? `${String(part)}: ` : ""}${String(f.error ?? "")}`;
  });
}

/** System → Log: the runs of the background jobs by day, by job and failed ones only. */
export function JobLogCard() {
  const { t, locale } = useI18n();
  const l = t.jobLog;
  const [job, setJob] = useState<JobName | "all">("all");
  const [failed, setFailed] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["job-log", job, failed],
    queryFn: () => api.jobLog({ job: job === "all" ? undefined : job, failed }),
  });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "medium" });
  const seconds = (ms: number) => (ms / 1000).toLocaleString(locale, { maximumFractionDigits: 1 });
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="history" className="size-5 text-brand-700 dark:text-brand-500" />
          {l.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{l.intro}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={job}
          onChange={(v) => setJob(v as JobName | "all")}
          options={[{ value: "all", label: l.all }, ...JOB_NAMES.map((j) => ({ value: j, label: l.jobs[j] }))]}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-brand-700" checked={failed} onChange={(e) => setFailed(e.target.checked)} />
          {l.failedOnly}
        </label>
      </div>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : !data?.length ? (
        <p className="text-sm text-stone-500">{l.empty}</p>
      ) : (
        <DayGroups entries={data} at={(r) => r.startedAt} failed={(r) => r.outcome !== "ok"}>
          {(runs) => (
            <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
              {runs.map((r) => {
                const lines = r.outcome === "ok" ? [] : failures(r);
                return (
                  <li key={r.id} className="space-y-0.5 py-2">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-stone-500 tabular-nums">{time.format(new Date(r.startedAt))}</span>
                      <span className={`rounded px-1.5 py-0.5 text-xs ${OUTCOME_STYLE[r.outcome]}`}>{l.outcomes[r.outcome]}</span>
                      <span className="font-medium">{l.jobs[r.job]}</span>
                      <span className="text-xs text-stone-500">· {l.duration(seconds(r.durationMs))}</span>
                    </p>
                    {lines.length > 0 ? (
                      <ul className="text-xs text-red-700 dark:text-red-400">
                        {lines.map((line, i) => (
                          <li key={i} className="break-words">
                            {line}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="break-words text-xs text-stone-500">{r.message}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </DayGroups>
      )}
    </section>
  );
}
