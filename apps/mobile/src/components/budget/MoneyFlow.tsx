import { FLOW_COLORS, FLOW_PALETTE, FLOW_TREE_COLUMN, linkColor, pathLinks, sankeyLayout, spreadLabels, type BudgetFlow, type BudgetPeriodDto } from "@trackalizer/shared";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import { useI18n } from "../../i18n/index.ts";
import { useTheme } from "../../lib/theme.ts";
import { money, useCategories } from "./categories.ts";

export const percent = (locale: string, share: number) => share.toLocaleString(locale, { style: "percent", maximumFractionDigits: Math.abs(share) < 0.1 ? 1 : 0 });

/**
 * The period's money flow as a Sankey: income → budget → expenses by top category →
 * subcategories. Wider than a phone, so it scrolls sideways; tap a node or band for its amount.
 */
export function MoneyFlow({ flow, colors }: { flow: BudgetFlow; colors: Map<string, string> }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const c = useTheme();
  const [available, setAvailable] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const columns = Math.max(0, ...flow.nodes.map((n) => n.column + 1));
  const rows = Math.max(1, flow.rows, flow.nodes.filter((n) => n.column === 0).length);
  const height = Math.max(340, rows * 42);
  const width = Math.max(available, 700);
  const nodeWidth = 10;
  const layout = available > 0 ? sankeyLayout(flow.nodes, flow.links, { width, height, nodeWidth, gap: 8, maxGap: 28, marginLeft: 125, marginRight: 175, tree: { column: FLOW_TREE_COLUMN, slot: 22 } }) : null;
  // The tapped node's path lights up, the rest fades
  const lit = picked && layout ? pathLinks(layout.links, picked, "middle") : null;
  const litNodes = lit ? new Set([picked, ...[...lit].flatMap((l) => [l.source, l.target])]) : null;
  const meta = new Map(flow.nodes.map((n) => [n.key, n]));
  const labels = layout
    ? Array.from({ length: columns }, (_, col) => {
        const nodes = layout.nodes.filter((n) => n.column === col);
        const ys = spreadLabels(nodes.map((n) => n.y + n.height / 2), 30, 16, height - 16);
        return nodes.map((n, i) => ({ n, y: ys[i]! }));
      }).flat()
    : [];
  const selected = picked ? meta.get(picked) : undefined;
  const toggle = (key: string) => setPicked(picked === key ? null : key);

  return (
    <View style={{ gap: 6 }} onLayout={(e) => setAvailable(Math.floor(e.nativeEvent.layout.width))}>
      <Text style={{ color: c.text, fontWeight: "600" }}>{b.flow}</Text>
      {!flow.total ? (
        <Text style={{ color: c.muted }}>{b.noBookings}</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator>
          {layout && (
            <Svg width={width} height={height}>
              {layout.links.map((l) => {
                const key = l.target === "middle" ? l.source : l.target;
                return <Path key={`${l.source}>${l.target}`} d={l.path} fill={linkColor(colors, l)} opacity={lit ? (lit.has(l) ? 0.75 : 0.1) : 0.35} onPress={() => toggle(key)} />;
              })}
              {layout.nodes.map((n) => (
                <Rect key={n.key} x={n.x} y={n.y} width={nodeWidth} height={Math.max(2, n.height)} rx={2} fill={colors.get(n.key)} opacity={litNodes && !litNodes.has(n.key) ? 0.3 : 1} onPress={() => toggle(n.key)} />
              ))}
              {labels.map(({ n, y }) => {
                const left = n.column === 0;
                const x = left ? n.x - 6 : n.x + nodeWidth + 6;
                const anchor = left ? "end" : "start";
                const lines = [
                  { text: n.label, dy: -3, size: 11, color: c.text, weight: "600" as const },
                  { text: `${money(locale, n.value)} · ${percent(locale, meta.get(n.key)!.share)}`, dy: 10, size: 10, color: c.muted, weight: "400" as const },
                ];
                return (
                  <G key={n.key} opacity={litNodes && !litNodes.has(n.key) ? 0.35 : 1} onPress={() => toggle(n.key)}>
                    {Math.abs(y - (n.y + n.height / 2)) > 6 && <Line x1={left ? n.x : n.x + nodeWidth} y1={n.y + n.height / 2} x2={left ? x + 3 : x - 3} y2={y} stroke={c.border} strokeWidth={1} />}
                    {/* A halo in the card colour first (no paint-order in react-native-svg), then the text */}
                    {[true, false].map((halo) =>
                      lines.map((line, i) => (
                        <SvgText
                          key={`${halo}${i}`}
                          x={x}
                          y={y + line.dy}
                          textAnchor={anchor}
                          fontSize={line.size}
                          fontWeight={line.weight}
                          fill={halo ? c.card : line.color}
                          stroke={halo ? c.card : undefined}
                          strokeWidth={halo ? 4 : 0}
                        >
                          {line.text}
                        </SvgText>
                      )),
                    )}
                  </G>
                );
              })}
            </Svg>
          )}
        </ScrollView>
      )}
      {selected ? (
        <Pressable onPress={() => setPicked(null)}>
          <Text style={{ color: c.text }}>
            {selected.label}: <Text style={{ fontWeight: "600" }}>{money(locale, selected.value)}</Text> · {percent(locale, selected.share)}
          </Text>
        </Pressable>
      ) : (
        <Text style={{ color: c.muted, fontSize: 12 }}>{b.flowHint}</Text>
      )}
      {flow.investedMore !== null && !!flow.total && <Text style={{ color: c.muted, fontSize: 12 }}>{b.flowInvestedMore(money(locale, flow.investedMore))}</Text>}
    </View>
  );
}

