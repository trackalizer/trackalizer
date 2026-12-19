import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, stockLow, stockReorderDue } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Button, Card, ErrorText, Icon, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

export const STOCK_QUERY = ["stock"] as const;

/** Stock at home; with `ledgerId` (from a ledger): pick what the person takes; `embedded` in the shopping area's switch. */
export function StockView({ embedded = false }: { embedded?: boolean }) {
  const { t, locale } = useI18n();
  const k = t.stock;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { ledgerId } = useLocalSearchParams<{ ledgerId?: string }>();
  const stock = useQuery({ queryKey: STOCK_QUERY, queryFn: api.stock });
  const queryClient = useQueryClient();
  // One tap when a pack is opened: used up, no booking
  const [listed, setListed] = useState(false);
  const useOne = useMutation({
    mutationFn: (id: string) => api.takeStock(id, { count: 1, date: today() }),
    onSuccess: (res) => setListed(res.listed),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: STOCK_QUERY }),
  });
  const person = useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers, enabled: !!ledgerId }).data?.find((l) => l.id === ledgerId);

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}
      refreshControl={<RefreshControl refreshing={stock.isRefetching} onRefresh={() => void stock.refetch()} />}
    >
      {!embedded && <Stack.Screen options={{ title: person ? k.fromStockTitle(person.name) : k.title }} />}
      {!ledgerId && <Muted>{k.intro}</Muted>}
      {!ledgerId && <Button title={k.add} icon="add" onPress={() => router.push("/stock-add")} />}
      {listed && <Text style={{ color: "#b45309" }}>{k.listed}</Text>}
      {useOne.error && <ErrorText>{errorText(t, useOne.error)}</ErrorText>}
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        {stock.isPending ? (
          <ActivityIndicator color={c.brand} />
        ) : stock.error ? (
          <ErrorText>{errorText(t, stock.error)}</ErrorText>
        ) : stock.data.length === 0 ? (
          <Muted style={{ paddingVertical: 8 }}>{k.empty}</Muted>
        ) : (
          stock.data.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => router.push({ pathname: "/stock-item", params: ledgerId ? { id: s.id, ledgerId } : { id: s.id } })}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
            >
              <Icon name={s.kind === "food" ? "restaurant" : "inventory-2"} color={c.muted} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={1}>{s.name}</Text>
                <Muted style={{ fontSize: 12 }}>
                  {s.packPrice !== null ? t.receipts.perPack(formatMoney(s.packPrice, "EUR", locale)) : k.noPrice}
                  {s.minQuantity !== null ? (
                    <Text style={stockLow(s) ? { color: "#b45309", fontWeight: "600" } : undefined}>{` · ${k.minimumShort(formatAmount(locale, s.minQuantity))}`}</Text>
                  ) : null}
                  {s.daysLeft !== null ? <Text style={stockReorderDue(s) ? { color: "#b45309", fontWeight: "600" } : undefined}>{` · ${k.daysLeft(s.daysLeft)}`}</Text> : null}
                </Muted>
              </View>
              <Text style={{ color: s.quantity <= 0 ? c.danger : c.text, fontSize: 17 }}>{k.packs(formatAmount(locale, s.quantity))}</Text>
              {!ledgerId && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={k.useOne(s.name)}
                  hitSlop={8}
                  disabled={useOne.isPending}
                  onPress={() => useOne.mutate(s.id)}
                  style={({ pressed }) => [{ borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }, pressed && { opacity: 0.5 }]}
                >
                  <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>−1</Text>
                </Pressable>
              )}
            </Pressable>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

/** Stock as a screen of its own (from a ledger, links). */
export default function StockScreen() {
  return <StockView />;
}
