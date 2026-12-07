import { useQuery } from "@tanstack/react-query";
import {
  formatMoney,
  MICRO,
  niceScale,
  PORTFOLIO_TX_TYPES,
  type DashboardPositionDto,
  type PortfolioDashboardDto,
  type PortfolioDto,
  type PortfolioTxType,
} from "@trackalizer/shared";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Help, WithHelp } from "../components/Help.tsx";
import { PriceMeta } from "../components/PriceMeta.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { BUDGET, Donut } from "./BudgetPage.tsx";

export const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
export const pct = (locale: string, x: number, sign = true) =>
  `${sign && x > 0 ? "+" : ""}${x.toLocaleString(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
export const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
export const sharesText = (locale: string, micro: number) => (micro / MICRO).toLocaleString(locale, { maximumFractionDigits: 4 });
export const priceText = (locale: string, micro: number) => (micro / MICRO).toLocaleString(locale, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 3 });
export const signed = (x: number) => (x > 0 ? "text-brand-700 dark:text-brand-500" : x < 0 ? "text-red-600" : "");
/** Categorical slots (index.css `.viz`), in fixed order; more than eight fold into "others". */
export const SLOT = (i: number) => `var(--s${i + 1})`;
export const OTHER = "var(--s-other)";
export const VALUE_COLOR = "#0d9488";

export function useDashboard(portfolio: string) {
  return useQuery({ queryKey: [...BUDGET, "portfolios", "dashboard", portfolio], queryFn: () => api.portfolioDashboard(portfolio), placeholderData: (prev) => prev });
}

export function Card({ title, help, actions, children, className = "" }: { title?: string; help?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 space-y-3 ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center gap-2">
          {title && (
            <h2 className="flex flex-1 items-center gap-1.5 font-semibold">
              {title}
              {help && <Help>{help}</Help>}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

// ---------- overview ----------

export function DepotOverview({ portfolio }: { portfolio: string }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const { data, isLoading, error } = useDashboard(portfolio);
  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  if (!data || !data.series.length) return <p className="card text-sm text-stone-500">{d.empty}</p>;
  const h = d.help;
  const tile = (label: string, value: ReactNode, sub?: ReactNode, strong = false, help?: ReactNode) => (
    <div className="card py-3 sm:py-4">
      <p className="text-xs text-stone-500">
        <WithHelp label={label} help={help} />
      </p>
      <p className={`tabular-nums ${strong ? "text-2xl font-semibold" : "text-lg font-semibold"}`}>{value}</p>
      {sub && <p className="text-xs text-stone-500 tabular-nums">{sub}</p>}
    </div>
  );
  const opt = (x: number | null, f: (x: number) => string) => (x === null ? d.noData : f(x));
  return (
    <div className="viz space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 xl:grid-cols-8">
        <div className="col-span-2">{tile(d.value, money(locale, data.value), data.cash ? `+ ${d.cash} ${money(locale, data.cash)}` : undefined, true, h.value)}</div>
        {tile(d.invested, money(locale, data.cost), undefined, false, h.invested)}
        {tile(d.priceGain, <span className={signed(data.gain)}>{money(locale, data.gain)}</span>, data.gainPct === null ? undefined : pct(locale, data.gainPct), false, h.priceGain)}
        {tile(d.realized, <span className={signed(data.realized)}>{money(locale, data.realized)}</span>, undefined, false, h.realized)}
        {tile(d.dividends, money(locale, data.dividends), d.dividends12m(money(locale, data.dividends12m)), false, h.dividends)}
        {tile(d.feesTaxes, money(locale, -(data.fees + data.taxes)), `${money(locale, -data.fees)} · ${money(locale, -data.taxes)}`, false, h.feesTaxes)}
        {tile(d.totalReturn, <span className={signed(data.totalReturn)}>{money(locale, data.totalReturn)}</span>, undefined, false, h.totalReturn)}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {tile(d.irr, <span className={signed(data.irr ?? 0)}>{opt(data.irr, (x) => pct(locale, x))}</span>, undefined, false, h.irr)}
        {tile(d.twr, <span className={signed(data.twr ?? 0)}>{opt(data.twr, (x) => pct(locale, x))}</span>, undefined, false, h.twr)}
        {tile(d.volatility, opt(data.volatility, (x) => pct(locale, x, false)), undefined, false, h.volatility)}
      </div>
      <Development data={data} />
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Allocation data={data} />
        <TopFlop positions={data.positions} />
      </div>
    </div>
  );
}

type Range = "ytd" | "1y" | "3y" | "5y" | "max";

/** Value as a line over the invested capital as an area (€), or the time-weighted return (%). */
function Development({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const [range, setRange] = useState<Range>("max");
  const [mode, setMode] = useState<"eur" | "pct">("eur");
  const years = { "1y": 1, "3y": 3, "5y": 5 } as const;
  const start =
    range === "max" ? "" : range === "ytd" ? `${Number(data.asOf.slice(0, 4)) - 1}-12-31` : `${Number(data.asOf.slice(0, 4)) - years[range]}${data.asOf.slice(4, 7)}-00`;
  // The month end before the range starts the line
  const firstIn = data.series.findIndex((p) => p.date > start);
  const from = Math.max(0, firstIn - (start ? 1 : 0));
  const series = data.series.slice(from);
  const returns = data.monthlyReturns.slice(from);
  let index = 1;
  const points = series.map((p, i) => {
    if (i > 0) index *= 1 + (returns[i]?.r ?? 0);
    return { date: p.date, value: p.value, invested: p.invested, r: index - 1 };
  });
  return (
    <Card
      title={d.development}
      help={d.help.development}
      actions={
        <>
          <Segmented value={mode} options={[{ value: "eur", label: d.euro }, { value: "pct", label: d.percent }]} onChange={setMode} />
          <Segmented value={range} options={(["ytd", "1y", "3y", "5y", "max"] as Range[]).map((r) => ({ value: r, label: d.ranges[r] }))} onChange={setRange} />
        </>
      }
    >
      <AreaLineChart points={points} mode={mode} locale={locale} labels={{ value: d.value, invested: d.invested, gain: d.gainLabel, twr: d.twr }} />
          </Card>
  );
}

const AXIS = 64;
const PAD = 8;

function AreaLineChart({
  points,
  mode,
  locale,
  labels,
  height = 260,
}: {
  points: { date: string; value: number; invested: number; r: number }[];
  mode: "eur" | "pct";
  locale: string;
  labels: { value: string; invested: string; gain: string; twr: string };
  height?: number;
}) {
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
  if (points.length < 2) return <div ref={box} className="h-10" />;
  const eur = mode === "eur";
  const main = points.map((p) => (eur ? p.value / 100 : p.r));
  const scale = niceScale(eur ? [...main, ...points.map((p) => p.invested / 100)] : [0, ...main]);
  const plot = Math.max(width - AXIS, 1);
  const x = (i: number) => AXIS + PAD + (i / (points.length - 1)) * (plot - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - scale.min) / (scale.max - scale.min)) * (height - 2 * PAD - 18);
  const bottom = height - 18 - PAD;
  const line = main.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const area = eur ? `${x(0)},${bottom} ${points.map((p, i) => `${x(i)},${y(p.invested / 100)}`).join(" ")} ${x(points.length - 1)},${bottom}` : "";
  const tick = (v: number) =>
    eur ? new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(v) + " €" : v.toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 });
  const month = (date: string, long = false) => dayDate(date).toLocaleDateString(locale, long ? { month: "long", year: "numeric" } : { month: "short", year: "2-digit" });
  // About six labels along the x axis
  const every = Math.max(1, Math.ceil(points.length / 6));
  const sel = hover ?? null;
  const p = sel !== null ? points[sel] : undefined;

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((px - AXIS - PAD) / (plot - 2 * PAD)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  }

  return (
    <div ref={box} className="relative">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={labels.value} className="block touch-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          {scale.ticks.map((v) => (
            <g key={v}>
              <line x1={AXIS} x2={width} y1={y(v)} y2={y(v)} className={v === 0 && !eur ? "stroke-stone-400 dark:stroke-stone-600" : "stroke-stone-200 dark:stroke-stone-800"} />
              <text x={AXIS - 8} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-stone-500 text-[11px] tabular-nums">
                {tick(v)}
              </text>
            </g>
          ))}
          {points.map((pt, i) =>
            i % every === 0 || i === points.length - 1 ? (
              <text key={pt.date} x={x(i)} y={height - 4} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} className="fill-stone-500 text-[11px]">
                {month(pt.date)}
              </text>
            ) : null,
          )}
          {eur && <polygon points={area} className="fill-stone-400/20 stroke-stone-400 dark:fill-stone-500/20 dark:stroke-stone-500" strokeWidth={1.5} strokeLinejoin="round" />}
          <polyline points={line} fill="none" stroke={VALUE_COLOR} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {p && sel !== null && (
            <>
              <line x1={x(sel)} x2={x(sel)} y1={PAD} y2={bottom} className="stroke-stone-400 dark:stroke-stone-600" strokeDasharray="3 3" />
              <circle cx={x(sel)} cy={y(main[sel]!)} r={5} fill={VALUE_COLOR} strokeWidth={2} className="stroke-white dark:stroke-stone-900" />
            </>
          )}
        </svg>
      )}
      {p && sel !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 min-w-44 rounded-lg border border-stone-200 bg-white/95 px-3 py-2 text-xs shadow-sm dark:border-stone-700 dark:bg-stone-900/95"
          style={{ left: Math.min(Math.max(x(sel) + 12, AXIS), width - 190) }}
        >
          <p className="mb-1 font-medium">{sel === points.length - 1 ? dateText(locale, p.date) : month(p.date, true)}</p>
          {eur ? (
            <>
              <Row color={VALUE_COLOR} label={labels.value} value={money(locale, p.value)} />
              <Row color="#a8a29e" label={labels.invested} value={money(locale, p.invested)} />
              <Row label={labels.gain} value={<span className={signed(p.value - p.invested)}>{money(locale, p.value - p.invested)}</span>} />
            </>
          ) : (
            <Row color={VALUE_COLOR} label={labels.twr} value={<span className={signed(p.r)}>{pct(locale, p.r)}</span>} />
          )}
        </div>
      )}
    </div>
  );
}

export function Row({ color, label, value }: { color?: string; label: string; value: ReactNode }) {
  return (
    <p className="flex items-center gap-2">
      <span className="size-2 rounded-full" style={{ background: color ?? "transparent" }} />
      <span className="flex-1 text-stone-500">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </p>
  );
}

type AllocationBy = "position" | "kind" | "depot";

function Allocation({ data }: { data: PortfolioDashboardDto }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const [by, setBy] = useState<AllocationBy>("position");
  const [hover, setHover] = useState<string | null>(null);
  const slices = useMemo(() => {
    if (by === "position") {
      const top = data.positions.slice(0, data.positions.length > 8 ? 7 : 8);
      const rest = data.positions.slice(top.length);
      return [
        ...top.map((p, i) => ({ key: p.isin, label: p.name, value: p.value, color: SLOT(i) })),
        ...(rest.length ? [{ key: "others", label: d.others(rest.length), value: rest.reduce((s, p) => s + p.value, 0), color: OTHER }] : []),
      ];
    }
    if (by === "kind") {
      const sum = (k: string) => data.positions.filter((p) => p.kind === k).reduce((s, p) => s + p.value, 0);
      return [
        { key: "etf", label: d.kinds.etf, value: sum("etf"), color: SLOT(0) },
        { key: "stock", label: d.kinds.stock, value: sum("stock"), color: SLOT(1) },
        { key: "cash", label: d.kinds.cash, value: data.cash, color: SLOT(2) },
      ].filter((x) => x.value > 0);
    }
    const last = data.series.length - 1;
    return data.portfolios.map((p, i) => ({ key: p.id, label: p.name, value: data.depotSeries.find((s) => s.id === p.id)?.values[last] ?? 0, color: SLOT(i) }));
  }, [by, data, d]);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const shown = slices.find((x) => x.key === hover);
  return (
    <Card title={d.allocation} help={d.help.allocation} actions={<Segmented value={by} options={(["position", "kind", "depot"] as AllocationBy[]).map((v) => ({ value: v, label: d.allocationBy[v] }))} onChange={setBy} />}>
      <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[13rem_minmax(0,1fr)]">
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
    </Card>
  );
}

function TopFlop({ positions }: { positions: DashboardPositionDto[] }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const ranked = positions.filter((p) => p.gainPct !== null && p.price !== null).sort((a, b) => b.gainPct! - a.gainPct!);
  const n = Math.min(3, Math.floor(ranked.length / 2) || ranked.length);
  const list = (items: DashboardPositionDto[]) => (
    <ul className="divide-y divide-stone-100 dark:divide-stone-800">
      {items.map((p) => (
        <li key={p.isin} className="flex items-center gap-2 py-1.5 text-sm">
          <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
          <span className={`tabular-nums ${signed(p.gainPct!)}`}>{pct(locale, p.gainPct!)}</span>
          <span className={`w-24 text-right text-xs tabular-nums ${signed(p.gain)}`}>{money(locale, p.gain)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <Card title={d.topFlop} help={d.help.topFlop} actions={<span className="text-xs text-stone-500">{d.sinceBuy}</span>}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <div>
          <p className="text-xs font-medium text-stone-500">{d.top}</p>
          {list(ranked.slice(0, n))}
        </div>
        <div>
          <p className="text-xs font-medium text-stone-500">{d.flop}</p>
          {list(ranked.slice(-n).reverse())}
        </div>
      </div>
    </Card>
  );
}

// ---------- positions ----------

export function DepotPositions({ portfolio }: { portfolio: string }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const { data, isLoading, error } = useDashboard(portfolio);
  const [kind, setKind] = useState<"all" | "etf" | "stock">("all");
  const [sort, setSort] = useState<"value" | "gain" | "name">("value");
  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  if (!data || !data.positions.length) return <p className="card text-sm text-stone-500">{d.empty}</p>;
  const depotName = new Map(data.portfolios.map((p) => [p.id, p.name]));
  const rows = data.positions
    .filter((p) => kind === "all" || p.kind === kind)
    .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "gain" ? (b.gainPct ?? -9) - (a.gainPct ?? -9) : b.value - a.value));
  const maxWeight = Math.max(...data.positions.map((p) => p.weight), 0.0001);
  return (
    <div className="viz space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={kind} options={[{ value: "all", label: d.all }, { value: "etf", label: d.kinds.etf }, { value: "stock", label: d.kinds.stock }]} onChange={setKind} />
        <div className="ml-auto">
          <Segmented value={sort} options={(["value", "gain", "name"] as const).map((v) => ({ value: v, label: d.sort[v] }))} onChange={setSort} />
        </div>
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="text-xs text-stone-500">
            <tr className="border-b border-stone-200 dark:border-stone-800">
              <th className="px-4 py-2 text-left font-normal">{d.position}</th>
              <th className="px-2 py-2 text-right font-normal">{d.shares}</th>
              <th className="px-2 py-2 text-right font-normal"><WithHelp label={d.price} help={d.help.col.price} /></th>
              <th className="px-2 py-2 text-right font-normal">{d.value}</th>
              <th className="px-2 py-2 text-right font-normal"><WithHelp label={d.cost} help={d.help.col.cost} /></th>
              <th className="px-2 py-2 text-right font-normal"><WithHelp label={d.gain} help={d.help.col.gain} /></th>
              <th className="px-2 py-2 text-left font-normal"><WithHelp label={d.weight} help={d.help.col.weight} /></th>
              <th className="px-4 py-2 text-right font-normal"><WithHelp label={d.dividends} help={d.help.col.dividends} /></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.isin} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                <td className="max-w-72 px-4 py-2">
                  <p className="truncate font-medium" title={p.name}>{p.name}</p>
                  <p className="text-xs text-stone-500">
                    {[d.kinds[p.kind], p.isin, data.portfolios.length > 1 ? p.portfolios.map((id) => depotName.get(id)).join(", ") : null].filter(Boolean).join(" · ")}
                  </p>
                </td>
                <td className="px-2 text-right tabular-nums">{sharesText(locale, p.shares)}</td>
                <td className="px-2 text-right tabular-nums" title={p.price === null ? d.noPrice : undefined}>
                  {p.price === null ? "–" : priceText(locale, p.price)}
                  <PriceMeta date={p.priceDate} source={p.priceSource} check={p.priceCheck} />
                </td>
                <td className="px-2 text-right font-medium tabular-nums">{money(locale, p.value)}</td>
                <td className="px-2 text-right tabular-nums">{money(locale, p.cost)}</td>
                <td className={`px-2 text-right tabular-nums ${signed(p.gain)}`}>
                  {money(locale, p.gain)}
                  {p.gainPct !== null && <p className="text-xs">{pct(locale, p.gainPct)}</p>}
                </td>
                <td className="px-2">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-20 rounded-full bg-stone-100 dark:bg-stone-800">
                      <div className="h-1.5 rounded-full" style={{ width: `${(p.weight / maxWeight) * 100}%`, background: SLOT(0) }} />
                    </div>
                    <span className="text-xs tabular-nums">{pct(locale, p.weight, false)}</span>
                  </div>
                </td>
                <td className="px-4 text-right tabular-nums">{p.dividends ? money(locale, p.dividends) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.closed.length > 0 && (
        <details className="card text-sm">
          <summary className="cursor-pointer text-stone-500">{d.closed(data.closed.length)}</summary>
          <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
            {data.closed.map((p) => (
              <li key={p.isin} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 truncate">
                  {p.name} <span className="text-xs text-stone-500">{p.isin}</span>
                </span>
                {p.dividends !== 0 && <span className="text-xs text-stone-500">{d.dividends} {money(locale, p.dividends)}</span>}
                <span className={`tabular-nums ${signed(p.realized)}`}>{money(locale, p.realized)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------- transactions ----------

const BADGE: Record<PortfolioTxType, string> = {
  buy: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300",
  sell: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  dividend: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
  fee: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
  deposit: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  withdrawal: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  corporate: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300",
  transfer: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  snapshot: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
};
const PAGE = 100;

export function DepotTransactions({ portfolio, depots }: { portfolio: string; depots: PortfolioDto[] }) {
  const { t, locale } = useI18n();
  const d = t.budget.portfolios.dash;
  const { data = [], isLoading, error } = useQuery({ queryKey: [...BUDGET, "portfolios", "transactions", portfolio], queryFn: () => api.portfolioTransactions(portfolio) });
  const [type, setType] = useState<PortfolioTxType | "">("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const names = new Map(depots.map((x) => [x.id, x.name]));
  const needle = q.trim().toLocaleLowerCase(locale);
  const rows = data.filter((x) => (!type || x.type === type) && (!needle || `${x.name} ${x.isin ?? ""}`.toLocaleLowerCase(locale).includes(needle)));
  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={type} aria-label={d.allTypes} onChange={(e) => setType(e.target.value as PortfolioTxType | "")}>
          <option value="">{d.allTypes}</option>
          {PORTFOLIO_TX_TYPES.filter((x) => data.some((r) => r.type === x)).map((x) => (
            <option key={x} value={x}>{d.txTypes[x]}</option>
          ))}
        </select>
        <input className="input w-auto min-w-56 flex-1" type="search" value={q} placeholder={d.search} aria-label={d.search} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!rows.length ? (
        <p className="card text-sm text-stone-500">{d.noTransactions}</p>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[46rem] text-sm">
            <thead className="text-xs text-stone-500">
              <tr className="border-b border-stone-200 dark:border-stone-800">
                <th className="px-4 py-2 text-left font-normal">{d.date}</th>
                <th className="px-2 py-2 text-left font-normal">{d.position}</th>
                {depots.length > 1 && <th className="px-2 py-2 text-left font-normal">{d.depot}</th>}
                <th className="px-2 py-2 text-right font-normal">{d.shares} × {d.price}</th>
                <th className="px-2 py-2 text-right font-normal">{d.fee}</th>
                <th className="px-2 py-2 text-right font-normal">{d.tax}</th>
                <th className="px-4 py-2 text-right font-normal"><WithHelp label={d.amount} help={d.help.col.amount} /></th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((x) => (
                <tr key={x.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="px-4 py-2 align-top">
                    <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${BADGE[x.type]}`}>{d.txTypes[x.type]}</span>
                    <p className="text-xs text-stone-500 tabular-nums">{dateText(locale, x.date)}</p>
                  </td>
                  <td className="max-w-72 px-2 py-2 align-top">
                    <p className="truncate" title={x.name}>{x.name || "–"}</p>
                    <p className="text-xs text-stone-500">{[x.isin, x.id.startsWith("giro:") ? d.fromGiro : null].filter(Boolean).join(" · ")}</p>
                  </td>
                  {depots.length > 1 && <td className="px-2 py-2 align-top text-stone-500">{names.get(x.portfolioId)}</td>}
                  <td className="px-2 py-2 text-right align-top tabular-nums">
                    {x.shares ? `${sharesText(locale, Math.abs(x.shares))}${x.price ? ` × ${priceText(locale, x.price)}` : ""}` : "–"}
                  </td>
                  <td className="px-2 py-2 text-right align-top tabular-nums">{x.fee ? money(locale, -x.fee) : "–"}</td>
                  <td className="px-2 py-2 text-right align-top tabular-nums">{x.tax ? money(locale, -x.tax) : "–"}</td>
                  <td className={`px-4 py-2 text-right align-top font-medium tabular-nums ${x.type === "dividend" || x.type === "fee" ? signed(x.amount) : ""}`}>{x.amount ? money(locale, x.amount) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > limit && (
        <button className="btn-secondary" onClick={() => setLimit(limit + PAGE)}>
          {d.more(Math.min(PAGE, rows.length - limit))}
        </button>
      )}
    </div>
  );
}
