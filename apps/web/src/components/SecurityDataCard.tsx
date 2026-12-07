import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

const QUERY = ["security-data-settings"] as const;

/** System → Prices & dividends: what the evening run fetches for the depots (instance-wide). */
export function SecurityDataCard() {
  const { t } = useI18n();
  const s = t.securityData;
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: QUERY, queryFn: api.securityDataSettings });
  const save = useMutation({
    mutationFn: api.saveSecurityDataSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(QUERY, next);
      // The dividend forecast uses DivvyDiary's data only while it is on
      void queryClient.invalidateQueries();
    },
  });
  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  return (
    <section className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="candlestick_chart" className="size-5 text-brand-700 dark:text-brand-500" />
          {s.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{s.intro}</p>
      </div>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-brand-700"
          checked={data.prices}
          disabled={save.isPending}
          onChange={(e) => save.mutate({ ...data, prices: e.target.checked })}
        />
        <span className="text-sm">
          <span className="font-medium">{s.prices}</span>
          <span className="block text-stone-500">{s.pricesHint}</span>
        </span>
      </label>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-brand-700"
          checked={data.dividends}
          disabled={save.isPending}
          onChange={(e) => save.mutate({ ...data, dividends: e.target.checked })}
        />
        <span className="text-sm">
          <span className="font-medium">{s.dividends}</span>
          <span className="block text-stone-500">{s.dividendsHint}</span>
          {!data.prices && <span className="block text-amber-700 dark:text-amber-400">{s.needsPrices}</span>}
        </span>
      </label>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      {save.isSuccess && <p className="text-sm text-brand-700 dark:text-brand-500">{s.saved}</p>}
    </section>
  );
}