/** Expenses or income of the period per top category: ring chart and list; tap one to see it in the ring. */
export function CategoryBreakdown({ period, colors }: { period: BudgetPeriodDto; colors: Map<string, string> }) {
  const { t, locale } = useI18n();
  const b = t.budget;
  const c = useTheme();
  const categories = useCategories();
  const [side, setSide] = useState<"out" | "in">("out");
  const [pct, setPct] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const groups = new Map<string, { amount: number; count: number }>();
  for (const x of period.categories) {
    const top = categories.topOf(x.categoryId) ?? "none";
    const g = groups.get(top) ?? { amount: 0, count: 0 };
    g.amount += x.amount;
    g.count += x.count;
    groups.set(top, g);
  }
  const sign = side === "out" ? -1 : 1;
  const list = [...groups].filter(([, g]) => g.amount * sign > 0).sort((x, y) => y[1].amount * sign - x[1].amount * sign);
  const total = list.reduce((a, [, g]) => a + g.amount, 0);
  const color = (top: string, i: number) => (side === "out" ? (colors.get(`out:${top === "none" ? null : top}`) ?? FLOW_COLORS.uncategorised) : top === "none" ? FLOW_COLORS.uncategorised : FLOW_PALETTE[i % FLOW_PALETTE.length]!);
  const value = (amount: number) => (pct ? percent(locale, total ? amount / total : 0) : money(locale, amount));
  const label = (top: string) => (top === "none" ? b.uncategorisedShort : (categories.label(top) ?? "?"));
  const active = picked ? list.find(([top]) => top === picked) : undefined;
  const r = 60;
  const length = 2 * Math.PI * r;
  let offset = 0;
  const chip = (on: boolean) => ({ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: on ? c.brandSoft : "transparent" });

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{b.categoriesTitle}</Text>
        {(["out", "in"] as const).map((s) => (
          <Pressable key={s} onPress={() => (setSide(s), setPicked(null))} style={chip(side === s)}>
            <Text style={{ color: side === s ? c.brand : c.muted }}>{s === "out" ? b.expenses : b.income}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setPct(!pct)} style={chip(pct)}>
          <Text style={{ color: pct ? c.brand : c.muted }}>%</Text>
        </Pressable>
      </View>
      {!list.length ? (
        <Text style={{ color: c.muted }}>{b.noBookings}</Text>
      ) : (
        <>
          <View style={{ alignItems: "center" }}>
            <Svg width={170} height={170} viewBox="0 0 170 170">
              <G rotation={-90} origin="85, 85">
                {list.map(([top, g], i) => {
                  const dash = (Math.abs(g.amount) / Math.abs(total)) * length;
                  const el = (
                    <Circle
                      key={top}
                      cx={85}
                      cy={85}
                      r={r}
                      fill="none"
                      stroke={color(top, i)}
                      strokeWidth={picked === top ? 26 : 20}
                      strokeDasharray={`${dash} ${length - dash}`}
                      strokeDashoffset={-offset}
                      opacity={picked && picked !== top ? 0.35 : 1}
                      onPress={() => setPicked(picked === top ? null : top)}
                    />
                  );
                  offset += dash;
                  return el;
                })}
              </G>
              <SvgText x={85} y={84} textAnchor="middle" fontSize={14} fontWeight="700" fill={c.text}>
                {active ? value(active[1].amount) : money(locale, total)}
              </SvgText>
              <SvgText x={85} y={101} textAnchor="middle" fontSize={10} fill={c.muted}>
                {active ? (label(active[0]).length > 22 ? `${label(active[0]).slice(0, 21)}…` : label(active[0])) : side === "out" ? b.expensesTotal : b.incomeTotal}
              </SvgText>
            </Svg>
          </View>
          {list.map(([top, g], i) => (
            <Pressable
              key={top}
              onPress={() => setPicked(picked === top ? null : top)}
              style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4, paddingHorizontal: 4, borderRadius: 6, backgroundColor: picked === top ? c.brandSoft : "transparent" }}
            >
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color(top, i) }} />
              <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>
                {label(top)} <Text style={{ color: c.muted }}>({g.count})</Text>
              </Text>
              <Text style={{ color: g.amount > 0 ? c.brand : c.text, fontWeight: "600" }}>{value(g.amount)}</Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}
