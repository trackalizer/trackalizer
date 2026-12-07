import { useMutation, useQueryClient } from "@tanstack/react-query";
import { niceScale, volatility, type DashboardPositionDto, type PortfolioDashboardDto } from "@trackalizer/shared";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { WithHelp } from "../components/Help.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { BUDGET, Donut } from "./BudgetPage.tsx";
import { Card, dateText, money, OTHER, pct, priceText, Row, sharesText, signed, SLOT, useDashboard } from "./DepotDashboard.tsx";

const monthName = (locale: string, month: number, style: "short" | "narrow" = "short") => new Date(2000, month, 1).toLocaleDateString(locale, { month: style });

/** Background of a return cell: the gain or loss pole mixed into the neutral midpoint by size (±10 % = full). */
const cellColor = (r: number) => {
  const strength = Math.min(1, Math.abs(r) / 0.1);
  return `color-mix(in oklab, ${r >= 0 ? "var(--div-pos)" : "var(--div-neg)"} ${Math.round(12 + strength * 70)}%, var(--div-mid))`;
};

function Loading({ portfolio, children }: { portfolio: string; children: (data: PortfolioDashboardDto) => ReactNode }) {
  const { t } = useI18n();
  const { data, isLoading, error } = useDashboard(portfolio);
  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  if (!data || !data.series.length) return <p className="card text-sm text-stone-500">{t.budget.portfolios.dash.empty}</p>;
  return <div className="viz space-y-4">{children(data)}</div>;
}

// ---------- analysis ----------

export function DepotAnalysis({ portfolio }: { portfolio: string }) {
  return (
    <Loading portfolio={portfolio}>
      {(data) => (
        <>
          <Returns data={data} />
          <Years data={data} />
          {data.portfolios.length > 1 && <Compare data={data} />}
          <div className="grid gap-4 lg:grid-cols-2">
            <Classes data={data} />
            <Risk data={data} />
          </div>
        </>
      )}
    </Loading>
  );
}

