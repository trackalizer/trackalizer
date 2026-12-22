import { useQuery } from "@tanstack/react-query";
import { formatMoney, ledgerMonthlyAverage, signedMoney, ledgerMonths, previousMonth, type LedgerEntryKind } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BalanceText, LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Button, Card, ErrorText, Icon, Label, Muted, type IconName } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { dayDate } from "../lib/calendar.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { today } from "../lib/format.ts";

const KIND_ICONS: Record<LedgerEntryKind, IconName> = { charge: "event-repeat", payment: "payments", purchase: "shopping-cart", other: "edit" };

/** One account: balance, recurring entries, bookings (tap to edit) and "add entry". */
export default function LedgerScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const query = useQuery({ queryKey: [...LEDGERS_QUERY, id], queryFn: () => api.ledger(id) });
  const [toggled, setToggled] = useState<string[]>([]);
  const ledger = query.data;
  if (!ledger) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {query.error ? <ErrorText>{errorText(t, query.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const money = (cents: number) => formatMoney(cents, ledger.currency, locale);
  const short = (day: string) => dayDate(day).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
  const thisMonth = today().slice(0, 7);
  const average = ledgerMonthlyAverage(ledger.entries, today());
  // The current and the previous month open; older ones folded to their sums
  const isOpen = (month: string) => (month >= previousMonth(thisMonth)) !== toggled.includes(month);
  const toggle = (month: string) => setToggled(toggled.includes(month) ? toggled.filter((m) => m !== month) : [...toggled, month]);
  const addEntry = () => router.push({ pathname: "/ledger-entry", params: { ledgerId: ledger.id } });

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}>
      <Stack.Screen options={{ title: ledger.name }} />
      <Card style={{ gap: 8 }}>
        {ledger.contactName && <Muted>{ledger.contactName}</Muted>}
        <BalanceText ledger={ledger} large />
        {average && <Muted style={{ fontSize: 12 }}>{t.ledgers.average(average.months, signedMoney(average.plus, money), signedMoney(average.minus, money))}</Muted>}
        <Button title={t.ledgers.addEntry} icon="add" onPress={addEntry} />
        <Button title={t.stock.fromStock} icon="inventory-2" variant="secondary" onPress={() => router.push({ pathname: "/stock", params: { ledgerId: ledger.id } })} />
      </Card>

      {ledger.charges.length > 0 && (
        <Card style={{ gap: 6 }}>
          <Pressable onPress={() => void Linking.openURL(`${serverUrl}/ledgers?id=${ledger.id}`)} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1 }}>
              <Label>{t.ledgers.charges}</Label>
            </View>
            <Icon name="open-in-new" size={18} color={c.muted} />
          </Pressable>
          {ledger.charges.map((x) => (
            <View key={x.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name={x.kind === "payment" ? "payments" : "event-repeat"} size={18} color={c.muted} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text }}>{x.description}</Text>
                <Muted style={{ fontSize: 12 }}>{x.nextDue ? t.ledgers.nextDue(short(x.nextDue)) : t.ledgers.ended}</Muted>
              </View>
              <Text style={{ color: c.text, fontVariant: ["tabular-nums"] }}>{money(x.kind === "payment" ? -x.amount : x.amount)}</Text>
            </View>
          ))}
        </Card>
      )}

      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <View style={{ paddingTop: 6, paddingBottom: 2 }}>
          <Label>{t.ledgers.entries}</Label>
        </View>
        {ledger.entries.length === 0 && <Muted style={{ paddingVertical: 8 }}>{t.ledgers.noEntries}</Muted>}
        {ledgerMonths(ledger.entries).map((m) => {
          const open = isOpen(m.month);
          return (
            <View key={m.month}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                onPress={() => toggle(m.month)}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderTopWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
              >
                <Icon name={open ? "expand-less" : "expand-more"} size={20} color={c.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text, fontWeight: "600" }}>{dayDate(`${m.month}-01`).toLocaleDateString(locale, { month: "long", year: "numeric" })}</Text>
                  <Muted style={{ fontSize: 12 }}>
                    {t.ledgers.monthSums(signedMoney(m.plus, money), signedMoney(m.minus, money))} · {t.ledgers.monthEnd(money(m.endBalance))}
                  </Muted>
                </View>
              </Pressable>
              {open &&
                m.entries.map((e) => (
                  <Pressable
                    key={e.id}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: "/ledger-entry", params: { ledgerId: ledger.id, entryId: e.id } })}
                    style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingLeft: 6 }, pressed && { opacity: 0.6 }]}
                  >
                    <Icon name={KIND_ICONS[e.kind]} size={18} color={c.muted} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: c.text }} numberOfLines={1}>
                        {e.description || t.ledgers.kinds[e.kind]}
                      </Text>
                      <Muted style={{ fontSize: 12 }}>{[short(e.date), e.chargeId ? t.ledgers.auto : ""].filter(Boolean).join(" · ")}</Muted>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={{ color: e.amount > 0 ? "#b45309" : "#047857", fontVariant: ["tabular-nums"] }}>
                        {e.amount > 0 ? "+" : "−"}
                        {money(Math.abs(e.amount))}
                      </Text>
                      <Muted style={{ fontSize: 12 }}>{money(e.balance)}</Muted>
                    </View>
                  </Pressable>
                ))}
            </View>
          );
        })}
      </Card>
    </ScrollView>
  );
}
