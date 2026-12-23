/*
 * Layout of a Sankey diagram in columns: nodes sit in columns left to right, links flow from a
 * node to one in a later column. Used for the budget's money flow (income → budget → expense
 * categories → subcategories). Pure geometry in pixels, so web (SVG) and app draw it alike.
 */

export interface SankeyNodeInput {
  key: string;
  label: string;
  /** Positive amount (e.g. cents); sets the node's height. */
  value: number;
  column: number;
}

export interface SankeyLinkInput {
  source: string;
  target: string;
  value: number;
}

export interface SankeyNode extends SankeyNodeInput {
  x: number;
  y: number;
  height: number;
}

export interface SankeyLink extends SankeyLinkInput {
  /** Upper edge of the band at its start and end, `width` thick. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  /** SVG path of the band (a filled shape). */
  path: string;
}

export interface SankeyLayout {
  nodes: SankeyNode[];
  links: SankeyLink[];
  /** Pixels per unit of value. */
  scale: number;
}

export interface SankeyOptions {
  width: number;
  height: number;
  nodeWidth?: number;
  /** Least space between the nodes of a column (it sets the scale for the fullest column). */
  gap?: number;
  /** Columns with room to spare spread their nodes up to this gap (default: `gap`). */
  maxGap?: number;
  /** Room left of the first and right of the last column (for labels). */
  marginLeft?: number;
  marginRight?: number;
  /**
   * Nodes of this column stand beside their targets in the next one, so a subcategory never ends up
   * next to a stranger; beside a node without targets the next column stays empty. `slot` is the
   * least height a row gets (room for its label).
   */
  tree?: { column: number; slot: number };
}

const bandPath = (x0: number, y0: number, x1: number, y1: number, w: number) => {
  const xm = (x0 + x1) / 2;
  return `M${x0},${y0}C${xm},${y0} ${xm},${y1} ${x1},${y1}L${x1},${y1 + w}C${xm},${y1 + w} ${xm},${y0 + w} ${x0},${y0 + w}Z`;
};

/**
 * Lays out the nodes column by column in the given order, each column centred vertically. The
 * fullest column (with the least gap) sets the scale; the others spread up to `maxGap`. Bands leave a node in the order of their targets and arrive in
 * the order of their sources, so they don't cross needlessly. With `tree`, two columns are laid out
 * together, row by row. Nodes with value ≤ 0 and their links
 * are left out.
 */
