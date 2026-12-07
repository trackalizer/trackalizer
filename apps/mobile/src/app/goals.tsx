import { useQuery } from "@tanstack/react-query";
import type { AdaptiveTdee, TargetsDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Linking, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Daily targets of a day and how they came about; changing them stays in the web app. */
export default function GoalsScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const insets = useSafeAreaInsets();
  const date = useLocalSearchParams<{ date?: string }>().date ?? today();
  const day = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });
  const goals = useQuery({ queryKey: ["goals", date], queryFn: () => api.goals(date) });
  const g = t.goals;
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);

  const targets = day.data?.targets.status === "ok" ? day.data.targets.targets : null;
  const settings = goals.data?.goal;
  const summary =
    settings?.mode === "auto"
      ? settings.direction === "maintain"
        ? g.directions.maintain
        : `${g.directions[settings.direction]} · ${g.perWeek(formatAmount(locale, settings.ratePerWeek, 2))}`
      : settings?.mode === "manual"
        ? g.modes.manual
        : null;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}
      refreshControl={
        <RefreshControl
          refreshing={day.isRefetching || goals.isRefetching}
          onRefresh={() => {
            void day.refetch();
            void goals.refetch();
          }}
        />
      }
    >
      <Stack.Screen options={{ title: g.title }} />
      {day.isPending ? (
        <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
      ) : day.error ? (
        <ErrorText>{errorText(t, day.error)}</ErrorText>
      ) : day.data.targets.status === "missing" ? (
        <Card>
          <Text style={{ color: c.text }}>{g.missing[day.data.targets.reason]}</Text>
        </Card>
      ) : (
        <>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="flag" size={20} color={c.brand} />
              <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }}>{g.daily}</Text>
              {summary && <Muted>{summary}</Muted>}
            </View>
            <Text style={{ color: c.text, fontSize: 28, fontWeight: "700" }}>
              {n(day.data.targets.targets.energyKcal)}
              <Text style={{ fontSize: 14, fontWeight: "400", color: c.muted }}> kcal</Text>
            </Text>
            <View style={{ flexDirection: "row", gap: 12 }}>
              {(["protein", "carbs", "fat"] as const).map((k) => (
                <View key={k} style={{ flex: 1 }}>
                  <Muted>{t.nutrients[k]}</Muted>
                  <Text style={{ color: c.text, fontWeight: "600" }}>{n(targets?.[k] ?? 0)} g</Text>
                </View>
              ))}
            </View>
          </Card>
          {day.data.targets.split && (
            <Card>
              <Text style={{ color: day.data.targets.split.belowBmr ? c.warn : c.text }}>
                {g.weekSplit(n(day.data.targets.split.average), n(day.data.targets.split.extra), day.data.targets.split.weekend)}
              </Text>
            </Card>
          )}
          {day.data.targets.mode === "auto" && <Calculation targets={day.data.targets} />}
          {/* The estimate from the own data – used, or for comparison */}
          {goals.data && <Adaptive estimate={(day.data.targets.mode === "auto" && day.data.targets.calculation.adaptive) || goals.data.adaptive} />}
        </>
      )}
      <Muted>{g.editHint}</Muted>
      <Button
        title={g.editInBrowser}
        icon="open-in-new"
        variant="secondary"
        onPress={() => void Linking.openURL(`${serverUrl}/nutrition/goals`)}
      />
    </ScrollView>
  );
}

function Calculation({ targets }: { targets: Extract<TargetsDto, { mode: "auto" }> }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const g = t.goals;
  const calc = targets.calculation;
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${n(Math.abs(v))} kcal`;
  const rows: [string, string][] = [
    [g.bmr, `${n(calc.bmr)} kcal`],
    ...(calc.adaptive?.status === "ok"
      ? ([[g.tdeeAdaptive, `${n(calc.tdee)} kcal`]] as [string, string][])
      : calc.active
      ? ([
          [g.activeLine(calc.active.share, calc.active.basis), `+${n(calc.active.counted)} kcal`],
          [g.tdeeMeasured, `${n(calc.tdee)} kcal`],
        ] as [string, string][])
      : ([[g.tdee(formatAmount(locale, calc.activityFactor, 3)), `${n(calc.tdee)} kcal`]] as [string, string][])),
    [
      calc.limited ? `${g.adjustment} · ${g.adjustmentChosen(signed(calc.adjustment))}` : g.adjustment,
      signed(calc.effectiveAdjustment),
    ],
    [g.target, `${n(targets.targets.energyKcal)} kcal`],
  ];
  const basis = [
    g.formulas[calc.formula],
    `${formatAmount(locale, calc.weightKg)} kg`,
    ...(calc.bodyFatPercent !== null ? [`${formatAmount(locale, calc.bodyFatPercent)} %`] : []),
    g.age(calc.age),
  ].join(" · ");
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="calculate" size={20} color={c.brand} />
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{g.calculation}</Text>
      </View>
      <Muted>{basis}</Muted>
      {rows.map(([label, value], i) => (
        <View
          key={label}
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 12,
            paddingTop: i === rows.length - 1 ? 8 : 0,
            borderTopWidth: i === rows.length - 1 ? 1 : 0,
            borderColor: c.border,
          }}
        >
          <Text style={{ color: c.text, flex: 1 }}>{label}</Text>
          <Text style={{ color: c.text, fontWeight: i === rows.length - 1 ? "700" : "400" }}>{value}</Text>
        </View>
      ))}
      {calc.limited && (
        <Text style={{ color: c.warn }}>
          {calc.lowerLimitIsBmr
            ? g.limitedToBmr(formatAmount(locale, calc.maxRatePerWeek ?? 0, 2))
            : g.limitedToOwn(`${n(calc.lowerLimit)} kcal`, formatAmount(locale, calc.maxRatePerWeek ?? 0, 2))}
        </Text>
      )}
      {calc.belowBmr && <Text style={{ color: c.warn }}>{g.belowBmr(`${n(calc.bmr)} kcal`)}</Text>}
      {calc.adaptive?.status === "missing" && <Text style={{ color: c.warn }}>{g.adaptiveFallback}</Text>}
    </Card>
  );
}

/** Expenditure estimated from intake and weight trend of the last 84 days, or why it is missing. */
function Adaptive({ estimate: a }: { estimate: AdaptiveTdee }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const g = t.goals;
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: 2 });
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="insights" size={20} color={c.brand} />
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }}>{g.adaptiveTitle}</Text>
        {a.status === "ok" && <Text style={{ color: c.text, fontWeight: "700" }}>{g.adaptiveValue(`${n(a.tdee)} kcal`)}</Text>}
      </View>
      <Muted>
        {a.status === "ok"
          ? g.adaptiveDetail(a.loggedDays, a.weighings, signed.format(a.weightChangePerWeek), `${n(a.intakeAverage)} kcal`)
          : a.reason === "few_days"
            ? g.adaptiveMissing.few_days(a.loggedDays)
            : a.reason === "few_weighings"
              ? g.adaptiveMissing.few_weighings(a.weighings)
              : g.adaptiveMissing.implausible()}
      </Muted>
    </Card>
  );
}
