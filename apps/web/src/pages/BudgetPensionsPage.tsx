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
  PENSION_INFLATION,
  pensionDeductionsText,
  pensionYardstickLines,
  pensionKey,
  pensionPaperlessQuery,
  todaysMoneyExample,
  type PensionClaimDto,
  type PensionCoverageDto,
  type PensionDeductions,
  type PensionImportDto,
  type PensionKind,
  type PensionPillar,
  type PensionValueDto,
  type PensionValueKey,
} from "@trackalizer/shared";
import { useRef, useState, type ReactNode } from "react";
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
const PAPERLESS_SETTINGS = ["paperless", "settings"] as const;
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
  // Statements and Paperless letters open in a dialog: both lists can be long. The claim is looked up by id so the dialog follows changes.
  const [deducting, setDeducting] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [showing, setShowing] = useState<{ id: string; what: "history" | "documents" } | null>(null);
  const [importing, setImporting] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: PENSIONS });
  const remove = useMutation({ mutationFn: api.deletePensionClaim, onSuccess: refresh });
  const removeValues = useMutation({ mutationFn: ({ id, valueId }: { id: string; valueId: string }) => api.deletePensionValues(id, valueId), onSuccess: refresh });
  const link = useMutation({ mutationFn: ({ claim, contractId }: { claim: PensionClaimDto; contractId: string }) => api.savePensionClaim(claim.id, { ...claimInput(claim), contractId }), onSuccess: refresh });

  const paperless = useQuery({ queryKey: PAPERLESS_SETTINGS, queryFn: api.paperlessSettings });
  const paperlessUrl = paperless.data?.url && paperless.data.hasToken ? paperless.data.url : null;
  const claims = data?.claims ?? [];
  const visible = claims.filter((c) => showArchived || !c.archived);
  const shown = showing ? claims.find((c) => c.id === showing.id) : undefined;
  const archived = claims.filter((c) => c.archived).length;
  const totals = data?.totals;
  const day = today();

  const card = (c: PensionClaimDto) => {
    const latest = c.values[0];
    const name = c.product || c.provider;
    return (
      <section key={c.id} className={`card flex flex-col space-y-3 ${c.archived ? "opacity-60" : ""}`}>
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
        {/* Links and buttons sit at the bottom, so the cards of a row line up. */}
        <div className="mt-auto space-y-3">
          {(c.values.length > 0 || (paperlessUrl && pensionPaperlessQuery(c))) && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {c.values.length > 0 && (
                <button className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline dark:text-brand-500" onClick={() => setShowing({ id: c.id, what: "history" })}>
                  <Icon name="trending_up" className="size-4" />
                  {p.history(c.values.length)}
                </button>
              )}
              {paperlessUrl && pensionPaperlessQuery(c) && (
                <button className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline dark:text-brand-500" onClick={() => setShowing({ id: c.id, what: "documents" })}>
                  <Icon name="description" className="size-4" />
                  {p.documentsButton}
                </button>
              )}
            </div>
          )}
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
      {totals && data?.coverage && claims.some((c) => !c.archived && c.values.length) && <Coverage coverage={data.coverage} guaranteed={totals.pension.guaranteedReachable} projected={totals.pension.projectedReachable} onDeductions={() => setDeducting(true)} onHelp={() => setExplaining(true)} />}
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
      {shown && showing?.what === "history" && (
        <Modal title={`${p.historyTitle} · ${shown.product || shown.provider}`} onClose={() => setShowing(null)}>
          <History
            claim={shown}
            onEdit={(v) => {
              setShowing(null);
              setValuing({ claim: shown, asOf: v.asOf });
            }}
            onDelete={async (v) => (await confirm(p.confirmDeleteValues)) && removeValues.mutate({ id: shown.id, valueId: v.id })}
          />
        </Modal>
      )}
      {shown && showing?.what === "documents" && paperlessUrl && (
        <Modal title={`${p.documentsButton} · ${shown.product || shown.provider}`} onClose={() => setShowing(null)}>
          <Documents claim={shown} url={paperlessUrl} />
        </Modal>
      )}
      {explaining && data?.coverage && (
        <Modal title={p.coverageHelp} onClose={() => setExplaining(false)}>
          <CoverageHelp
            coverage={data.coverage}
            claims={claims}
            onDeductions={() => {
              setExplaining(false);
              setDeducting(true);
            }}
          />
        </Modal>
      )}
      {deducting && data?.coverage && (
        <Modal title={p.deductionsTitle} onClose={() => setDeducting(false)}>
          <DeductionsForm deductions={data.coverage.deductions} onDone={() => setDeducting(false)} />
        </Modal>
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
  paperlessQuery: c.paperlessQuery,
  archived: c.archived,
});

/**
 * The expected pension against today's costs: per value a bar on one scale with marks for the
 * fixed costs (without contributions to the pension contracts) and the average expenses.
 */
function Coverage({ coverage, guaranteed, projected, onDeductions, onHelp }: { coverage: PensionCoverageDto; guaranteed: number; projected: number; onDeductions: () => void; onHelp: () => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const { net, deductions, retirement } = coverage;
  // The yardsticks are the costs expected in retirement; today's stand beside them where they differ
  const { fixedCosts, expenses } = retirement;
  // With deductions set, the bars and shares use the net sums; the gross ones stay beside them
  const rows = [
    { key: "guaranteed", label: p.levels.guaranteedReachable, gross: guaranteed, value: net ? net.guaranteedReachable : guaranteed, strong: true },
    { key: "today", label: p.coverageProjectedToday, gross: coverage.projectedToday, value: net ? net.projectedToday : coverage.projectedToday, strong: true },
    { key: "projected", label: p.coverageProjectedNominal, gross: projected, value: net ? net.projectedReachable : projected, strong: false },
  ].filter((r) => r.gross > 0);
  const max = Math.max(1, fixedCosts, expenses ?? 0, ...rows.map((r) => r.value));
  const pct = (n: number) => `${(n / max) * 100}%`;
  const share = (value: number, of: number) => (of > 0 ? (value / of).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 }) : "–");
  const marks = [
    { value: fixedCosts, today: coverage.fixedCosts, label: retirement.changes.length ? p.coverageFixedRetirement : p.coverageFixed, className: "border-amber-500" },
    ...(expenses !== null ? [{ value: expenses, today: coverage.expenses ?? expenses, label: expenses !== coverage.expenses ? p.coverageExpensesRetirement : p.coverageExpenses, className: "border-red-500" }] : []),
  ].filter((m) => m.value > 0);
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="mr-auto inline-flex items-center gap-1.5 font-semibold">
          {p.coverageTitle}
          <button className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200" aria-label={p.coverageHelp} title={p.coverageHelp} onClick={onHelp}>
            <Icon name="help" className="size-4" />
          </button>
        </h2>
        <button className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline dark:text-brand-500" onClick={onDeductions}>
          <Icon name="edit" className="size-3.5" />
          {net ? p.coverageDeductions(pensionDeductionsText(deductions, p.pillars, locale)) : p.coverageSetDeductions}
        </button>
        {marks.map((m) => (
          <span key={m.label} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-stone-500">
            <span className={`h-3 border-l-2 ${m.className}`} />
            {m.label} <span className="font-medium text-stone-700 tabular-nums dark:text-stone-300">{money(locale, m.value)}</span>
            {m.today !== m.value && <span className="tabular-nums">({p.coverageToday(money(locale, m.today))})</span>}
          </span>
        ))}
      </div>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-x-3 gap-y-0.5 sm:grid-cols-[13rem_1fr_9rem]">
            <p className="text-sm">
              <span className="block truncate text-xs text-stone-500">{r.label}</span>
              <span className={`tabular-nums ${r.strong ? "font-semibold" : ""}`}>{money(locale, r.value)}</span>
              {net && <span className="ml-1.5 text-xs text-stone-500 tabular-nums">{p.coverageGross(money(locale, r.gross))}</span>}
            </p>
            <div className="relative h-4 rounded bg-stone-100 dark:bg-stone-800">
              <div className={`absolute inset-y-0 left-0 rounded ${r.strong ? "bg-brand-600" : "bg-brand-600/30"}`} style={{ width: pct(r.value) }} />
              {marks.map((m) => (
                <div key={m.label} className={`absolute -inset-y-1 border-l-2 ${m.className}`} style={{ left: pct(m.value) }} title={`${m.label} ${money(locale, m.value)}`} />
              ))}
            </div>
            <p className="col-span-2 text-xs text-stone-500 tabular-nums sm:col-span-1 sm:text-right">
              {[fixedCosts > 0 ? p.coverageOfFixed(share(r.value, fixedCosts)) : "", expenses ? p.coverageOfExpenses(share(r.value, expenses)) : ""].filter(Boolean).join(" · ")}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-stone-500">
        {(net ? p.coverageShortNet : p.coverageShortGross)((PENSION_INFLATION * 100).toLocaleString(locale))}{" "}
        <button className="font-medium text-brand-700 hover:underline dark:text-brand-500" onClick={onHelp}>
          {p.coverageHelp}
        </button>
      </p>
    </section>
  );
}

