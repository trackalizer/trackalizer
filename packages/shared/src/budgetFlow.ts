import type { BudgetCategoryDto } from "./budget.ts";
import type { SankeyLinkInput, SankeyNodeInput } from "./sankey.ts";

/*
 * The budget's money flow as a Sankey graph: income (by subcategory) → budget → expenses by top
 * category → their subcategories, plus the surplus or what came from savings.
 */

export type BudgetFlowKind = "income" | "middle" | "expense" | "sub" | "invested" | "surplus" | "deficit";

export interface BudgetFlowNode extends SankeyNodeInput {
  kind: BudgetFlowKind;
  /** The category whose bookings the node shows (null = uncategorised, undefined = none). */
  categoryId?: string | null;
  /** Share of the budget (the larger of income and expenses), 0–1. */
  share: number;
}

export interface BudgetFlowTexts {
  middle: string;
  surplus: string;
  /** The part of the surplus moved into depots and savings. */
  invested: string;
  deficit: string;
  uncategorised: string;
  /** Suffix for the part booked on a top category that also has subcategories. */
  general: string;
}

export interface BudgetFlow {
  nodes: BudgetFlowNode[];
  links: SankeyLinkInput[];
  income: number;
  expenses: number;
  /** The middle node: max(income, expenses). */
  total: number;
  /** Rows of the expense side (a top category's parts, or itself): sets the height of the diagram. */
  rows: number;
  /** All that was invested when the diagram shows less of it (it ends at the surplus), else null. */
  investedMore: number | null;
}

/** Column of the top categories; their subcategories stand beside them in the next one. */
export const FLOW_TREE_COLUMN = 2;

/**
 * Builds the graph from sums per category (signed cents; categoryId null = uncategorised). The
 * surplus is split into what was invested (up to the surplus) and the rest. A top category counts
 * by its net sum; it is broken down into its subcategories when they all go the
 * same way as the top (a refund inside an expense category keeps it in one piece).
 */
