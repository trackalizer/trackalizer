import { useQuery } from "@tanstack/react-query";
import { ABOVE_MAINTENANCE_KCAL, balanceMismatch, formatMoney, INSIGHT_WEEKS, type InsightsDto, type InsightWeeks } from "@trackalizer/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";
import { LineChart, SERIES_COLOR } from "../../components/LineChart.tsx";
import { Card, Chip, ErrorText, Label, Muted, Segmented } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

export const INSIGHTS_QUERY = ["insights"] as const;
const AMBER = "#b45309";

/** Noon of a day in ms, so a week's point sits on its Monday in the charts. */
const noon = (day: string) => Date.parse(`${day}T12:00:00`);

/**
 * Insights: intake and weight side by side over whole weeks – tiles, weekly calories and weight,
 * calories per weekday (as on the web).
 */
export default function InsightsScreen() {
  const { t, locale } = useI18n();
  const s = t.insights;
  const c = useTheme();
  const { api } = useSession();
  const [weeks, setWeeks] = useState<InsightWeeks>(8);
  const query = useQuery({ queryKey: [...INSIGHTS_QUERY, weeks], queryFn: () => api.insights(weeks) });
  const data = query.data;
  const router = useRouter();
  const tab = useLocalSearchParams<{ tab?: string }>().tab === "money" ? "money" : "health";

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented
          stretch
          value={tab}
          options={[
            { value: "health", label: s.tabs.health },
            { value: "money", label: s.tabs.money },
          ]}
          onChange={(v) => router.setParams({ tab: v })}
        />
      </View>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {INSIGHT_WEEKS.map((w) => (
            <Chip key={w} label={s.weeks[w]} selected={weeks === w} onPress={() => setWeeks(w)} />
          ))}
        </View>
        {query.isPending ? (
          <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
        ) : query.error ? (
          <ErrorText>{errorText(t, query.error)}</ErrorText>
        ) : !data ? null : tab === "money" ? (
          <>
            <FoodCost data={data} />
            <Cash data={data} />
            <Fuel data={data} />
          </>
        ) : data.intake.loggedDays === 0 && !data.weight.end ? (
          <Muted>{s.empty}</Muted>
        ) : (
          <>
            <Tiles data={data} />
            <KcalWeight data={data} />
            <Weekdays data={data} />
            <Activity data={data} />
          </>
        )}
      </ScrollView>
    </View>
  );

  function Tiles({ data }: { data: InsightsDto }) {
    const n = new Intl.NumberFormat(locale);
    const kg = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
    const kg1 = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const m = data.maintenance;
    const off = balanceMismatch(data.balance);
    const tiles = [
      {
        label: s.intake,
        value: data.intake.average !== null ? `${n.format(data.intake.average)} kcal` : "–",
        sub: s.perDay(data.intake.loggedDays),
      },
      {
        label: s.weight,
        value: data.weight.change !== null ? `${kg.format(data.weight.change)} kg` : "–",
        sub: data.weight.start && data.weight.end ? s.weightRange(kg1.format(data.weight.start.kg), kg1.format(data.weight.end.kg)) : s.noWeight,
      },
      {
        label: s.maintenance,
        value: m.status === "ok" ? `≈ ${n.format(m.tdee)} kcal` : "–",
        sub: m.status === "ok" ? s.maintenanceHint : (s.maintenanceMissing[m.reason] ?? ""),
      },
      {
        label: s.balance,
        value: data.balance && data.balance.measuredKg !== null ? s.balanceValue(kg.format(data.balance.expectedKg), kg.format(data.balance.measuredKg)) : "–",
        sub: !data.balance ? s.balanceNone : off ? s.balanceOff : s.balanceOk,
        warn: off,
      },
    ];
    return (
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {tiles.map((x) => (
          <Card key={x.label} style={{ flexBasis: "48%", flexGrow: 1, gap: 2, paddingHorizontal: 10 }}>
            <Text style={{ color: x.warn ? AMBER : c.muted }} numberOfLines={1}>
              {x.label}
            </Text>
            <Text style={{ color: x.warn ? AMBER : c.text, fontSize: 18, fontWeight: "700" }} numberOfLines={1} adjustsFontSizeToFit>
              {x.value}
            </Text>
            <Text style={{ color: x.warn ? AMBER : c.muted, fontSize: 12 }}>{x.sub}</Text>
          </Card>
        ))}
      </View>
    );
  }

  function KcalWeight({ data }: { data: InsightsDto }) {
    const n = new Intl.NumberFormat(locale);
    const kcal = data.weekList.flatMap((w) => (w.intakeAverage !== null ? [{ t: noon(w.start), v: w.intakeAverage, id: w.start }] : []));
    const weight = data.weekList.flatMap((w) => (w.weight !== null ? [{ t: noon(w.start), v: w.weight, id: w.start }] : []));
    const m = data.maintenance;
    const counted = data.weekList.filter((w) => w.intakeAverage !== null);
    const above = m.status === "ok" ? counted.filter((w) => w.intakeAverage! > m.tdee + ABOVE_MAINTENANCE_KCAL).length : 0;
    return (
      <Card style={{ gap: 8 }}>
        <Label>{s.kcalWeight}</Label>
        <Muted>{s.weeklyKcal}</Muted>
        <LineChart points={kcal} unit="kcal" precision={0} locale={locale} daily />
        <Muted>{s.weeklyWeight}</Muted>
        <LineChart points={weight} unit="kg" precision={1} locale={locale} daily />
        {m.status === "ok" && counted.length > 1 && <Text style={{ color: c.text }}>{s.aboveWeeks(above, counted.length, `${n.format(m.tdee)} kcal`)}</Text>}
      </Card>
    );
  }

  function Weekdays({ data }: { data: InsightsDto }) {
    const n = new Intl.NumberFormat(locale);
    const values = data.weekdays.map((d) => d.average ?? 0);
    const max = Math.max(...values, 1);
    const top = Math.max(...values);
    const target = data.intake.target;
    return (
      <Card style={{ gap: 8 }}>
        <Label>{s.weekdays}</Label>
        {target !== null && <Muted>{s.target(`${n.format(target)} kcal`)}</Muted>}
        {data.weekdays.map((d) => (
          <View key={d.weekday} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ color: c.text, width: 32 }}>{s.weekdayNames[d.weekday]}</Text>
            <View style={{ flex: 1, height: 14, borderRadius: 4, backgroundColor: c.border }}>
              {d.average !== null && (
                <View style={{ width: `${(d.average / max) * 100}%`, height: 14, borderRadius: 4, backgroundColor: d.average === top ? SERIES_COLOR : c.muted }} />
              )}
              {target !== null && (
                <View style={{ position: "absolute", top: -3, bottom: -3, width: 2, left: `${Math.min(100, (target / max) * 100)}%`, backgroundColor: c.text }} />
              )}
            </View>
            <Text style={{ color: c.text, width: 78, textAlign: "right" }}>{d.average !== null ? `${n.format(d.average)} kcal` : "–"}</Text>
          </View>
        ))}
      </Card>
    );
  }

  function Activity({ data }: { data: InsightsDto }) {
    const n = new Intl.NumberFormat(locale);
    const kg = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
    const steps = data.activity.weeks.flatMap((w) => (w.steps !== null ? [{ t: noon(w.start), v: w.steps, id: w.start }] : []));
    const active = data.activity.weeks.flatMap((w) => (w.activeKcal !== null ? [{ t: noon(w.start), v: w.activeKcal, id: w.start }] : []));
    const split = data.activity.split;
    return (
      <Card style={{ gap: 8 }}>
        <Label>{s.activity}</Label>
        {steps.length === 0 && active.length === 0 ? (
          <Muted>{s.activityNone}</Muted>
        ) : (
          <>
            {steps.length > 0 && (
              <>
                <Muted>{s.steps}</Muted>
                <LineChart points={steps} unit="" precision={0} locale={locale} height={130} daily />
              </>
            )}
            {active.length > 0 && (
              <>
                <Muted>{s.activeKcal}</Muted>
                <LineChart points={active} unit="kcal" precision={0} locale={locale} height={130} daily />
              </>
            )}
            {split && <Text style={{ color: c.text }}>{s.stepsSplit(n.format(split.medianSteps), kg.format(split.above), kg.format(split.below))}</Text>}
          </>
        )}
      </Card>
    );
  }

  function FoodCost({ data }: { data: InsightsDto }) {
    const f = data.foodCost;
    const pct = new Intl.NumberFormat(locale, { style: "percent" });
    const points = f.weeks.flatMap((w) => (w.centsPer1000 !== null ? [{ t: noon(w.start), v: w.centsPer1000 / 100, id: w.start }] : []));
    return (
      <Card style={{ gap: 8 }}>
        <Label>{s.foodCost}</Label>
        {f.centsPer1000 === null ? (
          <Muted>{s.foodCostNone}</Muted>
        ) : (
          <>
            <Text style={{ color: c.text, fontSize: 18, fontWeight: "700" }}>
              {formatMoney(f.centsPer1000, "EUR", locale)} <Text style={{ fontSize: 14, fontWeight: "400", color: c.muted }}>{s.per1000}</Text>
            </Text>
            {f.coverage !== null && <Muted>{s.coverage(pct.format(f.coverage))}</Muted>}
            {points.length > 1 && <LineChart points={points} unit="€" precision={2} locale={locale} height={130} daily />}
          </>
        )}
      </Card>
    );
  }

  function Cash({ data }: { data: InsightsDto }) {
    const cash = data.cash;
    const dec = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const withdrawn = cash.weeks.filter((w) => w.withdrawn > 0);
    return (
      <Card style={{ gap: 8 }}>
        <Label>{s.cash}</Label>
        {!cash.category ? (
          <Muted>{s.cashNoCategory}</Muted>
        ) : (
          <>
            <Muted>{s.cashCategoryIs(cash.category.name ?? (cash.category.preset ? (t.budget.presets as Record<string, string>)[cash.category.preset] ?? "" : ""))}</Muted>
            {withdrawn.length > 0 && (
              <LineChart points={cash.weeks.map((w) => ({ t: noon(w.start), v: w.withdrawn / 100, id: w.start }))} unit="€" precision={0} locale={locale} height={130} bars />
            )}
            <Text style={{ color: c.text }}>
              {cash.withWithdrawal !== null && cash.without !== null
                ? s.cashSplit(dec.format(cash.withWithdrawal), dec.format(cash.without))
                : withdrawn.length
                  ? s.cashAllWeeks
                  : s.cashNone}
            </Text>
          </>
        )}
      </Card>
    );
  }

  function Fuel({ data }: { data: InsightsDto }) {
    const n = new Intl.NumberFormat(locale);
    const money = (cents: number) => formatMoney(cents, "EUR", locale);
    return (
      <Card style={{ gap: 8 }}>
        <Label>{s.fuel}</Label>
        {data.fuel.vehicles.length === 0 ? (
          <Muted>{s.fuelNone}</Muted>
        ) : (
          data.fuel.vehicles.map((v) => {
            const points = v.months.flatMap((m) => (m.centsPer100Km !== null ? [{ t: noon(`${m.month}-15`), v: m.centsPer100Km / 100, id: m.month }] : []));
            return (
              <View key={v.id} style={{ gap: 4 }}>
                <Text style={{ color: c.text, fontWeight: "600" }}>
                  {v.name}: {v.centsPer100Km !== null ? `${money(v.centsPer100Km)} ${s.per100Km}` : "–"}
                </Text>
                <Muted>{s.fuelTotals(money(v.cost), v.km !== null ? `${n.format(v.km)} km` : "– km")}</Muted>
                {points.length > 1 && <LineChart points={points} unit="€" precision={2} locale={locale} height={110} daily />}
              </View>
            );
          })
        )}
      </Card>
    );
  }
}
