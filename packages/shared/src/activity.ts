import { ACTIVITY_ZONES, isZoneMetric, type ActivityZoneMetric } from "./metrics.ts";
import type { MeasurementDto } from "./schemas.ts";

/** Minutes per activity zone of one day. */
export interface ZoneDay {
  /** Local "YYYY-MM-DD" */
  date: string;
  minutes: Record<ActivityZoneMetric, number>;
  /** Sum of all zones (the rest of the 24 h: watch not worn or no data yet) */
  total: number;
}

/** Local calendar day of a daily value (stored at local midnight or noon UTC of its day). */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The days with activity zone values, newest first, at most `limit`. */
export function zoneDays(rows: MeasurementDto[], limit = 7): ZoneDay[] {
  const byDate = new Map<string, ZoneDay>();
  for (const r of rows) {
    if (!isZoneMetric(r.metric)) continue;
    const date = localDay(r.measuredAt);
    let day = byDate.get(date);
    if (!day) {
      day = { date, minutes: Object.fromEntries(ACTIVITY_ZONES.map((z) => [z.metric, 0])) as ZoneDay["minutes"], total: 0 };
      byDate.set(date, day);
    }
    day.minutes[r.metric] = r.value;
  }
  const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  for (const d of days) d.total = Object.values(d.minutes).reduce((a, b) => a + b, 0);
  return days;
}

/**
 * Colors of the activity zones for web and app: one hue (teal, the series color) from light to
 * dark with rising intensity, so the order reads without a legend lookup.
 */
export const ZONE_COLORS: Record<ActivityZoneMetric, string> = {
  "activity.zone_rest": "#ccfbf1",
  "activity.zone_sedentary": "#99f6e4",
  "activity.zone_light": "#2dd4bf",
  "activity.zone_moderate": "#0d9488",
  "activity.zone_vigorous": "#134e4a",
};
