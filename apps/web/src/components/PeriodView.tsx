import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { formatMoney, type DayStatus, type PeriodStats, type PeriodSummaryDto } from "@trackalizer/shared";
import type { ReactNode } from "react";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, today } from "../lib/nutrition.ts";
import { Icon } from "./Icon.tsx";
import { NutritionTabs } from "./NutritionTabs.tsx";

/** Colours per day rating; "none" stays neutral. */
export const STATUS_COLORS: Record<DayStatus, { bar: string; cell: string; dot: string }> = {
  within: { bar: "bg-brand-600", cell: "bg-brand-600/15 dark:bg-brand-600/25", dot: "bg-brand-600" },
  over: { bar: "bg-amber-500", cell: "bg-amber-500/15 dark:bg-amber-500/25", dot: "bg-amber-500" },
  under: { bar: "bg-sky-500", cell: "bg-sky-500/15 dark:bg-sky-500/25", dot: "bg-sky-500" },
  no_target: { bar: "bg-stone-400", cell: "bg-stone-400/15", dot: "bg-stone-400" },
  open: { bar: "bg-stone-400 dark:bg-stone-500", cell: "bg-stone-400/10", dot: "bg-stone-400" },
  none: { bar: "bg-transparent", cell: "", dot: "bg-transparent" },
};

/**
 * Frame of the week and month views: tabs, period navigation, the chart or calendar of the
 * child and the statistics. `range` turns the selected date into the period shown.
 */
export function PeriodView({
  range,
  shift,
  label,
  children,
}: {
  range: (date: string) => { from: string; to: string };
  /** Selected date moved by one period forwards or backwards. */
  shift: (date: string, direction: 1 | -1) => string;
  label: (from: string, to: string) => string;
  children: (summary: PeriodSummaryDto, openDay: (date: string) => void) => ReactNode;
}) {
  const { t } = useI18n();
  const p = t.period;
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { date?: string };
  const date = search.date ?? today();
  const { from, to } = range(date);
  const { data, isLoading } = useQuery({ queryKey: ["summary", from, to], queryFn: () => api.summary(from, to) });

  const go = (d: string) => navigate({ to: ".", search: d === today() ? {} : { date: d } });
  const openDay = (d: string) => navigate({ to: "/nutrition", search: d === today() ? {} : { date: d } });
  const containsToday = from <= today() && today() <= to;

  return (
    <div className="space-y-6">
      <NutritionTabs />
      <div className="flex items-center gap-2">
        <button className="btn-secondary px-3" aria-label={p.previous} onClick={() => go(shift(date, -1))}>
          <Icon name="chevron_left" />
        </button>
        <h1 className="flex-1 text-center font-semibold">{label(from, to)}</h1>
        {!containsToday && (
          <button className="btn-secondary" onClick={() => go(today())}>
            {p.current}
          </button>
        )}
        <button className="btn-secondary px-3" aria-label={p.next} onClick={() => go(shift(date, 1))}>
          <Icon name="chevron_right" />
        </button>
      </div>

      {isLoading || !data ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : (
        <>
          <section className="card space-y-4">
            {children(data, openDay)}
            <Legend />
          </section>
          <StatsCard stats={data.stats} />
        </>
      )}
    </div>
  );
}

function Legend() {
  const { t } = useI18n();
  const items: DayStatus[] = ["within", "over", "under", "open"];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
      {items.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span className={`size-2.5 rounded-full ${STATUS_COLORS[s].dot}`} />
          {t.period.status[s]}
        </li>
      ))}
    </ul>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "warn" }) {
  const color = tone === "good" ? "text-brand-700 dark:text-brand-500" : tone === "warn" ? "text-amber-600" : "";
  return (
    <div className="rounded-lg bg-stone-100 p-3 dark:bg-stone-800">
      <p className="text-xs text-stone-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-stone-500 tabular-nums">{sub}</p>}
    </div>
  );
}

function StatsCard({ stats }: { stats: PeriodStats }) {
  const { t, locale } = useI18n();
  const p = t.period;
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const signed = (v: number, unit: string, digits = 0) =>
    `${v > 0 ? "+" : v < 0 ? "−" : "±"}${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(Math.abs(v))} ${unit}`;

  if (stats.loggedDays === 0) {
    return (
      <section className="card">
        <p className="text-sm text-stone-500">{p.noData}</p>
      </section>
    );
  }

  return (
    <section className="card space-y-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <Icon name="monitoring" className="size-5 text-brand-700 dark:text-brand-500" />
        {p.statistics}
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile
          label={p.withinDays}
          value={stats.ratedDays ? `${stats.withinDays} / ${stats.ratedDays}` : "–"}
          sub={stats.ratedDays ? p.overUnder(stats.overDays, stats.underDays) : p.loggedDays(stats.loggedDays)}
          tone={stats.ratedDays && stats.withinDays / stats.ratedDays >= 0.7 ? "good" : undefined}
        />
        <Tile
          label={p.averageKcal}
          value={stats.average ? `${n(stats.average.energyKcal)} kcal` : "–"}
          sub={stats.averageTarget ? t.goals.of(`${n(stats.averageTarget.energyKcal)} kcal`) : undefined}
        />
        <Tile
          label={p.balance}
          value={stats.energyBalance === null ? "–" : signed(stats.energyBalance, "kcal")}
          sub={stats.energyBalanceKg === null ? p.balanceUnknown : p.balanceKg(signed(stats.energyBalanceKg, "kg", 2))}
        />
        <Tile
          label={p.weight}
          value={stats.weight ? signed(stats.weight.change, "kg", 1) : "–"}
          sub={
            stats.weight
              ? `${formatAmount(locale, stats.weight.start)} → ${formatAmount(locale, stats.weight.end)} kg`
              : p.noWeight
          }
        />
      </div>

      {stats.average && (
        <div className="grid grid-cols-3 gap-3 text-xs">
          {(["protein", "carbs", "fat"] as const).map((k) => (
            <div key={k}>
              <p className="text-stone-500">Ø {t.nutrition.nutrients[k]}</p>
              <p className="tabular-nums">
                <span className="text-sm font-medium">{n(stats.average![k])} g</span>
                {stats.averageTarget && <span className="text-stone-500"> / {n(stats.averageTarget[k])} g</span>}
              </p>
            </div>
          ))}
        </div>
      )}
      {stats.cost && (
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm" title={t.nutrition.costHint}>
          <Icon name="payments" className="size-4 self-center text-stone-500" />
          <span className="tabular-nums">
            {p.cost(formatMoney(stats.cost.cents, "EUR", locale), formatMoney(stats.cost.average, "EUR", locale), stats.cost.days)}
          </span>
          {stats.cost.coverage < 1 && (
            <span className="text-xs text-stone-500">
              {t.nutrition.costCoverage(new Intl.NumberFormat(locale, { style: "percent" }).format(stats.cost.coverage))}
            </span>
          )}
        </p>
      )}
      <p className="text-xs text-stone-500">{p.statsHint(stats.loggedDays)}</p>
    </section>
  );
}
