import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { groupByMoment, groupByMonth, isDailyMetric, METRICS, type MetricKey, type Weighing } from "@trackalizer/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { HistoryCard, LatestValues } from "../../components/MetricHistory.tsx";
import { Button, Card, ErrorText, Icon, Label, Muted, Segmented } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { formatMeasurement, MEASUREMENTS_QUERY } from "../../lib/measurements.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/** Values of a weighing (body composition and the scale's heart rate), in catalog order. */
const ORDER = METRICS.filter((m) => !isDailyMetric(m.key)).map((m) => m.key as MetricKey);

/** Latest weighings shown directly; older ones sit in collapsed months. */
const LATEST = 5;

/**
 * Body area: history chart, latest value per metric, the weighings (deletable) – the latest few
 * directly, older ones by month –, "values from image". Daily device values (steps, sleep …)
 * live in the activity area. A switch at the top: history (chart, latest values) · weighings,
 * kept in the route (`tab`).
 */
export default function BodyScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const tab = useLocalSearchParams<{ tab?: string }>().tab === "weighings" ? "weighings" : "history";
  const [open, setOpen] = useState<Set<string>>(new Set());
  const list = useQuery({ queryKey: [...MEASUREMENTS_QUERY, "weighings"], queryFn: () => api.measurements(5000, undefined, undefined, false) });

  const remove = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await api.deleteMeasurement(id);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: MEASUREMENTS_QUERY }),
  });

  const rows = list.data ?? [];
  const weighings = groupByMoment(rows).map((w) => ({
    ...w,
    items: [...w.items].sort((a, b) => ORDER.indexOf(a.metric) - ORDER.indexOf(b.metric)),
  }));
  const months = groupByMonth(weighings.slice(LATEST));
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const toggle = (month: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(month)) next.add(month);
      return next;
    });

  const card = (w: Weighing) => (
    <Card key={w.at} style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{when(w.at)}</Text>
        <Pressable
          hitSlop={10}
          accessibilityLabel={t.common.remove}
          onPress={() =>
            Alert.alert(t.bodyTab.confirmDelete(when(w.at)), undefined, [
              { text: t.common.cancel, style: "cancel" },
              { text: t.common.remove, style: "destructive", onPress: () => remove.mutate(w.items.map((i) => i.id)) },
            ])
          }
        >
          <Icon name="delete-outline" color={c.muted} />
        </Pressable>
      </View>
      <Muted>{w.items.map((m) => `${t.metrics[m.metric]} ${formatMeasurement(locale, m)}`).join(" · ")}</Muted>
      {w.items[0]?.source && <Muted style={{ fontSize: 12 }}>{t.bodyTab.source(w.items[0].source)}</Muted>}
    </Card>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented
          stretch
          value={tab}
          options={[
            { value: "history", label: t.bodyTab.tabs.history },
            { value: "weighings", label: t.bodyTab.tabs.weighings },
          ]}
          onChange={(v) => router.setParams({ tab: v })}
        />
      </View>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}>
        <Button title={t.measure.title} icon="photo-library" onPress={() => router.push("/measure")} />
        {list.isPending ? (
          <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
        ) : list.error ? (
          <ErrorText>{errorText(t, list.error)}</ErrorText>
        ) : rows.length === 0 ? (
          <Muted>{t.bodyTab.empty}</Muted>
        ) : tab === "history" ? (
          <>
            <HistoryCard rows={rows} order={ORDER} initial="body.weight" />
            <LatestValues rows={rows} order={ORDER} title={t.bodyTab.latest} />
          </>
        ) : (
          <>
            <Label>{t.bodyTab.history}</Label>
            {weighings.slice(0, LATEST).map(card)}
            {months.length > 0 && <Label>{t.bodyTab.older}</Label>}
            {months.map((m) => {
              const isOpen = open.has(m.month);
              const avg = m.avgWeight === null ? null : formatMeasurement(locale, { metric: "body.weight", value: m.avgWeight });
              return (
                <View key={m.month} style={{ gap: 8 }}>
                  <Pressable
                    onPress={() => toggle(m.month)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}
                  >
                    <Icon name={isOpen ? "expand-less" : "expand-more"} color={c.muted} />
                    <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{monthName(m.month)}</Text>
                    <Muted>{t.bodyTab.monthSummary(m.weighings.length, avg)}</Muted>
                  </Pressable>
                  {isOpen && m.weighings.map(card)}
                </View>
              );
            })}
          </>
        )}
        <ErrorText>{remove.error && errorText(t, remove.error)}</ErrorText>
      </ScrollView>
    </View>
  );
}