/** The claim's letters in Paperless, searched when opened (by the query entered or the reference); each opens in Paperless. */
function Documents({ claim, url }: { claim: PensionClaimDto; url: string }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const query = pensionPaperlessQuery(claim);
  const docs = useQuery({ queryKey: ["paperless", "documents", "pension", query], queryFn: () => api.paperlessDocuments({ q: query, limit: 20, contentChars: 0 }), staleTime: 5 * 60_000 });
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-stone-500">{p.documentsQuery(query)}</p>
      <div className="space-y-1">
        {docs.isPending ? (
          <p className="text-stone-500">{t.common.loading}</p>
        ) : docs.error ? (
          <p className="text-red-600">{errorText(t, docs.error)}</p>
        ) : !docs.data.documents.length ? (
          <p className="text-stone-500">{p.documentsNone(query)}</p>
        ) : (
          <>
            <ul className="space-y-1">
              {[...docs.data.documents].sort((a, b) => b.created.localeCompare(a.created)).map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <Icon name="description" className="size-4 shrink-0 text-stone-400" />
                  <a href={`${url}/documents/${d.id}/details`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline" title={p.openInPaperless}>
                    {d.title || `#${d.id}`}
                  </a>
                  <span className="shrink-0 text-xs text-stone-500 tabular-nums">{dateText(locale, d.created.slice(0, 10))}</span>
                </li>
              ))}
            </ul>
            {docs.data.count > docs.data.documents.length && <p className="text-xs text-stone-500">{p.documentsMore(docs.data.documents.length, docs.data.count)}</p>}
          </>
        )}
      </div>
    </div>
  );
}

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
  // At most about eight year labels: every step-th from the oldest and always the newest, leaving out one that would crowd it.
  const n = oldestFirst.length;
  const step = Math.ceil(n / 8);
  const labelled = (i: number) => i === n - 1 || (i % step === 0 && n - 1 - i >= step);
  return (
    <div className="text-sm">
      {claim.values.length > 1 && (
        <div className={`flex h-28 items-end ${n > 10 ? "gap-1" : "gap-2"}`}>
          {oldestFirst.map((v, i) => (
            <div
              key={v.id}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              title={`${dateText(locale, v.asOf)}: ${capitalOnly(v) ? p.historyCapital(money(locale, v.currentCapital!)) : reachable(v) === null ? "–" : money(locale, reachable(v)!)}`}
            >
              {capitalOnly(v) ? (
                <div className="w-2/3 max-w-8 rounded-t bg-brand-600/30" style={{ height: `${(v.currentCapital! / maxCapital) * 100}%` }} />
              ) : (
                <div className="w-2/3 max-w-8 rounded-t bg-brand-600" style={{ height: `${((reachable(v) ?? 0) / max) * 100}%` }} />
              )}
              <span className={`text-xs whitespace-nowrap text-stone-500 ${labelled(i) ? "" : "invisible"}`}>{v.asOf.slice(0, 4)}</span>
            </div>
          ))}
        </div>
      )}
      <ul className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">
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
    </div>
  );
}

