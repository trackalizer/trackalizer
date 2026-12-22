import { useQuery } from "@tanstack/react-query";
import { isLiability, type BudgetAssetDto, type BudgetAssetKind } from "@trackalizer/shared";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BUDGET_QUERY, money, thisMonth } from "../components/budget/categories.ts";
import { Button, Card, ErrorText, Icon, Muted, type IconName } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

export const ASSETS_QUERY = [...BUDGET_QUERY, "assets"] as const;
export const ASSET_ICONS: Record<BudgetAssetKind, IconName> = { vehicle: "directions-car", property: "house", other: "inventory-2", loan: "request-quote" };

/** Net worth: accounts + assets − loans, and the assets and loans with their current value; tap one to enter a value. */
export default function AssetsScreen() {
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const a = t.budget.assets;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const assets = useQuery({ queryKey: ASSETS_QUERY, queryFn: api.budgetAssets });
  const worth = useQuery({ queryKey: [...BUDGET_QUERY, "networth", "now"], queryFn: () => api.budgetNetWorth(thisMonth()) });
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([assets.refetch(), worth.refetch()]);
    setRefreshing(false);
  };
  const date = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale);
  const visible = (assets.data ?? []).filter((x) => !x.archived);
  const current = worth.data?.current;

  const row = (x: BudgetAssetDto) => (
    <Pressable
      key={x.id}
      onPress={() => router.push({ pathname: "/asset-value", params: { id: x.id } })}
      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      <Icon name={ASSET_ICONS[x.kind]} color={c.muted} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={1}>{x.name}</Text>
        <Muted style={{ fontSize: 12 }}>{[a.kinds[x.kind], x.vehicleName, x.valueDate ? a.since(date(x.valueDate)) : a.noValue].filter(Boolean).join(" · ")}</Muted>
      </View>
      <Text style={{ color: isLiability(x.kind) && x.value ? c.danger : c.text, fontWeight: "600" }}>
        {x.value === null ? "–" : money(locale, isLiability(x.kind) ? -x.value : x.value)}
      </Text>
      <Pressable hitSlop={8} accessibilityLabel={a.edit} onPress={() => router.push({ pathname: "/asset", params: { id: x.id } })}>
        <Icon name="edit" size={18} color={c.muted} />
      </Pressable>
    </Pressable>
  );
  const owned = visible.filter((x) => !isLiability(x.kind));
  const owed = visible.filter((x) => isLiability(x.kind));

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <Stack.Screen options={{ title: a.title }} />
      {current && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[
            { label: a.accounts, value: current.accounts },
            ...(current.portfolios ? [{ label: a.depots, value: current.portfolios }] : []),
            { label: a.owned, value: current.assets },
            { label: a.owed, value: -current.liabilities },
            { label: a.netWorth, value: current.net },
          ].map((x) => (
            <Card key={x.label} style={{ flexBasis: "47%", flexGrow: 1, gap: 2 }}>
              <Muted style={{ fontSize: 12 }}>{x.label}</Muted>
              <Text style={{ color: x.value < 0 ? c.danger : c.text, fontSize: 17, fontWeight: "600" }}>{money(locale, x.value)}</Text>
            </Card>
          ))}
        </View>
      )}
      {assets.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : assets.error ? (
        <ErrorText>{errorText(t, assets.error)}</ErrorText>
      ) : !visible.length ? (
        <Card>
          <Muted>{a.none}</Muted>
        </Card>
      ) : (
        <>
          {owned.length > 0 && (
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              <Text style={{ color: c.text, fontWeight: "600", paddingTop: 6 }}>{a.owned}</Text>
              {owned.map(row)}
            </Card>
          )}
          {owed.length > 0 && (
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              <Text style={{ color: c.text, fontWeight: "600", paddingTop: 6 }}>{a.owed}</Text>
              {owed.map(row)}
            </Card>
          )}
        </>
      )}
      <Button title={a.add} icon="add" variant="secondary" onPress={() => router.push("/asset")} />
      <Muted style={{ fontSize: 12 }}>{a.hint}</Muted>
    </ScrollView>
  );
}
