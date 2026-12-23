import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import {
  accountsByKind,
  BUDGET_ACCOUNT_KINDS,
  BUDGET_DIRECTIONS,
  DATE_FORMATS,
  formatMoney,
  moneyInputValue,
  budgetFlow,
  budgetPeriod,
  endingSoon,
  FLOW_COLORS,
  FLOW_PALETTE,
  flowColors,
  linkColor,
  parseMoney,
  pathLinks,
  periodQuery,
  FLOW_TREE_COLUMN,
  sankeyLayout,
  spreadLabels,
  shiftMonth,
  suggestRuleText,
  stationNamed,
  cardPayment,
  type VehicleDto,
  type BudgetAccountDto,
  type BudgetAccountKind,
  type BudgetBookingDto,
  type BudgetCategoryDto,
  type BudgetDirection,
  type BookingSourceBankDto,
  type BudgetImportResultDto,
  type BudgetPeriodDto,
  type BudgetSpan,
  type BudgetRuleDto,
  type BudgetRuleSuggestionDto,
  type CsvMapping,
  type DateFormat,
} from "@trackalizer/shared";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { BankStatementsDialog } from "../components/BankStatementsDialog.tsx";
import { BookingSourceDialog } from "../components/BookingSourceDialog.tsx";
import { LimitAlerts } from "./BudgetLimitsPage.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { Segmented } from "../components/Segmented.tsx";
import type { Messages } from "../i18n/de.ts";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";
import { dayDate } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";

export const BUDGET = ["budget"] as const;
const thisMonth = () => today().slice(0, 7);
const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
const monthLabel = (locale: string, month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
const amountClass = (cents: number) => (cents > 0 ? "text-brand-700 dark:text-brand-500" : "");

const TABS: { key: keyof Messages["budget"]["tabs"]; to: string; icon: IconName; exact?: boolean }[] = [
  { key: "overview", to: "/finance", icon: "monitoring", exact: true },
  { key: "bookings", to: "/finance/bookings", icon: "receipt_long" },
  { key: "limits", to: "/finance/limits", icon: "speed" },
  { key: "accounts", to: "/finance/accounts", icon: "account_balance" },
  { key: "assets", to: "/finance/assets", icon: "real_estate_agent" },
  { key: "contracts", to: "/finance/contracts", icon: "contract" },
  { key: "pensions", to: "/finance/pensions", icon: "elderly" },
  { key: "portfolios", to: "/finance/portfolios", icon: "candlestick_chart" },
  { key: "categories", to: "/finance/categories", icon: "category" },
  { key: "rules", to: "/finance/rules", icon: "rule" },
];

/**
 * Where the user was in the budget, kept while the app runs: the month (shared by overview and
 * bookings), the overview's span and the bookings' filters – so switching tabs comes back there.
 */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const remembered: { month?: string; span?: string; bookings: { account?: string; category?: string; q?: string } } = { bookings: {} };

function BudgetTabs() {
  const { t } = useI18n();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useSearch({ strict: false }) as { month?: string; span?: string; account?: string; category?: string; q?: string };
  if (pathname === "/finance" || pathname === "/finance/bookings" || pathname === "/finance/limits") remembered.month = search.month;
  if (pathname === "/finance") remembered.span = search.span;
  if (pathname === "/finance/bookings") remembered.bookings = { account: search.account, category: search.category, q: search.q };
  // "all" (every month) exists only for the bookings; overview and limits show one month
  const month = remembered.month && remembered.month !== "all" ? { month: remembered.month } : {};
  const bookingsMonth = remembered.month ? { month: remembered.month } : {};
  const searchFor = (to: string) =>
    to === "/finance" ? { ...month, ...(remembered.span ? { span: remembered.span } : {}) } : to === "/finance/limits" ? month : to === "/finance/bookings" ? { ...bookingsMonth, ...Object.fromEntries(Object.entries(remembered.bookings).filter(([, v]) => v)) } : {};
  return (
    <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-stone-200 dark:border-stone-800" aria-label={t.overview.areas.budget}>
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          to={tab.to}
          search={searchFor(tab.to) as never}
          activeOptions={{ exact: tab.exact, includeSearch: false }}
          className="-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
          activeProps={{ className: "!border-brand-600 font-semibold !text-brand-700 dark:!text-brand-500" }}
        >
          <Icon name={tab.icon} className="size-4" />
          {t.budget.tabs[tab.key]}
        </Link>
      ))}
    </nav>
  );
}

/** Categories with display names ("Food › Groceries") and a lookup. */
export function useCategories() {
  const { t } = useI18n();
  const { data = [] } = useQuery({ queryKey: [...BUDGET, "categories"], queryFn: api.budgetCategories });
  return useMemo(() => {
    const name = (c: BudgetCategoryDto) => c.name ?? (c.preset ? t.budget.presets[c.preset] : "?");
    const byId = new Map(data.map((c) => [c.id, c]));
    const tops = data.filter((c) => !c.parentId);
    const children = (id: string) => data.filter((c) => c.parentId === id);
    const label = (id: string | null) => {
      const c = id ? byId.get(id) : undefined;
      if (!c) return null;
      const parent = c.parentId ? byId.get(c.parentId) : undefined;
      return parent ? `${name(parent)} › ${name(c)}` : name(c);
    };
    const topOf = (id: string | null) => {
      const c = id ? byId.get(id) : undefined;
      return c ? (c.parentId ?? c.id) : null;
    };
    return { list: data, byId, tops, children, name, label, topOf };
  }, [data, t]);
}
export type Categories = ReturnType<typeof useCategories>;

/** Value of the "transfer" choice in a split part's select. */
const TRANSFER = "__transfer";

