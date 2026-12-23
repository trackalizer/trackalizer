import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, type PortfolioDto } from "@trackalizer/shared";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { BUDGET } from "../pages/BudgetPage.tsx";
import { Help } from "./Help.tsx";
import { Icon } from "./Icon.tsx";

/** Orders fetched from the bank that wait for their statement, and the button to look for it in Paperless. */
export function PendingOrders({ depots }: { depots: PortfolioDto[] }) {
  const { t, locale } = useI18n();
  const x = t.budget.portfolios.pending;
  const qc = useQueryClient();
  const orders = depots.flatMap((d) => d.pending);
  const { data: paperless } = useQuery({ queryKey: ["paperless", "settings"], queryFn: api.paperlessSettings, enabled: orders.length > 0 });
  const sync = useMutation({ mutationFn: api.syncPendingOrders, onSuccess: () => qc.invalidateQueries({ queryKey: BUDGET }) });
  if (!orders.length) return sync.data?.completed ? <p role="status" className="card text-sm text-brand-700 dark:text-brand-500">{x.completed(sync.data.completed)}</p> : null;
  const ready = !!paperless?.url && paperless.hasToken;
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-1.5 font-semibold">
          <Icon name="history" className="size-5 shrink-0 text-brand-700 dark:text-brand-500" />
          {x.title(orders.length)}
          <Help>{x.help}</Help>
        </h2>
        {ready && (
          <button type="button" className="btn-secondary" disabled={sync.isPending} onClick={() => sync.mutate()}>
            {sync.isPending ? t.common.loading : x.sync}
          </button>
        )}
      </div>
      <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
        {orders.map((o) => (
          <li key={o.bookingId} className="flex items-baseline gap-3 py-1.5">
            <span className="shrink-0 text-xs text-stone-500 tabular-nums">{dayDate(o.date).toLocaleDateString(locale)}</span>
            <span className="min-w-0 flex-1 truncate" title={o.isin}>{o.name}</span>
            <span className="tabular-nums">{formatMoney(o.amount, "EUR", locale)}</span>
          </li>
        ))}
      </ul>
      {paperless && !ready && <p className="text-sm text-stone-500">{x.noPaperless}</p>}
      {sync.data && <p role="status" className="text-sm text-stone-500">{sync.data.completed ? x.completed(sync.data.completed) : x.nothing}</p>}
      {sync.error && <p className="text-sm text-red-600">{errorText(t, sync.error)}</p>}
    </section>
  );
}
