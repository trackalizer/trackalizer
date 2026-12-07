import { niceScale, type ChartPoint } from "@trackalizer/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formatFixed } from "../lib/format.ts";
import { useTheme } from "../lib/theme.ts";

/** Line colour: brand teal 600, checked for contrast on light and dark cards. */
export const SERIES_COLOR = "#0d9488";

const AXIS_WIDTH = 44;
const DOT = 8;

/**
 * Single-series line chart drawn with plain views (no SVG module, so no new APK): recessive grid
 * with round ticks, 2 px line, dots while there are few points. Tapping selects the nearest point,
 * whose value and date show above the plot (default: the latest). `bars` draws one bar per value
 * from zero – for daily amounts like steps.
 */
export function LineChart({
  points,
  unit,
  precision,
  locale,
  height = 170,
  bars = false,
  daily = bars,
}: {
  points: ChartPoint[];
  unit: string;
  precision: number;
  locale: string;
  height?: number;
  bars?: boolean;
  /** Points stand for whole days (or weeks): the readout shows the date without a time. Default: with `bars`. */
  daily?: boolean;
}) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = points.find((p) => p.id === selectedId) ?? points.at(-1);

  // Bars start at zero, so their height compares the amounts
  const scale = niceScale(bars ? [0, ...points.map((p) => p.v)] : points.map((p) => p.v));
  const t0 = points[0]?.t ?? 0;
  const t1 = points.at(-1)?.t ?? 1;
  const plotWidth = Math.max(width - AXIS_WIDTH, 1);
  // Inset by half a dot so the outer dots are not cut off
  // Inset: half a dot for lines, half the widest bar for bars
  const inset = bars ? 8 : DOT / 2;
  const x = (t: number) => (t1 === t0 ? plotWidth / 2 : inset + ((t - t0) / (t1 - t0)) * (plotWidth - 2 * inset));
  const y = (v: number) => DOT / 2 + (1 - (v - scale.min) / (scale.max - scale.min)) * (height - DOT);
  const xy = points.map((p) => ({ ...p, x: x(p.t), y: y(p.v) }));
  const value = (v: number) => `${formatFixed(locale, v, precision)}${unit ? ` ${unit}` : ""}`;
  const date = (t: number) => new Date(t).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });

  function pick(locationX: number) {
    let best = xy[0];
    for (const p of xy) if (best && Math.abs(p.x - locationX) < Math.abs(best.x - locationX)) best = p;
    if (best) setSelectedId(best.id);
  }

  return (
    <View style={{ gap: 6 }}>
      {selected && (
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={{ color: c.text, fontSize: 20, fontWeight: "700" }}>{value(selected.v)}</Text>
          <Text style={{ color: c.muted, fontSize: 13 }}>
            {/* Daily amounts (bars) have no time of day */}
            {new Date(selected.t).toLocaleString(locale, daily ? { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" } : { dateStyle: "medium", timeStyle: "short" })}
          </Text>
        </View>
      )}
      <View style={{ flexDirection: "row" }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={{ width: AXIS_WIDTH, height }}>
          {scale.ticks.map((tick) => (
            <Text
              key={tick}
              style={{ position: "absolute", top: y(tick) - 8, right: 6, color: c.muted, fontSize: 11, fontVariant: ["tabular-nums"] }}
            >
              {formatFixed(locale, tick, decimals(scale.ticks))}
            </Text>
          ))}
        </View>
        <Pressable style={{ flex: 1, height }} onPress={(e) => pick(e.nativeEvent.locationX)}>
          <View pointerEvents="none" style={{ flex: 1 }}>
            {scale.ticks.map((tick) => (
              <View key={tick} style={{ position: "absolute", left: 0, right: 0, top: y(tick), height: 1, backgroundColor: c.border }} />
            ))}
            {selected && (
              <View style={{ position: "absolute", top: 0, bottom: 0, left: x(selected.t), width: 1, backgroundColor: c.muted, opacity: 0.5 }} />
            )}
            {width > 0 &&
              bars &&
              xy.map((p) => {
                const barWidth = Math.max(2, Math.min(14, (plotWidth / Math.max(points.length, 1)) * 0.7));
                const base = y(scale.min);
                return (
                  <View
                    key={`bar-${p.id}`}
                    style={{
                      position: "absolute",
                      left: p.x - barWidth / 2,
                      top: Math.min(p.y, base - 1),
                      width: barWidth,
                      height: Math.max(1, base - p.y),
                      borderTopLeftRadius: Math.min(3, barWidth / 2),
                      borderTopRightRadius: Math.min(3, barWidth / 2),
                      backgroundColor: SERIES_COLOR,
                      opacity: selectedId && p.id !== selected?.id ? 0.55 : 1,
                    }}
                  />
                );
              })}
            {width > 0 &&
              !bars &&
              xy.slice(1).map((p, i) => {
                const a = xy[i]!;
                const length = Math.hypot(p.x - a.x, p.y - a.y);
                const angle = Math.atan2(p.y - a.y, p.x - a.x);
                return (
                  <View
                    key={p.id}
                    style={{
                      position: "absolute",
                      left: (a.x + p.x) / 2 - length / 2,
                      top: (a.y + p.y) / 2 - 1,
                      width: length,
                      height: 2,
                      borderRadius: 1,
                      backgroundColor: SERIES_COLOR,
                      transform: [{ rotate: `${angle}rad` }],
                    }}
                  />
                );
              })}
            {width > 0 &&
              !bars &&
              xy
                .filter((p) => xy.length <= 40 || p.id === selected?.id)
                .map((p) => {
                  const active = p.id === selected?.id;
                  const size = active ? DOT + 2 : DOT;
                  return (
                    <View
                      key={`dot-${p.id}`}
                      style={{
                        position: "absolute",
                        left: p.x - size / 2,
                        top: p.y - size / 2,
                        width: size,
                        height: size,
                        borderRadius: size / 2,
                        backgroundColor: SERIES_COLOR,
                        // ring in the card colour separates the dot from the line
                        borderWidth: 2,
                        borderColor: c.card,
                      }}
                    />
                  );
                })}
          </View>
        </Pressable>
      </View>
      {points.length > 1 && (
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingLeft: AXIS_WIDTH }}>
          <Text style={{ color: c.muted, fontSize: 11 }}>{date(t0)}</Text>
          <Text style={{ color: c.muted, fontSize: 11 }}>{date(t1)}</Text>
        </View>
      )}
    </View>
  );
}

/** Decimals the tick labels need (0.1 steps → 1, 2.5 → 1, 5 → 0). */
function decimals(ticks: number[]): number {
  return Math.max(0, ...ticks.map((t) => (String(t).split(".")[1] ?? "").length));
}
