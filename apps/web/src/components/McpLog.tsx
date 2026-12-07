import { useQuery } from "@tanstack/react-query";
import type { McpLogEntryDto, McpLogOutcome } from "@trackalizer/shared";
import { useState } from "react";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { DayGroups } from "./DayGroups.tsx";
import { Icon } from "./Icon.tsx";

const OUTCOME_STYLE: Record<McpLogOutcome, string> = {
  ok: "bg-brand-50 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500",
  error: "bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300",
  unauthorized: "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400",
  no_token: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400",
  expired: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400",
  not_local: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400",
  disabled: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400",
  blocked: "bg-red-600 text-white",
};

/** The entries of an MCP log by day: time, outcome, token, call and client address. */
function LogList({ entries, showUser }: { entries: McpLogEntryDto[]; showUser: boolean }) {
  const { t, locale } = useI18n();
  const l = t.mcpLog;
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "medium" });
  if (entries.length === 0) return <p className="text-sm text-stone-500">{l.empty}</p>;
  return (
    <DayGroups entries={entries} at={(e) => e.at} failed={(e) => e.outcome !== "ok"}>
      {(day) => (
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {day.map((e) => {
            return (
              <li key={e.id} className="space-y-0.5 py-2">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-stone-500 tabular-nums">{time.format(new Date(e.at))}</span>
                  <span className={`rounded px-1.5 py-0.5 text-xs ${OUTCOME_STYLE[e.outcome]}`}>{l.outcomes[e.outcome]}</span>
                  <span className="font-medium">{e.tool ?? e.method}</span>
                  {e.tokenName && (
                    <span className="text-stone-500">
                      · {e.tokenName}
                      {showUser && e.userName ? ` (${e.userName})` : ""}
                    </span>
                  )}
                </p>
                {e.args && e.args !== "{}" && (
                  <p className="truncate font-mono text-xs text-stone-500" title={e.args}>
                    {e.args}
                  </p>
                )}
                <p className="text-xs text-stone-500">{[e.ip ?? l.unknownIp, e.userAgent?.slice(0, 80), `${e.durationMs} ms`].filter(Boolean).join(" · ")}</p>
              </li>
            );
          })}
        </ul>
      )}
    </DayGroups>
  );
}

/** Profile → API tokens: what the own tokens were used for. */
export function OwnMcpLogCard() {
  const { t } = useI18n();
  const { data, isLoading } = useQuery({
    queryKey: ["mcp-log", "own"],
    queryFn: api.mcpLog,
  });
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="history" className="size-5 text-brand-700 dark:text-brand-500" />
          {t.mcpLog.ownTitle}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{t.mcpLog.ownIntro}</p>
      </div>
      {isLoading ? <p className="text-sm text-stone-500">{t.common.loading}</p> : <LogList entries={data ?? []} showUser={false} />}
    </section>
  );
}

/** System → Connections → MCP: every request, refused ones on their own, and the addresses blocked right now. */
export function AdminMcpLogCard() {
  const { t, locale } = useI18n();
  const l = t.mcpLog;
  const [refusedOnly, setRefusedOnly] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["mcp-log", "admin", refusedOnly],
    queryFn: () => api.mcpAdminLog(refusedOnly),
  });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-semibold">
            <Icon name="history" className="size-5 text-brand-700 dark:text-brand-500" />
            {l.adminTitle}
          </h2>
          <p className="mt-1 text-sm text-stone-500">{l.adminIntro}</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-brand-700" checked={refusedOnly} onChange={(e) => setRefusedOnly(e.target.checked)} />
          {l.refusedOnly}
        </label>
      </div>
      {data && data.blocked.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800/60 dark:bg-red-900/20 dark:text-red-300">
          <p className="font-medium">{l.blockedTitle}</p>
          <ul className="mt-1 space-y-0.5">
            {data.blocked.map((b) => (
              <li key={b.ip}>{l.blockedLine(b.ip, b.failures, time.format(new Date(b.until)))}</li>
            ))}
          </ul>
        </div>
      )}
      {isLoading ? <p className="text-sm text-stone-500">{t.common.loading}</p> : <LogList entries={data?.entries ?? []} showUser />}
    </section>
  );
}
