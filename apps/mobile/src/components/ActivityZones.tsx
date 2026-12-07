import { ACTIVITY_ZONES, ZONE_COLORS, zoneDays, type MeasurementDto } from "@trackalizer/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { useTheme } from "../lib/theme.ts";
import { Card, Label, Muted } from "./ui.tsx";

const DAY_MINUTES = 1440;

/**
 * Polar's activity zones of the last days: one bar per day over 24 h, stacked from rest to high
 * activity (the unfilled rest: watch not worn or no data yet). Tapping a day shows its minutes
 * per zone below.
 */
export function ActivityZonesCard({ rows }: { rows: MeasurementDto[] }) {
  const { t, locale } = useI18n();
  const a = t.activityTab;
  const c = useTheme();
  const days = zoneDays(rows, 7);
  const [selected, setSelected] = useState<string | null>(null);
  if (days.length === 0) return null;

  const day = days.find((d) => d.date === selected) ?? days[0]!;
  const label = (date: string) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(locale, { weekday: "short", day: "2-digit", month: "2-digit" });
  const duration = (min: number) => a.duration(Math.floor(min / 60), min % 60);
  const legend = [
    ...ACTIVITY_ZONES.map(({ metric }) => ({ key: metric, color: ZONE_COLORS[metric], name: t.metrics[metric], minutes: day.minutes[metric] })),
    ...(day.total < DAY_MINUTES - 5 ? [{ key: "none", color: c.border, name: a.zonesNoData, minutes: DAY_MINUTES - day.total }] : []),
  ];

  return (
    <Card style={{ gap: 10 }}>
      <Label>{a.zones}</Label>
      <Muted style={{ fontSize: 12 }}>{a.zonesIntro}</Muted>
      <View style={{ gap: 4 }}>
        {days.map((d) => (
          <Pressable
            key={d.date}
            onPress={() => setSelected(d.date)}
            accessibilityRole="button"
            accessibilityState={{ selected: d.date === day.date }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingVertical: 3,
              paddingHorizontal: 4,
              borderRadius: 6,
              backgroundColor: d.date === day.date ? `${c.brand}26` : "transparent",
            }}
          >
            <Text style={{ width: 78, color: c.muted, fontSize: 12 }}>{label(d.date)}</Text>
            <View style={{ flex: 1, height: 14, flexDirection: "row", gap: 2, borderRadius: 4, overflow: "hidden", backgroundColor: c.border }}>
              {ACTIVITY_ZONES.map(({ metric }) =>
                d.minutes[metric] > 0 ? (
                  <View key={metric} style={{ width: `${(d.minutes[metric] / DAY_MINUTES) * 100}%`, backgroundColor: ZONE_COLORS[metric] }} />
                ) : null,
              )}
            </View>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: c.text, fontWeight: "600" }}>{label(day.date)}</Text>
      <View style={{ gap: 4 }}>
        {legend.map((x) => (
          <View key={x.key} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: x.color, borderWidth: 1, borderColor: c.border }} />
            <Text style={{ color: c.text, flex: 1 }}>{x.name}</Text>
            <Muted>{duration(x.minutes)}</Muted>
          </View>
        ))}
      </View>
    </Card>
  );
}
