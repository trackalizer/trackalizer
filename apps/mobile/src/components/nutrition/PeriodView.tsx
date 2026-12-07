import { useQuery } from "@tanstack/react-query";
import { formatMoney, type DayStatus, type DaySummaryDto, type PeriodStats } from "@trackalizer/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Button, Card, ErrorText, Icon, Muted, Segmented } from "../ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { addDays, addMonths, endOfMonth, formatAmount, isoWeek, startOfMonth, startOfWeek, today } from "../../lib/format.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme, type Theme } from "../../lib/theme.ts";

type View_ = "week" | "month";

const local = (date: string) => new Date(`${date}T12:00:00`);

/** Colour per day rating, as in the web app; "none" stays neutral. */
function statusColor(c: Theme, s: DayStatus): string {
  return s === "within" ? c.brand : s === "over" ? c.warn : s === "under" ? c.under : s === "none" ? "transparent" : c.neutral;
}

/** Week (bars with target) or month (calendar) with rating and statistics; a tap opens the day. */
export function PeriodView() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string; view?: string }>();
  const [view, setView] = useState<View_>(params.view === "month" ? "month" : "week");
  const [date, setDate] = useState(params.date ?? today());

  const from = view === "week" ? startOfWeek(date) : startOfMonth(date);
  const to = view === "week" ? addDays(from, 6) : endOfMonth(date);
  const summary = useQuery({ queryKey: ["summary", from, to], queryFn: () => api.summary(from, to) });

  const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const label =
    view === "week"
      ? `${t.period.week(isoWeek(from))} · ${dayMonth.format(local(from))} – ${dayMonth.format(local(to))}`
      : new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(local(from));
  const shift = (dir: 1 | -1) => setDate(view === "week" ? addDays(date, dir * 7) : addMonths(date, dir));
  const containsToday = from <= today() && today() <= to;
  const openDay = (d: string) => router.setParams({ tab: "diary", date: d });

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, gap: 12 }}
      refreshControl={<RefreshControl refreshing={summary.isRefetching} onRefresh={() => void summary.refetch()} />}
    >
      <Segmented
        value={view}
        options={[
          { value: "week", label: t.period.weekTab },
          { value: "month", label: t.period.monthTab },
        ]}
        onChange={setView}
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable onPress={() => shift(-1)} hitSlop={12} accessibilityLabel={t.period.previous}>
          <Icon name="chevron-left" size={28} />
        </Pressable>
        <Text style={{ flex: 1, textAlign: "center", color: c.text, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>
          {label}
        </Text>
        <Pressable onPress={() => shift(1)} hitSlop={12} accessibilityLabel={t.period.next}>
          <Icon name="chevron-right" size={28} />
        </Pressable>
      </View>
      {!containsToday && (
        <Button title={t.period.current} variant="ghost" onPress={() => setDate(today())} style={{ alignSelf: "center", paddingVertical: 4 }} />
      )}

      {summary.isPending ? (
        <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
      ) : summary.error ? (
        <Card>
          <ErrorText>{errorText(t, summary.error)}</ErrorText>
          <Button title={t.common.retry} variant="secondary" onPress={() => void summary.refetch()} />
        </Card>
      ) : (
        <>
          <Card>
            {view === "week" ? (
              <WeekBars days={summary.data.days} onOpen={openDay} />
            ) : (
              <MonthGrid from={from} days={summary.data.days} onOpen={openDay} />
            )}
            <Legend />
          </Card>
          <Stats stats={summary.data.stats} />
        </>
      )}
    </ScrollView>
  );
}

