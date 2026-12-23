import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CAPITAL_GAINS_TAX, parseMoney, type AdvanceDto, type PortfolioTaxesDto, type TaxDepotDto } from "@trackalizer/shared";
import { useState, type ReactNode } from "react";
import { Help, WithHelp } from "../components/Help.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { BUDGET } from "./BudgetPage.tsx";
import { Card, dateText, money, pct, SLOT } from "./DepotDashboard.tsx";

const euros = (locale: string, cents: number) => (cents / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rateText = (locale: string, hundredths: number) => `${(hundredths / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;

/** Used as the bank states it (entered, else from its statements), else estimated. */
const usedOf = (d: TaxDepotDto) => d.usedManual ?? d.usedStatement?.used ?? d.usedEstimate;

/** A euro amount that saves on blur (empty = null when `nullable`). */
function MoneyInput({ value, onSave, label, nullable = false, placeholder }: { value: number | null; onSave: (cents: number | null) => void; label: string; nullable?: boolean; placeholder?: string }) {
  const { locale } = useI18n();
  const shown = value === null ? "" : euros(locale, value);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  const [last, setLast] = useState(shown);
  if (shown !== last) {
    setLast(shown);
    setText(shown);
  }
  return (
    <span className="relative inline-block">
      <input
        className={`input w-28 py-1 pr-6 text-right tabular-nums ${bad ? "border-red-500" : ""}`}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={bad}
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onBlur={() => {
          if (!text.trim()) {
            if (nullable) value !== null && onSave(null);
            else setText(shown);
            return;
          }
          const cents = parseMoney(text);
          if (cents === null || cents < 0) return setBad(true);
          if (cents !== value) onSave(cents);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-stone-500">€</span>
    </span>
  );
}

export function DepotTaxes({ portfolio }: { portfolio: string }) {
  const { t } = useI18n();
  const x = t.budget.portfolios.dash.taxes;
  const current = new Date().getFullYear();
  const [year, setYear] = useState(current);
  const { data, isLoading, error } = useQuery({
    queryKey: [...BUDGET, "portfolios", "taxes", portfolio, year],
    queryFn: () => api.portfolioTaxes(portfolio, year),
    placeholderData: (prev) => prev,
  });
  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  if (!data) return null;
  const untaxed = data.untaxed.length > 0 && <p className="text-sm text-stone-500">{x.untaxed(data.untaxed.map((d) => d.name).join(", "))}</p>;
  if (untaxed && !data.depots.length) return untaxed;
  return (
    <div className="viz space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={year} aria-label={x.year} onChange={(e) => setYear(Number(e.target.value))}>
          {data.years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <p className="flex-1 text-xs text-stone-500">{x.estimateNote}</p>
      </div>
      {untaxed}
      <Allowance data={data} />
      <Exemptions data={data} />
      <Advance data={data} />
      <Statements data={data} />
    </div>
  );
}

function useSave() {
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>) =>
    fn().then(() => qc.invalidateQueries({ queryKey: [...BUDGET, "portfolios", "taxes"] }));
}

/** The saver's allowance: how it is split into exemption orders and how much of it is used. */
function Allowance({ data }: { data: PortfolioTaxesDto }) {
  const { t, locale } = useI18n();
  const x = t.budget.portfolios.dash.taxes;
  const save = useSave();
  const mutation = useMutation({ mutationFn: (allowance: number | null) => save(() => api.saveTaxYear(data.year, { allowance })) });
  const allocated = data.depots.reduce((s, d) => s + d.exemption, 0);
  const used = data.depots.reduce((s, d) => s + usedOf(d), 0);
  const free = Math.max(0, data.allowance - allocated);
  const max = Math.max(data.allowance, allocated, 1);
  return (
    <Card title={x.allowance(data.year)} help={x.help.allowance}>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="space-y-1 text-xs text-stone-500">
          <span className="flex items-center gap-1">
            {x.allowanceAmount}
            <Help>{x.help.allowanceAmount}</Help>
          </span>
          <MoneyInput value={data.allowance} label={x.allowanceAmount} onSave={(c) => mutation.mutate(c)} />
        </label>
        <Figure label={x.allocated} value={money(locale, allocated)} />
        <Figure label={x.used} value={money(locale, used)} help={x.help.used} />
        <Figure label={x.available} value={money(locale, Math.max(0, allocated - used))} help={x.help.available} />
        {free > 0 && <Figure label={x.unallocated} value={money(locale, free)} help={x.help.unallocated} />}
      </div>
      {/* Per depot: used (solid) within its exemption order (track) */}
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800" role="img" aria-label={`${x.used} ${money(locale, used)} / ${money(locale, data.allowance)}`}>
        {data.depots.map((d, i) => {
          const u = usedOf(d);
          return (
            <div key={d.id} className="relative h-full" style={{ width: `${(d.exemption / max) * 100}%`, background: `color-mix(in oklab, ${SLOT(i)} 25%, transparent)` }}>
              <div className="h-full" style={{ width: d.exemption ? `${Math.min(100, (u / d.exemption) * 100)}%` : 0, background: SLOT(i) }} />
            </div>
          );
        })}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        {data.depots.map((d, i) => (
          <li key={d.id} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: SLOT(i) }} />
            {d.name}: {money(locale, usedOf(d))} / {money(locale, d.exemption)}
          </li>
        ))}
      </ul>
      {allocated > data.allowance && <p className="text-sm text-amber-700 dark:text-amber-400">{x.overAllocated(money(locale, allocated - data.allowance))}</p>}
      {mutation.error && <p className="text-sm text-red-600">{errorText(t, mutation.error)}</p>}
    </Card>
  );
}

function Figure({ label, value, help }: { label: string; value: ReactNode; help?: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-stone-500">
        <WithHelp label={label} help={help} />
      </p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/** Per depot: exemption order, estimated (or stated) use and what it is made of. */
function Exemptions({ data }: { data: PortfolioTaxesDto }) {
  const { t, locale } = useI18n();
  const x = t.budget.portfolios.dash.taxes;
  const save = useSave();
  const [error, setError] = useState<unknown>(null);
  const put = (d: TaxDepotDto, amount: number, used: number | null) => save(() => api.saveExemption(d.id, data.year, { amount, used })).then(() => setError(null), setError);
  const head = (label: string, help?: ReactNode, left = false) => (
    <th className={`px-2 py-2 font-normal ${left ? "text-left" : "text-right"}`}>
      <WithHelp label={label} help={help} />
    </th>
  );
  return (
    <Card title={x.exemptions} help={x.help.exemptions}>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[52rem] text-sm tabular-nums">
          <thead className="text-xs text-stone-500">
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="px-4 py-2 text-left font-normal sm:px-5">{t.budget.portfolios.dash.depot}</th>
              {head(x.order, x.help.order)}
              {head(x.dividends, x.help.dividends)}
              {head(x.realized, x.help.realized)}
              {head(x.interest, x.help.interest)}
              {head(x.advancePrev(data.year - 1), x.help.advancePrev)}
              {head(x.income, x.help.income)}
              {head(x.usedEstimate, x.help.usedEstimate)}
              {head(x.usedBank, x.help.usedBank)}
              {head(x.over, x.help.over)}
              <th className="px-4 py-2 text-right font-normal sm:px-5">
                <WithHelp label={x.taxPaid} help={x.help.taxPaid} />
              </th>
            </tr>
          </thead>
          <tbody>
            {data.depots.map((d) => (
              <tr key={d.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                <td className="px-4 py-2 font-medium sm:px-5">{d.name}</td>
                <td className="px-2 text-right">
                  <MoneyInput value={d.exemption} label={`${x.order}: ${d.name}`} onSave={(c) => put(d, c ?? 0, d.usedManual)} />
                </td>
                <td className="px-2 text-right">{money(locale, d.dividends)}</td>
                <td className="px-2 text-right">{money(locale, d.realized)}</td>
                <td className="px-2 text-right">
                  {money(locale, d.interest.gross)}
                  {d.interest.accounts.length > 0 && <p className="text-xs text-stone-500">{d.interest.accounts.join(", ")}</p>}
                </td>
                <td className="px-2 text-right">
                  {d.advance.statement ? money(locale, d.advance.statement.taxable) : d.advance.baseRate === null ? "?" : money(locale, d.advance.taxable)}
                  {d.advance.statement && <p className="text-xs text-stone-500">{x.fromStatements}</p>}
                </td>
                <td className="px-2 text-right font-medium">{money(locale, d.income)}</td>
                <td className="px-2 text-right">{money(locale, d.usedEstimate)}</td>
                <td className="px-2 text-right">
                  <MoneyInput
                    value={d.usedManual}
                    nullable
                    placeholder={d.usedStatement ? euros(locale, d.usedStatement.used) : "–"}
                    label={`${x.usedBank}: ${d.name}`}
                    onSave={(c) => put(d, d.exemption, c)}
                  />
                  {d.usedStatement && d.usedManual === null && <p className="text-xs text-stone-500">{x.perStatement(dateText(locale, d.usedStatement.date))}</p>}
                </td>
                <td className="px-2 text-right">
                  {money(locale, d.over)}
                  {d.over > 0 && <p className="text-xs text-stone-500">{x.taxOn(money(locale, Math.round(d.over * CAPITAL_GAINS_TAX)))}</p>}
                </td>
                <td className="px-4 text-right sm:px-5">{d.taxPaid ? money(locale, d.taxPaid) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}
    </Card>
  );
}

/** The advance lump sum: the year before's (taxed this January) and this year's (taxed next January). */
function Advance({ data }: { data: PortfolioTaxesDto }) {
  const { t, locale } = useI18n();
  const x = t.budget.portfolios.dash.taxes;
  const save = useSave();
  const [error, setError] = useState<unknown>(null);
  const setRate = (year: number, baseRate: number | null) => save(() => api.saveTaxYear(year, { baseRate })).then(() => setError(null), setError);
  const sections: { year: number; rate: PortfolioTaxesDto["baseRate"]; pick: (d: TaxDepotDto) => AdvanceDto; title: string; running: boolean }[] = [
    { year: data.year - 1, rate: data.previousBaseRate, pick: (d) => d.advance, title: x.advanceOf(data.year - 1, data.year), running: false },
    { year: data.year, rate: data.baseRate, pick: (d) => d.nextAdvance, title: x.advanceOf(data.year, data.year + 1), running: data.year === new Date().getFullYear() },
  ];
  return (
    <Card title={x.advance} help={x.help.advance}>
      <div className="grid gap-6 lg:grid-cols-2">
        {sections.map((s) => (
          <div key={s.year} className="space-y-2">
            <h3 className="text-sm font-semibold">{s.title}</h3>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="flex items-center gap-1 text-stone-500">
                {x.baseRate(s.year)}
                <Help>{x.help.baseRate}</Help>
              </span>
              <RateInput
                value={s.rate.value}
                label={x.baseRate(s.year)}
                onSave={(r) => setRate(s.year, r)}
              />
              <span className="text-xs text-stone-500">{s.rate.source === "builtin" ? x.builtin : s.rate.source === "user" ? x.entered : x.missing}</span>
            </div>
            {s.rate.value === null ? (
              <p className="text-sm text-stone-500">{x.needsRate}</p>
            ) : (
              <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
                {data.depots.map((d) => {
                  const a = s.pick(d);
                  return (
                    <li key={d.id} className="py-1.5">
                      <details>
                        <summary className="flex cursor-pointer items-center gap-2">
                          <span className="flex-1">{d.name}</span>
                          <span className="tabular-nums">{money(locale, a.statement?.gross ?? a.gross)}</span>
                          <span className="w-40 text-right text-xs whitespace-nowrap text-stone-500 tabular-nums">{x.taxable(money(locale, a.statement?.taxable ?? a.taxable))}</span>
                        </summary>
                        {a.statement && <p className="mt-1 text-xs text-stone-500">{x.statementVsEstimate(money(locale, a.gross))}</p>}
                        {a.funds.length ? (
                          <div className="overflow-x-auto">
                          <table className="mt-1 w-full min-w-[30rem] text-xs tabular-nums">
                            <thead className="text-stone-500">
                              <tr>
                                <th className="py-1 text-left font-normal">{t.budget.portfolios.dash.position}</th>
                                <th className="text-right font-normal"><WithHelp label={x.startValue} help={x.help.startValue} /></th>
                                <th className="text-right font-normal"><WithHelp label={x.base} help={x.help.base} /></th>
                                <th className="text-right font-normal"><WithHelp label={x.cap} help={x.help.cap} /></th>
                                <th className="text-right font-normal">{x.distributions}</th>
                                <th className="text-right font-normal">{x.gross}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {a.funds.map((f) => (
                                <tr key={f.isin} className="border-t border-stone-100 dark:border-stone-800">
                                  <td className="max-w-40 truncate py-1" title={f.name}>{f.name}</td>
                                  <td className="text-right">{money(locale, f.startValue)}</td>
                                  <td className="text-right">{money(locale, f.base)}</td>
                                  <td className="text-right">{money(locale, f.cap)}</td>
                                  <td className="text-right">{money(locale, f.distributions)}</td>
                                  <td className="text-right font-medium">{money(locale, f.gross)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          </div>
                        ) : (
                          <p className="mt-1 text-xs text-stone-500">{x.noFunds}</p>
                        )}
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
            {s.running && s.rate.value !== null && <p className="text-xs text-stone-500">{x.runningNote}</p>}
          </div>
        ))}
      </div>
      {!!error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}
      <p className="text-xs text-stone-500">{x.rateNote(pct(locale, CAPITAL_GAINS_TAX, false))}</p>
    </Card>
  );
}

/** A percentage with two decimals, stored in hundredths of a percent (empty = the built-in one). */
function RateInput({ value, onSave, label }: { value: number | null; onSave: (hundredths: number | null) => void; label: string }) {
  const { locale } = useI18n();
  const shown = value === null ? "" : rateText(locale, value).replace(" %", "");
  const [text, setText] = useState(shown);
  const [last, setLast] = useState(shown);
  const [bad, setBad] = useState(false);
  if (shown !== last) {
    setLast(shown);
    setText(shown);
  }
  return (
    <span className="relative inline-block">
      <input
        className={`input w-24 py-1 pr-6 text-right tabular-nums ${bad ? "border-red-500" : ""}`}
        inputMode="decimal"
        value={text}
        placeholder="–"
        aria-label={label}
        aria-invalid={bad}
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onBlur={() => {
          if (!text.trim()) return value !== null && onSave(null);
          const n = Number(text.trim().replace(",", "."));
          if (!Number.isFinite(n) || Math.abs(n) > 20) return setBad(true);
          const hundredths = Math.round(n * 100);
          if (hundredths !== value) onSave(hundredths);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-stone-500">%</span>
    </span>
  );
}

/** The bank's income statements of the year (read from Paperless), and the button to read them. */
function Statements({ data }: { data: PortfolioTaxesDto }) {
  const { t, locale } = useI18n();
  const x = t.budget.portfolios.dash.taxes;
  const qc = useQueryClient();
  const { data: paperless } = useQuery({ queryKey: ["paperless", "settings"], queryFn: api.paperlessSettings });
  const sync = useMutation({
    mutationFn: api.syncPortfolioStatements,
    onSuccess: () => qc.invalidateQueries({ queryKey: [...BUDGET, "portfolios"] }),
  });
  const rows = data.depots.flatMap((d) => d.statements.map((s) => ({ ...s, depot: d.name })));
  const ready = !!paperless?.url && paperless.hasToken;
  return (
    <Card
      title={x.statements(data.year)}
      help={x.help.statements}
      actions={
        ready ? (
          <button type="button" className="btn-secondary" disabled={sync.isPending} onClick={() => sync.mutate()}>
            {sync.isPending ? t.common.loading : x.sync}
          </button>
        ) : undefined
      }
    >
      {!ready && <p className="text-sm text-stone-500">{x.noPaperless}</p>}
      {sync.data && <p className="text-sm text-stone-500">{x.synced(sync.data.saved, sync.data.documents)}</p>}
      {sync.error && <p className="text-sm text-red-600">{errorText(t, sync.error)}</p>}
      {rows.length > 0 ? (
        <div className="-mx-4 overflow-x-auto sm:-mx-5">
          <table className="w-full min-w-[44rem] text-sm tabular-nums">
            <thead className="text-xs text-stone-500">
              <tr className="border-b border-stone-200 dark:border-stone-800">
                <th className="px-4 py-2 text-left font-normal sm:px-5">{t.budget.portfolios.dash.date}</th>
                <th className="px-2 py-2 text-left font-normal">{t.budget.portfolios.dash.position}</th>
                <th className="px-2 py-2 text-right font-normal">{x.gross}</th>
                <th className="px-2 py-2 text-right font-normal"><WithHelp label={x.taxableShort} help={x.help.taxableShort} /></th>
                <th className="px-2 py-2 text-right font-normal">{x.allowanceUsed}</th>
                <th className="px-2 py-2 text-right font-normal">{t.budget.portfolios.dash.tax}</th>
                <th className="px-4 py-2 text-right font-normal sm:px-5">{x.net}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={`${s.depot}:${s.documentId}`} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="px-4 py-1.5 sm:px-5">
                    {dateText(locale, s.date)}
                    <p className="text-xs text-stone-500">{s.kind === "advance" ? x.advance : s.kind === "merger" ? x.merger : x.distribution}</p>
                  </td>
                  <td className="max-w-56 px-2">
                    <p className="truncate" title={s.name}>{s.name}</p>
                    {s.newName && <p className="truncate text-xs text-stone-500" title={s.newName}>→ {s.newName}</p>}
                    {data.depots.length > 1 && <p className="text-xs text-stone-500">{s.depot}</p>}
                  </td>
                  <td className="px-2 text-right">{money(locale, s.gross)}</td>
                  <td className="px-2 text-right">{money(locale, s.taxable)}</td>
                  <td className="px-2 text-right">{s.allowanceUsed ? money(locale, s.allowanceUsed) : "–"}</td>
                  <td className="px-2 text-right">{s.tax ? money(locale, s.tax) : "–"}</td>
                  <td className="px-4 text-right font-medium sm:px-5">{s.net ? money(locale, s.net) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        ready && <p className="text-sm text-stone-500">{x.noStatements}</p>
      )}
    </Card>
  );
}
