import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorText } from "../i18n/errors.ts";
import { Link } from "@tanstack/react-router";
import { isDailyMetric, isZoneMetric, METRICS, type MeasurementDto, type MetricKey } from "@trackalizer/shared";
import { ActivityZonesCard } from "../components/ActivityZones.tsx";
import { Icon } from "../components/Icon.tsx";
import { HistoryCard, LatestValues } from "../components/MetricHistory.tsx";
import { ExercisesCard } from "../components/PolarCards.tsx";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { today } from "../lib/nutrition.ts";

/** Daily device values in catalog order (steps, distance …, heart rate, sleep); the zones have their own card. */
const ORDER = METRICS.filter((m) => isDailyMetric(m.key) && !isZoneMetric(m.key)).map((m) => m.key as MetricKey);

/** Local calendar day of a value (daily values sit at local midnight or noon UTC of their day). */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Today's value of a daily metric (null if none yet). */
export function todayValue(rows: MeasurementDto[], metric: MetricKey): number | null {
  return rows.find((r) => r.metric === metric && localDay(r.measuredAt) === today())?.value ?? null;
}

/**
 * Activity area: daily values from Polar and Health Connect (steps, active calories, night heart
 * rate, HRV, sleep) with chart and latest values, the training sessions and where the values
 * come from – apart from the weekly weighings in the body area.
 */
export function ActivityPage() {
  const { t } = useI18n();
  const a = t.activity;
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["measurements", "daily"],
    queryFn: () => api.listMeasurements(undefined, 5000, undefined, true),
  });

  if (isLoading) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{a.title}</h1>
      {rows.length === 0 ? (
        <div className="card text-sm text-stone-500">{a.empty}</div>
      ) : (
        <>
          <TodayTiles rows={rows} />
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <HistoryCard rows={rows} order={ORDER} initial="activity.steps" />
            <LatestValues rows={rows} order={ORDER} title={a.latest} />
          </div>
          <ActivityZonesCard rows={rows} />
        </>
      )}
      <ExercisesCard />
      <SourcesCard />
    </div>
  );
}

/** Steps, distance and active calories of today, large. */
function TodayTiles({ rows }: { rows: MeasurementDto[] }) {
  const { t, locale } = useI18n();
  const a = t.activity;
  const n = new Intl.NumberFormat(locale);
  const km = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const steps = todayValue(rows, "activity.steps");
  const distance = todayValue(rows, "activity.distance");
  const active = todayValue(rows, "activity.active_energy");
  const tiles = [
    { label: a.steps, value: steps === null ? null : n.format(steps) },
    { label: a.distance, value: distance === null ? null : `${km.format(distance)} km` },
    { label: a.activeKcal, value: active === null ? null : `${n.format(active)} kcal` },
  ];
  return (
    <div className="grid grid-cols-3 gap-3 sm:gap-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="card">
          <p className="text-sm text-stone-500">
            {tile.label} <span className="max-sm:hidden">· {a.today}</span>
          </p>
          <p className="mt-1 text-xl font-semibold tabular-nums sm:text-3xl">{tile.value ?? "–"}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * Where the daily values come from: the app's Health Connect sync (only the phone can read
 * Health Connect, so it is synced from the app) and the Polar connection (synced by the server,
 * here on request too).
 */
function SourcesCard() {
  const { t, locale } = useI18n();
  const a = t.activity;
  const queryClient = useQueryClient();
  const hc = useQuery({ queryKey: ["sync", "health_connect"], queryFn: () => api.syncStatus("health_connect") });
  const polar = useQuery({ queryKey: ["polar"], queryFn: api.polar });
  const sync = useMutation({
    mutationFn: api.syncPolar,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["polar"] });
      void queryClient.invalidateQueries({ queryKey: ["measurements"] });
      void queryClient.invalidateQueries({ queryKey: ["exercises"] });
      // Today's target can grow with today's active calories
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
    },
  });
  const when = (iso: string | null | undefined) =>
    iso ? a.lastSync(new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })) : a.never;

  return (
    <section className="card space-y-2 text-sm">
      <h2 className="font-semibold">{a.sources}</h2>
      <p className="flex justify-between gap-3">
        <span>{a.healthConnect}</span>
        <span className="text-stone-500">{when(hc.data?.lastSyncAt)}</span>
      </p>
      <p className="text-xs text-stone-500">{a.healthConnectHint}</p>
      <p className="flex justify-between gap-3">
        <span>{a.polar}</span>
        <span className="text-stone-500">{polar.data?.connected ? when(polar.data.lastSyncAt) : a.notConnected}</span>
      </p>
      {sync.data && <p className="text-brand-700 dark:text-brand-500">{t.polar.result(sync.data.values, sync.data.exercises)}</p>}
      {sync.error && <p className="text-red-600">{errorText(t, sync.error)}</p>}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        {polar.data?.connected && (
          <button className="btn-primary" disabled={sync.isPending} onClick={() => sync.mutate()}>
            <Icon name="sync" className="size-4" />
            {a.syncPolar}
          </button>
        )}
        <Link to="/profile/connections/polar" className="inline-flex items-center gap-1 font-medium text-brand-700 dark:text-brand-500">
          <Icon name="watch" className="size-4" />
          {a.polarSettings}
        </Link>
      </div>
    </section>
  );
}
