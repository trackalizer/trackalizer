import { useQuery } from "@tanstack/react-query";
import { formatExerciseStart, isDailyMetric, isZoneMetric, METRICS, type ExerciseDto, type MeasurementDto, type MetricKey } from "@trackalizer/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";
import { ActivityZonesCard } from "../../components/ActivityZones.tsx";
import { HealthConnectCard } from "../../components/HealthConnectCard.tsx";
import { PolarCard } from "../../components/PolarCard.tsx";
import { HistoryCard, LatestValues } from "../../components/MetricHistory.tsx";
import { Card, ErrorText, Label, Muted, Segmented } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { today } from "../../lib/format.ts";
import { MEASUREMENTS_QUERY } from "../../lib/measurements.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/** Daily device values in catalog order (steps, distance …, heart rate, sleep); the zones have their own card. */
const ORDER = METRICS.filter((m) => isDailyMetric(m.key) && !isZoneMetric(m.key)).map((m) => m.key as MetricKey);
export const DAILY_QUERY = [...MEASUREMENTS_QUERY, "daily"] as const;
export const EXERCISES_QUERY = ["exercises"] as const;

const pad = (n: number) => String(n).padStart(2, "0");
/** Local calendar day of a value (daily values sit at local midnight or noon UTC of their day). */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Today's value of a daily metric (null if none yet). */
export function todayValue(rows: MeasurementDto[], metric: MetricKey): number | null {
  return rows.find((r) => r.metric === metric && localDay(r.measuredAt) === today())?.value ?? null;
}

/** Polar sport code → text: known codes translated, others made readable. */
export function useSportName() {
  const { t } = useI18n();
  return (e: Pick<ExerciseDto, "sport" | "detailedSport">) => {
    const sports = t.activityTab.sports;
    const code = e.detailedSport && sports[e.detailedSport] ? e.detailedSport : e.sport;
    if (sports[code]) return sports[code];
    const words = code.toLowerCase().replaceAll("_", " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  };
}

/**
 * Activity area: today's steps and active calories, chart and latest daily values (Health
 * Connect, Polar), training sessions and the Health Connect card – apart from the weighings. A
 * switch at the top: history (today, chart, latest values, zones) · trainings (sessions, then the
 * Polar and Health Connect cards; on history too while there are no values yet), kept in the route.
 */
export default function ActivityScreen() {
  const { t, locale } = useI18n();
  const a = t.activityTab;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const tab = useLocalSearchParams<{ tab?: string }>().tab === "trainings" ? "trainings" : "history";
  const daily = useQuery({ queryKey: DAILY_QUERY, queryFn: () => api.measurements(5000, undefined, undefined, true) });
  const exercises = useQuery({ queryKey: EXERCISES_QUERY, queryFn: () => api.exercises(20) });
  const sportName = useSportName();
  const rows = daily.data ?? [];
  const n = new Intl.NumberFormat(locale);
  const steps = todayValue(rows, "activity.steps");
  const active = todayValue(rows, "activity.active_energy");
  const distance = todayValue(rows, "activity.distance");
  const km = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented
          stretch
          value={tab}
          options={[
            { value: "history", label: a.tabs.history },
            { value: "trainings", label: a.tabs.trainings },
          ]}
          onChange={(v) => router.setParams({ tab: v })}
        />
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 14, gap: 12 }}
        refreshControl={<RefreshControl refreshing={daily.isRefetching} onRefresh={() => void Promise.all([daily.refetch(), exercises.refetch()])} />}
      >
        {tab === "history" &&
          (daily.isPending ? (
            <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
          ) : daily.error ? (
            <ErrorText>{errorText(t, daily.error)}</ErrorText>
          ) : rows.length === 0 ? (
            <>
              <Muted>{a.empty}</Muted>
              <PolarCard />
              <HealthConnectCard />
            </>
          ) : (
            <>
              <Label>{a.today}</Label>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {[
                  { label: a.steps, value: steps === null ? "–" : n.format(steps) },
                  { label: a.distance, value: distance === null ? "–" : `${km.format(distance)} km` },
                  { label: a.activeKcal, value: active === null ? "–" : `${n.format(active)} kcal` },
                ].map((x) => (
                  <Card key={x.label} style={{ flex: 1, gap: 2, paddingHorizontal: 10 }}>
                    <Text style={{ color: c.muted }} numberOfLines={1}>
                      {x.label}
                    </Text>
                    <Text style={{ color: c.text, fontSize: 18, fontWeight: "700" }} numberOfLines={1} adjustsFontSizeToFit>
                      {x.value}
                    </Text>
                  </Card>
                ))}
              </View>
              <HistoryCard rows={rows} order={ORDER} initial="activity.steps" />
              <LatestValues rows={rows} order={ORDER} title={a.latest} />
              <ActivityZonesCard rows={rows} />
            </>
          ))}
        {tab === "trainings" && (
          <>
            <Card style={{ gap: 6 }}>
              <Label>{a.trainings}</Label>
              {(exercises.data ?? []).length === 0 ? (
                <Muted>{a.noTrainings}</Muted>
              ) : (
                exercises.data!.map((e) => {
                  const minutes = Math.round(e.durationSec / 60);
                  return (
                    <View key={e.id} style={{ flexDirection: "row", gap: 8, paddingVertical: 4 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: c.text, fontWeight: "600" }}>{sportName(e)}</Text>
                        <Muted>
                          {[
                            formatExerciseStart(e, locale),
                            a.duration(Math.floor(minutes / 60), minutes % 60),
                            e.distance ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(e.distance / 1000)} km` : null,
                            e.heartRateAvg ? a.heartRate(e.heartRateAvg) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Muted>
                      </View>
                      {e.kcal !== null && <Text style={{ color: c.text }}>{Math.round(e.kcal)} kcal</Text>}
                    </View>
                  );
                })
              )}
            </Card>
            <PolarCard />
            <HealthConnectCard />
          </>
        )}
      </ScrollView>
    </View>
  );
}
