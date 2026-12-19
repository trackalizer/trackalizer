import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, priceBase, type PriceItemDto, type ProductUnit } from "@trackalizer/shared";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, Input, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Average prices from the receipts; tap one for its purchases; `embedded` in the shopping area's switch. */
export function PricesView({ embedded = false }: { embedded?: boolean }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const { api } = useSession();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const prices = useQuery({ queryKey: ["prices"], queryFn: api.prices });
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const needle = q.trim().toLocaleLowerCase();
  const shown = (prices.data ?? []).filter((p) => `${p.name} ${p.brand ?? ""}`.toLocaleLowerCase().includes(needle));
  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      {!embedded && <Stack.Screen options={{ title: k.pricesTitle }} />}
      <Muted>{k.pricesIntro}</Muted>
      <Input value={q} onChangeText={setQ} placeholder={k.searchPrices} autoCorrect={false} />
      <Button title={k.addPrice} icon="add" variant="secondary" onPress={() => router.push("/price-add")} />
      {prices.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : prices.error ? (
        <ErrorText>{errorText(t, prices.error)}</ErrorText>
      ) : shown.length === 0 ? (
        <Muted>{k.noPrices}</Muted>
      ) : (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {shown.map((p) => {
            const key = `${p.kind}:${p.id}`;
            return (
              <View key={key} style={{ borderBottomWidth: 1, borderColor: c.border }}>
                <Pressable onPress={() => setOpen(open === key ? null : key)} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 }, pressed && { opacity: 0.6 }]}>
                  <Icon name={p.kind === "food" ? "restaurant" : "inventory-2"} color={c.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text }} numberOfLines={1}>{p.name}</Text>
                    <Muted style={{ fontSize: 12 }}>
                      {k.lastBought(new Date(`${p.stats.lastDate}T12:00:00`).toLocaleDateString(locale), p.stats.lastShop)} · {k.purchases(p.stats.count)}
                    </Muted>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    {p.stats.perUnit !== null && <Text style={{ color: c.text }}>{k.perUnit(formatMoney(p.stats.perUnit, "EUR", locale), unitBase(p, k.units))}</Text>}
                    {p.stats.perPack !== null && <Muted style={{ fontSize: 12 }}>{k.perPack(formatMoney(p.stats.perPack, "EUR", locale))}</Muted>}
                  </View>
                </Pressable>
                {open === key && <History item={p} />}
              </View>
            );
          })}
        </Card>
      )}
    </ScrollView>
  );
}

const unitBase = (p: PriceItemDto, units: Record<ProductUnit, string>) => (priceBase(p.unit) === 1 ? units[p.unit as ProductUnit] : `100 ${p.unit}`);

function History({ item }: { item: PriceItemDto }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const history = useQuery({ queryKey: ["prices", item.kind, item.id], queryFn: () => api.priceHistory(item.kind, item.id) });
  const remove = useMutation({
    mutationFn: api.deletePrice,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
    },
  });
  if (!history.data) return history.error ? <ErrorText>{errorText(t, history.error)}</ErrorText> : <ActivityIndicator color={c.brand} />;
  const unit = item.unit === "pcs" ? t.receipts.units.pcs : item.unit;
  return (
    <View style={{ paddingLeft: 30, paddingBottom: 8, gap: 4 }}>
      <Button
        title={t.receipts.addPrice}
        icon="add"
        variant="ghost"
        style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
        onPress={() => router.push({ pathname: "/price-add", params: item.kind === "food" ? { foodId: item.id } : { productId: item.id } })}
      />
      {history.data.purchases.map((p, i) =>
        p.manualId ? (
          <Pressable
            key={p.manualId}
            onLongPress={() =>
              Alert.alert(t.receipts.deletePrice, undefined, [
                { text: t.common.cancel, style: "cancel" },
                { text: t.day.delete, style: "destructive", onPress: () => remove.mutate(p.manualId!) },
              ])
            }
            style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <Muted style={{ flex: 1, fontSize: 12 }}>
              {new Date(`${p.date}T12:00:00`).toLocaleDateString(locale)}
              {p.shopName ? ` · ${p.shopName}` : ""} · {t.receipts.manualPrice} · {p.weighed ? `${formatAmount(locale, p.quantity)} ${unit}` : `${formatAmount(locale, p.quantity)} ×`}
            </Muted>
            <Text style={{ color: c.text, fontSize: 12 }}>{formatMoney(p.price, "EUR", locale)}</Text>
            <Pressable
              onPress={() =>
                Alert.alert(t.receipts.deletePrice, undefined, [
                  { text: t.common.cancel, style: "cancel" },
                  { text: t.day.delete, style: "destructive", onPress: () => remove.mutate(p.manualId!) },
                ])
              }
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t.day.delete}
            >
              <Icon name="delete-outline" size={16} color={c.muted} />
            </Pressable>
          </Pressable>
        ) : (
        <Pressable key={`${p.receiptId}-${i}`} onPress={() => router.push({ pathname: "/receipt", params: { id: p.receiptId! } })} style={{ flexDirection: "row", gap: 8 }}>
          <Muted style={{ flex: 1, fontSize: 12 }}>
            {new Date(`${p.date}T12:00:00`).toLocaleDateString(locale)} · {p.shopName} · {p.weighed ? `${formatAmount(locale, p.quantity, 3)} kg` : `${formatAmount(locale, p.quantity)} ×`}
          </Muted>
          <Text style={{ color: c.text, fontSize: 12 }}>{formatMoney(p.price, "EUR", locale)}</Text>
        </Pressable>
        ),
      )}
    </View>
  );
}

/** Prices as a screen of their own (links). */
export default function PricesScreen() {
  return <PricesView />;
}
