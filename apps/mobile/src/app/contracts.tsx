import { hasConditions, type ContractDto } from "@trackalizer/shared";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { money } from "../components/budget/categories.ts";
import { CONTRACT_ICONS, ContractWarnings, contractEnded, dayText, nextDeadline, useContracts, useGroupBy, useGroupContracts } from "../components/budget/contracts.tsx";
import { Card, ErrorText, Icon, Muted, Segmented } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Contracts, read-only: fixed cost tiles (open the breakdown), the contracts by kind or category with warnings; tap one for its details. */
export default function ContractsScreen() {
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const c = useTheme();
  const { serverUrl } = useSession();
  const router = useRouter();
  const contracts = useContracts();
  const [groupBy, setGroupBy] = useGroupBy();
  const group = useGroupContracts();
  const [showEnded, setShowEnded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await contracts.refetch();
    setRefreshing(false);
  };
  const all = contracts.data?.contracts ?? [];
  const running = all.filter((x) => !contractEnded(x));
  // Latest end first; archived ones without an end date last
  const endedContracts = all.filter((x) => contractEnded(x)).sort((a, b) => (b.endDate ?? "").localeCompare(a.endDate ?? ""));
  const deadline = nextDeadline(all);
  const totals = contracts.data?.totals;
  const suggestions = contracts.data?.suggestions.length ?? 0;

  const row = (x: ContractDto, line = true) => {
    const s = x.status;
    const ended = contractEnded(x);
    return (
      <Pressable
        key={x.id}
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/contract", params: { id: x.id } })}
        style={({ pressed }) => [{ gap: 4, paddingVertical: 9, borderTopWidth: line ? 1 : 0, borderColor: c.border, opacity: ended ? 0.6 : 1 }, pressed && { opacity: 0.5 }]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name={CONTRACT_ICONS[x.kind]} color={c.brand} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: "500" }} numberOfLines={1}>{x.name}</Text>
            <Muted style={{ fontSize: 12 }}>
              {[
                ended ? (x.endDate ? k.ended(dayText(locale, x.endDate)) : k.archived) : "",
                s.lastDate ? k.lastPayment(dayText(locale, s.lastDate)) : "",
                s.nextDue && !s.missing ? k.nextDue(dayText(locale, s.nextDue)) : "",
                hasConditions(x) ? "" : k.byHand,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Muted>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, x.interval ? x.amount : s.yearly)}</Text>
            <Muted style={{ fontSize: 11 }}>{x.interval ? k.intervals[x.interval] : `${k.intervals[0]} · ${k.unitYear}`}</Muted>
            {x.interval > 1 && <Muted style={{ fontSize: 11 }}>{money(locale, s.monthly)} {k.perMonth}</Muted>}
          </View>
        </View>
        {!ended && <ContractWarnings contract={x} />}
      </Pressable>
    );
  };

  const tile = (label: string, value: string, sub?: string, onPress?: () => void) => (
    <Pressable key={label} onPress={onPress} disabled={!onPress} style={({ pressed }) => [{ flexBasis: "47%", flexGrow: 1 }, pressed && { opacity: 0.6 }]}>
      <Card style={{ gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Muted style={{ fontSize: 12, flex: 1 }}>{label}</Muted>
          {onPress && <Icon name="donut-large" size={14} color={c.muted} />}
        </View>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }} numberOfLines={1}>{value}</Text>
        {!!sub && <Muted style={{ fontSize: 12 }}>{sub}</Muted>}
      </Card>
    </Pressable>
  );
  const openCosts = (unit: "month" | "year") => router.push({ pathname: "/contract-costs", params: { unit } });

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <Stack.Screen options={{ title: k.title }} />
      {contracts.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : contracts.error ? (
        <ErrorText>{errorText(t, contracts.error)}</ErrorText>
      ) : (
        <>
          {totals && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {tile(k.monthlyTotal, money(locale, totals.monthly), undefined, () => openCosts("month"))}
              {tile(k.yearlyTotal, money(locale, totals.yearly), undefined, () => openCosts("year"))}
              {tile(k.count, String(totals.count))}
              {tile(k.nextDeadline, deadline ? dayText(locale, deadline.status.cancellation!.cancelBy) : k.noDeadline, deadline?.name)}
            </View>
          )}
          {suggestions > 0 && (
            <Pressable onPress={() => void Linking.openURL(`${serverUrl}/finance/contracts`)}>
              <Card style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Icon name="lightbulb-outline" color={c.brand} />
                <Text style={{ color: c.text, flex: 1 }}>{k.suggestions(suggestions)}</Text>
                <Icon name="open-in-new" size={18} color={c.muted} />
              </Card>
            </Pressable>
          )}
          {!all.length ? (
            <Card>
              <Muted>{k.none}</Muted>
            </Card>
          ) : (
            <>
              <Segmented
                stretch
                value={groupBy}
                onChange={setGroupBy}
                options={[
                  { value: "kind", label: k.groupByKind },
                  { value: "category", label: k.groupByCategory },
                ]}
              />
              {group(running, groupBy).map((g) => (
                <Card key={g.key} style={{ gap: 0, paddingBottom: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 6 }}>
                    <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{g.label}</Text>
                    <Muted style={{ fontSize: 12 }}>
                      {money(locale, g.items.reduce((s, x) => s + x.status.monthly, 0))} {k.perMonth}
                    </Muted>
                  </View>
                  {g.items.map((x) => row(x))}
                </Card>
              ))}
              {endedContracts.length > 0 && (
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showEnded }} onPress={() => setShowEnded(!showEnded)} style={{ alignSelf: "center", paddingVertical: 6 }}>
                  <Text style={{ color: c.brand }}>{showEnded ? k.hideEnded : k.showEnded(endedContracts.length)}</Text>
                </Pressable>
              )}
              {showEnded && endedContracts.length > 0 && <Card style={{ gap: 0, paddingVertical: 4 }}>{endedContracts.map((x, i) => row(x, i > 0))}</Card>}
            </>
          )}
        </>
      )}
      <Muted style={{ fontSize: 12 }}>{k.hint}</Muted>
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/finance/contracts`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand, flexShrink: 1 }}>{k.manageInBrowser}</Text>
      </Pressable>
    </ScrollView>
  );
}