export function sankeyLayout(nodeInputs: SankeyNodeInput[], linkInputs: SankeyLinkInput[], options: SankeyOptions): SankeyLayout {
  const { width, height, nodeWidth = 10, gap = 8, marginLeft = 0, marginRight = 0 } = options;
  const maxGap = Math.max(gap, options.maxGap ?? gap);
  const inputs = nodeInputs.filter((n) => n.value > 0);
  const columnCount = Math.max(0, ...inputs.map((n) => n.column + 1));
  const columns = Array.from({ length: columnCount }, (_, c) => inputs.filter((n) => n.column === c));
  const room = (list: SankeyNodeInput[]) => height - Math.max(0, list.length - 1) * gap;
  const totals = columns.map((list) => list.reduce((a, n) => a + n.value, 0));
  const scale = Math.max(0, Math.min(...columns.map((list, c) => (totals[c]! > 0 ? room(list) / totals[c]! : Infinity))));
  let safeScale = Number.isFinite(scale) ? scale : 0;
  // The rows of the tree: a node's targets, or the node itself when it has none
  const { tree } = options;
  const branches = (tree ? (columns[tree.column] ?? []) : []).map((node) => {
    const targets = new Set(linkInputs.filter((l) => l.source === node.key && l.value > 0).map((l) => l.target));
    const children = (columns[tree!.column + 1] ?? []).filter((n) => targets.has(n.key));
    return { node, children, rows: children.length ? children : [node] };
  });
  const rows = branches.flatMap((b) => b.rows);
  const slot = tree ? Math.max(0, Math.min(tree.slot, (height - Math.max(0, rows.length - 1) * gap) / Math.max(1, rows.length))) : 0;
  const rowHeight = (n: SankeyNodeInput) => Math.max(slot, n.value * safeScale);
  const rowsHeight = () => rows.reduce((a, n) => a + rowHeight(n), 0) + Math.max(0, rows.length - 1) * gap;
  if (rows.length && rowsHeight() > height) {
    // Small rows take more than their share: the largest scale at which all fit
    let low = 0;
    let high = safeScale;
    for (let i = 0; i < 40; i++) {
      safeScale = (low + high) / 2;
      if (rowsHeight() > height) high = safeScale;
      else low = safeScale;
    }
    safeScale = low;
  }
  const span = width - marginLeft - marginRight - nodeWidth;
  const columnX = (c: number) => marginLeft + (columnCount > 1 ? (span * c) / (columnCount - 1) : span / 2);

  const nodes: SankeyNode[] = [];
  const byKey = new Map<string, SankeyNode>();
  const place = (n: SankeyNodeInput, y: number) => {
    const node = { ...n, x: columnX(n.column), y, height: n.value * safeScale };
    nodes.push(node);
    byKey.set(n.key, node);
    return node;
  };
  const placeTree = () => {
    const spare = height - rowsHeight();
    const extra = rows.length > 1 ? Math.min(maxGap - gap, Math.max(0, spare / (rows.length - 1))) : 0;
    let y = (spare - Math.max(0, rows.length - 1) * extra) / 2;
    const placed = branches.map(({ node, children, rows: own }) => {
      const centers = own.map((n) => {
        const center = y + rowHeight(n) / 2;
        y += rowHeight(n) + gap + extra;
        return center;
      });
      const middle = (centers[0]! - (own[0]!.value * safeScale) / 2 + centers.at(-1)! + (own.at(-1)!.value * safeScale) / 2) / 2;
      return { node, middle, children: children.map((n, i) => ({ n, center: centers[i]! })) };
    });
    for (const p of placed) place(p.node, p.middle - (p.node.value * safeScale) / 2);
    for (const { n, center } of placed.flatMap((p) => p.children)) place(n, center - (n.value * safeScale) / 2);
  };
  columns.forEach((list, c) => {
    if (branches.length && c === tree!.column) return placeTree();
    if (branches.length && c === tree!.column + 1) return;
    const spare = height - totals[c]! * safeScale;
    const columnGap = list.length > 1 ? Math.min(maxGap, Math.max(gap, spare / (list.length - 1))) : 0;
    let y = (spare - Math.max(0, list.length - 1) * columnGap) / 2;
    for (const n of list) {
      const node = place(n, y);
      y += node.height + columnGap;
    }
  });
  const order = new Map(nodes.map((n, i) => [n.key, i]));

  const links = linkInputs.filter((l) => l.value > 0 && byKey.has(l.source) && byKey.has(l.target));
  const outOffset = new Map<string, number>();
  const inOffset = new Map<string, number>();
  const start = new Map<SankeyLinkInput, number>();
  for (const l of [...links].sort((a, b) => order.get(a.source)! - order.get(b.source)! || order.get(a.target)! - order.get(b.target)!)) {
    const off = outOffset.get(l.source) ?? 0;
    start.set(l, byKey.get(l.source)!.y + off);
    outOffset.set(l.source, off + l.value * safeScale);
  }
  const end = new Map<SankeyLinkInput, number>();
  for (const l of [...links].sort((a, b) => order.get(a.target)! - order.get(b.target)! || order.get(a.source)! - order.get(b.source)!)) {
    const off = inOffset.get(l.target) ?? 0;
    end.set(l, byKey.get(l.target)!.y + off);
    inOffset.set(l.target, off + l.value * safeScale);
  }
  return {
    nodes,
    links: links.map((l) => {
      const x0 = byKey.get(l.source)!.x + nodeWidth;
      const x1 = byKey.get(l.target)!.x;
      const y0 = start.get(l)!;
      const y1 = end.get(l)!;
      const w = l.value * safeScale;
      return { ...l, x0, y0, x1, y1, width: w, path: bandPath(x0, y0, x1, y1, w) };
    }),
    scale: safeScale,
  };
}

/**
 * Label positions (centres) for wanted centres `ys` in one column, moved apart so neighbours are at
 * least `spacing` apart and all stay within [min, max]; the order is kept.
 */
export function spreadLabels(ys: number[], spacing: number, min: number, max: number): number[] {
  const out = ys.map((y) => Math.min(max, Math.max(min, y)));
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + spacing);
  if (out.length && out.at(-1)! > max) {
    out[out.length - 1] = max;
    for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i]!, out[i + 1]! - spacing);
  }
  return out;
}

/**
 * The links on the path through a node (for highlighting on hover): upstream and downstream from
 * it, but not on through `hub` (the middle node – through it every path would light up).
 */
export function pathLinks(links: SankeyLinkInput[], key: string, hub: string): Set<SankeyLinkInput> {
  const out = new Set<SankeyLinkInput>();
  const walk = (k: string, up: boolean) => {
    for (const l of links) {
      if ((up ? l.target : l.source) !== k || out.has(l)) continue;
      out.add(l);
      const next = up ? l.source : l.target;
      if (next !== hub) walk(next, up);
    }
  };
  walk(key, true);
  walk(key, false);
  return out;
}
