import { useQuery } from "@tanstack/react-query";
import {
  CHART_RANGES,
  getMetric,
  isDailyMetric,
  metricSeries,
  metricsWithData,
  rangeStart,
  type ChartRange,
  type MeasurementDto,
  type MetricKey,
} from "@trackalizer/shared";
import { useState } from "react";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";
import { LineChart } from "./LineChart.tsx";
import { Segmented } from "./Segmented.tsx";

/** Value with the metric's fixed decimals and unit. */
export function useFormat() {
  const { locale } = useI18n();
  return (m: { metric: MetricKey; value: number }) => {
    const def = getMetric(m.metric)!;
    const n = new Intl.NumberFormat(locale, { minimumFractionDigits: def.precision, maximumFractionDigits: def.precision });
    return `${n.format(m.value)}${def.unit ? ` ${def.unit}` : ""}`;
  };
}

/**
 * Chart of one metric over a time range, chips for every metric of `order` that has values,
 * the explanation of the chosen one below. Daily device values are drawn as bars.
 */
export function HistoryCard({ rows, order, initial }: { rows: MeasurementDto[]; order: MetricKey[]; initial: MetricKey }) {
  const { t, locale } = useI18n();
  const b = t.body;
  const available = metricsWithData(rows, order);
  const [chosen, setChosen] = useState<MetricKey>(initial);
  const [range, setRange] = useState<ChartRange>(isDailyMetric(initial) ? "1m" : "3m");
  const metric = available.includes(chosen) ? chosen : available[0]!;
  // All values of this metric, not only the latest rows of the page's list
  const series = useQuery({
    queryKey: ["measurements", "series", metric],
    queryFn: () => api.listMeasurements(metric, 5000),
  });
  const def = getMetric(metric)!;
  const points = metricSeries(series.data ?? [], metric, rangeStart(range));

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{b.chart}</h2>
        <Segmented value={range} options={CHART_RANGES.map((r) => ({ value: r, label: b.ranges[r] }))} onChange={setRange} />
      </div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={b.metric}>
        {available.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={m === metric}
            onClick={() => setChosen(m)}
            className={`rounded-full border px-3 py-1 text-sm ${
              m === metric
                ? "border-brand-600 bg-brand-50 text-stone-900 dark:bg-brand-700/15 dark:text-stone-100"
                : "border-stone-200 text-stone-500 hover:bg-stone-100 dark:border-stone-800 dark:hover:bg-stone-800"
            }`}
          >
            {t.metrics[m]}
          </button>
        ))}
      </div>
      {series.isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : points.length === 0 ? (
        <p className="text-sm text-stone-500">{b.noData}</p>
      ) : (
        <LineChart points={points} unit={def.unit} precision={def.precision} locale={locale} bars={isDailyMetric(metric)} />
      )}
      <MetricInfo metric={metric} />
    </section>
  );
}

/** What the chosen metric means; estimated body composition values get the bioimpedance note. */
function MetricInfo({ metric }: { metric: MetricKey }) {
  const { t } = useI18n();
  return (
    <div className="flex gap-2 rounded-lg bg-stone-50 p-3 text-sm text-stone-600 dark:bg-stone-800/50 dark:text-stone-400">
      <Icon name="info" className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p>{t.metricInfo[metric]}</p>
        {metric.startsWith("body.") && metric !== "body.weight" && <p className="text-xs text-stone-500">{t.metricInfoScale}</p>}
      </div>
    </div>
  );
}

/** Latest value per metric (newest first in `rows`), with its date. */
export function LatestValues({ rows, order, title }: { rows: MeasurementDto[]; order: MetricKey[]; title: string }) {
  const { t, locale } = useI18n();
  const format = useFormat();
  const latest = order.flatMap((key) => rows.find((r) => r.metric === key) ?? []);
  const shortDate = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
  return (
    <section className="card">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <dl className="space-y-1.5 text-sm">
        {latest.map((m) => (
          <div key={m.metric} className="flex items-baseline gap-2">
            <dt className="flex-1 text-stone-600 dark:text-stone-400">{t.metrics[m.metric]}</dt>
            <dd className="font-medium tabular-nums">{format(m)}</dd>
            <dd className="w-16 text-right text-xs text-stone-500">{shortDate.format(new Date(m.measuredAt))}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