function WeekBars({ days, onOpen }: { days: DaySummaryDto[]; onOpen: (date: string) => void }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const max = Math.max(1, ...days.map((d) => Math.max(d.totals.energyKcal, d.targets?.energyKcal ?? 0))) * 1.1;
  const height = 150;
  return (
    <View style={{ flexDirection: "row", gap: 4 }}>
      {days.map((d) => {
        const logged = d.status !== "none";
        const isToday = d.date === today();
        return (
          <Pressable
            key={d.date}
            onPress={() => onOpen(d.date)}
            accessibilityLabel={`${weekday.format(local(d.date))}: ${logged ? `${n(d.totals.energyKcal)} kcal` : t.period.status.none}`}
            style={({ pressed }) => [{ flex: 1, alignItems: "stretch", gap: 4 }, pressed && { opacity: 0.6 }]}
          >
            <Text style={{ color: c.muted, fontSize: 10, textAlign: "center" }} numberOfLines={1} adjustsFontSizeToFit>
              {logged ? n(d.totals.energyKcal) : " "}
            </Text>
            <View style={{ height, borderRadius: 6, backgroundColor: c.bg, overflow: "hidden" }}>
              {logged && (
                <View
                  style={{
                    position: "absolute",
                    left: 3,
                    right: 3,
                    bottom: 0,
                    height: `${(d.totals.energyKcal / max) * 100}%`,
                    borderTopLeftRadius: 5,
                    borderTopRightRadius: 5,
                    backgroundColor: statusColor(c, d.status),
                  }}
                />
              )}
              {d.targets && (
                <View
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: `${(d.targets.energyKcal / max) * 100}%`,
                    height: 2,
                    backgroundColor: c.text,
                    opacity: 0.45,
                  }}
                />
              )}
            </View>
            <Text
              style={{ textAlign: "center", fontSize: 12, color: isToday ? c.brand : c.muted, fontWeight: isToday ? "700" : "400" }}
              numberOfLines={1}
            >
              {weekday.format(local(d.date))}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function MonthGrid({ from, days, onOpen }: { from: string; days: DaySummaryDto[]; onOpen: (date: string) => void }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const monday = startOfWeek("2026-01-05");
  const headers = Array.from({ length: 7 }, (_, i) => weekday.format(local(addDays(monday, i))));
  const leading = (local(from).getDay() + 6) % 7;
  const cells: (DaySummaryDto | null)[] = [...Array.from({ length: leading }, () => null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {headers.map((h, i) => (
          <Text key={i} style={{ flex: 1, textAlign: "center", color: c.muted, fontSize: 12 }}>{h}</Text>
        ))}
      </View>
      {weeks.map((week, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 4 }}>
          {week.map((d, j) => {
            if (!d) return <View key={j} style={{ flex: 1, aspectRatio: 1 }} />;
            const logged = d.status !== "none";
            const isToday = d.date === today();
            const future = d.date > today();
            const color = statusColor(c, d.status);
            return (
              <Pressable
                key={d.date}
                onPress={() => onOpen(d.date)}
                accessibilityLabel={`${d.date}: ${logged ? `${n(d.totals.energyKcal)} kcal, ${t.period.status[d.status]}` : t.period.status.none}`}
                style={({ pressed }) => [
                  {
                    flex: 1,
                    aspectRatio: 1,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 3,
                    borderWidth: isToday ? 2 : 1,
                    borderColor: isToday ? c.brand : logged ? "transparent" : c.border,
                    opacity: future ? 0.4 : pressed ? 0.6 : 1,
                  },
                  logged && { backgroundColor: `${color}2e` },
                ]}
              >
                <Text style={{ color: c.text, fontSize: 13, fontWeight: isToday ? "700" : "400" }}>{local(d.date).getDate()}</Text>
                {logged && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Legend() {
  const { t } = useI18n();
  const c = useTheme();
  const items: DayStatus[] = ["within", "over", "under", "open"];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4 }}>
      {items.map((s) => (
        <View key={s} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: statusColor(c, s) }} />
          <Muted style={{ fontSize: 12 }}>{t.period.status[s]}</Muted>
        </View>
      ))}
    </View>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" }) {
  const c = useTheme();
  return (
    <View style={{ flexBasis: "47%", flexGrow: 1, backgroundColor: c.bg, borderRadius: 10, padding: 10, gap: 2 }}>
      <Muted style={{ fontSize: 12 }}>{label}</Muted>
      <Text style={{ color: tone === "good" ? c.brand : c.text, fontSize: 18, fontWeight: "700" }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {sub && <Muted style={{ fontSize: 12 }}>{sub}</Muted>}
    </View>
  );
}

function Stats({ stats }: { stats: PeriodStats }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const p = t.period;
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const signed = (v: number, unit: string, digits = 0) =>
    `${v > 0 ? "+" : v < 0 ? "−" : "±"}${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(Math.abs(v))} ${unit}`;

  if (stats.loggedDays === 0) {
    return (
      <Card>
        <Muted>{p.noData}</Muted>
      </Card>
    );
  }
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="insights" size={20} color={c.brand} />
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{p.statistics}</Text>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Tile
          label={p.withinDays}
          value={stats.ratedDays ? `${stats.withinDays} / ${stats.ratedDays}` : "–"}
          sub={stats.ratedDays ? p.overUnder(stats.overDays, stats.underDays) : p.loggedDays(stats.loggedDays)}
          tone={stats.ratedDays && stats.withinDays / stats.ratedDays >= 0.7 ? "good" : undefined}
        />
        <Tile
          label={p.averageKcal}
          value={stats.average ? `${n(stats.average.energyKcal)} kcal` : "–"}
          sub={stats.averageTarget ? t.day.of(`${n(stats.averageTarget.energyKcal)} kcal`) : undefined}
        />
        <Tile
          label={p.balance}
          value={stats.energyBalance === null ? "–" : signed(stats.energyBalance, "kcal")}
          sub={stats.energyBalanceKg === null ? p.balanceUnknown : p.balanceKg(signed(stats.energyBalanceKg, "kg", 2))}
        />
        <Tile
          label={p.weight}
          value={stats.weight ? signed(stats.weight.change, "kg", 1) : "–"}
          sub={stats.weight ? `${formatAmount(locale, stats.weight.start)} → ${formatAmount(locale, stats.weight.end)} kg` : p.noWeight}
        />
      </View>
      {stats.average && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["protein", "carbs", "fat"] as const).map((k) => (
            <View key={k} style={{ flex: 1 }}>
              <Muted style={{ fontSize: 12 }} >Ø {t.nutrients[k]}</Muted>
              <Text style={{ color: c.text, fontWeight: "600" }}>
                {n(stats.average![k])} g
                {stats.averageTarget && <Text style={{ color: c.muted, fontWeight: "400" }}> / {n(stats.averageTarget[k])}</Text>}
              </Text>
            </View>
          ))}
        </View>
      )}
      {stats.cost && (
        <View style={{ gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="payments" size={16} color={c.muted} />
            <Text style={{ color: c.text, flexShrink: 1 }}>
              {p.cost(formatMoney(stats.cost.cents, "EUR", locale), formatMoney(stats.cost.average, "EUR", locale), stats.cost.days)}
            </Text>
          </View>
          {stats.cost.coverage < 1 && (
            <Muted style={{ fontSize: 12 }}>{t.day.costCoverage(new Intl.NumberFormat(locale, { style: "percent" }).format(stats.cost.coverage))}</Muted>
          )}
        </View>
      )}
      <Muted style={{ fontSize: 12 }}>{p.statsHint(stats.loggedDays)}</Muted>
    </Card>
  );
}
