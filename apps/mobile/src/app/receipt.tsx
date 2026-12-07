import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, receiptLinesTotal, type ReceiptDoneDto, type ReceiptLineDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Button, Card, ErrorText, Icon, Muted, type IconName } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { SHOPPING_QUERY } from "./(tabs)/shopping.tsx";
import { RECEIPTS_QUERY } from "./receipts.tsx";

const STATE_ICONS: Record<ReceiptLineDto["state"], IconName> = {
  open: "check-box-outline-blank",
  food: "restaurant",
  product: "inventory-2",
  ignored: "block",
};

/** One receipt: its lines (tap to assign), then done – books purchases for people. */
export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const receipt = useQuery({ queryKey: [...RECEIPTS_QUERY, id], queryFn: () => api.receipt(id) });
  const [done, setDone] = useState<ReceiptDoneDto | null>(null);
  const money = (cents: number) => formatMoney(cents, "EUR", locale);
  const finish = useMutation({
    mutationFn: () => api.finishReceipt(id),
    onSuccess: (res) => {
      setDone(res);
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY });
      void queryClient.invalidateQueries({ queryKey: LEDGERS_QUERY });
      void queryClient.invalidateQueries({ queryKey: SHOPPING_QUERY });
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteReceipt(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY });
      router.back();
    },
  });

  if (!receipt.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {receipt.error ? <ErrorText>{errorText(t, receipt.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const r = receipt.data;
  const open = r.lines.filter((l) => l.state === "open").length;
  const sum = receiptLinesTotal(r.lines);

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen options={{ title: r.shopName || k.unknownShop }} />
      <Muted>
        {new Date(`${r.date}T12:00:00`).toLocaleDateString(locale)}
        {r.time ? ` ${r.time}` : ""} · {k.total} {money(r.total)}
      </Muted>
      {sum !== r.total && <Text style={{ color: "#b45309" }}>{k.sumMismatch(money(sum), money(r.total))}</Text>}
      {r.done && <Text style={{ color: c.brand }}>{k.isDone}</Text>}
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        {r.lines.map((l) => (
          <Pressable
            key={l.id}
            disabled={r.done}
            onPress={() => router.push({ pathname: "/receipt-line", params: { id, lineId: l.id } })}
            style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
          >
            <Icon name={STATE_ICONS[l.state]} color={l.state === "open" ? "#d97706" : c.muted} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: l.state === "ignored" ? c.muted : c.text, fontSize: 15 }} numberOfLines={1}>
                {l.target ? `${l.target.name}${l.target.brand ? ` · ${l.target.brand}` : ""}` : l.name || l.text}
              </Text>
              <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>
                {l.text} · {l.weighed ? `${formatAmount(locale, l.quantity, 3)} kg` : `${formatAmount(locale, l.quantity)} ×`}
                {l.ledgerName ? <Text style={{ color: "#b45309", fontWeight: "600" }}>{` · ${t.shopping.forName(l.ledgerName)}`}</Text> : null}
                {(l.state === "food" || l.state === "product") && !l.weighed && !l.target?.packageAmount ? ` · ${k.noPackage}` : ""}
                {l.state === "open" && l.suggestions.length > 1 ? ` · ${k.several(l.suggestions.length)}` : ""}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ color: c.text }}>{money(l.price)}</Text>
              {l.deposit !== 0 && <Muted style={{ fontSize: 11 }}>{k.depositShort(money(l.deposit))}</Muted>}
            </View>
          </Pressable>
        ))}
      </Card>
      {!r.done && <Button title={k.addLine} icon="add" variant="secondary" onPress={() => router.push({ pathname: "/receipt-line", params: { id } })} />}

      {done ? (
        <Card style={{ gap: 6 }}>
          <Text style={{ color: c.brand, fontWeight: "600" }}>{k.finished}</Text>
          {done.bookings.map((b) => (
            <Text key={b.entryId} style={{ color: c.text }}>{k.booked(b.ledgerName, money(b.amount))}</Text>
          ))}
        </Card>
      ) : (
        !r.done && (
          <View style={{ gap: 6 }}>
            <Button title={k.finish} icon="task-alt" onPress={() => finish.mutate()} busy={finish.isPending} disabled={open > 0} />
            <Muted style={{ fontSize: 12 }}>{open > 0 ? k.openCount(open) : k.finishHint}</Muted>
            {finish.error && <ErrorText>{errorText(t, finish.error)}</ErrorText>}
          </View>
        )
      )}
      <Button
        title={t.day.delete}
        icon="delete"
        variant="ghost"
        busy={remove.isPending}
        style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
        onPress={() =>
          Alert.alert(k.confirmDelete, undefined, [
            { text: t.common.cancel, style: "cancel" },
            { text: t.day.delete, style: "destructive", onPress: () => remove.mutate() },
          ])
        }
      />
    </ScrollView>
  );
}
