import { useQuery } from "@tanstack/react-query";
import { accountsByKind, budgetFlow, budgetPeriod, endingSoon, flowColors, periodQuery, shiftMonth, type BudgetBookingDto, type BudgetSpan } from "@trackalizer/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { CategoryBreakdown, MoneyFlow, percent } from "../../components/budget/MoneyFlow.tsx";
import { BUDGET_QUERY, money, monthLabel, thisMonth, useCategories } from "../../components/budget/categories.ts";
import { dayText, nextDeadline, useContracts } from "../../components/budget/contracts.tsx";
import { Button, Card, ErrorText, Icon, Muted, Segmented } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { today } from "../../lib/format.ts";
import { useSession } from "../../lib/session.tsx";
import { usePensions } from "../../components/budget/pensions.ts";
import { useTheme } from "../../lib/theme.ts";

type Tab = "overview" | "bookings" | "accounts";

/**
 * Finances: a switch at the top between the overview (period, tiles, money flow, categories,
 * budgets), the month's bookings (tap one to assign its category) and accounts with net worth,
 * contracts and pensions. The choice lives in the route (`tab`), as in the nutrition area.
 */
export default function BudgetScreen() {
  const { t, locale } = useI18n();
  const b = t.budget;
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const param = useLocalSearchParams<{ tab?: string }>().tab;
  const tab: Tab = param === "bookings" || param === "accounts" ? param : "overview";
  const [month, setMonth] = useState(thisMonth());
  const [filter, setFilter] = useState<"all" | "none">("all");
  const [span, setSpan] = useState<BudgetSpan>("month");
  const year = month.slice(0, 4);
  const summary = useQuery({ queryKey: [...BUDGET_QUERY, "month", month], queryFn: () => api.budgetMonth(month) });
  const selected = budgetPeriod(span, month);
  const period = useQuery({ queryKey: [...BUDGET_QUERY, "period", periodQuery(selected)], queryFn: () => api.budgetPeriod(selected) });
  const limits = useQuery({ queryKey: [...BUDGET_QUERY, "limits", month], queryFn: () => api.budgetLimits(month) });
  const bookings = useQuery({ queryKey: [...BUDGET_QUERY, "bookings", month, filter], queryFn: () => api.budgetBookings({ month, categoryId: filter === "none" ? "none" : undefined }) });
  const categories = useCategories();
  const worth = useQuery({ queryKey: [...BUDGET_QUERY, "networth", "now"], queryFn: () => api.budgetNetWorth(thisMonth()) }).data?.current;
  const contractsQuery = useContracts();
  const contracts = contractsQuery.data;
  const deadline = contracts ? nextDeadline(contracts.contracts) : undefined;
  const ending = endingSoon(contracts?.contracts ?? [], today());
  const pensionsQuery = usePensions();
  const pensions = pensionsQuery.data;
  const pensionCount = pensions?.claims.filter((x) => !x.archived).length ?? 0;
  const accounts = summary.data?.accounts.filter((a) => !a.archived) ?? [];
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const refresh = () => {
    void summary.refetch();
    void period.refetch();
    void bookings.refetch();
    void limits.refetch();
    void contractsQuery.refetch();
    void pensionsQuery.refetch();
  };

  const row = (x: BudgetBookingDto) => {
    const category = x.transfer ? b.transferShort : x.splits.length ? b.split(x.splits.length).split(" – ")[0] : categories.label(x.categoryId);
    return (
      <Pressable
        key={x.id}
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/budget-booking", params: { id: x.id, month, filter } })}
        style={({ pressed }) => [{ flexDirection: "row", gap: 10, paddingVertical: 8, borderTopWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={{ color: c.text, fontWeight: "500" }} numberOfLines={1}>{x.counterparty || x.purpose || "–"}</Text>
          {!!x.counterparty && !!x.purpose && <Muted style={{ fontSize: 12 }}>{x.purpose.length > 60 ? `${x.purpose.slice(0, 60)}…` : x.purpose}</Muted>}
          <Text style={{ fontSize: 12, color: category ? c.muted : "#b45309" }} numberOfLines={1}>
            {new Date(`${x.date}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" })} · {category ?? b.uncategorisedShort}
            {accounts.length > 1 ? ` · ${accountName.get(x.accountId) ?? ""}` : ""}
          </Text>
        </View>
        <Text style={{ color: x.transfer ? c.muted : x.amount > 0 ? c.brand : c.text, fontWeight: "600" }}>{money(locale, x.amount)}</Text>
      </Pressable>
    );
  };

  const s = summary.data;
  const p = period.data;
  const flow = p
    ? budgetFlow(
        p.categories,
        categories.list,
        categories.name,
        { middle: b.flowMiddle, surplus: b.flowSurplus, invested: b.flowInvested, deficit: b.flowDeficit, uncategorised: b.uncategorisedShort, general: b.flowGeneral },
        p.invested,
      )
    : null;
  const colors = flow ? flowColors(flow) : new Map<string, string>();
  const shown = tab === "overview" ? span : "month";
  const step = shown === "year" ? 12 : shown === "quarter" ? 3 : 1;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented
          stretch
          value={tab}
          options={[
            { value: "overview", label: b.tabs.overview },
            { value: "bookings", label: b.tabs.bookings },
            { value: "accounts", label: b.tabs.accounts },
          ]}
          onChange={(v) => router.setParams({ tab: v })}
        />
      </View>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} refreshControl={<RefreshControl refreshing={summary.isRefetching || bookings.isRefetching} onRefresh={refresh} />}>
        {tab !== "accounts" && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Button title="‹" iconOnly icon="chevron-left" variant="secondary" onPress={() => setMonth(shiftMonth(month, -step))} />
            <Pressable style={{ flex: 1 }} onPress={() => setMonth(thisMonth())}>
              <Text style={{ color: c.text, fontSize: 17, fontWeight: "600", textAlign: "center" }}>
                {shown === "year" ? year : shown === "quarter" ? b.quarterLabel(Math.ceil(Number(month.slice(5, 7)) / 3), year) : monthLabel(locale, month)}
              </Text>
            </Pressable>
            <Button title="›" iconOnly icon="chevron-right" variant="secondary" onPress={() => setMonth(shiftMonth(month, step))} />
          </View>
        )}
        {summary.isPending ? (
          <ActivityIndicator color={c.brand} />
        ) : summary.error ? (
          <ErrorText>{errorText(t, summary.error)}</ErrorText>
        ) : !s?.accounts.length ? (
          <Muted>{b.noAccounts}</Muted>
        ) : (
          <>
            {tab === "overview" && (
              <>
                <Segmented
                  value={span}
                  onChange={setSpan}
                  options={[
                    { value: "month", label: b.flowMonth },
                    { value: "quarter", label: b.flowQuarter },
                    { value: "year", label: b.flowYear },
                  ]}
                />
                {p && (
                  <Card style={{ gap: 6 }}>
                    {[
                      { label: b.income, value: money(locale, p.income), cents: p.income },
                      { label: b.expenses, value: money(locale, p.expenses), cents: p.expenses },
                      { label: b.net, value: money(locale, p.income + p.expenses), cents: p.income + p.expenses },
                      { label: p.income > 0 ? `${b.invested} · ${percent(locale, p.invested / p.income)}` : b.invested, value: money(locale, p.invested), cents: p.invested },
                      { label: b.savingsRate, value: p.income > 0 ? percent(locale, (p.income + p.expenses) / p.income) : "–", cents: p.income + p.expenses },
                    ].map((x, i) => (
                      <View key={x.label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <Muted>{x.label}</Muted>
                        <Text style={{ color: x.cents > 0 ? c.brand : c.text, fontWeight: i === 2 ? "700" : "600" }}>{x.value}</Text>
                      </View>
                    ))}
                  </Card>
                )}
                {flow && p && (
                  <>
                    <Card>
                      <MoneyFlow flow={flow} colors={colors} />
                    </Card>
                    <Card>
                      <CategoryBreakdown period={p} colors={colors} />
                    </Card>
                  </>
                )}
                {span === "month" && !!limits.data?.limits.length && (
                  <Card style={{ gap: 10 }}>
                    <Text style={{ color: c.text, fontWeight: "600" }}>{b.limits.title}</Text>
                    {limits.data.limits.map((x) => {
                      const tone = x.status === "over" ? c.danger : x.status === "warn" ? c.warn : c.brand;
                      const left = x.amount - x.spent;
                      const elapsed = limits.data.elapsed;
                      return (
                        <View key={`${x.household}:${x.categoryId}`} style={{ gap: 4 }}>
                          <View style={{ flexDirection: "row", gap: 8 }}>
                            <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>
                              {categories.label(x.categoryId)}
                              {x.household ? <Text style={{ color: c.muted, fontSize: 12 }}> · {b.limits.household}</Text> : null}
                            </Text>
                            <Text style={{ color: x.status === "ok" ? c.muted : tone, fontSize: 13 }}>{left < 0 ? b.limits.over(money(locale, -left)) : b.limits.left(money(locale, left))}</Text>
                          </View>
                          <View style={{ height: 8, borderRadius: 4, backgroundColor: c.border }}>
                            <View style={{ height: 8, borderRadius: 4, backgroundColor: tone, width: `${Math.min(1, Math.max(0, x.spent / x.amount)) * 100}%` }} />
                            {elapsed > 0 && elapsed < 1 && <View style={{ position: "absolute", top: -2, height: 12, width: 2, backgroundColor: c.text, left: `${elapsed * 100}%` }} />}
                          </View>
                          <Muted style={{ fontSize: 12 }}>{b.limits.spentOf(money(locale, x.spent), money(locale, x.amount))}</Muted>
                        </View>
                      );
                    })}
                  </Card>
                )}
              </>
            )}
            {tab === "bookings" && (
              <>
                <Segmented
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "all", label: b.all },
                    { value: "none", label: s.uncategorised ? b.uncategorised(s.uncategorised) : b.uncategorisedShort },
                  ]}
                />
                <Card style={{ gap: 0 }}>
                  {bookings.isPending ? (
                    <ActivityIndicator color={c.brand} />
                  ) : bookings.error ? (
                    <ErrorText>{errorText(t, bookings.error)}</ErrorText>
                  ) : !bookings.data?.length ? (
                    <Muted>{b.noBookings}</Muted>
                  ) : (
                    bookings.data.map(row)
                  )}
                </Card>
                <Button title={b.add} icon="add" variant="secondary" onPress={() => router.push({ pathname: "/budget-booking", params: { month, filter } })} />
              </>
            )}
            {tab === "accounts" && (
              <>
                <Card style={{ gap: 4 }}>
                  <Text style={{ color: c.text, fontWeight: "600" }}>{b.accounts}</Text>
                  {accountsByKind(accounts).map((g) => (
                    <View key={g.kind} style={{ gap: 2, marginTop: 4 }}>
                      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <Muted style={{ fontSize: 12, fontWeight: "600" }}>{b.kinds[g.kind].toLocaleUpperCase(locale)}</Muted>
                        {g.accounts.length > 1 && <Muted style={{ fontSize: 12 }}>{money(locale, g.balance)}</Muted>}
                      </View>
                      {g.accounts.map((a) => (
                        <View key={a.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingLeft: 10 }}>
                          <Text style={{ color: c.text, flexShrink: 1 }} numberOfLines={1}>
                            {a.name}
                          </Text>
                          <Text style={{ color: a.balance < 0 ? c.danger : c.text }}>{money(locale, a.balance)}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                  {accounts.length > 1 && (
                    <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderColor: c.border, paddingTop: 6, marginTop: 4 }}>
                      <Text style={{ color: c.text, fontWeight: "600" }}>{b.accountsTotal}</Text>
                      <Text style={{ color: c.text, fontWeight: "600" }}>
                        {money(
                          locale,
                          accounts.reduce((s, a) => s + a.balance, 0),
                        )}
                      </Text>
                    </View>
                  )}
                </Card>
                <Pressable onPress={() => router.push("/assets")} style={({ pressed }) => pressed && { opacity: 0.6 }}>
                  <Card style={{ gap: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Icon name="account-balance-wallet" color={c.brand} />
                      <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{b.assets.title}</Text>
                      <Icon name="chevron-right" color={c.muted} />
                    </View>
                    {worth && (worth.assets > 0 || worth.liabilities > 0) ? (
                      <>
                        {worth.assets > 0 && (
                          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                            <Text style={{ color: c.text }}>{b.assets.owned}</Text>
                            <Text style={{ color: c.text }}>{money(locale, worth.assets)}</Text>
                          </View>
                        )}
                        {worth.liabilities > 0 && (
                          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                            <Text style={{ color: c.text }}>{b.assets.owed}</Text>
                            <Text style={{ color: c.danger }}>{money(locale, -worth.liabilities)}</Text>
                          </View>
                        )}
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Text style={{ color: c.text, fontWeight: "600" }}>{b.assets.netWorth}</Text>
                          <Text style={{ color: worth.net < 0 ? c.danger : c.text, fontWeight: "600" }}>{money(locale, worth.net)}</Text>
                        </View>
                      </>
                    ) : (
                      <Muted>{b.assets.none}</Muted>
                    )}
                  </Card>
                </Pressable>
                <Pressable onPress={() => router.push("/contracts")} style={({ pressed }) => pressed && { opacity: 0.6 }}>
                  <Card style={{ gap: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Icon name="description" color={c.brand} />
                      <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{b.contracts.title}</Text>
                      <Icon name="chevron-right" color={c.muted} />
                    </View>
                    {contracts?.totals.count ? (
                      <>
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Text style={{ color: c.text }}>{b.contracts.monthlyTotal}</Text>
                          <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, contracts.totals.monthly)}</Text>
                        </View>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                          <Text style={{ color: c.text }}>{b.contracts.nextDeadline}</Text>
                          <Text style={{ color: deadline?.status.cancellation?.soon ? c.warn : c.text, flexShrink: 1, textAlign: "right" }} numberOfLines={1}>
                            {deadline ? `${dayText(locale, deadline.status.cancellation!.cancelBy)} · ${deadline.name}` : b.contracts.noDeadline}
                          </Text>
                        </View>
                        {ending.map((x) => (
                          <View key={x.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                            <Text style={{ color: c.text }}>{b.contracts.endingSoon}</Text>
                            <Text style={{ color: c.text, flexShrink: 1, textAlign: "right" }} numberOfLines={1}>{`${dayText(locale, x.endDate)} · ${x.name}`}</Text>
                          </View>
                        ))}
                      </>
                    ) : (
                      <Muted>{b.contracts.none}</Muted>
                    )}
                  </Card>
                </Pressable>
                <Pressable onPress={() => router.push("/pensions")} style={({ pressed }) => pressed && { opacity: 0.6 }}>
                  <Card style={{ gap: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Icon name="elderly" color={c.brand} />
                      <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{b.pensions.title}</Text>
                      {pensionCount > 0 && <Muted style={{ fontSize: 12 }}>{b.pensions.count(pensionCount)}</Muted>}
                      <Icon name="chevron-right" color={c.muted} />
                    </View>
                    {pensions && pensionCount ? (
                      <>
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Text style={{ color: c.text }}>{b.pensions.guaranteed}</Text>
                          <Text style={{ color: c.text }}>{money(locale, pensions.totals.pension.guaranteedReachable)}</Text>
                        </View>
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Text style={{ color: c.text }}>{b.pensions.projected}</Text>
                          <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, pensions.totals.pension.projectedReachable)}</Text>
                        </View>
                      </>
                    ) : (
                      <Muted>{b.pensions.none}</Muted>
                    )}
                  </Card>
                </Pressable>
              </>
            )}
          </>
        )}
        <Pressable onPress={() => void Linking.openURL(`${serverUrl}/finance/accounts`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
          <Icon name="open-in-new" size={18} color={c.brand} />
          <Text style={{ color: c.brand, flexShrink: 1 }}>{b.manageInBrowser}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
