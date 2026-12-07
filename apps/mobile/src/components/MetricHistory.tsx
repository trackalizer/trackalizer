import { useQuery } from "@tanstack/react-query";
import {
  CHART_RANGES,
  getMetric,
  isDailyMetric,
  metricSeries,
  metricsWithData,
  rangeStart,
  type ChartRange,
  type MeasurementDto,
  type MetricKey,
} from "@trackalizer/shared";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { formatMeasurement, MEASUREMENTS_QUERY } from "../lib/measurements.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { LineChart } from "./LineChart.tsx";
import { Card, Icon, Label, Muted, Segmented } from "./ui.tsx";

/**
 * Chart of one metric over a time range; chips for every metric of `order` that has values, the
 * explanation of the chosen one below. Daily device values are drawn as bars.
 */
export function HistoryCard({ rows, order, initial }: { rows: MeasurementDto[]; order: MetricKey[]; initial: MetricKey }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const available = metricsWithData(rows, order);
  const [chosen, setChosen] = useState<MetricKey>(initial);
  const [range, setRange] = useState<ChartRange>(isDailyMetric(initial) ? "1m" : "3m");
  const metric = available.includes(chosen) ? chosen : available[0]!;
  // All values of this metric (the list above only holds the latest rows)
  const series = useQuery({
    queryKey: [...MEASUREMENTS_QUERY, "series", metric],
    queryFn: () => api.measurements(5000, metric),
  });
  const def = getMetric(metric)!;
  const points = metricSeries(series.data ?? [], metric, rangeStart(range));

  return (
    <Card style={{ gap: 10 }}>
      <Label>{t.bodyTab.chart}</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {available.map((m) => (
          <Pressable
            key={m}
            accessibilityRole="radio"
            accessibilityState={{ checked: m === metric }}
            onPress={() => setChosen(m)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: m === metric ? c.brand : c.border,
              backgroundColor: m === metric ? c.brandSoft : "transparent",
            }}
          >
            <Text style={{ color: m === metric ? c.text : c.muted, fontSize: 13 }}>{t.metrics[m]}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Segmented stretch value={range} options={CHART_RANGES.map((r) => ({ value: r, label: t.bodyTab.ranges[r] }))} onChange={setRange} />
      {series.isPending ? (
        <ActivityIndicator color={c.brand} style={{ marginVertical: 40 }} />
      ) : points.length === 0 ? (
        <Muted>{t.bodyTab.noData}</Muted>
      ) : (
        <LineChart points={points} unit={def.unit} precision={def.precision} locale={locale} bars={isDailyMetric(metric)} />
      )}
      <View style={{ flexDirection: "row", gap: 8, backgroundColor: c.bg, borderRadius: 8, padding: 10 }}>
        <Icon name="info-outline" size={16} color={c.muted} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 18 }}>{t.metricInfo[metric]}</Text>
          {metric.startsWith("body.") && metric !== "body.weight" && (
            <Muted style={{ fontSize: 12 }}>{t.metricInfoScale}</Muted>
          )}
        </View>
      </View>
    </Card>
  );
}

/** Latest value per metric of `order` (rows newest first), with its date. */
export function LatestValues({ rows, order, title }: { rows: MeasurementDto[]; order: MetricKey[]; title: string }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const latest = order.flatMap((key) => rows.find((r) => r.metric === key) ?? []);
  return (
    <Card style={{ gap: 6 }}>
      <Label>{title}</Label>
      {latest.map((m) => (
        <View key={m.metric} style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={{ color: c.text, flex: 1 }}>{t.metrics[m.metric]}</Text>
          <Text style={{ color: c.text, fontWeight: "600" }}>{formatMeasurement(locale, m)}</Text>
          <Muted style={{ fontSize: 12, width: 84, textAlign: "right" }}>
            {new Date(m.measuredAt).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" })}
          </Muted>
        </View>
      ))}
    </Card>
  );
}
