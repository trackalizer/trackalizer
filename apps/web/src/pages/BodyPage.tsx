import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { groupByMoment, groupByMonth, isDailyMetric, METRICS, type MetricKey, type Weighing } from "@trackalizer/shared";
import { useState } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon } from "../components/Icon.tsx";
import { HistoryCard, LatestValues, useFormat } from "../components/MetricHistory.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";

/** Values of a weighing (body composition and the scale's heart rate), in catalog order. */
const ORDER = METRICS.filter((m) => !isDailyMetric(m.key)).map((m) => m.key as MetricKey);

/** Latest weighings shown directly; older ones sit in collapsed months. */
const LATEST = 5;

/**
 * Body area: history chart per metric, latest values, weighings (with origin, deletable): the
 * latest few directly, older ones by month. Daily device values live in the activity area.
 */
export function BodyPage() {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const b = t.body;
  const format = useFormat();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["measurements", "weighings"],
    queryFn: () => api.listMeasurements(undefined, 5000, undefined, false),
  });
  const remove = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await api.deleteMeasurement(id);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["measurements"] }),
  });

  if (isLoading) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;

  const weighings = groupByMoment(rows).map((w) => ({
    ...w,
    items: [...w.items].sort((x, y) => ORDER.indexOf(x.metric) - ORDER.indexOf(y.metric)),
  }));
  const months = groupByMonth(weighings.slice(LATEST));
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const toggle = (month: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(month)) next.add(month);
      return next;
    });

  const row = (w: Weighing) => (
    <li key={w.at} className="flex items-start gap-3 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {dateTime.format(new Date(w.at))}
          {w.items[0]?.source && <span className="font-normal text-stone-500"> · {w.items[0].source}</span>}
        </p>
        <p className="text-stone-600 dark:text-stone-400">{w.items.map((m) => `${t.metrics[m.metric]} ${format(m)}`).join(" · ")}</p>
      </div>
      <button
        className="inline-flex items-center gap-1 text-stone-400 hover:text-red-600"
        onClick={async () => (await confirm(b.confirmDelete(dateTime.format(new Date(w.at))))) && remove.mutate(w.items.map((i) => i.id))}
      >
        <Icon name="delete" className="size-4" />
        {t.common.delete}
      </button>
    </li>
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{b.title}</h1>
      {rows.length === 0 ? (
        <div className="card text-sm text-stone-500">{b.empty}</div>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <HistoryCard rows={rows} order={ORDER} initial="body.weight" />
            <LatestValues rows={rows} order={ORDER} title={b.latest} />
          </div>

          <section className="card">
            <h2 className="mb-3 font-semibold">{b.weighings}</h2>
            <ul className="divide-y divide-stone-200 dark:divide-stone-800">{weighings.slice(0, LATEST).map(row)}</ul>
            {months.length > 0 && (
              <>
                <h3 className="mt-5 mb-1 text-sm font-semibold text-stone-500">{b.older}</h3>
                <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                  {months.map((m) => {
                    const isOpen = open.has(m.month);
                    const avg = m.avgWeight === null ? null : format({ metric: "body.weight", value: m.avgWeight });
                    return (
                      <li key={m.month}>
                        <button
                          className="flex w-full items-center gap-2 py-2.5 text-left text-sm hover:text-brand-700 dark:hover:text-brand-500"
                          aria-expanded={isOpen}
                          onClick={() => toggle(m.month)}
                        >
                          <Icon name={isOpen ? "expand_less" : "expand_more"} className="size-5 text-stone-400" />
                          <span className="font-medium">{monthName.format(new Date(`${m.month}-15T12:00:00`))}</span>
                          <span className="ml-auto text-stone-500 tabular-nums">{b.monthSummary(m.weighings.length, avg)}</span>
                        </button>
                        {isOpen && <ul className="divide-y divide-stone-200 pl-7 dark:divide-stone-800">{m.weighings.map(row)}</ul>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {remove.error && <p className="mt-2 text-sm text-red-600">{errorText(t, remove.error)}</p>}
          </section>
        </>
      )}
    </div>
  );
}