export function budgetFlow(
  sums: { categoryId: string | null; amount: number }[],
  categories: BudgetCategoryDto[],
  name: (c: BudgetCategoryDto) => string,
  texts: BudgetFlowTexts,
  /** Moved into depots and savings (`BudgetPeriodDto.invested`): shown as part of the surplus. */
  invested = 0,
): BudgetFlow {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const topOf = (id: string | null) => {
    const c = id ? byId.get(id) : undefined;
    return c ? (c.parentId ?? c.id) : null;
  };
  const position = (id: string) => {
    const c = byId.get(id);
    return c ? c.position : Number.MAX_SAFE_INTEGER;
  };
  const groups = new Map<string | null, { net: number; parts: Map<string | null, number> }>();
  for (const s of sums) {
    if (!s.amount) continue;
    const top = topOf(s.categoryId);
    const g = groups.get(top) ?? { net: 0, parts: new Map() };
    g.net += s.amount;
    g.parts.set(s.categoryId, (g.parts.get(s.categoryId) ?? 0) + s.amount);
    groups.set(top, g);
  }
  const topLabel = (top: string | null) => (top ? name(byId.get(top)!) : texts.uncategorised);
  const partLabel = (top: string | null, id: string | null) => (id === top ? `${topLabel(top)} ${texts.general}` : name(byId.get(id!)!));
  /** The parts of a group when it can be broken down, biggest first. */
  const breakdown = (top: string | null, g: { net: number; parts: Map<string | null, number> }) => {
    const parts = [...g.parts].filter(([, v]) => v !== 0);
    if (!top || parts.some(([, v]) => Math.sign(v) !== Math.sign(g.net))) return null;
    if (parts.length === 1 && parts[0]![0] === top) return null;
    return parts.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  };
  const bySize = (a: [string | null, { net: number }], b: [string | null, { net: number }]) => Math.abs(b[1].net) - Math.abs(a[1].net) || position(a[0] ?? "") - position(b[0] ?? "");

  const incomeItems: Omit<BudgetFlowNode, "share">[] = [];
  for (const [top, g] of [...groups].filter(([, g]) => g.net > 0).sort(bySize)) {
    const parts = breakdown(top, g);
    if (parts) for (const [id, v] of parts) incomeItems.push({ key: `in:${id}`, label: id === top && parts.length === 1 ? topLabel(top) : partLabel(top, id), value: v, column: 0, kind: "income", categoryId: id });
    else incomeItems.push({ key: `in:${top}`, label: topLabel(top), value: g.net, column: 0, kind: "income", categoryId: top });
  }
  const expenseGroups = [...groups].filter(([, g]) => g.net < 0).sort(bySize);
  const subs = expenseGroups.map(([top, g]) => [top, breakdown(top, g)] as const);
  const hasSubs = subs.some(([, parts]) => parts);
  const income = incomeItems.reduce((a, n) => a + n.value, 0);
  const expenses = expenseGroups.reduce((a, [, g]) => a - g.net, 0);
  const total = Math.max(income, expenses);
  const share = (v: number) => (total > 0 ? v / total : 0);

  const nodes: BudgetFlowNode[] = incomeItems.map((n) => ({ ...n, share: share(n.value) }));
  const links: SankeyLinkInput[] = nodes.map((n) => ({ source: n.key, target: "middle", value: n.value }));
  if (expenses > income) {
    nodes.push({ key: "deficit", label: texts.deficit, value: expenses - income, column: 0, kind: "deficit", share: share(expenses - income) });
    links.push({ source: "deficit", target: "middle", value: expenses - income });
  }
  nodes.push({ key: "middle", label: texts.middle, value: total, column: 1, kind: "middle", share: 1 });
  for (const [top, g] of expenseGroups) {
    const key = `out:${top}`;
    nodes.push({ key, label: topLabel(top), value: -g.net, column: 2, kind: "expense", categoryId: top, share: share(-g.net) });
    links.push({ source: "middle", target: key, value: -g.net });
  }
  if (income > expenses) {
    const put = Math.min(Math.max(0, invested), income - expenses);
    const rest = income - expenses - put;
    if (put > 0) {
      nodes.push({ key: "invested", label: texts.invested, value: put, column: 2, kind: "invested", share: share(put) });
      links.push({ source: "middle", target: "invested", value: put });
    }
    if (rest > 0) {
      nodes.push({ key: "surplus", label: texts.surplus, value: rest, column: 2, kind: "surplus", share: share(rest) });
      links.push({ source: "middle", target: "surplus", value: rest });
    }
  }
  if (hasSubs) {
    for (const [top, parts] of subs) {
      if (!parts) continue;
      for (const [id, v] of parts) {
        const key = `sub:${id}`;
        nodes.push({ key, label: partLabel(top, id), value: -v, column: 3, kind: "sub", categoryId: id, share: share(-v) });
        links.push({ source: `out:${top}`, target: key, value: -v });
      }
    }
  }
  const parents = new Set(links.filter((l) => l.target.startsWith("sub:")).map((l) => l.source));
  const rows = nodes.filter((n) => n.column === 3 || (n.column === FLOW_TREE_COLUMN && !parents.has(n.key))).length;
  const investedMore = invested > Math.max(0, income - expenses) ? invested : null;
  return { nodes, links, income, expenses, total, rows, investedMore };
}

/** Colours of the top categories in the money flow, in order of size; readable light and dark. */
export const FLOW_PALETTE = ["#60a5fa", "#fb923c", "#a78bfa", "#f472b6", "#facc15", "#38bdf8", "#a3e635", "#e879f9", "#fda4af", "#818cf8", "#fbbf24", "#c4b5fd"];
export const FLOW_COLORS = { income: "#14b8a6", invested: "#22c55e", surplus: "#5eead4", deficit: "#ef4444", middle: "#78716c", uncategorised: "#a8a29e" };

/** Colour per node: each top category its own, its subcategories and its band the same. */
export function flowColors(flow: BudgetFlow): Map<string, string> {
  const colors = new Map<string, string>();
  let i = 0;
  for (const n of flow.nodes) {
    if (n.kind === "expense") colors.set(n.key, n.categoryId === null ? FLOW_COLORS.uncategorised : FLOW_PALETTE[i++ % FLOW_PALETTE.length]!);
    else if (n.kind !== "sub") colors.set(n.key, FLOW_COLORS[n.kind]);
  }
  for (const l of flow.links) if (l.target.startsWith("sub:")) colors.set(l.target, colors.get(l.source)!);
  return colors;
}

/** Colour of a band: that of the category it leads to (or comes from, for income). */
export const linkColor = (colors: Map<string, string>, link: { source: string; target: string }) =>
  link.target === "middle" ? colors.get(link.source)! : colors.get(link.target)!;
