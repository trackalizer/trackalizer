import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BUDGET_ASSET_KINDS, formatMoney, isLiability, moneyInputValue, parseMoney, type BudgetAssetDto, type BudgetAssetKind } from "@trackalizer/shared";
import { useState } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";
import { BUDGET, Frame } from "./BudgetPage.tsx";

const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
export const ASSET_ICONS: Record<BudgetAssetKind, IconName> = { vehicle: "directions_car", property: "house", other: "inventory_2", loan: "request_quote" };

/** Assets and loans valued by hand, with the net worth (accounts + assets − loans) and its history. */
export function BudgetAssetsPage() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const a = t.budget.assets;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const [months, setMonths] = useState<"12" | "24">("12");
  const { data = [], isLoading, error } = useQuery({ queryKey: [...BUDGET, "assets"], queryFn: api.budgetAssets });
  const worth = useQuery({ queryKey: [...BUDGET, "networth", months], queryFn: () => api.budgetNetWorth(today().slice(0, 7), Number(months)), placeholderData: (prev) => prev });
  const [editing, setEditing] = useState<BudgetAssetDto | "new" | null>(null);
  const [valuing, setValuing] = useState<BudgetAssetDto | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const remove = useMutation({ mutationFn: api.deleteBudgetAsset, onSuccess: () => void queryClient.invalidateQueries({ queryKey: BUDGET }) });
  const removeValue = useMutation({
    mutationFn: ({ id, valueId }: { id: string; valueId: string }) => api.deleteBudgetAssetValue(id, valueId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: BUDGET }),
  });
  const visible = data.filter((x) => showArchived || !x.archived);
  const archived = data.filter((x) => x.archived).length;
  const current = worth.data?.current;
  const history = worth.data?.history ?? [];
  const maxNet = Math.max(1, ...history.map((h) => Math.abs(h.net)));

  const card = (x: BudgetAssetDto) => (
    <section key={x.id} className={`card space-y-2 ${x.archived ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-2">
        <Icon name={ASSET_ICONS[x.kind]} className="mt-0.5 size-5 text-brand-700 dark:text-brand-500" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{x.name}</h3>
          <p className="text-xs text-stone-500">{[a.kinds[x.kind], x.vehicleName].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right">
          <p className={`text-lg font-semibold tabular-nums ${isLiability(x.kind) && x.value ? "text-red-600" : ""}`}>
            {x.value === null ? "–" : money(locale, isLiability(x.kind) ? -x.value : x.value)}
          </p>
          <p className="text-xs text-stone-500">{x.valueDate ? a.since(dateText(locale, x.valueDate)) : a.noValue}</p>
        </div>
      </div>
      {x.notes && <p className="text-sm text-stone-500">{x.notes}</p>}
      {x.values.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-stone-500">{a.valueHistory(x.values.length)}</summary>
          <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
            {x.values.map((v) => (
              <li key={v.id} className="flex items-center gap-2 py-1">
                <span className="w-24 shrink-0 text-stone-500">{dateText(locale, v.date)}</span>
                <span className="min-w-0 flex-1 truncate text-stone-500">{v.note}</span>
                <span className="tabular-nums">{money(locale, v.value)}</span>
                <button className="text-stone-400 hover:text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={async () => (await confirm(a.confirmDeleteValue)) && removeValue.mutate({ id: x.id, valueId: v.id })}>
                  <Icon name="delete" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={() => setValuing(x)}>
          <Icon name="add" className="size-4" />
          {isLiability(x.kind) ? a.addDebt : a.addValue}
        </button>
        <button className="btn-secondary" onClick={() => setEditing(x)}>
          <Icon name="edit" className="size-4" />
          {b.edit}
        </button>
        <button className="btn-secondary text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={async () => (await confirm(a.confirmDelete(x.name))) && remove.mutate(x.id)}>
          <Icon name="delete" className="size-4" />
        </button>
      </div>
    </section>
  );

  const owned = visible.filter((x) => !isLiability(x.kind));
  const owed = visible.filter((x) => isLiability(x.kind));

  return (
    <Frame>
      {current && (
        <div className={`grid grid-cols-2 gap-2 sm:gap-3 ${current.portfolios ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          {[
            { label: a.accounts, value: current.accounts },
            ...(current.portfolios ? [{ label: a.depots, value: current.portfolios }] : []),
            { label: a.owned, value: current.assets },
            { label: a.owed, value: -current.liabilities },
            { label: a.netWorth, value: current.net, strong: true },
          ].map((x) => (
            <div key={x.label} className="card py-3 sm:py-4">
              <p className="text-xs text-stone-500">{x.label}</p>
              <p className={`tabular-nums ${x.strong ? "text-xl font-semibold" : "text-lg font-semibold"} ${x.value < 0 ? "text-red-600" : ""}`}>{money(locale, x.value)}</p>
            </div>
          ))}
        </div>
      )}
      {history.length > 0 && (
        <section className="card space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex-1 font-semibold">{a.history}</h2>
            <Segmented
              value={months}
              options={[
                { value: "12", label: b.historyMonths(12) },
                { value: "24", label: b.historyMonths(24) },
              ]}
              onChange={setMonths}
            />
          </div>
          <div className="flex h-40 items-end gap-2">
            {history.map((h, i) => (
              <div key={h.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${h.month}: ${money(locale, h.net)} (${a.accounts} ${money(locale, h.accounts)} · ${a.depots} ${money(locale, h.portfolios)} · ${a.owned} ${money(locale, h.assets)} · ${a.owed} ${money(locale, -h.liabilities)})`}>
                <div className={`w-2/3 max-w-10 rounded-t ${h.net < 0 ? "bg-red-500" : "bg-brand-600"}`} style={{ height: `${(Math.abs(h.net) / maxNet) * 100}%` }} />
                <span className="text-xs text-stone-500">
                  {new Date(`${h.month}-15T12:00:00`).toLocaleDateString(locale, i === 0 || h.month.endsWith("-01") ? { month: "short", year: "2-digit" } : { month: "short" })}
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs text-stone-500">{a.historyHint}</p>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{a.hint}</p>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {a.add}
        </button>
      </div>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !data.length ? (
        <p className="card text-sm text-stone-500">{a.none}</p>
      ) : (
        <>
          {owned.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-semibold">{a.owned}</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{owned.map(card)}</div>
            </div>
          )}
          {owed.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-semibold">{a.owed}</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{owed.map(card)}</div>
            </div>
          )}
        </>
      )}
      {archived > 0 && (
        <button className="inline-flex items-center gap-1 text-sm font-medium text-stone-500" onClick={() => setShowArchived(!showArchived)}>
          <Icon name={showArchived ? "expand_less" : "expand_more"} className="size-4" />
          {b.showArchived(archived)}
        </button>
      )}
      {editing && (
        <Modal title={editing === "new" ? a.add : a.edit} onClose={() => setEditing(null)}>
          <AssetForm asset={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
      {valuing && (
        <Modal title={`${isLiability(valuing.kind) ? a.addDebt : a.addValue} · ${valuing.name}`} onClose={() => setValuing(null)}>
          <ValueForm asset={valuing} onDone={() => setValuing(null)} />
        </Modal>
      )}
    </Frame>
  );
}

function AssetForm({ asset, onDone }: { asset: BudgetAssetDto | null; onDone: () => void }) {
  const { t } = useI18n();
  const b = t.budget;
  const a = t.budget.assets;
  const queryClient = useQueryClient();
  const { data: vehicles = [] } = useQuery({ queryKey: ["vehicles"], queryFn: api.vehicles });
  const [form, setForm] = useState({
    kind: asset?.kind ?? ("vehicle" as BudgetAssetKind),
    name: asset?.name ?? "",
    vehicleId: asset?.vehicleId ?? "",
    notes: asset?.notes ?? "",
    archived: asset?.archived ?? false,
  });
  const save = useMutation({
    mutationFn: () => api.saveBudgetAsset(asset?.id ?? null, { ...form, vehicleId: form.kind === "vehicle" && form.vehicleId ? form.vehicleId : null }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      void queryClient.invalidateQueries({ queryKey: ["vehicles"] });
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.name.trim()) save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="as-kind">{b.kind}</label>
          <select id="as-kind" className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as BudgetAssetKind })}>
            {BUDGET_ASSET_KINDS.map((k) => (
              <option key={k} value={k}>{a.kinds[k]}</option>
            ))}
          </select>
        </div>
        {form.kind === "vehicle" && (
          <div>
            <label className="label" htmlFor="as-vehicle">{a.vehicle}</label>
            <select
              id="as-vehicle"
              className="input"
              value={form.vehicleId}
              onChange={(e) => {
                const v = vehicles.find((x) => x.id === e.target.value);
                setForm({ ...form, vehicleId: e.target.value, name: form.name || v?.name || "" });
              }}
            >
              <option value="">{a.noVehicle}</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{[v.name, v.plate].filter(Boolean).join(" · ")}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div>
        <label className="label" htmlFor="as-name">{b.name}</label>
        <input id="as-name" className="input" required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="as-notes">{a.notes}</label>
        <textarea id="as-notes" className="input" rows={2} maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </div>
      {asset && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />
          {b.archived}
        </label>
      )}
      {!asset && <p className="text-xs text-stone-500">{a.firstValueHint}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

function ValueForm({ asset, onDone }: { asset: BudgetAssetDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const a = t.budget.assets;
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ date: today(), value: asset.value !== null ? moneyInputValue(asset.value, locale) : "", note: "" });
  const cents = parseMoney(form.value);
  const save = useMutation({
    mutationFn: () => api.addBudgetAssetValue(asset.id, { date: form.date, value: cents!, note: form.note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      void queryClient.invalidateQueries({ queryKey: ["vehicles"] });
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (cents !== null && cents >= 0) save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="av-date">{a.from}</label>
          <input id="av-date" type="date" className="input" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="av-value">{isLiability(asset.kind) ? a.debt : a.value}</label>
          <input id="av-value" className="input" inputMode="decimal" required autoFocus value={form.value} placeholder="0,00" onChange={(e) => setForm({ ...form, value: e.target.value })} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="av-note">{t.budget.note}</label>
        <input id="av-note" className="input" maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </div>
      <p className="text-xs text-stone-500">{isLiability(asset.kind) ? a.paidOffHint : a.soldHint}</p>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending || cents === null || cents < 0}>{t.common.save}</button>
    </form>
  );
}