/** Monthly returns as a heatmap (months × years), or the yearly returns as bars. */
function Returns({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const a = t.budget.portfolios.dash.an;
  const [mode, setMode] = useState<"heatmap" | "bars">("heatmap");
  const byMonth = new Map(data.monthlyReturns.map((m) => [m.month, m.r]));
  const years = data.years;
  return (
    <Card
      title={a.returns}
      help={mode === "heatmap" ? a.help.heatmap : a.help.bars}
      actions={<Segmented value={mode} options={[{ value: "heatmap", label: a.heatmap }, { value: "bars", label: a.bars }]} onChange={setMode} />}
    >
      {mode === "heatmap" ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-separate border-spacing-0.5 text-[11px] tabular-nums">
            <thead className="text-stone-500">
              <tr>
                <th className="w-12 font-normal" />
                {Array.from({ length: 12 }, (_, m) => (
                  <th key={m} className="font-normal">{monthName(locale, m)}</th>
                ))}
                <th className="font-medium text-stone-700 dark:text-stone-300">{a.year}</th>
              </tr>
            </thead>
            <tbody>
              {[...years].reverse().map((y) => (
                <tr key={y.year}>
                  <th className="pr-1 text-left font-medium">{y.year}</th>
                  {Array.from({ length: 12 }, (_, m) => {
                    const key = `${y.year}-${String(m + 1).padStart(2, "0")}`;
                    const r = byMonth.get(key);
                    return r === undefined ? (
                      <td key={m} />
                    ) : (
                      <td key={m} title={`${monthName(locale, m)} ${y.year}: ${pct(locale, r)}`} className={`rounded px-1 py-1.5 text-center ${Math.abs(r) >= 0.07 ? "text-white" : ""}`} style={{ background: cellColor(r) }}>
                        {(r * 100).toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}
                      </td>
                    );
                  })}
                  <td className="rounded px-1 py-1.5 text-center font-semibold ring-1 ring-stone-300 ring-inset dark:ring-stone-600" style={{ background: cellColor(y.twr / 3) }}>
                    {pct(locale, y.twr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">{a.heatmapNote}</p>
        </div>
      ) : (
        <YearBars years={years.map((y) => ({ key: y.year, label: y.year, value: y.twr, sub: y.irr }))} running={data.asOf.slice(0, 4)} />
      )}
    </Card>
  );
}

/** Bars around a zero line: gains up, losses down; values above/below. */
function YearBars({ years, running }: { years: { key: string; label: string; value: number; sub: number | null }[]; running: string }) {
  const { t, locale } = useI18n();
  const a = t.budget.portfolios.dash.an;
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(0.0001, ...years.map((y) => y.value));
  const min = Math.min(0, ...years.map((y) => y.value));
  const span = max - min;
  const height = 180;
  const zero = (max / span) * height;
  const shown = years.find((y) => y.key === hover);
  return (
    <div>
      <div className="relative flex items-stretch gap-2 sm:gap-4" style={{ height: height + 36 }} onMouseLeave={() => setHover(null)}>
        <div className="absolute inset-x-0 border-t border-stone-300 dark:border-stone-600" style={{ top: zero + 16 }} />
        {years.map((y) => {
          const h = Math.max(2, (Math.abs(y.value) / span) * height);
          const up = y.value >= 0;
          return (
            <div key={y.key} className="relative flex-1" onMouseEnter={() => setHover(y.key)} onPointerDown={() => setHover(y.key)}>
              <div
                className={`absolute inset-x-[15%] ${up ? "rounded-t" : "rounded-b"} ${hover && hover !== y.key ? "opacity-60" : ""}`}
                style={{ top: up ? zero + 16 - h : zero + 16, height: h, background: up ? "var(--div-pos)" : "var(--div-neg)" }}
              />
              <span className="absolute inset-x-0 text-center text-[11px] font-medium tabular-nums" style={{ top: up ? zero + 16 - h - 15 : zero + 16 + h + 1 }}>
                {pct(locale, y.value)}
              </span>
              <span className="absolute inset-x-0 bottom-0 text-center text-[11px] text-stone-500">
                {y.label}
                {y.key === running ? "*" : ""}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-1 min-h-4 text-xs text-stone-500">
        {shown ? `${shown.label}: ${a.twrShort} ${pct(locale, shown.value)}${shown.sub !== null ? ` · ${a.irrShort} ${pct(locale, shown.sub)}` : ""}` : a.runningNote}
      </p>
    </div>
  );
}

/** Per calendar year: start, money in, dividends, gain, end, returns. */
function Years({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const a = t.budget.portfolios.dash.an;
  const head = (label: string, help?: ReactNode, left = false) => (
    <th className={`px-2 py-2 font-normal ${left ? "text-left" : "text-right"}`}>
      <WithHelp label={label} help={help} />
    </th>
  );
  return (
    <Card title={a.years} help={a.help.years}>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[42rem] text-sm tabular-nums">
          <thead className="text-xs text-stone-500">
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="px-4 py-2 text-left font-normal sm:px-5">{a.year}</th>
              {head(a.start, a.help.start)}
              {head(a.invested, a.help.invested)}
              {head(a.dividends)}
              {head(a.gain, a.help.gain)}
              {head(a.end)}
              {head(a.twrShort, a.help.twr)}
              {head(a.irrShort, a.help.irr)}
            </tr>
          </thead>
          <tbody>
            {[...data.years].reverse().map((y) => (
              <tr key={y.year} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                <td className="px-4 py-2 font-medium sm:px-5">
                  {y.year}
                  {y.year === data.asOf.slice(0, 4) && <span className="ml-1 text-xs font-normal text-stone-500">{a.toDate}</span>}
                </td>
                <td className="px-2 text-right">{money(locale, y.start)}</td>
                <td className="px-2 text-right">{money(locale, y.invested)}</td>
                <td className="px-2 text-right">{y.dividends ? money(locale, y.dividends) : "–"}</td>
                <td className={`px-2 text-right font-medium ${signed(y.gain)}`}>{money(locale, y.gain)}</td>
                <td className="px-2 text-right">{money(locale, y.end)}</td>
                <td className={`px-2 text-right ${signed(y.twr)}`}>{pct(locale, y.twr)}</td>
                <td className={`px-2 pr-4 text-right sm:pr-5 ${signed(y.irr ?? 0)}`}>{y.irr === null ? "–" : pct(locale, y.irr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** The depots' time-weighted returns from a common start (the month the last of them began). */
function Compare({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const a = t.budget.portfolios.dash.an;
  const firsts = data.depotSeries.map((s) => s.values.findIndex((v) => v > 0)).filter((i) => i >= 0);
  // The month end before the latest start is the common base (0 %)
  const base = Math.max(0, Math.max(...firsts) - 1);
  const dates = data.series.slice(base).map((p) => p.date);
  const lines = data.portfolios.map((p, i) => {
    const s = data.depotSeries.find((x) => x.id === p.id)!;
    let index = 1;
    const values = s.returns.slice(base).map((r, j) => {
      if (j > 0) index *= 1 + r;
      return index - 1;
    });
    const months = Math.max(1, values.length - 1);
    const total = values.at(-1) ?? 0;
    return {
      id: p.id,
      label: p.name,
      color: SLOT(i),
      values,
      total,
      perYear: months >= 12 ? (1 + total) ** (12 / months) - 1 : null,
      vol: volatility(s.returns.slice(Math.max(base + 1, s.returns.length - 36))),
      value: s.values.at(-1) ?? 0,
    };
  });
  return (
    <Card title={a.compare} help={a.help.compare} actions={<span className="text-xs text-stone-500">{a.since(dateText(locale, dates[0]!))}</span>}>
      <LinesChart dates={dates} lines={lines} />
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ background: l.color }} />
            {l.label}
          </li>
        ))}
      </ul>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[30rem] text-sm tabular-nums">
          <thead className="text-xs text-stone-500">
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="px-4 py-2 text-left font-normal sm:px-5">{t.budget.portfolios.dash.depot}</th>
              <th className="px-2 py-2 text-right font-normal">{a.sinceStart}</th>
              <th className="px-2 py-2 text-right font-normal"><WithHelp label={a.perYear} help={a.help.perYear} /></th>
              <th className="px-2 py-2 text-right font-normal"><WithHelp label={a.volatility} help={t.budget.portfolios.dash.help.volatility} /></th>
              <th className="px-4 py-2 text-right font-normal sm:px-5">{t.budget.portfolios.dash.value}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                <td className="px-4 py-2 sm:px-5">
                  <span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: l.color }} />
                  {l.label}
                </td>
                <td className={`px-2 text-right ${signed(l.total)}`}>{pct(locale, l.total)}</td>
                <td className={`px-2 text-right ${signed(l.perYear ?? 0)}`}>{l.perYear === null ? "–" : pct(locale, l.perYear)}</td>
                <td className="px-2 text-right">{l.vol === null ? "–" : pct(locale, l.vol, false)}</td>
                <td className="px-4 text-right sm:px-5">{money(locale, l.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const AXIS = 52;
const PAD = 8;

/** Several return lines (fractions) over the same month ends, with a crosshair readout. */
function LinesChart({ dates, lines, height = 240 }: { dates: string[]; lines: { id: string; label: string; color: string; values: number[] }[]; height?: number }) {
  const { locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  if (dates.length < 2) return <div ref={box} className="h-10" />;
  const scale = niceScale([0, ...lines.flatMap((l) => l.values)]);
  const plot = Math.max(width - AXIS, 1);
  const x = (i: number) => AXIS + PAD + (i / (dates.length - 1)) * (plot - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - scale.min) / (scale.max - scale.min)) * (height - 2 * PAD - 18);
  const bottom = height - 18 - PAD;
  const every = Math.max(1, Math.ceil(dates.length / 6));
  const month = (date: string, long = false) => dayDate(date).toLocaleDateString(locale, long ? { month: "long", year: "numeric" } : { month: "short", year: "2-digit" });
  function onMove(e: PointerEvent<SVGSVGElement>) {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setHover(Math.max(0, Math.min(dates.length - 1, Math.round(((px - AXIS - PAD) / (plot - 2 * PAD)) * (dates.length - 1)))));
  }
  return (
    <div ref={box} className="relative">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={lines.map((l) => l.label).join(", ")} className="block touch-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          {scale.ticks.map((v) => (
            <g key={v}>
              <line x1={AXIS} x2={width} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-stone-400 dark:stroke-stone-600" : "stroke-stone-200 dark:stroke-stone-800"} />
              <text x={AXIS - 8} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-stone-500 text-[11px] tabular-nums">
                {v.toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 })}
              </text>
            </g>
          ))}
          {dates.map((d, i) =>
            i % every === 0 || i === dates.length - 1 ? (
              <text key={d} x={x(i)} y={height - 4} textAnchor={i === 0 ? "start" : i === dates.length - 1 ? "end" : "middle"} className="fill-stone-500 text-[11px]">
                {month(d)}
              </text>
            ) : null,
          )}
          {lines.map((l) => (
            <polyline key={l.id} points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={PAD} y2={bottom} className="stroke-stone-400 dark:stroke-stone-600" strokeDasharray="3 3" />
              {lines.map((l) => (
                <circle key={l.id} cx={x(hover)} cy={y(l.values[hover]!)} r={4.5} fill={l.color} strokeWidth={2} className="stroke-white dark:stroke-stone-900" />
              ))}
            </>
          )}
        </svg>
      )}
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 min-w-44 rounded-lg border border-stone-200 bg-white/95 px-3 py-2 text-xs shadow-sm dark:border-stone-700 dark:bg-stone-900/95"
          style={{ left: Math.min(Math.max(x(hover) + 12, AXIS), width - 190) }}
        >
          <p className="mb-1 font-medium">{hover === dates.length - 1 ? dateText(locale, dates[hover]!) : month(dates[hover]!, true)}</p>
          {lines.map((l) => (
            <Row key={l.id} color={l.color} label={l.label} value={<span className={signed(l.values[hover]!)}>{pct(locale, l.values[hover]!)}</span>} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Allocation by asset class or by the user's own categories (assigned here). */
function Classes({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const a = d.an;
  const [by, setBy] = useState<"kind" | "category">("kind");
  const [hover, setHover] = useState<string | null>(null);
  const slices = useMemo(() => {
    if (by === "kind") {
      const sum = (k: string) => data.positions.filter((p) => p.kind === k).reduce((s, p) => s + p.value, 0);
      return [
        { key: "etf", label: d.kinds.etf, value: sum("etf"), color: SLOT(0) },
        { key: "stock", label: d.kinds.stock, value: sum("stock"), color: SLOT(1) },
        { key: "cash", label: d.kinds.cash, value: data.cash, color: SLOT(2) },
      ].filter((x) => x.value > 0);
    }
    const groups = new Map<string, number>();
    for (const p of data.positions) groups.set(p.category ?? "", (groups.get(p.category ?? "") ?? 0) + p.value);
    const named = [...groups].filter(([k]) => k).sort((x, y) => y[1] - x[1]);
    const top = named.slice(0, named.length > 8 ? 7 : 8);
    const rest = named.slice(top.length).reduce((s, [, v]) => s + v, 0) + (groups.get("") ?? 0);
    return [...top.map(([k, v], i) => ({ key: k, label: k, value: v, color: SLOT(i) })), ...(rest ? [{ key: "", label: a.uncategorised, value: rest, color: OTHER }] : [])];
  }, [by, data, d, a]);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const shown = slices.find((x) => x.key === hover);
  return (
    <Card title={a.classes} help={by === "kind" ? a.help.kinds : a.help.categories} actions={<Segmented value={by} options={[{ value: "kind", label: a.byKind }, { value: "category", label: a.byCategory }]} onChange={setBy} />}>
      <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <Donut slices={slices} center={money(locale, shown?.value ?? total)} sub={shown?.label ?? d.value} active={hover} onHover={setHover} />
        <ul className="space-y-1 text-sm" onMouseLeave={() => setHover(null)}>
          {slices.map((x) => (
            <li key={x.key} className={`flex items-center gap-2 rounded px-1 ${hover === x.key ? "bg-stone-100 dark:bg-stone-800" : ""}`} onMouseEnter={() => setHover(x.key)}>
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: x.color }} />
              <span className="min-w-0 flex-1 truncate">{x.label}</span>
              <span className="tabular-nums">{money(locale, x.value)}</span>
              <span className="w-14 text-right text-stone-500 tabular-nums">{total ? pct(locale, x.value / total, false) : ""}</span>
            </li>
          ))}
        </ul>
      </div>
      {by === "category" && <CategoryEditor positions={data.positions} />}
    </Card>
  );
}

function CategoryEditor({ positions }: { positions: DashboardPositionDto[] }) {
  const { t } = useI18n();
  const a = t.budget.portfolios.dash.an;
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: api.saveSecurityCategory,
    onSuccess: () => qc.invalidateQueries({ queryKey: [...BUDGET, "portfolios", "dashboard"] }),
  });
  const known = [...new Set(positions.flatMap((p) => (p.category ? [p.category] : [])))].sort();
  return (
    <details className="text-sm" open={!known.length}>
      <summary className="cursor-pointer text-stone-500">{a.assign}</summary>
      <datalist id="security-categories">
        {known.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <ul className="mt-2 space-y-1.5">
        {positions.map((p) => (
          <li key={p.isin} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
            <input
              className="input w-44 py-1"
              list="security-categories"
              defaultValue={p.category ?? ""}
              placeholder={a.categoryPlaceholder}
              aria-label={`${a.byCategory}: ${p.name}`}
              maxLength={60}
              onBlur={(e) => {
                const category = e.target.value.trim() || null;
                if (category !== p.category) save.mutate({ isin: p.isin, category });
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </li>
        ))}
      </ul>
      {save.error && <p className="mt-1 text-red-600">{errorText(t, save.error)}</p>}
    </details>
  );
}

/** Volatility per position (bars) and of the whole. */
function Risk({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const a = d.an;
  const rows = [...data.positions].sort((x, y) => (y.volatility ?? -1) - (x.volatility ?? -1));
  const max = Math.max(0.01, data.volatility ?? 0, ...rows.map((p) => p.volatility ?? 0));
  const bar = (label: ReactNode, v: number | null, strong = false, key?: string) => (
    <li key={key} className="grid grid-cols-[minmax(0,1fr)_7rem_3.5rem] items-center gap-2 text-sm">
      <span className={`truncate ${strong ? "font-semibold" : ""}`}>{label}</span>
      <span className="h-1.5 rounded-full bg-stone-100 dark:bg-stone-800">
        {v !== null && <span className="block h-1.5 rounded-full" style={{ width: `${(v / max) * 100}%`, background: strong ? "var(--s7)" : SLOT(0) }} />}
      </span>
      <span className="text-right text-xs tabular-nums">{v === null ? "–" : pct(locale, v, false)}</span>
    </li>
  );
  return (
    <Card title={a.risk} help={a.help.risk}>
      <ul className="space-y-1.5">
        {bar(d.allDepots, data.volatility, true, "all")}
        {rows.map((p) => bar(<span title={p.name}>{p.name}</span>, p.volatility, false, p.isin))}
      </ul>
      {rows.some((p) => p.volatility === null) && <p className="text-xs text-stone-500">{a.fewPrices}</p>}
    </Card>
  );
}

// ---------- dividends ----------

export function DepotDividends({ portfolio }: { portfolio: string }) {
  return <Loading portfolio={portfolio}>{(data) => <Dividends data={data} />}</Loading>;
}

function Dividends({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const v = d.div;
  const current = data.asOf.slice(0, 4);
  const byYear = new Map(data.dividendsByYear.map((x) => [x.year, x.amount]));
  const [year, setYear] = useState(byYear.has(current) ? current : (data.dividendsByYear.at(-1)?.year ?? current));
  const thisYear = byYear.get(current) ?? 0;
  const perMonth = Math.round(data.dividends12m / 12);
  const last = Number(current) - 1;
  const from = byYear.get(String(last - 5));
  const to = byYear.get(String(last));
  const cagr = from && to && from > 0 ? (to / from) ** (1 / 5) - 1 : null;
  const tile = (label: string, value: ReactNode, help: ReactNode, sub?: ReactNode) => (
    <div className="card py-3 sm:py-4">
      <p className="text-xs text-stone-500">
        <WithHelp label={label} help={help} />
      </p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-stone-500 tabular-nums">{sub}</p>}
    </div>
  );
  const forecast = data.dividendForecast;
  const expected = forecast.reduce((s, f) => s + f.gross, 0);
  const expectedNet = forecast.reduce((s, f) => s + f.net, 0);
  const restOfYear = forecast.filter((f) => f.late || f.date.startsWith(current)).reduce((s, f) => s + f.net, 0);
  if (!data.dividendRows.length) return <p className="card text-sm text-stone-500">{v.none}</p>;
  // Years from the first dividend to now, without gaps
  const years: string[] = [];
  for (let y = Number(data.dividendsByYear[0]!.year); y <= Number(current); y++) years.push(String(y));
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4">
        {tile(v.thisYear(current), money(locale, thisYear), v.help.thisYear)}
        {tile(v.yearExpected(current), money(locale, thisYear + restOfYear), v.help.yearExpected, restOfYear ? v.stillExpected(money(locale, restOfYear)) : undefined)}
        {tile(v.next12m, money(locale, expected), v.help.next12m, v.netAbout(money(locale, expectedNet)))}
        {tile(v.last12m, money(locale, data.dividends12m), v.help.last12m)}
        {tile(v.perMonth, money(locale, perMonth), v.help.perMonth)}
        {tile(v.yield, data.value ? pct(locale, data.dividends12m / data.value, false) : "–", v.help.yield)}
        {tile(v.yieldOnCost, data.cost ? pct(locale, data.dividends12m / data.cost, false) : "–", v.help.yieldOnCost)}
        {tile(v.cagr, cagr === null ? "–" : pct(locale, cagr), v.help.cagr, cagr === null ? undefined : `${last - 5}–${last}`)}
      </div>
      <Card title={v.byYear} help={v.help.byYear}>
        <AmountBars bars={years.map((y) => ({ key: y, label: y, value: byYear.get(y) ?? 0, marked: y === current }))} selected={year} onSelect={setYear} />
      </Card>
      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <Card title={v.byMonth(year)} help={v.help.byMonth}>
          <MonthBars rows={data.dividendRows} year={year} forecast={year === current ? forecast : []} current={data.asOf} />
        </Card>
        <BySecurity data={data} year={year} />
      </div>
      {forecast.length > 0 && <Forecast data={data} />}
    </>
  );
}

/** Bars of amounts (cents) with labels; clicking one selects it. */
function AmountBars({ bars, selected, onSelect, height = 160, unit = true }: { bars: { key: string; label: string; value: number; marked?: boolean; ghost?: number; extra?: number }[]; selected?: string; onSelect?: (key: string) => void; height?: number; unit?: boolean }) {
  const { locale } = useI18n();
  const max = Math.max(1, ...bars.map((b) => Math.max(b.value + (b.extra ?? 0), b.ghost ?? 0)));
  const compact = (cents: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: cents >= 10_000 ? 0 : 1 }).format(cents / 100) + (unit ? " €" : "");
  return (
    <div className="flex items-end gap-1 sm:gap-2" style={{ height: height + 34 }}>
      {bars.map((b) => {
        const active = selected === undefined || selected === b.key;
        const Tag = onSelect ? "button" : "div";
        return (
          <Tag
            key={b.key}
            {...(onSelect ? { type: "button" as const, onClick: () => onSelect(b.key), "aria-pressed": selected === b.key } : {})}
            title={`${b.label}: ${money(locale, b.value)}${b.extra ? ` + ${money(locale, b.extra)}` : ""}`}
            className="group relative flex h-full flex-1 flex-col items-center justify-end"
          >
            <span className="mb-0.5 text-[10px] whitespace-nowrap text-stone-600 tabular-nums sm:text-[11px] dark:text-stone-400">{b.value + (b.extra ?? 0) ? compact(b.value + (b.extra ?? 0)) : ""}</span>
            <span className="relative flex w-full max-w-12 items-end justify-center" style={{ height: (Math.max(b.value + (b.extra ?? 0), b.ghost ?? 0) / max) * height }}>
              {b.ghost !== undefined && b.ghost > 0 && <span className="absolute bottom-0 w-full rounded-t border border-dashed border-stone-400 dark:border-stone-500" style={{ height: (b.ghost / max) * height }} />}
              <span className="relative flex w-full flex-col justify-end">
                {b.extra ? <span className="w-full rounded-t opacity-40" style={{ height: Math.max(2, (b.extra / max) * height), background: SLOT(0) }} /> : null}
                <span className={`w-full ${b.extra ? "" : "rounded-t"} ${active ? "" : "opacity-40"} ${onSelect ? "group-hover:opacity-100" : ""}`} style={{ height: b.value ? Math.max(2, (b.value / max) * height) : 0, background: SLOT(0) }} />
              </span>
            </span>
            <span className={`mt-1 text-[11px] ${selected === b.key ? "font-semibold" : "text-stone-500"}`}>
              {b.label}
              {b.marked ? "*" : ""}
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

function MonthBars({ rows, year, forecast, current }: { rows: PortfolioDashboardDto["dividendRows"]; year: string; forecast: PortfolioDashboardDto["dividendForecast"]; current: string }) {
  const { t, locale } = useI18n();
  const key = (m: number) => `${year}-${String(m + 1).padStart(2, "0")}`;
  const sum = (y: string, m: number) => rows.filter((r) => r.month === `${y}-${String(m + 1).padStart(2, "0")}`).reduce((s, r) => s + r.amount, 0);
  // Expected net per month of this year; a late one counts in the current month
  const expected = (m: number) => forecast.filter((f) => (f.late ? current : f.date).startsWith(key(m))).reduce((s, f) => s + f.net, 0);
  const prev = String(Number(year) - 1);
  return (
    <>
      <AmountBars bars={Array.from({ length: 12 }, (_, m) => ({ key: String(m), label: monthName(locale, m, "narrow"), value: sum(year, m), ghost: sum(prev, m), extra: expected(m) }))} height={130} unit={false} />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
        <span className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-3 rounded-sm border border-dashed border-stone-400" />
          {t.budget.portfolios.dash.div.prevYearLegend(prev)}
        </span>
        {forecast.length > 0 && (
          <span className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-3 rounded-sm opacity-40" style={{ background: SLOT(0) }} />
            {t.budget.portfolios.dash.div.expectedLegend}
          </span>
        )}
      </p>
    </>
  );
}

/** The distributions expected in the next 12 months, by month (estimated from last year's). */
function Forecast({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const v = d.div;
  const rows = data.dividendForecast;
  const months = [...new Set(rows.map((f) => (f.late ? data.asOf : f.date).slice(0, 7)))];
  const monthTitle = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString(locale, { month: "long", year: "numeric" });
  return (
    <Card title={v.calendar} help={v.help.calendar}>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[36rem] text-sm tabular-nums">
          <thead className="text-xs text-stone-500">
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="px-4 py-2 text-left font-normal sm:px-5">{v.expectedOn}</th>
              <th className="px-2 py-2 text-left font-normal">{d.position}</th>
              <th className="px-2 py-2 text-right font-normal">{d.shares}</th>
              <th className="px-2 py-2 text-right font-normal">{v.perShare}</th>
              <th className="px-2 py-2 text-right font-normal">{v.gross}</th>
              <th className="px-4 py-2 text-right font-normal sm:px-5">{v.net}</th>
            </tr>
          </thead>
          {months.map((m) => {
            const list = rows.filter((f) => (f.late ? data.asOf : f.date).startsWith(m));
            return (
              <tbody key={m}>
                <tr className="bg-stone-50 text-xs font-medium text-stone-600 dark:bg-stone-900 dark:text-stone-400">
                  <td className="px-4 py-1 sm:px-5" colSpan={4}>{monthTitle(m)}</td>
                  <td className="px-2 py-1 text-right">{list.length > 1 ? money(locale, list.reduce((s, f) => s + f.gross, 0)) : ""}</td>
                  <td className="px-4 py-1 text-right sm:px-5">{list.length > 1 ? money(locale, list.reduce((s, f) => s + f.net, 0)) : ""}</td>
                </tr>
                {list.map((f) => (
                  <tr key={`${f.isin}:${f.date}`} className="border-b border-stone-100 dark:border-stone-800">
                    <td className="px-4 py-1.5 whitespace-nowrap sm:px-5" title={f.basedOn ? v.basedOn(dateText(locale, f.basedOn)) : f.exDate ? v.announcedTitle(dateText(locale, f.exDate)) : undefined}>
                      {f.announced ? "" : "≈ "}
                      {dateText(locale, f.date)}
                      {f.announced && <span className="ml-1.5 rounded bg-brand-50 px-1 text-[11px] text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{v.announced}</span>}
                      {f.late && <span className="ml-1.5 rounded bg-amber-100 px-1 text-[11px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">{v.due}</span>}
                    </td>
                    <td className="max-w-56 px-2">
                      <p className="truncate" title={f.name}>{f.name}</p>
                    </td>
                    <td className="px-2 text-right">{sharesText(locale, f.shares)}</td>
                    <td className="px-2 text-right text-stone-500">{priceText(locale, f.perShare)}</td>
                    <td className="px-2 text-right">{money(locale, f.gross)}</td>
                    <td className="px-4 text-right font-medium sm:px-5">{money(locale, f.net)}</td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          <tbody>
            <tr className="font-semibold">
              <td className="px-4 py-2 sm:px-5" colSpan={4}>{v.total}</td>
              <td className="px-2 text-right">{money(locale, rows.reduce((s, f) => s + f.gross, 0))}</td>
              <td className="px-4 text-right sm:px-5">{money(locale, rows.reduce((s, f) => s + f.net, 0))}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-stone-500">{v.forecastNote}</p>
    </Card>
  );
}

function BySecurity({ data, year }: { data: PortfolioDashboardDto; year: string }) {
  const { t, locale } = useI18n();
  const v = t.budget.portfolios.dash.div;
  const prev = String(Number(year) - 1);
  const sums = new Map<string, { name: string; now: number; tax: number; before: number }>();
  for (const r of data.dividendRows) {
    const y = r.month.slice(0, 4);
    if (y !== year && y !== prev) continue;
    const s = sums.get(r.isin) ?? { name: r.name, now: 0, tax: 0, before: 0 };
    if (y === year) {
      s.now += r.amount;
      s.tax += r.tax;
    } else s.before += r.amount;
    sums.set(r.isin, s);
  }
  const list = [...sums].filter(([, s]) => s.now || s.before).sort((a, b) => b[1].now - a[1].now || b[1].before - a[1].before);
  const total = list.reduce((s, [, x]) => s + x.now, 0);
  const totalBefore = list.reduce((s, [, x]) => s + x.before, 0);
  const change = (now: number, before: number) => (before > 0 ? pct(locale, now / before - 1) : now > 0 ? v.new : "–");
  return (
    <Card title={v.bySecurity(year)} help={v.help.bySecurity}>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[30rem] text-sm tabular-nums">
          <thead className="text-xs text-stone-500">
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="px-4 py-2 text-left font-normal sm:px-5">{t.budget.portfolios.dash.position}</th>
              <th className="px-2 py-2 text-right font-normal">{year}</th>
              <th className="px-2 py-2 text-right font-normal">{prev}</th>
              <th className="px-2 py-2 text-right font-normal">{v.change}</th>
              <th className="px-4 py-2 text-right font-normal sm:px-5">{v.share}</th>
            </tr>
          </thead>
          <tbody>
            {list.map(([isin, s]) => (
              <tr key={isin} className="border-b border-stone-100 dark:border-stone-800">
                <td className="max-w-56 px-4 py-1.5 sm:px-5">
                  <p className="truncate" title={s.name}>{s.name}</p>
                  {s.tax > 0 && <p className="text-xs text-stone-500">{v.taxWithheld(money(locale, s.tax))}</p>}
                </td>
                <td className="px-2 text-right font-medium">{s.now ? money(locale, s.now) : "–"}</td>
                <td className="px-2 text-right text-stone-500">{s.before ? money(locale, s.before) : "–"}</td>
                <td className={`px-2 text-right ${s.before > 0 ? signed(s.now - s.before) : ""}`}>{change(s.now, s.before)}</td>
                <td className="px-4 text-right text-stone-500 sm:px-5">{total && s.now ? pct(locale, s.now / total, false) : "–"}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="px-4 py-2 sm:px-5">{v.total}</td>
              <td className="px-2 text-right">{money(locale, total)}</td>
              <td className="px-2 text-right text-stone-500">{money(locale, totalBefore)}</td>
              <td className={`px-2 text-right ${totalBefore > 0 ? signed(total - totalBefore) : ""}`}>{change(total, totalBefore)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      {year === data.asOf.slice(0, 4) && <p className="text-xs text-stone-500">{v.runningYear}</p>}
    </Card>
  );
}