/** "How the card reckons": what is compared, the yardsticks, today's money, gross or net, what it cannot know – with the user's own numbers. */
function CoverageHelp({ coverage, claims, onDeductions }: { coverage: PensionCoverageDto; claims: PensionClaimDto[]; onDeductions: () => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const h = p.help;
  const rate = (PENSION_INFLATION * 100).toLocaleString(locale);
  const example = todaysMoneyExample(claims, today());
  const section = (title: string, lines: string[], extra?: ReactNode) => (
    <section className="space-y-1.5">
      <h3 className="font-semibold">{title}</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-400">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {extra}
    </section>
  );
  return (
    <div className="space-y-4">
      {section(h.compareTitle, h.compare)}
      {section(h.yardsticksTitle, pensionYardstickLines(coverage, h, (n) => money(locale, n), (d) => dateText(locale, d)))}
      {section(h.moneyTitle, [h.money(rate), ...(example ? [h.moneyExample(money(locale, example.nominal), example.year, money(locale, example.today))] : [])])}
      {section(
        h.netTitle,
        [coverage.net ? h.net(pensionDeductionsText(coverage.deductions, p.pillars, locale)) : h.gross],
        <button className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline dark:text-brand-500" onClick={onDeductions}>
          <Icon name="edit" className="size-4" />
          {coverage.net ? p.coverageDeductions(pensionDeductionsText(coverage.deductions, p.pillars, locale)) : p.coverageSetDeductions}
        </button>,
      )}
      {section(h.missingTitle, h.missing)}
    </div>
  );
}

/** The deductions in retirement: one rate, and in the advanced part one per pillar (empty = the general rate). */
function DeductionsForm({ deductions, onDone }: { deductions: PensionDeductions; onDone: () => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const queryClient = useQueryClient();
  const text = (n: number | null) => (n === null ? "" : n.toLocaleString(locale));
  const [rate, setRate] = useState(text(deductions.rate));
  const [pillars, setPillars] = useState(Object.fromEntries(PENSION_PILLARS.map((x) => [x, text(deductions.pillars[x])])) as Record<PensionPillar, string>);
  const [perPillar, setPerPillar] = useState(PENSION_PILLARS.some((x) => deductions.pillars[x] !== null));
  const [health, setHealth] = useState(deductions.healthInsurance);
  const parse = (s: string): number | null | undefined => {
    if (!s.trim()) return null;
    const n = Number(s.trim().replace(",", "."));
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
  };
  const value = {
    healthInsurance: health,
    rate: parse(rate),
    pillars: Object.fromEntries(PENSION_PILLARS.map((x) => [x, perPillar ? parse(pillars[x]) : null])) as Record<PensionPillar, number | null | undefined>,
  };
  const valid = value.rate !== undefined && PENSION_PILLARS.every((x) => value.pillars[x] !== undefined);
  const save = useMutation({
    mutationFn: () => api.savePensionDeductions(value as PensionDeductions),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PENSIONS });
      onDone();
    },
  });
  const field = (id: string, label: string, v: string, set: (v: string) => void, placeholder = "") => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="relative">
        <input id={id} className="input pr-8" inputMode="decimal" value={v} placeholder={placeholder} aria-invalid={parse(v) === undefined} onChange={(e) => set(e.target.value)} />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-stone-500">%</span>
      </div>
    </div>
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      <div>
        <label className="label" htmlFor="pd-health">{p.deductionsHealth}</label>
        <select id="pd-health" className="input" value={health ?? ""} onChange={(e) => setHealth((e.target.value || null) as PensionDeductions["healthInsurance"])}>
          <option value="">{p.deductionsHealthNone}</option>
          <option value="statutory">{p.deductionsHealthOptions.statutory}</option>
          <option value="private">{p.deductionsHealthOptions.private}</option>
        </select>
      </div>
      {/* Help only: what comes off which pillar with this insurance; no rate is derived from it. */}
      <ul className="list-disc space-y-1 pl-5 text-sm text-stone-500">
        {(health ? p.deductionsHelp[health] : [p.deductionsHint]).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {field("pd-rate", p.deductionsRate, rate, setRate)}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={perPillar} onChange={(e) => setPerPillar(e.target.checked)} />
        {p.deductionsPerPillar}
      </label>
      {perPillar && (
        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-3">
            {PENSION_PILLARS.map((x) => (
              <div key={x}>{field(`pd-${x}`, p.pillars[x], pillars[x], (v) => setPillars({ ...pillars, [x]: v }), rate)}</div>
            ))}
          </div>
          <p className="text-xs text-stone-500">{p.deductionsPillarHint}</p>
        </div>
      )}
      {!valid && <p className="text-sm text-red-600">{p.deductionsInvalid}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onDone}>{t.common.cancel}</button>
        <button className="btn-primary" disabled={!valid || save.isPending}>{t.common.save}</button>
      </div>
    </form>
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
      : { provider: "", product: "", productType: "", pillar: "statutory" as PensionPillar, reference: "", pensionStart: null as string | null, lumpSumStart: null as string | null, pensionEnd: null as string | null, benefit: "", contractId: null as string | null, notes: "", paperlessQuery: "", archived: false },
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
      <div>
        <label className="label" htmlFor="pc-paperless">{p.paperlessQuery}</label>
        <input id="pc-paperless" className="input" maxLength={200} value={form.paperlessQuery} placeholder={pensionPaperlessQuery({ paperlessQuery: "", reference: form.reference })} onChange={(e) => setForm({ ...form, paperlessQuery: e.target.value })} />
        <p className="mt-1 text-xs text-stone-500">{p.paperlessQueryHint}</p>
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