export function CategorySelect({
  value,
  onChange,
  categories,
  id,
  allowNone = true,
  transfer = false,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  categories: Categories;
  id?: string;
  allowNone?: boolean;
  /** Offers "transfer" (value `TRANSFER`) too. */
  transfer?: boolean;
}) {
  const { t } = useI18n();
  return (
    <select id={id} className="input" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      {allowNone && <option value="">{t.budget.none}</option>}
      {transfer && <option value={TRANSFER}>{t.budget.transferShort}</option>}
      {categories.tops.map((top) => (
        <optgroup key={top.id} label={categories.name(top)}>
          <option value={top.id}>{categories.name(top)}</option>
          {categories.children(top.id).map((c) => (
            <option key={c.id} value={c.id}>
              {" "}
              {categories.name(c)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Month arrows; for a quarter or year they step and show those. */
export function MonthNav({ month, onChange, span = "month" }: { month: string; onChange: (m: string) => void; span?: BudgetSpan }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const step = span === "year" ? 12 : span === "quarter" ? 3 : 1;
  const key = (m: string) => periodQuery(budgetPeriod(span, m));
  const current = key(month) === key(thisMonth());
  return (
    <div className="flex items-center gap-2">
      <button className="btn-secondary px-3" aria-label={b.previousPeriod[span]} onClick={() => onChange(shiftMonth(month, -step))}>
        <Icon name="chevron_left" />
      </button>
      <PeriodPicker month={month} span={span} onChange={onChange} />
      {!current && (
        <button className="btn-secondary" onClick={() => onChange(thisMonth())}>
          {b.currentPeriod[span]}
        </button>
      )}
      <button className="btn-secondary px-3" aria-label={b.nextPeriod[span]} onClick={() => onChange(shiftMonth(month, step))}>
        <Icon name="chevron_right" />
      </button>
    </div>
  );
}

/** The period's name; a click opens a picker to jump to any month, quarter or year. */
function PeriodPicker({ month, span, onChange }: { month: string; span: BudgetSpan; onChange: (m: string) => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const box = useRef<HTMLDivElement>(null);
  const now = thisMonth();
  const nowYear = Number(now.slice(0, 4));
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "pointerdown" && box.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  const pick = (m: string) => {
    onChange(m);
    setOpen(false);
  };
  const cell = (active: boolean, future: boolean) =>
    `rounded-lg px-2 py-2 text-sm ${active ? "bg-brand-700 font-semibold text-white" : future ? "text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800" : "hover:bg-stone-100 dark:hover:bg-stone-800"}`;
  const selectedYear = Number(month.slice(0, 4));
  return (
    <div ref={box} className="relative flex flex-1 justify-center">
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold hover:bg-stone-100 dark:hover:bg-stone-800"
        aria-expanded={open}
        aria-label={b.jumpTo}
        title={b.jumpTo}
        onClick={() => {
          setYear(selectedYear);
          setOpen(!open);
        }}
      >
        {periodLabel(locale, b, span, month)}
        <Icon name={open ? "expand_less" : "expand_more"} className="size-4 text-stone-500" />
      </button>
      {open && (
        <div className="absolute top-full z-30 mt-1 w-72 rounded-xl border border-stone-200 bg-white p-3 shadow-lg dark:border-stone-700 dark:bg-stone-900">
          {span === "year" ? (
            <div className="grid max-h-64 grid-cols-4 gap-1 overflow-y-auto">
              {Array.from({ length: 30 }, (_, i) => nowYear - i).map((y) => (
                <button key={y} type="button" className={cell(y === selectedYear, false)} onClick={() => pick(`${y}-${month.slice(5, 7)}`)}>
                  {y}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center gap-2">
                <button type="button" className="btn-secondary px-2 py-1" aria-label={b.previousPeriod.year} onClick={() => setYear(year - 1)}>
                  <Icon name="chevron_left" className="size-4" />
                </button>
                <select className="input flex-1 py-1 text-center font-semibold" value={year} aria-label={b.flowYear} onChange={(e) => setYear(Number(e.target.value))}>
                  {Array.from({ length: 30 }, (_, i) => nowYear + 1 - i).map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <button type="button" className="btn-secondary px-2 py-1" aria-label={b.nextPeriod.year} onClick={() => setYear(year + 1)}>
                  <Icon name="chevron_right" className="size-4" />
                </button>
              </div>
              {span === "quarter" ? (
                <div className="grid grid-cols-2 gap-1">
                  {[1, 2, 3, 4].map((q) => {
                    const m = `${year}-${String(q * 3 - 2).padStart(2, "0")}`;
                    const active = year === selectedYear && Math.ceil(Number(month.slice(5, 7)) / 3) === q;
                    return (
                      <button key={q} type="button" className={cell(active, m > now)} onClick={() => pick(m)}>
                        {b.quarterLabel(q, String(year))}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1">
                  {Array.from({ length: 12 }, (_, i) => {
                    const m = `${year}-${String(i + 1).padStart(2, "0")}`;
                    return (
                      <button key={m} type="button" className={cell(m === month, m > now)} onClick={() => pick(m)}>
                        {new Date(2000, i, 1).toLocaleDateString(locale, { month: "short" })}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** "November 2026", "4. Quartal 2026" or "2026". */
const periodLabel = (locale: string, b: Messages["budget"], span: BudgetSpan, month: string) =>
  span === "year" ? month.slice(0, 4) : span === "quarter" ? b.quarterLabel(Math.ceil(Number(month.slice(5, 7)) / 3), month.slice(0, 4)) : monthLabel(locale, month);

export function Frame({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.budget.title}</h1>
      <BudgetTabs />
      {children}
    </div>
  );
}

// ---------- Overview ----------

/** Width of an element, following resizes. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

type Flow = ReturnType<typeof budgetFlow>;

/** Filter value of the bookings behind "invested" (transfers out of the everyday accounts). */
const INVESTED = "invested";

/** Sankey of the period: income → budget → expenses by top category → subcategories. */
function MoneyFlow({ flow, colors, title, onPick }: { flow: Flow; colors: Map<string, string>; title: string; onPick: (categoryId: string | null) => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const [ref, available] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const columns = Math.max(0, ...flow.nodes.map((n) => n.column + 1));
  const rows = Math.max(1, flow.rows, flow.nodes.filter((n) => n.column === 0).length);
  // Proportions like the app's: not wider than ~1000 px (wide screens stretched the bands into flat
  // blocks), and the height grows with the width; centred in the card, scrolls when narrower
  const width = Math.min(Math.max(available, 820), 1000);
  const height = Math.max(380, rows * 46, Math.round(width * 0.42));
  const nodeWidth = 12;
  const layout = available > 0 ? sankeyLayout(flow.nodes, flow.links, { width, height, nodeWidth, gap: 8, maxGap: 30, marginLeft: 160, marginRight: 210, tree: { column: FLOW_TREE_COLUMN, slot: 24 } }) : null;
  // On hover the path through the node lights up, the rest fades
  const lit = hover && layout ? pathLinks(layout.links, hover, "middle") : null;
  const litNodes = lit ? new Set([hover, ...[...lit].flatMap((l) => [l.source, l.target])]) : null;
  const meta = new Map(flow.nodes.map((n) => [n.key, n]));
  // Labels: first column left of its nodes, the others right; moved apart so none overlap
  const labels = layout
    ? Array.from({ length: columns }, (_, c) => {
        const nodes = layout.nodes.filter((n) => n.column === c);
        const ys = spreadLabels(nodes.map((n) => n.y + n.height / 2), 32, 16, height - 16);
        return nodes.map((n, i) => ({ n, y: ys[i]! }));
      }).flat()
    : [];
  // What a click opens; the budget itself, the surplus and savings have no bookings of their own
  const target = (key: string) => (meta.get(key)?.kind === "invested" ? INVESTED : meta.get(key)?.categoryId);
  const pick = (key: string) => {
    const id = target(key);
    if (id !== undefined) onPick(id);
  };
  const cursor = (key: string) => (target(key) === undefined ? "" : "cursor-pointer");
  const halo = "stroke-white dark:stroke-stone-900 [paint-order:stroke] [stroke-linejoin:round]";

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">
        {b.flow} · {title}
      </h2>
      <div ref={ref} className="w-full overflow-x-auto">
        {!flow.total ? (
          <p className="text-sm text-stone-500">{b.noBookings}</p>
        ) : (
          layout && (
            <svg width={width} height={height} role="img" aria-label={b.flow} className="mx-auto block" onMouseLeave={() => setHover(null)}>
              {layout.links.map((l) => {
                const key = l.target === "middle" ? l.source : l.target;
                return (
                  <path
                    key={`${l.source}>${l.target}`}
                    d={l.path}
                    fill={linkColor(colors, l)}
                    opacity={lit ? (lit.has(l) ? 0.75 : 0.1) : 0.35}
                    className={`${cursor(key)} transition-opacity`}
                    onMouseEnter={() => setHover(key)}
                    onClick={() => pick(key)}
                  >
                    <title>{`${meta.get(key)!.label}: ${money(locale, l.value)}`}</title>
                  </path>
                );
              })}
              {layout.nodes.map((n) => (
                <rect
                  key={n.key}
                  x={n.x}
                  y={n.y}
                  width={nodeWidth}
                  height={Math.max(2, n.height)}
                  rx={2}
                  fill={colors.get(n.key)}
                  opacity={litNodes && !litNodes.has(n.key) ? 0.3 : 1}
                  className={`${cursor(n.key)} transition-opacity`}
                  onMouseEnter={() => setHover(n.key)}
                  onClick={() => pick(n.key)}
                >
                  <title>{`${n.label}: ${money(locale, n.value)}`}</title>
                </rect>
              ))}
              {labels.map(({ n, y }) => {
                const left = n.column === 0;
                const x = left ? n.x - 8 : n.x + nodeWidth + 8;
                return (
                  <g key={n.key} className={`${cursor(n.key)} transition-opacity`} opacity={litNodes && !litNodes.has(n.key) ? 0.35 : 1} onMouseEnter={() => setHover(n.key)} onClick={() => pick(n.key)}>
                    {Math.abs(y - (n.y + n.height / 2)) > 6 && (
                      <line x1={left ? n.x : n.x + nodeWidth} y1={n.y + n.height / 2} x2={left ? x + 4 : x - 4} y2={y} className="stroke-stone-400 dark:stroke-stone-600" strokeWidth={1} />
                    )}
                    <text x={x} y={y} textAnchor={left ? "end" : "start"} strokeWidth={4} className={halo}>
                      <tspan x={x} dy="-0.2em" className="fill-stone-800 text-xs font-medium dark:fill-stone-100">
                        {n.label}
                      </tspan>
                      <tspan x={x} dy="1.2em" className="fill-stone-500 text-[11px] tabular-nums dark:fill-stone-400">
                        {money(locale, n.value)} · {percent(locale, meta.get(n.key)!.share)}
                      </tspan>
                    </text>
                  </g>
                );
              })}
            </svg>
          )
        )}
      </div>
    </section>
  );
}

const percent = (locale: string, share: number) => share.toLocaleString(locale, { style: "percent", maximumFractionDigits: Math.abs(share) < 0.1 ? 1 : 0 });

/** Ring chart: slices as dashes of one circle each; `active` highlights one (hover). */
export function Donut({ slices, center, sub, active, onHover }: { slices: { key: string; value: number; color: string }[]; center: string; sub: string; active: string | null; onHover: (key: string | null) => void }) {
  const r = 70;
  const length = 2 * Math.PI * r;
  const total = slices.reduce((a, x) => a + x.value, 0);
  let offset = 0;
  return (
    <svg viewBox="0 0 180 180" className="mx-auto block w-full max-w-56" role="img" aria-label={`${sub}: ${center}`} onMouseLeave={() => onHover(null)}>
      <g transform="rotate(-90 90 90)">
        {total > 0 &&
          slices.map((x) => {
            const dash = (x.value / total) * length;
            const el = (
              <circle
                key={x.key}
                cx={90}
                cy={90}
                r={r}
                fill="none"
                stroke={x.color}
                strokeWidth={active === x.key ? 28 : 22}
                strokeDasharray={`${dash} ${length - dash}`}
                strokeDashoffset={-offset}
                opacity={active && active !== x.key ? 0.35 : 1}
                className="cursor-pointer transition-all"
                onMouseEnter={() => onHover(x.key)}
              />
            );
            offset += dash;
            return el;
          })}
      </g>
      <text x={90} y={86} textAnchor="middle" className="fill-stone-900 text-[15px] font-semibold tabular-nums dark:fill-stone-100">
        {center}
      </text>
      <text x={90} y={104} textAnchor="middle" className="fill-stone-500 text-[11px]">
        {sub.length > 26 ? `${sub.slice(0, 25)}…` : sub}
      </text>
    </svg>
  );
}

/** Expenses or income of the period per top category: list (expandable) and ring chart. */
function CategoryBreakdown({ period, colors, categories, bookingsLink }: { period: BudgetPeriodDto; colors: Map<string, string>; categories: Categories; bookingsLink: (categoryId: string | null) => { to: "/finance/bookings"; search: { month: string; span?: string; category: string } } }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const [side, setSide] = useState<"out" | "in">("out");
  const [unit, setUnit] = useState<"eur" | "pct">("eur");
  const [open, setOpen] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const groups = new Map<string, { amount: number; count: number; parts: { id: string | null; amount: number; count: number }[] }>();
  for (const c of period.categories) {
    const top = categories.topOf(c.categoryId) ?? "none";
    const g = groups.get(top) ?? { amount: 0, count: 0, parts: [] };
    g.amount += c.amount;
    g.count += c.count;
    g.parts.push({ id: c.categoryId, amount: c.amount, count: c.count });
    groups.set(top, g);
  }
  const sign = side === "out" ? -1 : 1;
  const list = [...groups].filter(([, g]) => g.amount * sign > 0).sort((x, y) => y[1].amount * sign - x[1].amount * sign);
  const total = list.reduce((a, [, g]) => a + g.amount, 0);
  const color = (top: string, i: number) => (side === "out" ? (colors.get(`out:${top === "none" ? null : top}`) ?? FLOW_COLORS.uncategorised) : top === "none" ? FLOW_COLORS.uncategorised : FLOW_PALETTE[i % FLOW_PALETTE.length]!);
  const value = (amount: number) => (unit === "pct" ? percent(locale, total ? amount / total : 0) : money(locale, amount));
  const name = (id: string | null) => (id ? categories.name(categories.byId.get(id)!) : b.uncategorisedShort);
  const hovered = hover ? list.find(([top]) => top === hover)?.[1] : undefined;

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 font-semibold">{b.categoriesTitle}</h2>
        <Segmented value={side} options={[{ value: "out", label: b.expenses }, { value: "in", label: b.income }]} onChange={setSide} />
        <Segmented value={unit} options={[{ value: "eur", label: "€" }, { value: "pct", label: "%" }]} onChange={setUnit} />
      </div>
      {!list.length ? (
        <p className="text-sm text-stone-500">{b.noBookings}</p>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-[1fr_14rem]">
          <ul className="space-y-1 sm:order-first">
            <li className="flex gap-2 border-b border-stone-200 pb-1 text-sm font-semibold dark:border-stone-800">
              <span className="flex-1">{side === "out" ? b.expensesTotal : b.incomeTotal} ({list.reduce((a, [, g]) => a + g.count, 0)})</span>
              <span className="tabular-nums">{money(locale, total)}</span>
            </li>
            {list.map(([top, g], i) => (
              <li key={top} onMouseEnter={() => setHover(top)} onMouseLeave={() => setHover(null)}>
                <button className={`flex w-full items-center gap-2 rounded px-1 py-1 text-left text-sm ${hover === top ? "bg-stone-100 dark:bg-stone-800" : ""}`} onClick={() => setOpen(open === top ? null : top)} aria-expanded={open === top}>
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: color(top, i) }} />
                  <span className="flex-1 truncate font-medium">
                    {top === "none" ? b.uncategorisedShort : categories.label(top)} <span className="font-normal text-stone-500">({g.count})</span>
                  </span>
                  <span className={`tabular-nums ${amountClass(g.amount)}`}>{value(g.amount)}</span>
                  <Icon name={open === top ? "expand_less" : "expand_more"} className="size-4 text-stone-400" />
                </button>
                {open === top && (
                  <ul className="mb-1 space-y-0.5 pl-5 text-sm">
                    {g.parts
                      .sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount))
                      .map((p) => (
                        <li key={p.id ?? "none"}>
                          <Link {...bookingsLink(p.id)} className="flex gap-2 hover:underline">
                            <span className="flex-1 truncate text-stone-600 dark:text-stone-300">
                              {p.id === top && g.parts.length > 1 ? `${name(p.id)} ${b.flowGeneral}` : name(p.id)} ({p.count})
                            </span>
                            <span className={`tabular-nums ${amountClass(p.amount)}`}>{value(p.amount)}</span>
                          </Link>
                        </li>
                      ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <Donut
            slices={list.map(([top, g], i) => ({ key: top, value: Math.abs(g.amount), color: color(top, i) }))}
            active={hovered ? hover : null}
            onHover={setHover}
            center={hovered ? value(hovered.amount) : money(locale, total)}
            sub={hovered ? `${hover === "none" ? b.uncategorisedShort : categories.label(hover)} · ${unit === "pct" ? money(locale, hovered.amount) : percent(locale, total ? hovered.amount / total : 0)}` : side === "out" ? b.expensesTotal : b.incomeTotal}
          />
        </div>
      )}
    </section>
  );
}

export function BudgetPage() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const search = useSearch({ strict: false }) as { month?: string; span?: string };
  const navigate = useNavigate();
  const month = search.month && MONTH.test(search.month) ? search.month : thisMonth();
  const span: BudgetSpan = search.span === "year" || search.span === "quarter" ? search.span : "month";
  const go = (m: string, s: BudgetSpan) => void navigate({ to: "/finance", search: { ...(m === thisMonth() ? {} : { month: m }), ...(s !== "month" ? { span: s } : {}) } });
  const setMonth = (m: string) => go(m, span);
  const [historyMonths, setHistoryMonths] = useState<"12" | "24">("12");
  const worth = useQuery({ queryKey: [...BUDGET, "networth", "now"], queryFn: () => api.budgetNetWorth(thisMonth(), 1) }).data?.current;
  const { data, error } = useQuery({ queryKey: [...BUDGET, "month", month, historyMonths], queryFn: () => api.budgetMonth(month, Number(historyMonths)), placeholderData: (prev) => prev });
  const selected = budgetPeriod(span, month);
  const period = useQuery({ queryKey: [...BUDGET, "period", periodQuery(selected)], queryFn: () => api.budgetPeriod(selected) });
  const categories = useCategories();

  if (error ?? period.error) return <Frame><p className="text-sm text-red-600">{errorText(t, error ?? period.error)}</p></Frame>;
  if (!data || !period.data) return <Frame><p className="text-sm text-stone-500">{t.common.loading}</p></Frame>;
  const active = data.accounts.filter((a) => !a.archived);
  if (!data.accounts.length) {
    return (
      <Frame>
        <div className="card space-y-3">
          <p className="text-sm text-stone-500">{b.noAccounts}</p>
          <Link to="/finance/accounts" className="btn-primary inline-flex">
            <Icon name="add" className="size-4" />
            {b.addAccount}
          </Link>
        </div>
      </Frame>
    );
  }

  const p = period.data;
  const flow = budgetFlow(
    p.categories,
    categories.list,
    categories.name,
    { middle: b.flowMiddle, surplus: b.flowSurplus, invested: b.flowInvested, deficit: b.flowDeficit, uncategorised: b.uncategorisedShort, general: b.flowGeneral },
    p.invested,
  );
  const colors = flowColors(flow);
  const maxHistory = Math.max(1, ...data.history.flatMap((h) => [h.income, -h.expenses]));
  const bookingsLink = (categoryId: string | null) => ({ to: "/finance/bookings" as const, search: { month, ...(span !== "month" ? { span } : {}), category: categoryId ?? "none" } });
  const net = p.income + p.expenses;

  return (
    <Frame>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <MonthNav month={month} onChange={setMonth} span={span} />
        </div>
        <Segmented
          value={span}
          options={[
            { value: "month", label: b.flowMonth },
            { value: "quarter", label: b.flowQuarter },
            { value: "year", label: b.flowYear },
          ]}
          onChange={(s) => go(month, s)}
        />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
        {[
          { label: b.income, value: money(locale, p.income), cents: p.income },
          { label: b.expenses, value: money(locale, p.expenses), cents: p.expenses },
          { label: b.net, value: money(locale, net), cents: net },
          { label: b.invested, value: money(locale, p.invested), cents: p.invested, sub: p.income > 0 ? b.investedRate(percent(locale, p.invested / p.income)) : undefined, title: b.investedHint },
          { label: b.savingsRate, value: p.income > 0 ? percent(locale, net / p.income) : "–", cents: net, title: b.savingsRateHint },
        ].map((x) => (
          <div key={x.label} className="card flex items-baseline justify-between gap-2 py-3 sm:block sm:py-4" title={x.title}>
            <p className="text-sm text-stone-500 sm:text-xs">{x.label}</p>
            <p className={`font-semibold tabular-nums sm:mt-1 sm:text-xl ${amountClass(x.cents)}`}>
              {x.value}
              {x.sub && <span className="ml-2 text-xs font-normal text-stone-500 sm:ml-0 sm:block">{x.sub}</span>}
            </p>
          </div>
        ))}
      </div>
      {data.uncategorised > 0 && (
        <Link to="/finance/bookings" search={{ month, category: "none" }} className="card flex items-center gap-2 text-sm font-medium text-amber-700 hover:border-amber-500 dark:text-amber-400">
          <Icon name="category" className="size-5" />
          <span className="flex-1">{b.uncategorised(data.uncategorised)}</span>
          <Icon name="chevron_right" className="size-4" />
        </Link>
      )}
      {span === "month" && <LimitAlerts month={month} />}
      <MoneyFlow flow={flow} colors={colors} title={periodLabel(locale, b, span, month)} onPick={(id) => void navigate(bookingsLink(id))} />
      {/* Wide screens: categories beside the accounts (70/30); narrower: one under the other */}
      <div className="grid items-start gap-4 lg:grid-cols-[7fr_3fr]">
        <CategoryBreakdown period={p} colors={colors} categories={categories} bookingsLink={bookingsLink} />
        <div className="grid items-start gap-4">
          <section className="card space-y-2">
            <h2 className="font-semibold">{b.accountsTitle}</h2>
            {accountsByKind(active).map((g) => (
              <div key={g.kind} className="space-y-1 text-sm">
                <p className="flex gap-2 text-xs font-medium uppercase tracking-wide text-stone-500">
                  <Icon name={accountIcon(g.kind)} className="size-4" />
                  <span className="flex-1">{b.kinds[g.kind]}</span>
                  {g.accounts.length > 1 && <span className="tabular-nums">{money(locale, g.balance)}</span>}
                </p>
                <ul className="space-y-1 pl-6">
                  {g.accounts.map((a) => (
                    <li key={a.id} className="flex gap-2">
                      <Link to="/finance/bookings" search={{ month, account: a.id }} className="flex-1 truncate hover:underline">{a.name}</Link>
                      <span className={`tabular-nums ${a.balance < 0 ? "text-red-600" : ""}`}>{money(locale, a.balance)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {active.length > 1 && (
              <p className="flex gap-2 border-t border-stone-200 pt-2 text-sm font-semibold dark:border-stone-800">
                <span className="flex-1">{b.accountsTotal}</span>
                <span className="tabular-nums">{money(locale, active.reduce((s, a) => s + a.balance, 0))}</span>
              </p>
            )}
            {worth && (worth.assets > 0 || worth.liabilities > 0 || worth.portfolios > 0) && (
              <Link to="/finance/assets" className="block space-y-1 border-t border-stone-200 pt-2 text-sm hover:opacity-80 dark:border-stone-800">
                {worth.portfolios > 0 && (
                  <span className="flex gap-2">
                    <span className="flex-1">{b.assets.depots}</span>
                    <span className="tabular-nums">{money(locale, worth.portfolios)}</span>
                  </span>
                )}
                {worth.assets > 0 && (
                  <span className="flex gap-2">
                    <span className="flex-1">{b.assets.owned}</span>
                    <span className="tabular-nums">{money(locale, worth.assets)}</span>
                  </span>
                )}
                {worth.liabilities > 0 && (
                  <span className="flex gap-2">
                    <span className="flex-1">{b.assets.owed}</span>
                    <span className="tabular-nums text-red-600">{money(locale, -worth.liabilities)}</span>
                  </span>
                )}
                <span className="flex gap-2 font-semibold">
                  <span className="flex-1">{b.assets.netWorth}</span>
                  <span className={`tabular-nums ${worth.net < 0 ? "text-red-600" : ""}`}>{money(locale, worth.net)}</span>
                </span>
              </Link>
            )}
          </section>
          <EndingContracts />
        </div>
      </div>
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-semibold">{b.history}</h2>
          <Segmented
            value={historyMonths}
            options={[
              { value: "12", label: b.historyMonths(12) },
              { value: "24", label: b.historyMonths(24) },
            ]}
            onChange={setHistoryMonths}
          />
        </div>
        <div className="flex h-40 items-end gap-2">
          {data.history.map((h, i) => (
            <button key={h.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1" onClick={() => setMonth(h.month)} title={`${monthLabel(locale, h.month)}: ${money(locale, h.income)} / ${money(locale, h.expenses)}`}>
              <div className="flex h-full w-full items-end justify-center gap-0.5">
                <div className="w-1/3 max-w-8 rounded-t bg-brand-600" style={{ height: `${(h.income / maxHistory) * 100}%` }} />
                <div className="w-1/3 max-w-8 rounded-t bg-amber-500" style={{ height: `${(-h.expenses / maxHistory) * 100}%` }} />
              </div>
              <span className={`text-xs ${h.month === month ? "font-semibold" : "text-stone-500"}`}>
                {/* The year at the first bar and at each January */}
                {new Date(`${h.month}-15T12:00:00`).toLocaleDateString(locale, i === 0 || h.month.endsWith("-01") ? { month: "short", year: "2-digit" } : { month: "short" })}
              </span>
            </button>
          ))}
        </div>
        <p className="flex gap-4 text-xs text-stone-500">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-brand-600" />{b.income}</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-amber-500" />{b.expenses}</span>
        </p>
        {data.transfers > 0 && <p className="text-xs text-stone-500">{b.transfers(data.transfers)}</p>}
      </section>
    </Frame>
  );
}

/** Contracts that end within the next 60 days, whatever period is chosen; nothing without any. */
function EndingContracts() {
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const { data } = useQuery({ queryKey: [...BUDGET, "contracts"], queryFn: api.contracts });
  const ending = endingSoon(data?.contracts ?? [], today());
  if (!ending.length) return null;
  return (
    <section className="card space-y-2">
      <h2 className="flex items-center gap-2 font-semibold">
        <Icon name="event_busy" className="size-5 text-stone-500" />
        {k.endingSoon}
      </h2>
      <ul className="space-y-1 text-sm">
        {ending.map((c) => (
          <li key={c.id}>
            <Link to="/finance/contracts" search={{ contract: c.id } as never} className="flex gap-2 hover:underline">
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="tabular-nums text-stone-500">{dateText(locale, c.endDate)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const accountIcon = (kind: BudgetAccountKind): IconName =>
  kind === "cash" ? "payments" : kind === "instant" || kind === "savings" ? "savings" : kind === "credit" ? "credit_card" : "account_balance";

// ---------- Bookings ----------

export function BudgetBookingsPage() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const search = useSearch({ strict: false }) as { month?: string; span?: string; account?: string; category?: string; q?: string };
  const navigate = useNavigate();
  // "all": every month at once (e.g. all bookings without a category)
  const allMonths = search.month === "all";
  const month = search.month && !allMonths ? search.month : thisMonth();
  // A quarter or year comes from the overview's links
  const span: BudgetSpan = search.span === "year" || search.span === "quarter" ? search.span : "month";
  const go = (change: Partial<typeof search>) => {
    const next = { ...search, ...change };
    void navigate({ to: "/finance/bookings", search: Object.fromEntries(Object.entries(next).filter(([k, v]) => v && !(k === "month" && v === thisMonth()))) });
  };
  const [q, setQ] = useState(search.q ?? "");
  const filter = { ...(search.q || allMonths ? {} : budgetPeriod(span, month)), accountId: search.account, categoryId: search.category, q: search.q };
  const { data = [], isLoading, error } = useQuery({ queryKey: [...BUDGET, "bookings", filter], queryFn: () => api.budgetBookings(filter) });
  const { data: accounts = [] } = useQuery({ queryKey: [...BUDGET, "accounts"], queryFn: api.budgetAccounts });
  const categories = useCategories();
  const [editing, setEditing] = useState<BudgetBookingDto | "new" | null>(null);
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  return (
    <Frame>
      {!search.q &&
        (allMonths ? (
          <div className="flex items-center gap-2">
            <h2 className="flex-1 text-lg font-semibold">{b.allMonths}</h2>
            <button className="btn-secondary" onClick={() => go({ month: undefined, span: undefined })}>
              <Icon name="calendar_month" className="size-4" />
              {b.byMonth}
            </button>
          </div>
        ) : (
          <MonthNav month={month} onChange={(m) => go({ month: m })} span={span} />
        ))}
      <div className="flex flex-wrap gap-2">
        <select className="input w-auto" value={search.account ?? ""} onChange={(e) => go({ account: e.target.value || undefined })} aria-label={b.account}>
          <option value="">{b.allAccounts}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <select className="input w-auto" value={search.category ?? ""} onChange={(e) => go({ category: e.target.value || undefined })} aria-label={b.category}>
          <option value="">{b.allCategories}</option>
          <option value="none">{b.uncategorisedShort}</option>
          <option value={INVESTED}>{b.investedFilter}</option>
          {categories.tops.map((top) => (
            <optgroup key={top.id} label={categories.name(top)}>
              <option value={top.id}>{categories.name(top)}</option>
              {categories.children(top.id).map((c) => (
                <option key={c.id} value={c.id}>{" "}{categories.name(c)}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <form
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: q.trim() || undefined });
          }}
        >
          <input className="input min-w-32 flex-1" type="search" value={q} placeholder={b.search} onChange={(e) => setQ(e.target.value)} />
        </form>
        {!search.q && !allMonths && span !== "month" && (
          <button className="btn-secondary" onClick={() => go({ span: undefined })}>
            <Icon name="calendar_month" className="size-4" />
            {b.byMonth}
          </button>
        )}
        {!search.q && !allMonths && (
          <button className="btn-secondary" onClick={() => go({ month: "all", span: undefined })} title={b.allMonthsHint}>
            <Icon name="date_range" className="size-4" />
            {b.allMonths}
          </button>
        )}
        {(search.account || search.category || search.q) && (
          <button
            className="btn-secondary"
            onClick={() => {
              setQ("");
              go({ account: undefined, category: undefined, q: undefined });
            }}
          >
            <Icon name="filter_alt_off" className="size-4" />
            {b.resetFilters}
          </button>
        )}
        <button className="btn-primary" onClick={() => setEditing("new")} disabled={!accounts.length}>
          <Icon name="add" className="size-4" />
          {b.addBooking}
        </button>
      </div>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !data.length ? (
        <p className="card text-sm text-stone-500">{accounts.length ? b.noBookings : b.noAccounts}</p>
      ) : (
        <BookingList bookings={data} categories={categories} accountName={!search.account && accounts.length > 1 ? accountName : null} onOpen={setEditing} />
      )}
      {data.length >= 300 && <p className="text-xs text-stone-500">{b.limited}</p>}
      {search.category === "none" && data.length > 1 && (
        <Link to="/finance/rules" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-500">
          <Icon name="rule" className="size-4" />
          {b.toSuggestions}
        </Link>
      )}
      {editing && (
        <Modal title={editing === "new" ? b.addBooking : b.editBooking} onClose={() => setEditing(null)}>
          <BookingForm booking={editing === "new" ? null : editing} accounts={accounts} defaultAccount={search.account} categories={categories} onDone={() => setEditing(null)} />
        </Modal>
      )}
    </Frame>
  );
}

/** Bookings grouped by day, as in the booking list (also shown for a contract's bookings). */
export function BookingList({ bookings, categories, accountName, onOpen }: { bookings: BudgetBookingDto[]; categories: Categories; accountName: Map<string, string> | null; onOpen: (b: BudgetBookingDto) => void }) {
  const { locale } = useI18n();
  const byDate = new Map<string, BudgetBookingDto[]>();
  for (const x of bookings) byDate.set(x.date, [...(byDate.get(x.date) ?? []), x]);
  return (
    <div className="card divide-y divide-stone-100 overflow-hidden p-0 dark:divide-stone-800">
      {[...byDate].map(([date, items]) => (
        <div key={date}>
          <p className="bg-stone-50 px-4 py-1 text-xs font-medium text-stone-500 dark:bg-stone-900">{dayDate(date).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</p>
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {items.map((x) => (
              <li key={x.id}>
                <button className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-stone-50 dark:hover:bg-stone-800/50" onClick={() => onOpen(x)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{x.counterparty || x.purpose || "–"}</span>
                    {x.counterparty && x.purpose && <span className="block truncate text-xs text-stone-500">{x.purpose}</span>}
                    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
                      <CategoryChip x={x} categories={categories} />
                      {[...new Map([x.contract, ...x.splits.map((s) => s.contract)].flatMap((c) => (c ? [[c.id, c.name] as const] : []))).values()].map((name) => (
                        <span key={name} className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                          <Icon name="contract" className="size-3.5" />
                          {name}
                        </span>
                      ))}
                      {accountName && <span className="text-stone-400">{accountName.get(x.accountId)}</span>}
                      {x.note && <span className="truncate text-stone-400">· {x.note}</span>}
                    </span>
                  </span>
                  <span className={`shrink-0 text-sm tabular-nums ${amountClass(x.amount)} ${x.transfer ? "text-stone-400" : ""}`}>{money(locale, x.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function CategoryChip({ x, categories }: { x: BudgetBookingDto; categories: Categories }) {
  const { t } = useI18n();
  const b = t.budget;
  const chip = "inline-flex items-center gap-1 rounded px-1.5 py-0.5";
  // Paid for scanned receipts: marked, also when split by their lines
  const receipt =
    (x.receipts.length > 0 && <Icon name="receipt_long" className="size-3.5 opacity-60" aria-label={b.receipts.linked} />) ||
    (x.fuelStops.length > 0 && <Icon name="local_gas_station" className="size-3.5 opacity-60" aria-label={b.receipts.fuelLinked} />) ||
    (x.inventory.length > 0 && <Icon name="inventory_2" className="size-3.5 opacity-60" aria-label={b.receipts.inventoryLinked} />);
  if (x.transfer) return <span className={`${chip} bg-stone-100 text-stone-500 dark:bg-stone-800`}><Icon name="swap_horiz" className="size-3.5" />{b.transferShort}</span>;
  if (x.splits.length) return <span className={`${chip} bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300`}><Icon name="call_split" className="size-3.5" />{b.splitParts(x.splits.length)}{receipt}</span>;
  if (!x.categoryId) return <span className={`${chip} bg-amber-500/15 text-amber-700 dark:text-amber-400`}>{b.uncategorisedShort}</span>;
  return (
    <span className={`${chip} bg-brand-50 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500`} title={x.categorySource === "rule" ? b.byRule : undefined}>
      {categories.label(x.categoryId)}
      {x.categorySource === "rule" && <Icon name="rule" className="size-3.5 opacity-60" />}
      {receipt}
    </span>
  );
}

/** The contract a booking pays: by the contracts' conditions, or chosen by hand (also "none"). */
function ContractLink({ booking, onDone }: { booking: BudgetBookingDto; onDone: () => void }) {
  const { t } = useI18n();
  const k = t.budget.contracts;
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: [...BUDGET, "contracts"], queryFn: api.contracts });
  const [value, setValue] = useState(booking.contractSource === "manual" ? (booking.contract?.id ?? "none") : "auto");
  const link = useMutation({
    mutationFn: (v: string) => api.linkBookingContract(booking.id, v === "auto" ? { contractId: null, auto: true } : { contractId: v === "none" ? null : v }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: BUDGET }),
  });
  const navigate = useNavigate();
  const contracts = data?.contracts ?? [];
  // A booking no contract pays yet can start one
  const create = !booking.contract && !booking.splits.length && (
    <button
      type="button"
      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand-700 dark:text-brand-500"
      onClick={() => {
        onDone();
        void navigate({ to: "/finance/contracts", search: { fromBooking: booking.id, month: booking.date.slice(0, 7), account: booking.accountId } as never });
      }}
    >
      <Icon name="add" className="size-3.5" />
      {k.fromBooking}
    </button>
  );
  if (!contracts.length) return create ? <div>{create}</div> : null;
  return (
    <div>
      <label className="label" htmlFor="bk-contract">{k.bookingContract}</label>
      <select
        id="bk-contract"
        className="input"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          link.mutate(e.target.value);
        }}
      >
        <option value="auto">{k.bookingAuto}{booking.contractSource === "match" && booking.contract ? `: ${booking.contract.name}` : ""}</option>
        <option value="none">{k.bookingNone}</option>
        {contracts
          .filter((c) => !c.archived || c.id === booking.contract?.id)
          .map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
      </select>
      {create}
      {link.error && <p className="text-sm text-red-600">{errorText(t, link.error)}</p>}
    </div>
  );
}

/**
 * What a booking paid – receipts (split by their lines) or a fuel stop – or finished receipts and
 * fuel stops it may have paid, and "enter fuel stop" for a payment at a station.
 */
function BookingLinks({ booking, onDone }: { booking: BudgetBookingDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const r = t.budget.receipts;
  const queryClient = useQueryClient();
  const linked = booking.receipts.length > 0 || booking.fuelStops.length > 0 || booking.inventory.length > 0;
  const receiptCandidates = useQuery({ queryKey: [...BUDGET, "receipt-candidates", booking.id], queryFn: () => api.bookingReceiptCandidates(booking.id), enabled: !linked });
  const fuelCandidates = useQuery({ queryKey: [...BUDGET, "fuel-candidates", booking.id], queryFn: () => api.bookingFuelCandidates(booking.id), enabled: !linked });
  const station = !linked && (booking.categoryId === "preset-fuel" || stationNamed(`${booking.counterparty} ${booking.purpose}`));
  const vehicles = useQuery({ queryKey: ["vehicles"], queryFn: api.vehicles, enabled: station }).data?.filter((v) => !v.archived) ?? [];
  const [adding, setAdding] = useState(false);
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: BUDGET });
    void queryClient.invalidateQueries({ queryKey: ["receipts"] });
    void queryClient.invalidateQueries({ queryKey: ["vehicles"] });
    onDone();
  };
  const link = useMutation({ mutationFn: (receiptId: string) => api.linkReceiptBooking(receiptId, booking.id), onSuccess: done });
  const linkFuel = useMutation({ mutationFn: (x: { vehicleId: string; id: string }) => api.linkCostBooking(x.vehicleId, x.id, booking.id), onSuccess: done });
  const split = useMutation({ mutationFn: () => api.splitBookingByReceipts(booking.id), onSuccess: done });
  const receipts = receiptCandidates.data ?? [];
  const stops = fuelCandidates.data ?? [];
  if (!linked && !receipts.length && !stops.length && !(station && vehicles.length)) return null;
  const receiptLine = (x: { shopName: string; date: string; total: number }) => `${x.shopName || "?"} · ${dateText(locale, x.date)} · ${money(locale, -x.total)}`;
  const strength = (s: "sure" | "likely") => <span className={s === "sure" ? "text-brand-700 dark:text-brand-500" : "text-stone-500"}>{s === "sure" ? r.sure : r.likely}</span>;
  const error = link.error ?? linkFuel.error ?? split.error;
  return (
    <div className="space-y-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800">
      {booking.receipts.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-medium">
            <Icon name="receipt_long" className="size-4 text-stone-500" />
            {r.linked}
          </p>
          <ul className="space-y-1">
            {booking.receipts.map((x) => (
              <li key={x.id}>
                <Link to="/shopping/receipts/$id" params={{ id: x.id }} className="hover:underline">{receiptLine(x)}</Link>
              </li>
            ))}
          </ul>
          {booking.categorySource === "receipt" ? (
            <p className="text-xs text-stone-500">{r.splitHint}</p>
          ) : (
            <button type="button" className="btn-secondary" disabled={split.isPending} onClick={() => split.mutate()}>
              <Icon name="call_split" className="size-4" />
              {r.split}
            </button>
          )}
        </>
      )}
      {booking.fuelStops.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-medium">
            <Icon name="local_gas_station" className="size-4 text-stone-500" />
            {r.fuelLinked}
          </p>
          <ul className="space-y-1">
            {booking.fuelStops.map((x) => (
              <li key={x.id}>
                <Link to="/vehicles/$id" params={{ id: x.vehicleId }} search={{ tab: "costs" }} className="hover:underline">
                  {x.vehicleName} · {dateText(locale, x.date)}
                  {x.quantity !== null && ` · ${x.quantity.toLocaleString(locale)} ${x.kind === "charging" ? "kWh" : "l"}`}
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-xs text-stone-500">{r.fuelHint}</p>
        </>
      )}
      {booking.inventory.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-medium">
            <Icon name="inventory_2" className="size-4 text-stone-500" />
            {r.inventoryLinked}
          </p>
          <ul className="space-y-1">
            {booking.inventory.map((x) => (
              <li key={x.id}>
                <Link to="/inventory/$id" params={{ id: x.id }} className="hover:underline">{x.name}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {receipts.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-medium">
            <Icon name="receipt_long" className="size-4 text-stone-500" />
            {r.candidates}
          </p>
          <ul className="space-y-1">
            {receipts.map((x) => (
              <li key={x.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {receiptLine(x)}
                  {x.time && ` ${x.time}`} · {strength(x.strength)}
                </span>
                <button type="button" className="btn-secondary px-2 py-1" disabled={link.isPending} onClick={() => link.mutate(x.id)}>
                  {r.link}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {stops.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-medium">
            <Icon name="local_gas_station" className="size-4 text-stone-500" />
            {r.fuelCandidates}
          </p>
          <ul className="space-y-1">
            {stops.map((x) => (
              <li key={x.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {x.vehicleName} · {dateText(locale, x.date)} · {money(locale, -x.amount)} · {strength(x.strength)}
                </span>
                <button type="button" className="btn-secondary px-2 py-1" disabled={linkFuel.isPending} onClick={() => linkFuel.mutate({ vehicleId: x.vehicleId, id: x.id })}>
                  {r.link}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {station && vehicles.length > 0 && !stops.length && (adding ? (
        <FuelFromBooking booking={booking} vehicles={vehicles} onDone={done} />
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
          <Icon name="local_gas_station" className="size-4" />
          {r.addFuel}
        </button>
      ))}
      {error && <p className="text-red-600">{errorText(t, error)}</p>}
    </div>
  );
}

/** A fuel stop entered from a card payment at a station: vehicle, odometer and litres; day and amount from the booking. */
function FuelFromBooking({ booking, vehicles, onDone }: { booking: BudgetBookingDto; vehicles: VehicleDto[]; onDone: () => void }) {
  const { t, locale } = useI18n();
  const r = t.budget.receipts;
  const [vehicleId, setVehicleId] = useState(vehicles[0]!.id);
  const [km, setKm] = useState("");
  const [quantity, setQuantity] = useState("");
  const [fullTank, setFullTank] = useState(true);
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const card = cardPayment(booking.purpose);
  const amount = card.paid !== null && card.cash !== null ? card.paid : -booking.amount;
  const kmValue = km.trim() ? Number(km.replace(/\D/g, "")) : null;
  const qty = quantity.trim() ? Number(quantity.replace(",", ".")) : null;
  const valid = (qty === null || (Number.isFinite(qty) && qty > 0)) && (kmValue === null || Number.isFinite(kmValue));
  const save = useMutation({
    mutationFn: () => api.fuelFromBooking(booking.id, { vehicleId, kind: vehicle?.fuel === "electric" ? "charging" : "fuel", km: kmValue, quantity: qty, fullTank }),
    onSuccess: onDone,
  });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <label className="label" htmlFor="fb-vehicle">{r.vehicle}</label>
          <select id="fb-vehicle" className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>{v.name}{v.plate ? ` (${v.plate})` : ""}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="fb-km">{r.km}</label>
          <input id="fb-km" className="input" inputMode="numeric" value={km} placeholder={vehicle?.km !== null && vehicle?.km !== undefined ? String(vehicle.km) : ""} onChange={(e) => setKm(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="fb-qty">{r.quantity}</label>
          <input id="fb-qty" className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={fullTank} onChange={(e) => setFullTank(e.target.checked)} />
        {r.fullTank}
      </label>
      <p className="text-xs text-stone-500">{r.fuelFromBooking(dateText(locale, card.date ?? booking.date), money(locale, amount))}</p>
      {save.error && <p className="text-red-600">{errorText(t, save.error)}</p>}
      <button type="button" className="btn-primary" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
        {t.common.save}
      </button>
    </div>
  );
}

export function BookingForm({ booking, accounts, defaultAccount, categories, onDone }: { booking: BudgetBookingDto | null; accounts: BudgetAccountDto[]; defaultAccount?: string; categories: Categories; onDone: () => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const imported = !!booking?.importId;
  const [form, setForm] = useState({
    accountId: booking?.accountId ?? defaultAccount ?? accounts.find((a) => a.kind === "cash" && !a.archived)?.id ?? accounts[0]?.id ?? "",
    date: booking?.date ?? today(),
    amount: booking ? moneyInputValue(booking.amount, locale).replace(/^/, booking.amount < 0 ? "-" : "") : "",
    counterparty: booking?.counterparty ?? "",
    purpose: booking?.purpose ?? "",
    categoryId: booking?.categoryId ?? null,
    transfer: booking?.transfer ?? false,
    note: booking?.note ?? "",
  });
  const [splits, setSplits] = useState(booking?.splits.map((s) => ({ categoryId: s.transfer ? TRANSFER : s.categoryId, amount: moneyInputValue(s.amount, locale).replace(/^/, s.amount < 0 ? "-" : ""), note: s.note })) ?? []);
  const wasUncategorised = !booking || (!booking.categoryId && !booking.transfer && !booking.splits.length) || booking.categorySource === "rule";
  const [remember, setRemember] = useState(false);
  const [ruleText, setRuleText] = useState(suggestRuleText({ counterparty: form.counterparty, purpose: form.purpose }));
  const cents = parseMoney(form.amount);
  const splitCents = splits.map((s) => parseMoney(s.amount));
  const rest = cents !== null ? cents - splitCents.reduce<number>((a, x) => a + (x ?? 0), 0) : null;
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: BUDGET });

  const save = useMutation({
    mutationFn: async () => {
      const parts = splits.map((s, i) => ({ categoryId: s.categoryId === TRANSFER ? null : s.categoryId, transfer: s.categoryId === TRANSFER, amount: splitCents[i]!, note: s.note }));
      const category = { categoryId: splits.length || form.transfer ? null : form.categoryId, transfer: form.transfer, note: form.note, splits: parts };
      const texts = imported ? {} : { date: form.date, amount: cents!, counterparty: form.counterparty, purpose: form.purpose };
      if (booking) await api.updateBudgetBooking(booking.id, { ...category, ...texts });
      else await api.createBudgetBooking({ accountId: form.accountId, date: form.date, amount: cents!, counterparty: form.counterparty, purpose: form.purpose, ...category });
      if (remember && ruleText.trim().length >= 2 && (form.categoryId || form.transfer) && !splits.length) {
        await api.saveBudgetRule(null, { text: ruleText.trim(), direction: (cents ?? 0) < 0 ? "out" : "in", accountId: null, categoryId: form.transfer ? null : form.categoryId, transfer: form.transfer });
      }
    },
    onSuccess: () => {
      invalidate();
      onDone();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteBudgetBooking(booking!.id),
    onSuccess: () => {
      invalidate();
      onDone();
    },
  });
  const valid = cents !== null && cents !== 0 && !!form.accountId && (!splits.length || (splits.length >= 2 && rest === 0 && splitCents.every((x) => x !== null && x !== 0)));
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm({ ...form, [key]: value });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      {imported ? (
        <div className="rounded-lg bg-stone-100 p-3 text-sm dark:bg-stone-800">
          <p className="flex gap-2">
            <span className="flex-1 font-medium">{booking.counterparty || "–"}</span>
            <span className={`tabular-nums ${amountClass(booking.amount)}`}>{money(locale, booking.amount)}</span>
          </p>
          {booking.purpose && <p className="text-stone-600 dark:text-stone-300">{booking.purpose}</p>}
          <p className="text-xs text-stone-500">
            {dateText(locale, booking.date)} · {accounts.find((a) => a.id === booking.accountId)?.name}
            {booking.counterpartyIban && ` · ${booking.counterpartyIban}`}
          </p>
          <p className="mt-1 text-xs text-stone-500">{b.imported}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="bk-account">{b.account}</label>
              <select id="bk-account" className="input" value={form.accountId} disabled={!!booking} onChange={(e) => set("accountId", e.target.value)}>
                {accounts.filter((a) => !a.archived || a.id === form.accountId).map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="bk-date">{b.date}</label>
              <input id="bk-date" type="date" className="input" required value={form.date} onChange={(e) => set("date", e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="bk-amount">{b.amount}</label>
            <input id="bk-amount" className="input" inputMode="decimal" required value={form.amount} placeholder="-12,50" onChange={(e) => set("amount", e.target.value)} />
            <p className="mt-1 text-xs text-stone-500">{b.amountHint}</p>
          </div>
          <div>
            <label className="label" htmlFor="bk-cp">{b.counterparty}</label>
            <input id="bk-cp" className="input" maxLength={200} value={form.counterparty} onChange={(e) => set("counterparty", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="bk-purpose">{b.purpose}</label>
            <input id="bk-purpose" className="input" maxLength={500} value={form.purpose} onChange={(e) => set("purpose", e.target.value)} />
          </div>
        </>
      )}
      {booking && booking.amount < 0 && <BookingLinks booking={booking} onDone={onDone} />}
      {booking && booking.amount < 0 && !booking.transfer && <ContractLink booking={booking} onDone={onDone} />}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.transfer} onChange={(e) => setForm({ ...form, transfer: e.target.checked })} />
        <Icon name="swap_horiz" className="size-4 text-stone-500" />
        {b.transfer}
      </label>
      {!form.transfer && !splits.length && (
        <div>
          <label className="label" htmlFor="bk-cat">{b.category}</label>
          <div className="flex gap-2">
            <div className="flex-1">
              <CategorySelect id="bk-cat" value={form.categoryId} onChange={(id) => set("categoryId", id)} categories={categories} />
            </div>
            <button
              type="button"
              className="btn-secondary px-3"
              title={b.split}
              aria-label={b.split}
              disabled={cents === null}
              onClick={() => setSplits([{ categoryId: form.categoryId, amount: form.amount, note: "" }, { categoryId: null, amount: "", note: "" }])}
            >
              <Icon name="call_split" className="size-4" />
            </button>
          </div>
        </div>
      )}
      {!form.transfer && splits.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="label">{b.split}</legend>
          {splits.map((s, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <div className="min-w-40 flex-1">
                <CategorySelect value={s.categoryId} onChange={(id) => setSplits(splits.map((x, j) => (j === i ? { ...x, categoryId: id } : x)))} categories={categories} transfer />
              </div>
              <input className="input w-28" inputMode="decimal" value={s.amount} aria-label={b.amount} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <input className="input min-w-24 flex-1" value={s.note} placeholder={b.note} maxLength={200} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
              <button type="button" className="px-1 text-stone-400 hover:text-red-600" aria-label={b.splitRemove} onClick={() => setSplits(splits.length <= 2 ? [] : splits.filter((_, j) => j !== i))}>
                <Icon name="delete" className="size-4" />
              </button>
            </div>
          ))}
          <div className="flex items-center gap-3 text-sm">
            <button type="button" className="inline-flex items-center gap-1 font-medium text-brand-700 dark:text-brand-500" onClick={() => setSplits([...splits, { categoryId: null, amount: rest ? moneyInputValue(rest, locale).replace(/^/, rest < 0 ? "-" : "") : "", note: "" }])}>
              <Icon name="add" className="size-4" />
              {b.splitAdd}
            </button>
            {rest !== null && rest !== 0 && <span className="text-amber-700 dark:text-amber-400">{b.splitRest(money(locale, rest))}</span>}
          </div>
        </fieldset>
      )}
      {wasUncategorised && (form.categoryId || form.transfer) && !splits.length && (
        <div className="space-y-1 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            {b.remember}
          </label>
          {remember && (
            <div className="flex items-center gap-2 pl-6">
              <span className="text-stone-500">{b.rememberHint}</span>
              <input className="input flex-1" value={ruleText} maxLength={100} onChange={(e) => setRuleText(e.target.value)} />
            </div>
          )}
        </div>
      )}
      <div>
        <label className="label" htmlFor="bk-note">{b.note}</label>
        <input id="bk-note" className="input" maxLength={1000} value={form.note} onChange={(e) => set("note", e.target.value)} />
      </div>
      {(save.error || remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
      <div className="flex gap-3">
        <button className="btn-primary flex-1" disabled={!valid || save.isPending}>{t.common.save}</button>
        {booking && (
          <button type="button" className="btn-secondary text-red-600" onClick={async () => (await confirm(imported ? b.confirmDeleteImported : b.confirmDeleteBooking)) && remove.mutate()}>
            <Icon name="delete" className="size-4" />
            {t.common.delete}
          </button>
        )}
      </div>
    </form>
  );
}

// ---------- Accounts and import ----------

export function BudgetAccountsPage() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const { data = [], isLoading, error } = useQuery({ queryKey: [...BUDGET, "accounts"], queryFn: api.budgetAccounts });
  const [editing, setEditing] = useState<BudgetAccountDto | "new" | null>(null);
  const [importing, setImporting] = useState<BudgetAccountDto | null>(null);
  const [statements, setStatements] = useState<BudgetAccountDto | null>(null);
  const { data: paperless } = useQuery({ queryKey: ["paperless", "settings"], queryFn: api.paperlessSettings });
  const { data: source } = useQuery({ queryKey: ["booking-source", "settings"], queryFn: api.bookingSourceSettings });
  const banks = useQuery({ queryKey: ["booking-source", "banks"], queryFn: api.bookingSourceBanks, enabled: !!source?.url && source.hasToken });
  const [fetching, setFetching] = useState<BookingSourceBankDto | null>(null);
  const bankOf = (accountId: string) => banks.data?.find((x) => x.accounts.some((a) => a.accountId === accountId));
  const [showArchived, setShowArchived] = useState(false);
  const remove = useMutation({ mutationFn: api.deleteBudgetAccount, onSuccess: () => void queryClient.invalidateQueries({ queryKey: BUDGET }) });
  const visible = data.filter((a) => showArchived || !a.archived);
  const archived = data.filter((a) => a.archived).length;

  return (
    <Frame>
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{b.accountsHint}</p>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {b.addAccount}
        </button>
      </div>
      {banks.error && <p className="text-sm text-amber-700 dark:text-amber-500">{errorText(t, banks.error)}</p>}
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !data.length ? (
        <p className="card text-sm text-stone-500">{b.noAccounts}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visible.map((a) => (
            <section key={a.id} className={`card space-y-2 ${a.archived ? "opacity-60" : ""}`}>
              <div className="flex items-start gap-2">
                <Icon name={accountIcon(a.kind)} className="mt-0.5 size-5 text-brand-700 dark:text-brand-500" />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold">{a.name}</h2>
                  <p className="text-xs text-stone-500">{[b.kinds[a.kind], a.iban].filter(Boolean).join(" · ")}</p>
                </div>
                <p className={`text-lg font-semibold tabular-nums ${a.balance < 0 ? "text-red-600" : ""}`}>{money(locale, a.balance)}</p>
              </div>
              <p className="text-sm text-stone-500">{b.bookingsCount(a.bookings, a.lastDate ? dateText(locale, a.lastDate) : null)}</p>
              <div className="flex flex-wrap gap-2">
                {bankOf(a.id) && (
                  <button className="btn-primary" onClick={() => setFetching(bankOf(a.id)!)}>
                    <Icon name="sync" className="size-4" />
                    {t.bookingSource.button}
                  </button>
                )}
                {a.kind !== "cash" && (
                  <button className="btn-secondary" onClick={() => setImporting(a)}>
                    <Icon name="upload" className="size-4" />
                    {b.importCsv}
                  </button>
                )}
                {paperless?.url && paperless.hasToken && a.iban?.startsWith("DE") && (
                  <button className="btn-secondary" onClick={() => setStatements(a)}>
                    <Icon name="description" className="size-4" />
                    {b.statements.button}
                  </button>
                )}
                <Link to="/finance/bookings" search={{ account: a.id }} className="btn-secondary">
                  <Icon name="receipt_long" className="size-4" />
                  {b.tabs.bookings}
                </Link>
                <button className="btn-secondary" onClick={() => setEditing(a)}>
                  <Icon name="edit" className="size-4" />
                  {b.edit}
                </button>
                <button className="btn-secondary text-red-600" aria-label={b.deleteAccount} title={b.deleteAccount} onClick={async () => (await confirm(b.confirmDeleteAccount(a.name, a.bookings))) && remove.mutate(a.id)}>
                  <Icon name="delete" className="size-4" />
                </button>
              </div>
              {a.kind !== "cash" && a.bookings > 0 && <Imports account={a} />}
            </section>
          ))}
        </div>
      )}
      {archived > 0 && (
        <button className="inline-flex items-center gap-1 text-sm font-medium text-stone-500" onClick={() => setShowArchived(!showArchived)}>
          <Icon name={showArchived ? "expand_less" : "expand_more"} className="size-4" />
          {b.showArchived(archived)}
        </button>
      )}
      {editing && (
        <Modal title={editing === "new" ? b.addAccount : b.editAccount} onClose={() => setEditing(null)}>
          <AccountForm account={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
      {fetching && <BookingSourceDialog bank={fetching} onClose={() => setFetching(null)} />}
      {statements && (
        <Modal title={b.statements.title(statements.name)} onClose={() => setStatements(null)}>
          <BankStatementsDialog account={statements} />
        </Modal>
      )}
      {importing && (
        <Modal title={b.importTitle(importing.name)} onClose={() => setImporting(null)}>
          <ImportDialog account={importing} onDone={() => setImporting(null)} />
        </Modal>
      )}
    </Frame>
  );
}

function Imports({ account }: { account: BudgetAccountDto }) {
  const b = useI18n().t.budget;
  const [open, setOpen] = useState(false);
  return (
    <div className="text-sm">
      <button className="inline-flex items-center gap-1 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={() => setOpen(true)}>
        <Icon name="history" className="size-4" />
        {b.imports}
      </button>
      {open && (
        <Modal title={b.importsTitle(account.name)} onClose={() => setOpen(false)}>
          <ImportList account={account} />
        </Modal>
      )}
    </div>
  );
}

/** An account's imports, newest bookings first: name, booking period, bookings added; searchable, removable. */
function ImportList({ account }: { account: BudgetAccountDto }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const { data, isLoading } = useQuery({ queryKey: [...BUDGET, "imports", account.id], queryFn: () => api.budgetImports(account.id) });
  const remove = useMutation({ mutationFn: api.deleteBudgetImport, onSuccess: () => void queryClient.invalidateQueries({ queryKey: BUDGET }) });
  const rows = (data ?? []).map((i) => {
    const name = i.fileName || b.formats[i.format as keyof Messages["budget"]["formats"]] || i.format;
    const period = i.from && i.to ? (i.from === i.to ? dateText(locale, i.from) : `${dateText(locale, i.from)} – ${dateText(locale, i.to)}`) : b.importEmpty;
    return { ...i, name, period, imported: new Date(i.createdAt).toLocaleDateString(locale) };
  });
  const words = query.toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  const shown = rows.filter((r) => {
    const text = `${r.name} ${r.period} ${r.from ?? ""} ${r.to ?? ""}`.toLocaleLowerCase(locale);
    return words.every((w) => text.includes(w));
  });
  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  return (
    <div className="space-y-3">
      <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={b.importSearch} aria-label={b.importSearch} autoFocus />
      <p className="text-xs text-stone-500">{b.importCount(shown.length, rows.length)}</p>
      <ul className="divide-y divide-stone-100 dark:divide-stone-800">
        {shown.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{i.name}</p>
              <p className="text-xs text-stone-500">{b.importMeta(i.period, i.added, i.imported)}</p>
            </div>
            <button
              className="shrink-0 text-stone-400 hover:text-red-600"
              aria-label={b.removeImport}
              title={b.removeImport}
              disabled={remove.isPending}
              onClick={async () => (await confirm(b.confirmRemoveImport(i.added))) && remove.mutate(i.id)}
            >
              <Icon name="delete" className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AccountForm({ account, onDone }: { account: BudgetAccountDto | null; onDone: () => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: account?.name ?? "",
    kind: account?.kind ?? ("giro" as BudgetAccountKind),
    iban: account?.iban ?? "",
    openingBalance: account ? moneyInputValue(account.openingBalance, locale).replace(/^/, account.openingBalance < 0 ? "-" : "") : "",
    archived: account?.archived ?? false,
  });
  const opening = form.openingBalance.trim() ? parseMoney(form.openingBalance) : 0;
  const save = useMutation({
    mutationFn: () => api.saveBudgetAccount(account?.id ?? null, { name: form.name, kind: form.kind, iban: form.iban || null, openingBalance: opening ?? 0, archived: form.archived }),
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
        if (form.name.trim() && opening !== null) save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="ac-name">{b.name}</label>
          <input id="ac-name" className="input" required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="ac-kind">{b.kind}</label>
          <select id="ac-kind" className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as BudgetAccountKind })}>
            {BUDGET_ACCOUNT_KINDS.map((k) => (
              <option key={k} value={k}>{b.kinds[k]}</option>
            ))}
          </select>
        </div>
      </div>
      {form.kind !== "cash" && (
        <div>
          <label className="label" htmlFor="ac-iban">{b.iban}</label>
          <input id="ac-iban" className="input" maxLength={40} value={form.iban} placeholder="DE…" onChange={(e) => setForm({ ...form, iban: e.target.value })} />
          <p className="mt-1 text-xs text-stone-500">{b.ibanHint}</p>
        </div>
      )}
      <div>
        <label className="label" htmlFor="ac-opening">{b.openingBalance}</label>
        <input id="ac-opening" className="input" inputMode="decimal" value={form.openingBalance} placeholder="0,00" onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
        <p className="mt-1 text-xs text-stone-500">{b.openingHint}</p>
      </div>
      {account && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />
          {b.archived}
        </label>
      )}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending || opening === null}>{t.common.save}</button>
    </form>
  );
}

export const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

function ImportDialog({ account, onDone }: { account: BudgetAccountDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const queryClient = useQueryClient();
  const categories = useCategories();
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [mapping, setMapping] = useState<CsvMapping | undefined>(undefined);
  const [result, setResult] = useState<BudgetImportResultDto | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const run = useMutation({
    mutationFn: (args: { data: string; name: string; mapping?: CsvMapping; dryRun: boolean }) => api.budgetImport(account.id, { fileName: args.name, data: args.data, mapping: args.mapping, dryRun: args.dryRun }),
    onSuccess: (r, args) => {
      if (!args.dryRun && r.status === "ok") {
        setDone(r.added);
        void queryClient.invalidateQueries({ queryKey: BUDGET });
      } else setResult(r);
    },
  });
  const formatName = (f: string) => b.formats[f as keyof Messages["budget"]["formats"]] ?? f;

  if (done !== null) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-brand-700 dark:text-brand-500">{b.importDone(done)}</p>
        <div className="flex gap-2">
          <Link to="/finance/bookings" search={{ account: account.id, category: "none" }} className="btn-primary" onClick={onDone}>{b.toUncategorised}</Link>
          <button className="btn-secondary" onClick={onDone}>{b.close}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">{b.importHint}</p>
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
              run.mutate({ data, name: f.name, mapping, dryRun: true });
            }}
          />
        </label>
        {file && <span className="text-sm break-all text-stone-500">{file.name}</span>}
      </div>
      {run.isPending && <p className="text-sm text-stone-500">{b.reading}</p>}
      {run.error && <p className="text-sm text-red-600">{errorText(t, run.error)}</p>}
      {result?.status === "unknown" && file && (
        <MappingForm
          rows={result.rows}
          headerRow={result.headerRow}
          onCheck={(m) => {
            setMapping(m);
            run.mutate({ data: file.data, name: file.name, mapping: m, dryRun: true });
          }}
        />
      )}
      {result?.status === "ok" && file && (
        <div className="space-y-3">
          <p className="text-sm">
            <span className="font-medium">{b.detected(formatName(result.format))}</span>
            {result.from && <span className="text-stone-500"> · {dateText(locale, result.from)} – {dateText(locale, result.to!)}</span>}
          </p>
          <ul className="text-sm text-stone-600 dark:text-stone-300">
            <li>{b.summary.added(result.added)}</li>
            {result.duplicates > 0 && <li>{b.summary.duplicates(result.duplicates)}</li>}
            {result.skipped > 0 && <li>{b.summary.skipped(result.skipped)}</li>}
            {result.unreadable > 0 && <li className="text-amber-700 dark:text-amber-400">{b.summary.unreadable(result.unreadable)}</li>}
            {result.openingBalance !== null && <li>{b.summary.opening(money(locale, result.openingBalance))}</li>}
          </ul>
          {result.preview.length > 0 && (
            <div>
              <p className="label">{b.preview}</p>
              <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
                {result.preview.map((p, i) => (
                  <li key={i} className="flex gap-2 py-1">
                    <span className="w-20 shrink-0 text-stone-500">{dateText(locale, p.date)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {p.counterparty || p.purpose}
                      {(p.transfer || p.categoryId) && <span className="text-xs text-stone-500"> · {p.transfer ? b.transferShort : categories.label(p.categoryId)}</span>}
                    </span>
                    <span className={`tabular-nums ${amountClass(p.amount)}`}>{money(locale, p.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.added === 0 ? (
            <p className="text-sm text-stone-500">{b.nothingNew}</p>
          ) : (
            <button className="btn-primary" disabled={run.isPending} onClick={() => run.mutate({ data: file.data, name: file.name, mapping, dryRun: false })}>
              <Icon name="upload" className="size-4" />
              {b.importButton(result.added)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Column mapping for a CSV no preset knows; the header row comes from the server's guess. */
function MappingForm({ rows, headerRow, onCheck }: { rows: string[][]; headerRow: number; onCheck: (m: CsvMapping) => void }) {
  const { t } = useI18n();
  const b = t.budget;
  const m = b.mapping;
  const headers = (rows[headerRow] ?? []).filter(Boolean);
  const find = (...names: string[]) => headers.find((h) => names.some((n) => h.toLowerCase().includes(n))) ?? "";
  const [form, setForm] = useState({
    date: find("datum", "date", "buchung"),
    dateFormat: "dmy" as DateFormat,
    split: false,
    amount: find("betrag", "amount", "umsatz"),
    debit: find("soll", "debit", "ausgang"),
    credit: find("haben", "credit", "eingang"),
    decimal: "comma" as "comma" | "dot",
    counterparty: find("empfänger", "name", "händler", "payee", "beschreibung", "description"),
    purpose: find("verwendungszweck", "zweck", "purpose", "memo"),
    balance: find("saldo", "balance", "kontostand"),
    invert: false,
  });
  const column = (key: "date" | "amount" | "debit" | "credit" | "counterparty" | "purpose" | "balance", optional = false) => (
    <div>
      <label className="label" htmlFor={`map-${key}`}>{m[key]}</label>
      <select id={`map-${key}`} className="input" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}>
        {optional && <option value="">{b.none}</option>}
        {headers.map((h) => (
          <option key={h} value={h}>{h}</option>
        ))}
      </select>
    </div>
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onCheck({
          date: form.date,
          dateFormat: form.dateFormat,
          amount: form.split ? null : form.amount,
          debit: form.split ? form.debit : null,
          credit: form.split ? form.credit : null,
          decimal: form.decimal,
          counterparty: form.counterparty ? [form.counterparty] : [],
          purpose: form.purpose ? [form.purpose] : [],
          balance: form.balance || null,
          invert: form.invert,
        });
      }}
    >
      <p className="text-sm text-amber-700 dark:text-amber-400">{b.unknownFormat}</p>
      <div className="overflow-x-auto rounded border border-stone-200 dark:border-stone-800">
        <table className="text-xs">
          <tbody>
            {rows.slice(headerRow, headerRow + 4).map((r, i) => (
              <tr key={i} className={i === 0 ? "font-semibold" : ""}>
                {r.map((c, j) => (
                  <td key={j} className="whitespace-nowrap px-2 py-1">{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {column("date")}
        <div>
          <label className="label" htmlFor="map-df">{m.dateFormat}</label>
          <select id="map-df" className="input" value={form.dateFormat} onChange={(e) => setForm({ ...form, dateFormat: e.target.value as DateFormat })}>
            {DATE_FORMATS.map((f) => (
              <option key={f} value={f}>{m.dateFormats[f]}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.split} onChange={(e) => setForm({ ...form, split: e.target.checked })} />
        {m.splitColumns}
      </label>
      <div className="grid grid-cols-2 gap-3">
        {form.split ? (
          <>
            {column("debit")}
            {column("credit")}
          </>
        ) : (
          column("amount")
        )}
        <div>
          <label className="label" htmlFor="map-dec">{m.decimal}</label>
          <select id="map-dec" className="input" value={form.decimal} onChange={(e) => setForm({ ...form, decimal: e.target.value as "comma" | "dot" })}>
            <option value="comma">{m.decimals.comma}</option>
            <option value="dot">{m.decimals.dot}</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {column("counterparty", true)}
        {column("purpose", true)}
        {column("balance", true)}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.invert} onChange={(e) => setForm({ ...form, invert: e.target.checked })} />
        {m.invert}
      </label>
      <button className="btn-primary">{m.check}</button>
    </form>
  );
}

// ---------- Categories ----------

export function BudgetCategoriesPage() {
  const { t } = useI18n();
  const b = t.budget;
  const { confirm, prompt } = useDialogs();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: BUDGET });
  const create = useMutation({ mutationFn: (x: { name: string; parentId: string | null }) => api.createBudgetCategory(x.name, x.parentId), onSuccess: invalidate });
  const rename = useMutation({ mutationFn: (x: { id: string; name: string | null }) => api.renameBudgetCategory(x.id, x.name), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: api.deleteBudgetCategory, onSuccess: invalidate });
  const neutral = useMutation({ mutationFn: (c: BudgetCategoryDto) => api.setBudgetCategoryNeutral(c, !c.neutral), onSuccess: invalidate });
  const [moving, setMoving] = useState<BudgetCategoryDto | null>(null);
  // Categories are shared by all accounts: everyone adds, only admins change or delete them
  const isAdmin = authClient.useSession().data?.user.role === "admin";

  const ask = async (title: string, value = "") => {
    const name = await prompt(title, { label: b.name, initial: value, maxLength: 60 });
    return name?.trim() ? name.trim() : null;
  };
  const actions = (c: BudgetCategoryDto) => (
    <span className="flex shrink-0 gap-1">
      {!c.parentId && (
        <button className="rounded p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100" title={b.addSub} aria-label={b.addSub} onClick={async () => { const name = await ask(b.addSub); if (name) create.mutate({ name, parentId: c.id }); }}>
          <Icon name="add" className="size-4" />
        </button>
      )}
      {isAdmin && (!c.parentId || !categories.byId.get(c.parentId)?.neutral) && (
        <button
          className={`rounded p-1 hover:text-stone-900 dark:hover:text-stone-100 ${c.neutral ? "text-amber-600" : "text-stone-400"}`}
          title={c.neutral ? b.neutralOff : b.neutralOn}
          aria-label={c.neutral ? b.neutralOff : b.neutralOn}
          aria-pressed={c.neutral}
          onClick={() => neutral.mutate(c)}
        >
          <Icon name="block" className="size-4" />
        </button>
      )}
      {/* Two levels only: a top category with subcategories stays where it is */}
      {isAdmin && (c.parentId || !categories.children(c.id).length) && (
        <button className="rounded p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100" title={b.moveCategory} aria-label={b.moveCategory} onClick={() => setMoving(c)}>
          <Icon name="drive_file_move" className="size-4" />
        </button>
      )}
      {isAdmin && (
        <button className="rounded p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100" title={b.rename} aria-label={b.rename} onClick={async () => { const name = await ask(b.rename, categories.name(c)); if (name) rename.mutate({ id: c.id, name }); }}>
          <Icon name="edit" className="size-4" />
        </button>
      )}
      {isAdmin && c.preset && c.name && (
        <button className="rounded p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100" title={b.resetName} aria-label={b.resetName} onClick={() => rename.mutate({ id: c.id, name: null })}>
          <Icon name="history" className="size-4" />
        </button>
      )}
      {isAdmin && (
        <button className="rounded p-1 text-stone-400 hover:text-red-600" title={t.common.delete} aria-label={t.common.delete} onClick={async () => (await confirm(b.confirmDeleteCategory(categories.name(c)))) && remove.mutate(c.id)}>
          <Icon name="delete" className="size-4" />
        </button>
      )}
    </span>
  );
  return (
    <Frame>
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{b.categoriesHint}</p>
        <button className="btn-primary" onClick={async () => { const name = await ask(b.addCategory); if (name) create.mutate({ name, parentId: null }); }}>
          <Icon name="add" className="size-4" />
          {b.addCategory}
        </button>
      </div>
      {(create.error || rename.error || remove.error || neutral.error) && <p className="text-sm text-red-600">{errorText(t, create.error ?? rename.error ?? remove.error ?? neutral.error)}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {categories.tops.map((top) => (
          <section key={top.id} className="card space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="flex-1 font-semibold">
                {categories.name(top)}
                {top.neutral && <span className="ml-2 text-xs font-normal text-amber-700 dark:text-amber-400">{b.neutral}</span>}
              </h2>
              {actions(top)}
            </div>
            <ul className="space-y-0.5">
              {categories.children(top.id).map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 truncate">
                    {categories.name(c)}
                    {c.neutral && <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">{b.neutral}</span>}
                  </span>
                  {actions(c)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {moving && (
        <Modal title={`${b.moveCategory}: ${categories.name(moving)}`} onClose={() => setMoving(null)}>
          <MoveCategoryForm category={moving} categories={categories} onDone={() => { setMoving(null); invalidate(); }} />
        </Modal>
      )}
    </Frame>
  );
}

function MoveCategoryForm({ category, categories, onDone }: { category: BudgetCategoryDto; categories: Categories; onDone: () => void }) {
  const { t } = useI18n();
  const b = t.budget;
  const [parentId, setParentId] = useState(category.parentId ?? "");
  const move = useMutation({ mutationFn: () => api.moveBudgetCategory(category, parentId || null), onSuccess: onDone });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); move.mutate(); }}>
      <div>
        <label className="label" htmlFor="move-parent">{b.moveTo}</label>
        <select id="move-parent" className="input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">{b.ownTop}</option>
          {categories.tops.filter((top) => top.id !== category.id).map((top) => (
            <option key={top.id} value={top.id}>{categories.name(top)}</option>
          ))}
        </select>
      </div>
      <p className="text-sm text-stone-500">{b.moveHint}</p>
      {move.error && <p className="text-sm text-red-600">{errorText(t, move.error)}</p>}
      <button className="btn-primary" disabled={move.isPending || parentId === (category.parentId ?? "")}>{t.common.save}</button>
    </form>
  );
}

// ---------- Rules ----------

export function BudgetRulesPage() {
  const { t } = useI18n();
  const b = t.budget;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const { data = [], isLoading } = useQuery({ queryKey: [...BUDGET, "rules"], queryFn: api.budgetRules });
  const { data: accounts = [] } = useQuery({ queryKey: [...BUDGET, "accounts"], queryFn: api.budgetAccounts });
  const [editing, setEditing] = useState<BudgetRuleDto | "new" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: BUDGET });
  const move = useMutation({ mutationFn: (x: { id: string; direction: "up" | "down" }) => api.moveBudgetRule(x.id, x.direction), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: api.deleteBudgetRule, onSuccess: invalidate });
  const apply = useMutation({
    mutationFn: api.applyBudgetRules,
    onSuccess: (r) => {
      setMessage(b.applied(r.changed));
      invalidate();
    },
  });

  return (
    <Frame>
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{b.rulesHint}</p>
        <button className="btn-secondary" disabled={apply.isPending} onClick={() => apply.mutate()}>{b.applyRules}</button>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {b.addRule}
        </button>
      </div>
      {message && <p className="text-sm text-brand-700 dark:text-brand-500">{message}</p>}
      <Suggestions accounts={accounts} categories={categories} onCreated={(changed) => setMessage(b.applied(changed))} />
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : !data.length ? (
        <p className="card text-sm text-stone-500">{b.noRules}</p>
      ) : (
        <ul className="card divide-y divide-stone-100 p-0 dark:divide-stone-800">
          {data.map((r, i) => (
            <li key={r.id} className="flex items-center gap-2 px-4 py-2 text-sm">
              <button className="min-w-0 flex-1 text-left" onClick={() => setEditing(r)}>
                <span className="block">
                  <RuleConditions r={r} />
                  <span className="text-stone-500"> → </span>
                  <span className="font-medium">{r.transfer ? b.transferShort : categories.label(r.categoryId)}</span>
                </span>
                <span className="block text-xs text-stone-500">
                  {[r.direction !== "any" ? b.directions[r.direction] : null, r.accountId ? accounts.find((a) => a.id === r.accountId)?.name : null, b.matches(r.matches)].filter(Boolean).join(" · ")}
                </span>
              </button>
              <button className="rounded p-1 text-stone-400 hover:text-stone-900 disabled:opacity-30 dark:hover:text-stone-100" disabled={i === 0} aria-label={t.areas.up} onClick={() => move.mutate({ id: r.id, direction: "up" })}>
                <Icon name="expand_less" className="size-4" />
              </button>
              <button className="rounded p-1 text-stone-400 hover:text-stone-900 disabled:opacity-30 dark:hover:text-stone-100" disabled={i === data.length - 1} aria-label={t.areas.down} onClick={() => move.mutate({ id: r.id, direction: "down" })}>
                <Icon name="expand_more" className="size-4" />
              </button>
              <button className="rounded p-1 text-stone-400 hover:text-red-600" aria-label={t.common.delete} onClick={async () => (await confirm(b.confirmDeleteRule(r.counterpartyText || r.purposeText || r.text || "…"))) && remove.mutate(r.id)}>
                <Icon name="delete" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal title={editing === "new" ? b.addRule : b.editRule} onClose={() => setEditing(null)}>
          <RuleForm
            rule={editing === "new" ? null : editing}
            accounts={accounts}
            categories={categories}
            onDone={(changed) => {
              setEditing(null);
              setMessage(b.applied(changed));
            }}
          />
        </Modal>
      )}
    </Frame>
  );
}

/** Frequent uncategorised bookings, each with a rule to create in one go. */
function Suggestions({ accounts, categories, onCreated }: { accounts: BudgetAccountDto[]; categories: Categories; onCreated: (changed: number) => void }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const { data = [] } = useQuery({ queryKey: [...BUDGET, "suggestions"], queryFn: api.budgetRuleSuggestions });
  if (!data.length) return null;
  const hasCash = accounts.some((a) => a.kind === "cash" && !a.archived);
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">{b.suggestions}</h2>
        <p className="text-sm text-stone-500">{b.suggestionsHint}</p>
      </div>
      <ul className="divide-y divide-stone-100 dark:divide-stone-800">
        {data.map((s) => (
          <SuggestionRow key={s.text.toLowerCase()} s={s} categories={categories} hasCash={hasCash} locale={locale} onCreated={onCreated} />
        ))}
      </ul>
    </section>
  );
}

function SuggestionRow({ s, categories, hasCash, locale, onCreated }: { s: BudgetRuleSuggestionDto; categories: Categories; hasCash: boolean; locale: string; onCreated: (changed: number) => void }) {
  const { t } = useI18n();
  const b = t.budget;
  const queryClient = useQueryClient();
  const [text, setText] = useState(s.text);
  // "transfer" or a category id
  const [target, setTarget] = useState<string | null>(s.cash && hasCash ? "transfer" : null);
  const create = useMutation({
    mutationFn: () => api.saveBudgetRule(null, { text: text.trim(), direction: s.direction, accountId: null, categoryId: target === "transfer" ? null : target, transfer: target === "transfer" }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      onCreated(r.changed);
    },
  });
  const search = { q: s.text };
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{s.counterparties.join(", ") || s.text}</span>
        <Link to="/finance/bookings" search={search} className="text-sm text-stone-500 hover:underline">
          {b.matches(s.count)} · <span className="tabular-nums">{money(locale, s.amount)}</span>
        </Link>
      </div>
      {s.example && <p className="truncate text-xs text-stone-500">{s.example}</p>}
      {s.cash && <p className="text-xs text-stone-500">{hasCash ? b.cashHint : b.cashHintNoAccount}</p>}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (target && text.trim().length >= 2) create.mutate();
        }}
      >
        <span className="text-sm text-stone-500">{b.contains}</span>
        <input className="input w-36" value={text} maxLength={100} aria-label={b.contains} onChange={(e) => setText(e.target.value)} />
        <span className="text-sm text-stone-500">→</span>
        <select className="input w-auto min-w-40 flex-1" value={target ?? ""} aria-label={b.category} onChange={(e) => setTarget(e.target.value || null)}>
          <option value="">{b.chooseTarget}</option>
          <option value="transfer">{b.transferShort}</option>
          {categories.tops.map((top) => (
            <optgroup key={top.id} label={categories.name(top)}>
              <option value={top.id}>{categories.name(top)}</option>
              {categories.children(top.id).map((c) => (
                <option key={c.id} value={c.id}>{"\u2003"}{categories.name(c)}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <button className="btn-primary" disabled={!target || text.trim().length < 2 || create.isPending}>
          {b.createRule}
        </button>
      </form>
      {create.error && <p className="text-sm text-red-600">{errorText(t, create.error)}</p>}
    </li>
  );
}

/** "Counterparty „rewe“ · purpose „abo“ · 10,00 € – 50,00 €" */
function RuleConditions({ r }: { r: BudgetRuleDto }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const parts: ReactNode[] = [];
  const text = (label: string, value: string) => (
    <span key={label}>
      <span className="text-stone-500">{label} </span>
      <span className="font-medium">„{value}“</span>
    </span>
  );
  if (r.counterpartyText) parts.push(text(b.condCounterparty, r.counterpartyText));
  if (r.purposeText) parts.push(text(b.condPurpose, r.purposeText));
  if (r.text) parts.push(text(b.condAny, r.text));
  if (r.amountMin !== null || r.amountMax !== null) {
    parts.push(
      <span key="amount" className="font-medium tabular-nums">
        {r.amountMin !== null && r.amountMax !== null
          ? `${money(locale, r.amountMin)} – ${money(locale, r.amountMax)}`
          : r.amountMin !== null
            ? b.amountFrom(money(locale, r.amountMin))
            : b.amountTo(money(locale, r.amountMax!))}
      </span>,
    );
  }
  return <>{parts.flatMap((p, i) => (i ? [<span key={`and${i}`} className="text-stone-500"> {b.and} </span>, p] : [p]))}</>;
}

function RuleForm({ rule, accounts, categories, onDone }: { rule: BudgetRuleDto | null; accounts: BudgetAccountDto[]; categories: Categories; onDone: (changed: number) => void }) {
  const { t } = useI18n();
  const b = t.budget;
  const queryClient = useQueryClient();
  const { locale } = useI18n();
  const cents = (n: number | null | undefined) => (n === null || n === undefined ? "" : moneyInputValue(n, locale));
  const [form, setForm] = useState({
    counterpartyText: rule?.counterpartyText ?? "",
    purposeText: rule?.purposeText ?? "",
    text: rule?.text ?? "",
    amountMin: cents(rule?.amountMin),
    amountMax: cents(rule?.amountMax),
    direction: rule?.direction ?? ("out" as BudgetDirection),
    accountId: rule?.accountId ?? null,
    categoryId: rule?.categoryId ?? null,
    transfer: rule?.transfer ?? false,
  });
  const save = useMutation({
    mutationFn: () =>
      api.saveBudgetRule(rule?.id ?? null, {
        ...form,
        amountMin: min,
        amountMax: max,
        categoryId: form.transfer ? null : form.categoryId,
      }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      onDone(r.changed);
    },
  });
  const amount = (s: string) => (s.trim() ? parseMoney(s) : null);
  const min = amount(form.amountMin);
  const max = amount(form.amountMax);
  const texts = [form.counterpartyText, form.purposeText, form.text].map((x) => x.trim());
  const amountsOk = (!form.amountMin.trim() || (min !== null && min >= 0)) && (!form.amountMax.trim() || (max !== null && max >= 0)) && (min === null || max === null || min <= max);
  const valid =
    texts.every((x) => x === "" || x.length >= 2) && (texts.some(Boolean) || min !== null || max !== null) && amountsOk && (form.transfer || !!form.categoryId);
  const textField = (key: "counterpartyText" | "purposeText" | "text", label: string) => (
    <div>
      <label className="label" htmlFor={`r-${key}`}>{label}</label>
      <input id={`r-${key}`} className="input" maxLength={100} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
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
      <p className="text-sm text-stone-500">{b.conditionsHint}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {textField("counterpartyText", b.condCounterpartyLabel)}
        {textField("purposeText", b.condPurposeLabel)}
      </div>
      {textField("text", b.condAnyLabel)}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="r-min">{b.amountMin}</label>
          <input id="r-min" className="input" inputMode="decimal" placeholder="0,00" value={form.amountMin} onChange={(e) => setForm({ ...form, amountMin: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="r-max">{b.amountMax}</label>
          <input id="r-max" className="input" inputMode="decimal" value={form.amountMax} onChange={(e) => setForm({ ...form, amountMax: e.target.value })} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="r-dir">{b.ruleDirection}</label>
          <select id="r-dir" className="input" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value as BudgetDirection })}>
            {BUDGET_DIRECTIONS.map((d) => (
              <option key={d} value={d}>{b.directions[d]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="r-acc">{b.account}</label>
          <select id="r-acc" className="input" value={form.accountId ?? ""} onChange={(e) => setForm({ ...form, accountId: e.target.value || null })}>
            <option value="">{b.allAccounts}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.transfer} onChange={(e) => setForm({ ...form, transfer: e.target.checked })} />
        {b.transfer}
      </label>
      {!form.transfer && (
        <div>
          <label className="label" htmlFor="r-cat">{b.category}</label>
          <CategorySelect id="r-cat" value={form.categoryId} onChange={(id) => setForm({ ...form, categoryId: id })} categories={categories} />
        </div>
      )}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={!valid || save.isPending}>{t.common.save}</button>
    </form>
  );
}

// ---------- Dashboard tile ----------

export function BudgetTile() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const month = thisMonth();
  const { data } = useQuery({ queryKey: [...BUDGET, "month", month], queryFn: () => api.budgetMonth(month) });
  if (!data) return null;
  if (!data.accounts.length) return <p className="text-sm text-stone-500">{b.noAccounts}</p>;
  return (
    <div className="space-y-1 text-sm">
      <p className="flex gap-2">
        <span className="flex-1 text-stone-500">{b.income}</span>
        <span className="tabular-nums text-brand-700 dark:text-brand-500">{money(locale, data.income)}</span>
      </p>
      <p className="flex gap-2">
        <span className="flex-1 text-stone-500">{b.expenses}</span>
        <span className="tabular-nums">{money(locale, data.expenses)}</span>
      </p>
      <LimitAlerts month={month} compact />
      {data.uncategorised > 0 && (
        <Link to="/finance/bookings" search={{ category: "none" }} className="block font-medium text-amber-700 hover:underline dark:text-amber-400">
          {b.uncategorised(data.uncategorised)}
        </Link>
      )}
    </div>
  );
}
