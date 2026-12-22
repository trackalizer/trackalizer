import { useQuery } from "@tanstack/react-query";
import { FLOW_PALETTE, type ContractDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, G, Text as SvgText } from "react-native-svg";
import { percent } from "../components/budget/MoneyFlow.tsx";
import { BUDGET_QUERY, money } from "../components/budget/categories.ts";
import { contractEnded, useContracts, useGroupBy, useGroupContracts } from "../components/budget/contracts.tsx";
import { Card, ErrorText, Icon, Muted, Segmented } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** The last four whole quarters ("2026-Q3", …), for the average monthly income. */
function lastQuarters(): string[] {
  return Array.from({ length: 4 }, (_, i) => {
    const d = new Date(`${today().slice(0, 7)}-01T00:00:00`);
    d.setMonth(d.getMonth() - 3 * (i + 1));
    return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  });
}

/** The running contracts' fixed costs per month or year by kind or top category: ring, share of income, each group with its contracts – as on the web. */
export default function ContractCostsScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ unit?: string }>();
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const contracts = useContracts();
  const [unit, setUnit] = useState<"month" | "year">(params.unit === "year" ? "year" : "month");
  const [groupBy, setGroupBy] = useGroupBy();
  const group = useGroupContracts();
  const [picked, setPicked] = useState<string | null>(null);
  const quarters = lastQuarters();
  const income = useQuery({
    queryKey: [...BUDGET_QUERY, "fixed-income", quarters[0]],
    queryFn: async () => (await Promise.all(quarters.map((quarter) => api.budgetPeriod({ quarter })))).reduce((s, p) => s + p.income, 0) / 12,
  });

  if (contracts.isPending) return <ActivityIndicator color={c.brand} style={{ marginTop: 24 }} />;
  if (contracts.error) return <View style={{ padding: 14 }}><ErrorText>{errorText(t, contracts.error)}</ErrorText></View>;

  const running = contracts.data.contracts.filter((x) => !contractEnded(x));
  const value = (x: ContractDto) => (unit === "month" ? x.status.monthly : x.status.yearly);
  const groups = group(running.filter((x) => value(x) > 0), groupBy)
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => value(b) - value(a)), total: g.items.reduce((s, x) => s + value(x), 0) }))
    .sort((a, b) => b.total - a.total);
  const total = groups.reduce((s, g) => s + g.total, 0);
  const color = new Map(groups.map((g, i) => [g.key, FLOW_PALETTE[i % FLOW_PALETTE.length]!]));
  const share = (v: number) => percent(locale, total ? v / total : 0);
  const monthlyTotal = running.reduce((s, x) => s + x.status.monthly, 0);
  const active = picked ? groups.find((g) => g.key === picked) : undefined;
  const r = 60;
  const length = 2 * Math.PI * r;
  let offset = 0;
  const label = (text: string) => (text.length > 22 ? `${text.slice(0, 21)}…` : text);

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen options={{ title: k.breakdown }} />
      <Segmented
        stretch
        value={unit}
        onChange={setUnit}
        options={[
          { value: "month", label: k.unitMonth },
          { value: "year", label: k.unitYear },
        ]}
      />
      <Segmented
        stretch
        value={groupBy}
        onChange={(by) => (setGroupBy(by), setPicked(null))}
        options={[
          { value: "kind", label: k.groupByKind },
          { value: "category", label: k.groupByCategory },
        ]}
      />
      {!groups.length ? (
        <Card>
          <Muted>{k.none}</Muted>
        </Card>
      ) : (
        <>
          <View style={{ alignItems: "center" }}>
            <Svg width={170} height={170} viewBox="0 0 170 170">
              <G rotation={-90} origin="85, 85">
                {groups.map((g) => {
                  const dash = (g.total / total) * length;
                  const el = (
                    <Circle
                      key={g.key}
                      cx={85}
                      cy={85}
                      r={r}
                      fill="none"
                      stroke={color.get(g.key)}
                      strokeWidth={picked === g.key ? 26 : 20}
                      strokeDasharray={`${dash} ${length - dash}`}
                      strokeDashoffset={-offset}
                      opacity={picked && picked !== g.key ? 0.35 : 1}
                      onPress={() => setPicked(picked === g.key ? null : g.key)}
                    />
                  );
                  offset += dash;
                  return el;
                })}
              </G>
              <SvgText x={85} y={84} textAnchor="middle" fontSize={14} fontWeight="700" fill={c.text}>
                {money(locale, active ? active.total : total)}
              </SvgText>
              <SvgText x={85} y={101} textAnchor="middle" fontSize={10} fill={c.muted}>
                {active ? label(`${active.label} · ${share(active.total)}`) : unit === "month" ? k.monthlyTotal : k.yearlyTotal}
              </SvgText>
            </Svg>
          </View>
          {unit === "year" && <Muted style={{ fontSize: 12, textAlign: "center" }}>{k.yearHint}</Muted>}
          <Card>
            <Text style={{ color: c.text }}>
              {income.isPending ? t.common.loading : income.data && income.data > 0 ? k.ofIncome(percent(locale, monthlyTotal / income.data), money(locale, Math.round(income.data))) : k.noIncome}
            </Text>
          </Card>
          {groups.map((g) => (
            <Card key={g.key} style={{ gap: 4, borderColor: picked === g.key ? c.brand : c.border }}>
              <Pressable onPress={() => setPicked(picked === g.key ? null : g.key)} style={{ gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.get(g.key) }} />
                  {g.icon && <Icon name={g.icon} size={16} color={c.muted} />}
                  <Text style={{ color: c.text, fontWeight: "600", flex: 1 }} numberOfLines={1}>{g.label}</Text>
                  <Muted style={{ fontSize: 12 }}>{share(g.total)}</Muted>
                  <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, g.total)}</Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border }}>
                  <View style={{ height: 6, borderRadius: 3, width: `${total ? (g.total / total) * 100 : 0}%`, backgroundColor: color.get(g.key) }} />
                </View>
              </Pressable>
              {g.items.map((x) => (
                <Pressable
                  key={x.id}
                  onPress={() => router.push({ pathname: "/contract", params: { id: x.id } })}
                  style={({ pressed }) => [{ flexDirection: "row", gap: 8, paddingVertical: 3, paddingLeft: 18 }, pressed && { opacity: 0.6 }]}
                >
                  <Text style={{ color: c.muted, flex: 1 }} numberOfLines={1}>{x.name}</Text>
                  <Text style={{ color: c.muted }}>{money(locale, value(x))}</Text>
                </Pressable>
              ))}
            </Card>
          ))}
        </>
      )}
    </ScrollView>
  );
}
