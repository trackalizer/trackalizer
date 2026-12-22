import { useQuery } from "@tanstack/react-query";
import { hasConditions } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BUDGET_QUERY, money, useCategories } from "../components/budget/categories.ts";
import { CONTRACT_ICONS, ContractWarnings, contractEnded, dayText, useContracts } from "../components/budget/contracts.tsx";
import { Card, ErrorText, Icon, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** One contract, read-only: amount, warnings, term and notice, price history and its bookings (tap one to open it). */
export default function ContractScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const contracts = useContracts();
  const accounts = useQuery({ queryKey: [...BUDGET_QUERY, "accounts"], queryFn: api.budgetAccounts });
  const categories = useCategories();
  const x = contracts.data?.contracts.find((y) => y.id === id);
  const accountName = new Map((accounts.data ?? []).map((a) => [a.id, a.name]));

  if (contracts.isPending) return <ActivityIndicator color={c.brand} style={{ marginTop: 24 }} />;
  if (contracts.error) return <View style={{ padding: 14 }}><ErrorText>{errorText(t, contracts.error)}</ErrorText></View>;
  if (!x) return <View style={{ padding: 14 }}><Muted>{k.notFound}</Muted></View>;

  const s = x.status;
  const ended = contractEnded(x);
  const fact = (label: string, value: ReactNode) => (
    <View key={label} style={{ flexDirection: "row", gap: 10, paddingVertical: 3 }}>
      <Muted style={{ width: 130 }}>{label}</Muted>
      <Text style={{ color: c.text, flex: 1 }}>{value}</Text>
    </View>
  );
  const facts = [
    x.provider && x.provider !== x.name ? fact(k.provider, x.provider) : null,
    fact(k.kind, k.kinds[x.kind]),
    x.categoryId ? fact(k.category, categories.label(x.categoryId) ?? "–") : null,
    fact(k.account, x.accountId ? (accountName.get(x.accountId) ?? "–") : k.anyAccount),
    x.contractNumber ? fact(k.contractNumber, x.contractNumber) : null,
  ];
  const term = [
    x.startDate ? fact(k.startDate, dayText(locale, x.startDate)) : null,
    x.minTermUntil ? fact(k.minTermUntil, dayText(locale, x.minTermUntil)) : null,
    x.noticeMonths !== null ? fact(k.notice, k.noticeMonths(x.noticeMonths, k.noticeTo[x.noticeTo])) : null,
    x.noticeMonths !== null ? fact(k.autoRenew, x.autoRenewMonths ? k.autoRenewMonths(x.autoRenewMonths) : k.monthly) : null,
    x.endDate ? fact(k.endDate, dayText(locale, x.endDate)) : null,
    x.retirementMonthly !== null ? fact(k.retirement, x.retirementMonthly ? k.retirementAmount(money(locale, x.retirementMonthly)) : k.retirementEnds) : null,
  ].filter(Boolean);

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen options={{ title: x.name }} />
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name={CONTRACT_ICONS[x.kind]} size={26} color={c.brand} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontSize: 22, fontWeight: "700" }}>{money(locale, x.interval ? x.amount : s.yearly)}</Text>
            <Muted>
              {x.interval ? k.intervals[x.interval] : `${k.intervals[0]} · ${k.unitYear}`}
              {x.interval > 1 ? ` · ${money(locale, s.monthly)} ${k.perMonth}` : ""}
            </Muted>
          </View>
        </View>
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
        {!ended && <ContractWarnings contract={x} />}
      </Card>
      <Card style={{ gap: 0 }}>{facts}</Card>
      {term.length > 0 && (
        <Card style={{ gap: 0 }}>
          <Text style={{ color: c.text, fontWeight: "600", paddingBottom: 4 }}>{k.term}</Text>
          {term}
        </Card>
      )}
      {!!x.notes && (
        <Card style={{ gap: 4 }}>
          <Text style={{ color: c.text, fontWeight: "600" }}>{k.notes}</Text>
          <Text style={{ color: c.text }}>{x.notes}</Text>
        </Card>
      )}
      {x.prices.length > 0 && (
        <Card style={{ gap: 0 }}>
          <Text style={{ color: c.text, fontWeight: "600", paddingBottom: 4 }}>{k.priceHistory}</Text>
          {x.prices.map((p) => (
            <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5, borderTopWidth: 1, borderColor: c.border }}>
              <Text style={{ color: c.text, width: 95 }}>{dayText(locale, p.fromDate)}</Text>
              <Muted style={{ flex: 1, fontSize: 12 }}>{k.priceSources[p.source]}</Muted>
              <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, p.amount)}</Text>
            </View>
          ))}
        </Card>
      )}
      <Card style={{ gap: 0 }}>
        <Text style={{ color: c.text, fontWeight: "600", paddingBottom: 4 }}>{k.bookings}</Text>
        {!x.bookings.length ? (
          <Muted>{k.noBookings}</Muted>
        ) : (
          x.bookings.map((b) => (
            <Pressable
              key={`${b.id}:${b.splitId ?? ""}`}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/budget-booking", params: { id: b.id, month: b.date.slice(0, 7) } })}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, borderTopWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text }}>{dayText(locale, b.date)}</Text>
                <Muted style={{ fontSize: 12 }} >{[accountName.get(b.accountId), b.splitId ? k.part : ""].filter(Boolean).join(" · ")}</Muted>
              </View>
              <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, b.amount)}</Text>
              <Icon name="chevron-right" size={18} color={c.muted} />
            </Pressable>
          ))
        )}
        {x.bookingCount > x.bookings.length && <Muted style={{ fontSize: 12, paddingTop: 6 }}>{k.bookingsMore(x.bookings.length, x.bookingCount)}</Muted>}
      </Card>
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/finance/contracts`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand, flexShrink: 1 }}>{k.manageInBrowser}</Text>
      </Pressable>
    </ScrollView>
  );
}
