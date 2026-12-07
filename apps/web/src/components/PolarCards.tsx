import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { formatExerciseStart, type ExerciseDto } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { useDialogs } from "./Confirm.tsx";
import { Icon } from "./Icon.tsx";

const POLAR_QUERY = ["polar"] as const;

/** System → Connections → Polar: the instance's AccessLink client (ID, write-only secret) and the callback address. */
export function PolarClientCard() {
  const { t } = useI18n();
  const p = t.polar;
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: POLAR_QUERY, queryFn: api.polar });
  const [clientId, setClientId] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const save = useMutation({
    mutationFn: api.savePolarClient,
    onSuccess: (status) => {
      queryClient.setQueryData(POLAR_QUERY, status);
      setSecret("");
    },
  });

  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  const id = clientId ?? data.clientId ?? "";

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ clientId: id, clientSecret: secret });
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="watch" className="size-5 text-brand-700 dark:text-brand-500" />
          {p.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{p.clientIntro}</p>
      </div>
      <div>
        <p className="label">{p.callback}</p>
        <code className="block rounded bg-stone-100 px-2 py-1.5 text-xs break-all dark:bg-stone-800">{data.redirectUri}</code>
      </div>
      <div>
        <label className="label" htmlFor="polar-client-id">{p.clientId}</label>
        <input id="polar-client-id" className="input" value={id} onChange={(e) => setClientId(e.target.value)} autoComplete="off" required />
      </div>
      <div>
        <label className="label" htmlFor="polar-secret">{p.clientSecret}</label>
        <input
          id="polar-secret"
          type="password"
          className="input"
          value={secret}
          placeholder={data.hasSecret ? p.secretSaved : ""}
          onChange={(e) => setSecret(e.target.value)}
          autoComplete="new-password"
          required={!data.hasSecret}
        />
      </div>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending || !id.trim()}>
          {t.common.save}
        </button>
        {save.isSuccess && <span className="text-sm text-brand-700 dark:text-brand-500">{p.saved}</span>}
      </div>
    </form>
  );
}

/** Profile → Connections → Polar: connect (OAuth in the browser), last sync, sync now, disconnect. */
export function PolarConnectionCard() {
  const { t, locale } = useI18n();
  const p = t.polar;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  // Polar sends the browser back to /profile/connections/polar?connected=1 or ?error=<code>
  const search = useSearch({ strict: false }) as { connected?: string; error?: string };
  const { data } = useQuery({ queryKey: POLAR_QUERY, queryFn: api.polar });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: POLAR_QUERY });
    void queryClient.invalidateQueries({ queryKey: ["measurements"] });
    void queryClient.invalidateQueries({ queryKey: ["exercises"] });
    void queryClient.invalidateQueries({ queryKey: ["diary"] });
    void queryClient.invalidateQueries({ queryKey: ["goals"] });
  };
  const sync = useMutation({ mutationFn: api.syncPolar, onSettled: refresh });
  const disconnect = useMutation({ mutationFn: api.disconnectPolar, onSettled: refresh });

  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;

  return (
    <div className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="watch" className="size-5 text-brand-700 dark:text-brand-500" />
          {p.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{p.connectIntro}</p>
      </div>
      {search.error && <p className="text-sm text-red-600">{p.errors[search.error] ?? t.errors.generic}</p>}
      {search.connected && data.connected && <p className="text-sm text-brand-700 dark:text-brand-500">{p.justConnected}</p>}

      {!data.configured ? (
        <>
          <p className="text-sm">{p.notConfigured}</p>
          <Link to="/system/connections/polar" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-500">
            <Icon name="settings" className="size-4" />
            {p.toSystem}
          </Link>
        </>
      ) : !data.connected ? (
        // A plain link: the sign-in at Polar is a full page navigation, not a fetch
        <a href="/api/polar/connect" className="btn-primary">
          <Icon name="watch" className="size-4" />
          {p.connect}
        </a>
      ) : (
        <>
          <div className="space-y-1 text-sm">
            <p className="font-medium">{p.connected(data.polarUserId!)}</p>
            <p className="text-stone-500">
              {data.lastSyncAt
                ? p.lastSync(new Date(data.lastSyncAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }))
                : p.never}
            </p>
            {data.lastError && <p className="text-red-600">{p.errors[data.lastError] ?? t.errors.generic}</p>}
            {sync.data && <p className="text-brand-700 dark:text-brand-500">{p.result(sync.data.values, sync.data.exercises)}</p>}
          </div>
          {(sync.error ?? disconnect.error) && <p className="text-sm text-red-600">{errorText(t, sync.error ?? disconnect.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={sync.isPending} onClick={() => sync.mutate()}>
              <Icon name="sync" className="size-4" />
              {p.sync}
            </button>
            <button
              className="btn-secondary"
              disabled={disconnect.isPending}
              onClick={async () => (await confirm(p.confirmDisconnect, { confirmLabel: p.disconnect })) && disconnect.mutate()}
            >
              <Icon name="link_off" className="size-4" />
              {p.disconnect}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Polar sport code → text: known codes translated, others made readable ("ROAD_RUNNING" → "Road running"). */
export function useSportName() {
  const { t } = useI18n();
  return (e: Pick<ExerciseDto, "sport" | "detailedSport">) => {
    const code = e.detailedSport && t.exercises.sports[e.detailedSport] ? e.detailedSport : e.sport;
    if (t.exercises.sports[code]) return t.exercises.sports[code];
    const words = code.toLowerCase().replaceAll("_", " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  };
}

/** Body page: the latest training sessions (from Polar). */
export function ExercisesCard() {
  const { t, locale } = useI18n();
  const x = t.exercises;
  const sportName = useSportName();
  const { data: exercises = [], isLoading } = useQuery({ queryKey: ["exercises"], queryFn: () => api.exercises(20) });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  return (
    <section className="card">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        <Icon name="fitness_center" className="size-5 text-brand-700 dark:text-brand-500" />
        {x.title}
      </h2>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : exercises.length === 0 ? (
        <p className="text-sm text-stone-500">{x.empty}</p>
      ) : (
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {exercises.map((e) => {
            const minutes = Math.round(e.durationSec / 60);
            return (
              <li key={e.id} className="flex items-start gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{sportName(e)}</p>
                  <p className="text-stone-500">
                    {[
                      formatExerciseStart(e, locale),
                      x.duration(Math.floor(minutes / 60), minutes % 60),
                      e.distance ? `${number.format(e.distance / 1000)} km` : null,
                      e.heartRateAvg ? x.heartRate(e.heartRateAvg, e.heartRateMax) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {e.kcal !== null && <span className="shrink-0 tabular-nums">{Math.round(e.kcal)} kcal</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
