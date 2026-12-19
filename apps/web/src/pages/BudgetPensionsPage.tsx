import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PENSION_FLAGS,
  PENSION_KINDS,
  PENSION_LEVELS,
  PENSION_PILLARS,
  formatMoney,
  isPensionStale,
  moneyInputValue,
  parseMoney,
  pensionKey,
  type PensionClaimDto,
  type PensionImportDto,
  type PensionKind,
  type PensionPillar,
  type PensionValueDto,
  type PensionValueKey,
} from "@trackalizer/shared";
import { useRef, useState } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { ApiError, api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";
import { BUDGET, Frame } from "./BudgetPage.tsx";

const PENSIONS = [...BUDGET, "pensions"] as const;
const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
const monthText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale, { month: "long", year: "numeric" });
const hasKind = (v: PensionValueDto, kind: PensionKind) => PENSION_LEVELS.some((l) => v[pensionKey(kind, l)] !== null);

/** Pension entitlements: the CSV of the Digitale Rentenübersicht or entered by hand, a value set per reference date. */
export function BudgetPensionsPage() {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: PENSIONS, queryFn: api.pensions });
  const [editing, setEditing] = useState<PensionClaimDto | "new" | null>(null);
  const [valuing, setValuing] = useState<{ claim: PensionClaimDto; asOf?: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: PENSIONS });
  const remove = useMutation({ mutationFn: api.deletePensionClaim, onSuccess: refresh });
  const removeValues = useMutation({ mutationFn: ({ id, valueId }: { id: string; valueId: string }) => api.deletePensionValues(id, valueId), onSuccess: refresh });
  const link = useMutation({ mutationFn: ({ claim, contractId }: { claim: PensionClaimDto; contractId: string }) => api.savePensionClaim(claim.id, { ...claimInput(claim), contractId }), onSuccess: refresh });

  const claims = data?.claims ?? [];
  const visible = claims.filter((c) => showArchived || !c.archived);
  const archived = claims.filter((c) => c.archived).length;
  const totals = data?.totals;
  const day = today();

  const card = (c: PensionClaimDto) => {
    const latest = c.values[0];
    const name = c.product || c.provider;
    return (
      <section key={c.id} className={`card space-y-3 ${c.archived ? "opacity-60" : ""}`}>
        <div className="flex items-start gap-2">
          <Icon name="elderly" className="mt-0.5 size-5 text-brand-700 dark:text-brand-500" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold">{name}</h3>
            <p className="truncate text-xs text-stone-500">{[c.product ? c.provider : "", c.reference].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-700/30 dark:text-brand-500">{p.pillars[c.pillar]}</span>
            {c.pensionStart && <p className="text-xs text-stone-500">{p.start(monthText(locale, c.pensionStart))}</p>}
          </div>
        </div>
        {latest ? (
          <>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              {PENSION_LEVELS.map((l) => {
                const v = latest[pensionKey("pension", l)];
                return (
                  <div key={l}>
                    <dt className="text-xs text-stone-500">{p.levels[l]}</dt>
                    <dd className="font-semibold tabular-nums">{v === null ? "–" : money(locale, v)}</dd>
                  </div>
                );
              })}
            </dl>
            {(["lumpSum", "capital"] as const)
              .filter((k) => hasKind(latest, k))
              .map((k) => (
                <p key={k} className="text-xs text-stone-500">
                  {p.kinds[k]}:{" "}
                  {PENSION_LEVELS.flatMap((l) => {
                    const v = latest[pensionKey(k, l)];
                    return v === null ? [] : [`${p.levels[l]} ${money(locale, v)}`];
                  }).join(" · ")}
                </p>
              ))}
            {latest.currentCapital !== null && (
              <p className="text-xs text-stone-500">
                {p.currentCapital}: <span className="tabular-nums">{money(locale, latest.currentCapital)}</span>
              </p>
            )}
            <p className={`text-xs ${isPensionStale(latest.asOf, day) ? "text-amber-600" : "text-stone-500"}`} title={isPensionStale(latest.asOf, day) ? p.stale : undefined}>
              {isPensionStale(latest.asOf, day) && <Icon name="warning" className="mr-1 inline size-3.5 align-[-2px]" />}
              {p.asOf(dateText(locale, latest.asOf))}
            </p>
          </>
        ) : null}
        {c.contract && (
          <p className="text-sm">
            <Icon name="contract" className="mr-1 inline size-4 align-[-3px] text-stone-500" />
            {p.contract(c.contract.name)}
            {c.contract.monthly !== null && <span className="text-stone-500"> · {p.perMonth(money(locale, c.contract.monthly))}</span>}
          </p>
        )}
        {c.suggestedContract && (
          <button className="btn-secondary text-sm" disabled={link.isPending} onClick={() => link.mutate({ claim: c, contractId: c.suggestedContract!.id })}>
            <Icon name="link" className="size-4" />
            {p.linkContract(c.suggestedContract.name)}
          </button>
        )}
        {c.notes && (
          <p className="line-clamp-2 text-sm whitespace-pre-line text-stone-500" title={c.notes}>
            {c.notes}
          </p>
        )}
        {c.flags && PENSION_FLAGS.some((f) => c.flags![f] !== null && c.flags![f] !== undefined) && (
          <details className="text-sm">
            <summary className="cursor-pointer text-stone-500">{p.flagsTitle}</summary>
            <ul className="mt-1 space-y-0.5">
              {PENSION_FLAGS.filter((f) => typeof c.flags![f] === "boolean").map((f) => (
                <li key={f} className="flex items-center gap-1.5">
                  <Icon name={c.flags![f] ? "check_circle" : "block"} className={`size-4 ${c.flags![f] ? "text-brand-700 dark:text-brand-500" : "text-stone-400"}`} />
                  <span className={c.flags![f] ? "" : "text-stone-500"}>{p.flags[f]}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {c.values.length > 0 && <History claim={c} onEdit={(v) => setValuing({ claim: c, asOf: v.asOf })} onDelete={async (v) => (await confirm(p.confirmDeleteValues)) && removeValues.mutate({ id: c.id, valueId: v.id })} />}
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => setValuing({ claim: c })}>
            <Icon name="add" className="size-4" />
            {p.addValues}
          </button>
          <button className="btn-secondary" onClick={() => setEditing(c)}>
            <Icon name="edit" className="size-4" />
            {t.budget.edit}
          </button>
          <button className="btn-secondary text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={async () => (await confirm(p.confirmDelete(name))) && remove.mutate(c.id)}>
            <Icon name="delete" className="size-4" />
          </button>
        </div>
      </section>
    );
  };

  return (
    <Frame>
      {totals && claims.some((c) => !c.archived && c.values.length) && (
        <section className="space-y-2">
          <h2 className="font-semibold">{p.totalsTitle}</h2>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {PENSION_LEVELS.map((l) => (
              <div key={l} className="card py-3 sm:py-4">
                <p className="text-xs text-stone-500">{p.levels[l]}</p>
                <p className="text-lg font-semibold tabular-nums">{money(locale, totals.pension[l])}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-stone-500">
            {p.totalsHint} {p.reachedHint}
            {(totals.lumpSum.guaranteedReachable > 0 || totals.lumpSum.projectedReachable > 0) && <> {p.lumpSums(money(locale, totals.lumpSum.guaranteedReachable), money(locale, totals.lumpSum.projectedReachable))}</>}
          </p>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{p.hint}</p>
        <button className="btn-secondary" onClick={() => setImporting(true)}>
          <Icon name="upload_file" className="size-4" />
          {p.import}
        </button>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {p.add}
        </button>
      </div>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !claims.length ? (
        <p className="card text-sm text-stone-500">{p.none}</p>
      ) : (
        // One grid for all pillars (statutory, occupational, private, in this order); the pillar is a chip on the card.
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{PENSION_PILLARS.flatMap((pillar) => visible.filter((c) => c.pillar === pillar)).map(card)}</div>
      )}
      {archived > 0 && (
        <button className="inline-flex items-center gap-1 text-sm font-medium text-stone-500" onClick={() => setShowArchived(!showArchived)}>
          <Icon name={showArchived ? "expand_less" : "expand_more"} className="size-4" />
          {t.budget.showArchived(archived)}
        </button>
      )}
      {editing && (
        <Modal title={editing === "new" ? p.add : p.edit} onClose={() => setEditing(null)}>
          <ClaimForm claim={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
      {valuing && (
        <Modal title={`${valuing.asOf ? p.editValues : p.addValues} · ${valuing.claim.product || valuing.claim.provider}`} onClose={() => setValuing(null)}>
          <ValuesForm claim={valuing.claim} asOf={valuing.asOf} onDone={() => setValuing(null)} />
        </Modal>
      )}
      {importing && (
        <Modal title={p.importTitle} onClose={() => setImporting(false)}>
          <ImportForm onDone={() => setImporting(false)} />
        </Modal>
      )}
    </Frame>
  );
}

const claimInput = (c: PensionClaimDto) => ({
  provider: c.provider,
  product: c.product,
  productType: c.productType,
  pillar: c.pillar,
  reference: c.reference,
  pensionStart: c.pensionStart,
  lumpSumStart: c.lumpSumStart,
  pensionEnd: c.pensionEnd,
  benefit: c.benefit,
  contractId: c.contract?.id ?? null,
  notes: c.notes,
  archived: c.archived,
});

/**
 * The value sets, newest first, with bars of the reachable monthly pension once there are two. A set
 * without pension values (an older letter with the capital only) shows the capital, with a pale bar
 * on its own scale.
 */
function History({ claim, onEdit, onDelete }: { claim: PensionClaimDto; onEdit: (v: PensionValueDto) => void; onDelete: (v: PensionValueDto) => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const reachable = (v: PensionValueDto) => v.pensionProjectedReachable ?? v.pensionGuaranteedReachable ?? v.pensionGuaranteedReached;
  const max = Math.max(1, ...claim.values.map((v) => reachable(v) ?? 0));
  const capitalOnly = (v: PensionValueDto) => reachable(v) === null && v.currentCapital !== null;
  const maxCapital = Math.max(1, ...claim.values.filter(capitalOnly).map((v) => v.currentCapital!));
  const oldestFirst = [...claim.values].reverse();
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-stone-500">{p.history(claim.values.length)}</summary>
      {claim.values.length > 1 && (
        <div className="mt-2 flex h-20 items-end gap-2">
          {oldestFirst.map((v) => (
            <div
              key={v.id}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1"
              title={`${dateText(locale, v.asOf)}: ${capitalOnly(v) ? p.historyCapital(money(locale, v.currentCapital!)) : reachable(v) === null ? "–" : money(locale, reachable(v)!)}`}
            >
              {capitalOnly(v) ? (
                <div className="w-2/3 max-w-8 rounded-t bg-brand-600/30" style={{ height: `${(v.currentCapital! / maxCapital) * 100}%` }} />
              ) : (
                <div className="w-2/3 max-w-8 rounded-t bg-brand-600" style={{ height: `${((reachable(v) ?? 0) / max) * 100}%` }} />
              )}
              <span className="text-xs text-stone-500">{v.asOf.slice(0, 4)}</span>
            </div>
          ))}
        </div>
      )}
      <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
        {claim.values.map((v) => (
          <li key={v.id} className="flex items-center gap-2 py-1">
            <span className="w-24 shrink-0 text-stone-500">{dateText(locale, v.asOf)}</span>
            <span className="min-w-0 flex-1 truncate tabular-nums">
              {capitalOnly(v)
                ? p.historyCapital(money(locale, v.currentCapital!))
                : [v.pensionGuaranteedReached, v.pensionProjectedReachable].map((x) => (x === null ? "–" : money(locale, x))).join(" · ")}
            </span>
            <button className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200" aria-label={p.editValues} title={p.editValues} onClick={() => onEdit(v)}>
              <Icon name="edit" className="size-4" />
            </button>
            <button className="text-stone-400 hover:text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={() => onDelete(v)}>
              <Icon name="delete" className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ClaimForm({ claim, onDone }: { claim: PensionClaimDto | null; onDone: () => void }) {
  const { t } = useI18n();
  const p = t.budget.pensions;
  const queryClient = useQueryClient();
  const contracts = useQuery({ queryKey: [...BUDGET, "contracts"], queryFn: api.contracts });
  const [form, setForm] = useState(
    claim
      ? claimInput(claim)
      : { provider: "", product: "", productType: "", pillar: "statutory" as PensionPillar, reference: "", pensionStart: null as string | null, lumpSumStart: null as string | null, pensionEnd: null as string | null, benefit: "", contractId: null as string | null, notes: "", archived: false },
  );
  const save = useMutation({
    mutationFn: () => api.savePensionClaim(claim?.id ?? null, form),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PENSIONS });
      onDone();
    },
  });
  const text = (key: "provider" | "product" | "productType" | "reference", label: string, required = false) => (
    <div>
      <label className="label" htmlFor={`pc-${key}`}>{label}</label>
      <input id={`pc-${key}`} className="input" required={required} maxLength={key === "reference" ? 100 : 200} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  );
  const date = (key: "pensionStart" | "lumpSumStart", label: string) => (
    <div>
      <label className="label" htmlFor={`pc-${key}`}>{label}</label>
      <input id={`pc-${key}`} type="date" className="input" value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value || null })} />
    </div>
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.provider.trim()) save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {text("provider", p.provider, true)}
        {text("product", p.product)}
        <div>
          <label className="label" htmlFor="pc-pillar">{p.pillar}</label>
          <select id="pc-pillar" className="input" value={form.pillar} onChange={(e) => setForm({ ...form, pillar: e.target.value as PensionPillar })}>
            {PENSION_PILLARS.map((x) => (
              <option key={x} value={x}>{p.pillars[x]}</option>
            ))}
          </select>
        </div>
        {text("reference", p.reference)}
        {date("pensionStart", p.pensionStart)}
        {date("lumpSumStart", p.lumpSumStart)}
      </div>
      {text("productType", p.productType)}
      <div>
        <label className="label" htmlFor="pc-contract">{p.contractLabel}</label>
        <select id="pc-contract" className="input" value={form.contractId ?? ""} onChange={(e) => setForm({ ...form, contractId: e.target.value || null })}>
          <option value="">{p.noContract}</option>
          {(contracts.data?.contracts ?? []).map((c) => (
            <option key={c.id} value={c.id}>{[c.name, c.contractNumber].filter(Boolean).join(" · ")}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="pc-notes">{p.notes}</label>
        <textarea id="pc-notes" className="input" rows={2} maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </div>
      {claim && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />
          {t.budget.archived}
        </label>
      )}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

type ValueField = PensionValueKey | "currentCapital";
const VALUE_FIELDS: ValueField[] = [...PENSION_KINDS.flatMap((k) => PENSION_LEVELS.map((l) => pensionKey(k, l))), "currentCapital"];

/**
 * Enters a value set. The fields start from the stored set of the chosen date (which saving
 * replaces) or, for a new date, from the newest set; they refill when the date moves to another source.
 */
function ValuesForm({ claim, asOf: initialAsOf, onDone }: { claim: PensionClaimDto; asOf?: string; onDone: () => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const queryClient = useQueryClient();
  const sourceFor = (date: string) => claim.values.find((v) => v.asOf === date) ?? claim.values[0] ?? null;
  const fill = (v: PensionValueDto | null) =>
    Object.fromEntries(VALUE_FIELDS.map((k) => [k, v?.[k] != null ? moneyInputValue(v[k]!, locale) : ""])) as Record<ValueField, string>;
  const [asOf, setAsOf] = useState(initialAsOf ?? today());
  const source = sourceFor(asOf);
  const [fields, setFields] = useState(() => fill(source));
  const [filledFrom, setFilledFrom] = useState(source?.id ?? null);
  const changeDate = (date: string) => {
    setAsOf(date);
    const next = sourceFor(date);
    if ((next?.id ?? null) !== filledFrom) {
      setFields(fill(next));
      setFilledFrom(next?.id ?? null);
    }
  };
  const replaces = source !== null && source.asOf === asOf;
  const parsed = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim() ? parseMoney(v) : null])) as Record<ValueField, number | null>;
  const invalid = Object.entries(fields).some(([k, v]) => v.trim() && (parsed[k as PensionValueKey] === null || parsed[k as PensionValueKey]! < 0));
  const save = useMutation({
    mutationFn: () => api.addPensionValues(claim.id, { asOf, ...parsed }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PENSIONS });
      onDone();
    },
  });
  const input = (k: ValueField, label: string) => (
    <div key={k}>
      <label className="label text-xs" htmlFor={`pv-${k}`}>{label}</label>
      <input id={`pv-${k}`} className="input" inputMode="decimal" placeholder="–" value={fields[k]} onChange={(e) => setFields({ ...fields, [k]: e.target.value })} />
    </div>
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) save.mutate();
      }}
    >
      <div className="max-w-48">
        <label className="label" htmlFor="pv-asof">{p.asOfLabel}</label>
        <input id="pv-asof" type="date" className="input" required value={asOf} onChange={(e) => changeDate(e.target.value)} />
      </div>
      {source && (
        <p className={`text-xs ${replaces ? "text-amber-600" : "text-stone-500"}`}>
          {replaces ? p.valuesReplace(dateText(locale, source.asOf)) : p.valuesPrefilled(dateText(locale, source.asOf))}
        </p>
      )}
      {PENSION_KINDS.map((k) => (
        <fieldset key={k} className="space-y-1">
          <legend className="text-sm font-semibold">{p.kinds[k]}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{PENSION_LEVELS.map((l) => input(pensionKey(k, l), p.levels[l]))}</div>
        </fieldset>
      ))}
      <div className="max-w-48">{input("currentCapital", p.currentCapital)}</div>
      <p className="text-xs text-stone-500">{p.valuesHint}</p>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending || invalid}>{t.common.save}</button>
    </form>
  );
}

function ImportForm({ onDone }: { onDone: () => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const queryClient = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const check = useMutation({ mutationFn: (text: string) => api.importPensions(text, true) });
  const apply = useMutation({
    mutationFn: () => api.importPensions(csv!, false),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PENSIONS });
      onDone();
    },
  });
  const result: PensionImportDto | undefined = check.data;
  const changes = result?.rows.filter((r) => r.status !== "known").length ?? 0;
  const failure = check.error ?? apply.error;
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-500">{p.importHint}</p>
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const text = await f.text();
          setCsv(text);
          check.mutate(text);
          e.target.value = "";
        }}
      />
      <button className="btn-secondary" onClick={() => file.current?.click()} disabled={check.isPending}>
        <Icon name="upload_file" className="size-4" />
        {p.chooseFile}
      </button>
      {failure && <p className="text-sm text-red-600">{failure instanceof ApiError && failure.code === "pension_csv_unknown" ? p.unknownFormat : errorText(t, failure)}</p>}
      {result && (
        <>
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {result.rows.map((r, i) => (
              <li key={i} className="flex items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.product || r.provider}</p>
                  <p className="truncate text-xs text-stone-500">{[r.product ? r.provider : "", r.reference, p.asOf(dateText(locale, r.asOf))].filter(Boolean).join(" · ")}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${r.status === "known" ? "bg-stone-100 text-stone-500 dark:bg-stone-800" : "bg-brand-50 text-brand-700 dark:bg-brand-700/30 dark:text-brand-500"}`}>{p.status[r.status]}</span>
              </li>
            ))}
          </ul>
          {result.skipped > 0 && <p className="text-xs text-stone-500">{p.skipped(result.skipped)}</p>}
          {changes ? (
            <button className="btn-primary" disabled={apply.isPending} onClick={() => apply.mutate()}>
              {p.takeOver(changes)}
            </button>
          ) : (
            <p className="text-sm text-stone-500">{p.nothingNew}</p>
          )}
        </>
      )}
    </div>
  );
}
