import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BASIC_ALLOWANCE, basicAllowance, formatMoney, MICRO, moneyInputValue, parseMoney, PORTFOLIO_BROKERS, PORTFOLIO_KINDS, type PortfolioBroker, type PortfolioKind, type PortfolioDto, type PortfolioHoldingDto, type PortfolioImportResult, type RetirementYearDto } from "@trackalizer/shared";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Help } from "../components/Help.tsx";
import { Icon } from "../components/Icon.tsx";
import { PendingOrders } from "../components/PendingOrders.tsx";
import { PriceMeta } from "../components/PriceMeta.tsx";
import { Modal } from "../components/Modal.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";
import { Segmented } from "../components/Segmented.tsx";
import { BUDGET, Frame, readBase64 } from "./BudgetPage.tsx";
import { DepotAnalysis, DepotDividends } from "./DepotAnalysis.tsx";
import { DepotOverview, DepotPositions, DepotTransactions } from "./DepotDashboard.tsx";
import { DepotTaxes } from "./DepotTaxes.tsx";

const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
const shares = (locale: string, micro: number) => (micro / MICRO).toLocaleString(locale, { maximumFractionDigits: 6 });
const price = (locale: string, micro: number) => (micro / MICRO).toLocaleString(locale, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const signed = (cents: number) => (cents > 0 ? "text-brand-700 dark:text-brand-500" : cents < 0 ? "text-red-600" : "");

/** Depots: holdings computed from the broker's export, with the import and prices by hand. */
export const DEPOT_VIEWS = ["overview", "positions", "analysis", "dividends", "taxes", "transactions", "depots"] as const;
export type DepotView = (typeof DEPOT_VIEWS)[number];

/** Depots: dashboard, positions and transactions over all depots (or one), and the depots themselves. */
export function BudgetPortfoliosPage() {
  const { t } = useI18n();
  const d = t.budget.portfolios.dash;
  const search = useSearch({ strict: false }) as { view?: DepotView; portfolio?: string };
  const navigate = useNavigate();
  const view = search.view ?? "overview";
  const portfolio = search.portfolio ?? "all";
  const { data: depots = [] } = useQuery({ queryKey: [...BUDGET, "portfolios"], queryFn: api.portfolios });
  const go = (next: { view?: DepotView; portfolio?: string }) =>
    void navigate({ to: "/finance/portfolios", search: { view: next.view ?? view, ...((next.portfolio ?? portfolio) !== "all" ? { portfolio: next.portfolio ?? portfolio } : {}) } as never, replace: true });
  const active = depots.filter((x) => !x.archived);
  return (
    <Frame>
      <div className="flex flex-wrap items-center gap-2">
        <div className="max-w-full overflow-x-auto">
          <Segmented value={view} options={DEPOT_VIEWS.map((v) => ({ value: v, label: d.views[v] }))} onChange={(v) => go({ view: v })} />
        </div>
        {view !== "depots" && active.length > 1 && (
          <select className="input ml-auto w-auto" value={portfolio} aria-label={d.depot} onChange={(e) => go({ portfolio: e.target.value })}>
            <option value="all">{d.allDepots}</option>
            {active.map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
        )}
      </div>
      {(view === "overview" || view === "transactions") && <PendingOrders depots={active.filter((x) => portfolio === "all" || x.id === portfolio)} />}
      {view === "overview" && <DepotOverview portfolio={portfolio} />}
      {view === "positions" && <DepotPositions portfolio={portfolio} />}
      {view === "analysis" && <DepotAnalysis portfolio={portfolio} />}
      {view === "dividends" && <DepotDividends portfolio={portfolio} />}
      {view === "taxes" && <DepotTaxes portfolio={portfolio} />}
      {view === "transactions" && <DepotTransactions portfolio={portfolio} depots={depots} />}
      {view === "depots" && <DepotCards />}
    </Frame>
  );
}

/** The depots with their holdings, imports and prices – where depots are added and imported into. */
function DepotCards() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const p = t.budget.portfolios;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const { data = [], isLoading, error } = useQuery({ queryKey: [...BUDGET, "portfolios"], queryFn: api.portfolios });
  const [editing, setEditing] = useState<PortfolioDto | "new" | null>(null);
  const [importing, setImporting] = useState<PortfolioDto | null>(null);
  const [pricing, setPricing] = useState<PortfolioHoldingDto | null>(null);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: BUDGET });
  const remove = useMutation({ mutationFn: api.deletePortfolio, onSuccess: invalidate });
  const removeImport = useMutation({ mutationFn: ({ id, importId }: { id: string; importId: string }) => api.deletePortfolioImport(id, importId), onSuccess: invalidate });

  const holdingRow = (h: PortfolioHoldingDto) => {
    const gain = h.value === null ? null : h.value - h.cost;
    return (
      <tr key={h.isin} className="border-t border-stone-100 dark:border-stone-800">
        <td className="py-1.5 pr-2">
          <p className="line-clamp-2 font-medium break-words sm:line-clamp-1" title={h.name}>{h.name}</p>
          <p className="text-xs text-stone-500">{h.isin}</p>
          <p className="text-xs text-stone-500 tabular-nums sm:hidden">{shares(locale, h.shares)} {p.shares}</p>
        </td>
        <td className="hidden px-2 text-right tabular-nums sm:table-cell">{shares(locale, h.shares)}</td>
        <td className="hidden px-2 text-right tabular-nums md:table-cell">{money(locale, h.cost)}</td>
        <td className="px-2 text-right">
          <button className="tabular-nums hover:text-brand-700" title={`${p.setPrice}${h.priceDate ? ` – ${p.priceFrom(dateText(locale, h.priceDate))}` : ""}`} onClick={() => setPricing(h)}>
            {h.price === null ? <span className="text-stone-400">{p.noPrice}</span> : price(locale, h.price)}
          </button>
          <PriceMeta date={h.priceDate} source={h.priceSource} check={h.priceCheck} />
        </td>
        <td className="pl-2 text-right font-medium tabular-nums sm:pr-2">{h.value === null ? "–" : money(locale, h.value)}</td>
        <td className={`hidden pl-2 text-right tabular-nums sm:table-cell ${gain === null ? "" : signed(gain)}`}>{gain === null ? "–" : money(locale, gain)}</td>
      </tr>
    );
  };

  const card = (x: PortfolioDto) => {
    const gain = x.value - x.cost;
    const facts = [
      { label: p.cost, value: x.cost },
      { label: p.gain, value: gain, color: true },
      { label: p.dividends, value: x.dividends },
      { label: p.realized, value: x.realized, color: true },
      { label: p.fees, value: -x.fees },
      ...(x.cash !== null ? [{ label: x.cashAccountName ?? p.cash, value: x.cash }] : []),
    ];
    return (
      <section key={x.id} className={`card space-y-3 ${x.archived ? "opacity-60" : ""}`}>
        <div className="flex flex-wrap items-start gap-2">
          <Icon name="candlestick_chart" className="mt-0.5 size-5 text-brand-700 dark:text-brand-500" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold">{x.name}</h3>
            <p className="text-xs text-stone-500">{[p.brokers[x.broker], x.kind === "retirement" && p.kinds.retirement, x.accountNumber, p.transactions(x.transactions), x.lastDate && dateText(locale, x.lastDate)].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-semibold tabular-nums">{money(locale, x.value)}</p>
            <p className="text-xs text-stone-500">{p.value}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3 xl:grid-cols-6">
          {facts.map((f) => (
            <div key={f.label}>
              <dt className="truncate text-xs text-stone-500">{f.label}</dt>
              <dd className={`tabular-nums ${f.color ? signed(f.value) : ""}`}>{money(locale, f.value)}</dd>
            </div>
          ))}
        </dl>
        {x.retirement.length > 0 && <RetirementYears depot={x} />}
        {x.holdings.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col />
                <col className="hidden w-20 sm:table-column" />
                <col className="hidden w-28 md:table-column" />
                <col className="w-22 sm:w-28" />
                <col className="w-22 sm:w-28" />
                <col className="hidden w-28 sm:table-column" />
              </colgroup>
              <thead className="text-xs text-stone-500">
                <tr>
                  <th className="pb-1 text-left font-normal">{p.security}</th>
                  <th className="hidden px-2 pb-1 text-right font-normal sm:table-cell">{p.shares}</th>
                  <th className="hidden px-2 pb-1 text-right font-normal md:table-cell">{p.cost}</th>
                  <th className="px-2 pb-1 text-right font-normal">{p.price}</th>
                  <th className="pb-1 pl-2 text-right font-normal sm:pr-2">{p.value}</th>
                  <th className="hidden pb-1 pl-2 text-right font-normal sm:table-cell">{p.gain}</th>
                </tr>
              </thead>
              <tbody>{x.holdings.map(holdingRow)}</tbody>
            </table>
          </div>
        )}
        {x.closed.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-stone-500">{p.closed(x.closed.length)}</summary>
            <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
              {x.closed.map((h) => (
                <li key={h.isin} className="flex items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 truncate">{h.name} <span className="text-xs text-stone-500">{h.isin}</span></span>
                  {h.dividends !== 0 && <span className="text-xs text-stone-500">{p.dividends} {money(locale, h.dividends)}</span>}
                  <span className={`tabular-nums ${signed(h.realized)}`}>{money(locale, h.realized)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {x.imports.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-stone-500">{p.imports(x.imports.length)}</summary>
            <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
              {x.imports.map((i) => (
                <li key={i.id} className="flex items-center gap-2 py-1">
                  <span className="w-24 shrink-0 text-stone-500">{new Date(i.createdAt).toLocaleDateString(locale)}</span>
                  <span className="min-w-0 flex-1 truncate">{i.fileName || i.format}</span>
                  <span className="text-stone-500">{p.transactions(i.added)}</span>
                  <button
                    className="text-stone-400 hover:text-red-600"
                    aria-label={p.removeImport}
                    title={p.removeImport}
                    onClick={async () => (await confirm(p.confirmRemoveImport)) && removeImport.mutate({ id: x.id, importId: i.id })}
                  >
                    <Icon name="delete" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => setImporting(x)}>
            <Icon name="upload_file" className="size-4" />
            {p.importFile}
          </button>
          <button className="btn-secondary" onClick={() => setEditing(x)}>
            <Icon name="edit" className="size-4" />
            {b.edit}
          </button>
          <button className="btn-secondary text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={async () => (await confirm(p.confirmDelete(x.name))) && remove.mutate(x.id)}>
            <Icon name="delete" className="size-4" />
          </button>
        </div>
      </section>
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{p.hint}</p>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {p.add}
        </button>
      </div>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !data.length ? (
        <p className="card text-sm text-stone-500">{p.none}</p>
      ) : (
        <div className="grid gap-4 2xl:grid-cols-2">{data.map(card)}</div>
      )}
      {editing && (
        <Modal title={editing === "new" ? p.add : p.edit} onClose={() => setEditing(null)}>
          <PortfolioForm portfolio={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
      {importing && (
        <Modal title={`${p.importFile} · ${importing.name}`} onClose={() => setImporting(null)}>
          <ImportForm portfolio={importing} onDone={() => setImporting(null)} />
        </Modal>
      )}
      {pricing && (
        <Modal title={`${p.setPrice} · ${pricing.name}`} onClose={() => setPricing(null)}>
          <PriceForm holding={pricing} onDone={() => setPricing(null)} />
        </Modal>
      )}
    </>
  );
}

/** A retirement depot's running year: paid in, allowance to expect, what is left, forecast with the savings rate; earlier years folded. */
function RetirementYears({ depot }: { depot: PortfolioDto }) {
  const { t, locale } = useI18n();
  const p = t.budget.portfolios;
  const r = p.retirement;
  const forecast = depot.retirementForecast;
  const [now, ...earlier] = depot.retirement as [RetirementYearDto, ...RetirementYearDto[]];
  const max = money(locale, BASIC_ALLOWANCE.maximum);
  const figures = [
    { label: r.contribution, value: now.contribution },
    { label: r.allowance, value: now.allowance },
    { label: r.open(max), value: now.open },
  ];
  const share = (cents: number) => `${Math.min(100, (cents / BASIC_ALLOWANCE.maximum) * 100)}%`;
  const below = now.contribution < BASIC_ALLOWANCE.minimum && `${r.below(money(locale, BASIC_ALLOWANCE.minimum))} `;
  const outlook = () => {
    if (!now.open) return r.full;
    if (!forecast) return <>{below}{r.more(money(locale, now.open), money(locale, now.openAllowance))}</>;
    const rate = money(locale, depot.monthlyContribution!);
    if (!forecast.missing) return r.forecastFull(rate, now.year, max, money(locale, basicAllowance(BASIC_ALLOWANCE.maximum)));
    return `${r.forecastShort(rate, now.year, money(locale, forecast.contribution), money(locale, forecast.allowance), money(locale, forecast.missing))}${forecast.neededMonthly ? ` ${r.needed(money(locale, forecast.neededMonthly))}` : ""}`;
  };
  return (
    <div className="space-y-2 rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-800/50">
      <h4 className="flex items-center gap-1 font-medium">
        {r.title(now.year)}
        <Help>{r.help}</Help>
      </h4>
      {/* Paid in (solid) over what the savings rate brings by the end of the year (light) */}
      <div className="relative h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700" role="img" aria-label={`${r.contribution} ${money(locale, now.contribution)} / ${max}${forecast ? `, ${r.forecastBar(money(locale, forecast.contribution))}` : ""}`}>
        {forecast && <div className="absolute inset-y-0 left-0 rounded-full bg-brand-600/30" style={{ width: share(forecast.contribution) }} />}
        <div className="absolute inset-y-0 left-0 rounded-full bg-brand-600" style={{ width: share(now.contribution) }} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        {figures.map((f) => (
          <div key={f.label}>
            <dt className="text-xs text-stone-500">{f.label}</dt>
            <dd className="font-medium tabular-nums">{money(locale, f.value)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-stone-500">{outlook()}</p>
      {earlier.length > 0 && (
        <details>
          <summary className="cursor-pointer text-stone-500">{r.earlier}</summary>
          <table className="mt-1 w-full tabular-nums">
            <thead className="text-xs text-stone-500">
              <tr>
                <th className="py-1 text-left font-normal">{r.year}</th>
                <th className="py-1 text-right font-normal">{r.contribution}</th>
                <th className="py-1 text-right font-normal">{r.allowance}</th>
              </tr>
            </thead>
            <tbody>
              {earlier.map((y) => (
                <tr key={y.year} className="border-t border-stone-200 dark:border-stone-700">
                  <td className="py-1">{y.year}</td>
                  <td className="py-1 text-right">{money(locale, y.contribution)}</td>
                  <td className="py-1 text-right">{money(locale, y.allowance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

/** Executed rows the import left out because their type is not known. */
function UnknownTypes({ result }: { result: PortfolioImportResult }) {
  const { t, locale } = useI18n();
  const p = t.budget.portfolios;
  if (!result.unknown.length) return null;
  return (
    <div className="text-sm text-amber-700 dark:text-amber-400">
      <p>{p.importUnknown}</p>
      <ul className="list-disc pl-5">
        {result.unknown.map((u) => (
          <li key={u.type} className="break-words">{p.importUnknownRow(u.type, u.count, money(locale, u.amount))}</li>
        ))}
      </ul>
    </div>
  );
}

function PortfolioForm({ portfolio, onDone }: { portfolio: PortfolioDto | null; onDone: () => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const p = t.budget.portfolios;
  const queryClient = useQueryClient();
  const { data: accounts = [] } = useQuery({ queryKey: [...BUDGET, "accounts"], queryFn: api.budgetAccounts });
  const [form, setForm] = useState({
    name: portfolio?.name ?? "",
    broker: portfolio?.broker ?? ("scalable" as PortfolioBroker),
    kind: portfolio?.kind ?? ("standard" as PortfolioKind),
    accountNumber: portfolio?.accountNumber ?? "",
    cashAccountId: portfolio?.cashAccountId ?? "",
    monthly: portfolio?.monthlyContribution ? moneyInputValue(portfolio.monthlyContribution, locale) : "",
    archived: portfolio?.archived ?? false,
  });
  const retirement = form.kind === "retirement";
  const monthly = retirement && form.monthly.trim() ? parseMoney(form.monthly) : null;
  const invalidMonthly = retirement && !!form.monthly.trim() && (monthly === null || monthly <= 0);
  const save = useMutation({
    mutationFn: () => {
      const { monthly: _, ...input } = form;
      return api.savePortfolio(portfolio?.id ?? null, { ...input, accountNumber: form.accountNumber || null, cashAccountId: form.cashAccountId || null, monthlyContribution: monthly });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.name.trim() && !invalidMonthly) save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="pf-name">{b.name}</label>
          <input id="pf-name" className="input" required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="pf-broker">{p.broker}</label>
          <select id="pf-broker" className="input" value={form.broker} onChange={(e) => setForm({ ...form, broker: e.target.value as PortfolioBroker })}>
            {PORTFOLIO_BROKERS.map((k) => (
              <option key={k} value={k}>{p.brokers[k]}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="pf-kind">{p.kind}</label>
        <select id="pf-kind" className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as PortfolioKind })}>
          {PORTFOLIO_KINDS.map((k) => (
            <option key={k} value={k}>{p.kinds[k]}</option>
          ))}
        </select>
        {retirement && <p className="mt-1 text-xs text-stone-500">{p.retirementHint}</p>}
      </div>
      {retirement && (
        <div>
          <label className="label" htmlFor="pf-monthly">{p.retirement.monthly}</label>
          <input id="pf-monthly" className="input" inputMode="decimal" aria-invalid={invalidMonthly} value={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.value })} />
          {invalidMonthly && <p className="mt-1 text-xs text-red-600">{t.ledgers.invalidAmount}</p>}
          <p className="mt-1 text-xs text-stone-500">{p.retirement.monthlyHint}</p>
        </div>
      )}
      <div>
        <label className="label" htmlFor="pf-number">{p.accountNumber}</label>
        <input id="pf-number" className="input" inputMode="numeric" maxLength={40} value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} />
        <p className="mt-1 text-xs text-stone-500">{p.accountNumberHint}</p>
      </div>
      <div>
        <label className="label" htmlFor="pf-cash">{p.cashAccount}</label>
        <select id="pf-cash" className="input" value={form.cashAccountId} onChange={(e) => setForm({ ...form, cashAccountId: e.target.value })}>
          <option value="">{p.noCashAccount}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{`${a.name} (${b.kinds[a.kind]})`}</option>
          ))}
        </select>
        <p className="mt-1 text-xs text-stone-500">{p.cashAccountHint}</p>
      </div>
      {portfolio && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />
          {b.archived}
        </label>
      )}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending || invalidMonthly}>{t.common.save}</button>
    </form>
  );
}

function ImportForm({ portfolio, onDone }: { portfolio: PortfolioDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const p = t.budget.portfolios;
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [result, setResult] = useState<PortfolioImportResult | null>(null);
  const run = useMutation({
    mutationFn: (input: { fileName: string; data: string; dryRun: boolean }) => api.portfolioImport(portfolio.id, input),
    onSuccess: (r) => {
      setResult(r);
      if (!r.dryRun) void queryClient.invalidateQueries({ queryKey: BUDGET });
    },
  });
  if (result && !result.dryRun) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-brand-700 dark:text-brand-500">{result.added > 0 ? p.importDone(result.added) : p.importBooked(result.bookings)}</p>
        <UnknownTypes result={result} />
        <button className="btn-secondary" onClick={onDone}>{b.close}</button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">{p.importHint}</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className={`${file ? "btn-secondary" : "btn-primary"} cursor-pointer ${run.isPending ? "pointer-events-none opacity-50" : ""}`}>
          <Icon name="upload_file" className="size-4" />
          {file ? b.otherFile : b.chooseFile}
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const data = await readBase64(f);
              setFile({ name: f.name, data });
              setResult(null);
              run.mutate({ fileName: f.name, data, dryRun: true });
            }}
          />
        </label>
        {file && <span className="text-sm break-all text-stone-500">{file.name}</span>}
      </div>
      {run.isPending && <p className="text-sm text-stone-500">{b.reading}</p>}
      {run.error && <p className="text-sm text-red-600">{errorText(t, run.error)}</p>}
      {result && file && (
        <div className="space-y-2 text-sm">
          {result.added > 0 ? (
            <p className="font-medium">{p.importFound(result.added, result.first ? dateText(locale, result.first) : "–", result.last ? dateText(locale, result.last) : "–")}</p>
          ) : (
            <p>{p.importNothing}</p>
          )}
          {result.duplicates > 0 && <p className="text-stone-500">{p.importDuplicates(result.duplicates)}</p>}
          {result.skipped > 0 && <p className="text-stone-500">{p.importSkipped(result.skipped)}</p>}
          <UnknownTypes result={result} />
          {result.bookings > 0 && portfolio.cashAccountName && <p className="text-stone-500">{p.importBookings(result.bookings, portfolio.cashAccountName)}</p>}
          {/* Nothing new but bookings to catch up (e.g. a subscription price read later): booked on its own */}
          {(result.added > 0 || (result.bookings > 0 && portfolio.cashAccountName)) && (
            <button className="btn-primary" disabled={run.isPending} onClick={() => run.mutate({ fileName: file.name, data: file.data, dryRun: false })}>
              {result.added > 0 ? p.importRun(result.added) : p.importBook(result.bookings)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PriceForm({ holding, onDone }: { holding: PortfolioHoldingDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const p = t.budget.portfolios;
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ date: today(), price: holding.price !== null ? (holding.price / MICRO).toLocaleString(locale, { maximumFractionDigits: 4, useGrouping: false }) : "" });
  // Up to six decimals; "11,5463" (German) or "11.5463"
  const value = (() => {
    const raw = form.price.trim();
    const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
    const n = /^\d+(\.\d{1,6})?$/.test(normalized) ? Math.round(Number(normalized) * MICRO) : 0;
    return n > 0 ? n : null;
  })();
  const save = useMutation({
    mutationFn: () => api.setSecurityPrice({ isin: holding.isin, date: form.date, price: value! }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (value) save.mutate();
      }}
    >
      <p className="text-xs text-stone-500">{holding.isin}</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="pr-date">{t.budget.assets.from}</label>
          <input id="pr-date" type="date" className="input" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="pr-price">{p.pricePerShare}</label>
          <input id="pr-price" className="input" inputMode="decimal" required autoFocus value={form.price} placeholder="0,00" onChange={(e) => setForm({ ...form, price: e.target.value })} />
        </div>
      </div>
      <p className="text-xs text-stone-500">{p.priceHint}</p>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending || !value}>{t.common.save}</button>
    </form>
  );
}
