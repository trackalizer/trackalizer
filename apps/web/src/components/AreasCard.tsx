import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_PINNED_AREAS, completeAreaSettings, type AreaSetting } from "@trackalizer/shared";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { AREA_LINKS } from "../lib/areas.ts";
import { Icon } from "./Icon.tsx";

/**
 * Areas on/off, up to MAX_PINNED_AREAS pinned (header in the web, tab bar in the app) and their
 * order; shared with the app and saved at once.
 */
export function AreasCard() {
  const { t } = useI18n();
  const k = t.areas;
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["areas"], queryFn: api.areas });
  const all = data ?? completeAreaSettings(undefined);
  const save = useMutation({
    mutationFn: api.saveAreas,
    // The header follows at once; the answer confirms it
    onMutate: (next) => queryClient.setQueryData(["areas"], next),
    onSuccess: (saved) => queryClient.setQueryData(["areas"], saved),
    onError: () => void queryClient.invalidateQueries({ queryKey: ["areas"] }),
  });
  const pinnedCount = all.filter((a) => a.enabled && a.pinned).length;
  const update = (i: number, patch: Partial<AreaSetting>) => save.mutate(all.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...all];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    save.mutate(next);
  };
  const arrow = "rounded p-1.5 text-stone-500 hover:bg-stone-100 disabled:opacity-30 dark:hover:bg-stone-800";

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="font-semibold">{k.title}</h2>
        <p className="mt-1 text-sm text-stone-500">{k.hint(MAX_PINNED_AREAS)}</p>
      </div>
      <ul className="divide-y divide-stone-200 dark:divide-stone-800">
        {all.map((a, i) => {
          const canPin = a.pinned || pinnedCount < MAX_PINNED_AREAS;
          return (
            <li key={a.area} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <span className={`flex min-w-40 flex-1 items-center gap-3 font-medium ${a.enabled ? "" : "text-stone-400"}`}>
                <Icon name={AREA_LINKS[a.area].icon} className={`size-5 ${a.enabled ? "text-brand-700 dark:text-brand-500" : ""}`} />
                {t.overview.areas[a.area]}
              </span>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={a.enabled} onChange={(e) => update(i, { enabled: e.target.checked, pinned: e.target.checked && a.pinned })} />
                {k.enabled}
              </label>
              <label className={`flex items-center gap-2 text-sm ${!a.enabled || !canPin ? "text-stone-400" : ""}`} title={a.enabled && !canPin ? k.full(MAX_PINNED_AREAS) : undefined}>
                <input type="checkbox" checked={a.enabled && a.pinned} disabled={!a.enabled || !canPin} onChange={(e) => update(i, { pinned: e.target.checked })} />
                {k.pinned}
              </label>
              <span className="flex">
                <button type="button" className={arrow} disabled={i === 0 || save.isPending} aria-label={`${k.up}: ${t.overview.areas[a.area]}`} onClick={() => move(i, -1)}>
                  <Icon name="expand_less" />
                </button>
                <button type="button" className={arrow} disabled={i === all.length - 1 || save.isPending} aria-label={`${k.down}: ${t.overview.areas[a.area]}`} onClick={() => move(i, 1)}>
                  <Icon name="expand_more" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {pinnedCount >= MAX_PINNED_AREAS && <p className="text-xs text-stone-500">{k.full(MAX_PINNED_AREAS)}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
    </section>
  );
}
