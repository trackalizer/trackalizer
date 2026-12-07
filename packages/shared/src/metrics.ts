/**
 * Catalog of all measurement types Trackalizer knows about.
 *
 * Measurements are stored as a generic time series (metric key + value), so adding
 * a new metric only requires an entry here, no database migration.
 */
export type MetricCategory = "body" | "activity" | "vitals" | "sleep";

export interface MetricDefinition {
  key: string;
  /** Labels are UI texts and live in the web app's translations. */
  unit: string;
  category: MetricCategory;
  /** Number of decimals shown in the UI. */
  precision: number;
  /** Plausible input range, used for validation of manual entries. */
  min: number;
  max: number;
  /**
   * One value per day from a device (steps, sleep …), shown in the activity area – not part of a
   * weighing like the body values and the scale's heart rate.
   */
  daily?: boolean;
}

export const METRICS = [
  { key: "body.weight", unit: "kg", category: "body", precision: 1, min: 20, max: 400 },
  { key: "body.fat_percentage", unit: "%", category: "body", precision: 1, min: 1, max: 80 },
  { key: "body.muscle_mass", unit: "kg", category: "body", precision: 1, min: 5, max: 200 },
  /** Skeletal muscle only (what bioimpedance scales such as the Honor Scale show), not total muscle mass. */
  { key: "body.skeletal_muscle_mass", unit: "kg", category: "body", precision: 1, min: 5, max: 150 },
  { key: "body.lean_mass", unit: "kg", category: "body", precision: 1, min: 10, max: 300 },
  { key: "body.bone_mass", unit: "kg", category: "body", precision: 2, min: 0.5, max: 10 },
  { key: "body.water_percentage", unit: "%", category: "body", precision: 1, min: 20, max: 80 },
  { key: "body.visceral_fat", unit: "", category: "body", precision: 0, min: 1, max: 60 },
  { key: "body.protein_percentage", unit: "%", category: "body", precision: 1, min: 5, max: 40 },
  { key: "body.bmr", unit: "kcal", category: "body", precision: 0, min: 500, max: 5000 },
  { key: "activity.steps", unit: "", category: "activity", precision: 0, min: 0, max: 200000, daily: true },
  { key: "activity.active_energy", unit: "kcal", category: "activity", precision: 0, min: 0, max: 15000, daily: true },
  /** Distance estimated from the steps (Polar daily activity). */
  { key: "activity.distance", unit: "km", category: "activity", precision: 2, min: 0, max: 300, daily: true },
  /** Time spent active (Polar's "activity time"). */
  { key: "activity.active_time", unit: "min", category: "activity", precision: 0, min: 0, max: 1440, daily: true },
  /** Polar's daily activity goal reached, in percent. */
  { key: "activity.goal", unit: "%", category: "activity", precision: 0, min: 0, max: 1000, daily: true },
  /** Polar's inactivity stamps (an hour without moving). */
  { key: "activity.inactivity_stamps", unit: "", category: "activity", precision: 0, min: 0, max: 24, daily: true },
  /** Minutes per Polar activity zone (see ACTIVITY_ZONES). */
  { key: "activity.zone_rest", unit: "min", category: "activity", precision: 0, min: 0, max: 1440, daily: true },
  { key: "activity.zone_sedentary", unit: "min", category: "activity", precision: 0, min: 0, max: 1440, daily: true },
  { key: "activity.zone_light", unit: "min", category: "activity", precision: 0, min: 0, max: 1440, daily: true },
  { key: "activity.zone_moderate", unit: "min", category: "activity", precision: 0, min: 0, max: 1440, daily: true },
  { key: "activity.zone_vigorous", unit: "min", category: "activity", precision: 0, min: 0, max: 1440, daily: true },
  { key: "vitals.resting_heart_rate", unit: "bpm", category: "vitals", precision: 0, min: 20, max: 200, daily: true },
  /** A single reading at some moment (e.g. taken by the scale), not the resting heart rate. */
  { key: "vitals.heart_rate", unit: "bpm", category: "vitals", precision: 0, min: 20, max: 250 },
  /** Average heart rate during the night (Polar Nightly Recharge) – the closest to a resting value Polar offers. */
  { key: "vitals.night_heart_rate", unit: "bpm", category: "vitals", precision: 0, min: 20, max: 200, daily: true },
  /** Heart rate variability during the night (RMSSD average, Polar Nightly Recharge). */
  { key: "vitals.hrv", unit: "ms", category: "vitals", precision: 0, min: 1, max: 300, daily: true },
  { key: "sleep.duration", unit: "min", category: "sleep", precision: 0, min: 0, max: 1440, daily: true },
  /** Polar's sleep score (1–100). */
  { key: "sleep.score", unit: "", category: "sleep", precision: 0, min: 0, max: 100, daily: true },
] as const satisfies readonly MetricDefinition[];

export type MetricKey = (typeof METRICS)[number]["key"];

export const METRIC_KEYS = METRICS.map((m) => m.key) as [MetricKey, ...MetricKey[]];

const metricsByKey = new Map<string, MetricDefinition>(METRICS.map((m) => [m.key, m]));

export function getMetric(key: string): MetricDefinition | undefined {
  return metricsByKey.get(key);
}

/** Whether a metric is a daily device value (activity area) rather than part of a weighing. */
export function isDailyMetric(key: string): boolean {
  return getMetric(key)?.daily === true;
}

/**
 * Polar's activity zones from rest to high intensity, each stored as minutes per day. Polar
 * calls the lowest zone SLEEP; it covers sleep and lying still ("rest").
 */
export const ACTIVITY_ZONES = [
  { zone: "SLEEP", metric: "activity.zone_rest" },
  { zone: "SEDENTARY", metric: "activity.zone_sedentary" },
  { zone: "LIGHT", metric: "activity.zone_light" },
  { zone: "MODERATE", metric: "activity.zone_moderate" },
  { zone: "VIGOROUS", metric: "activity.zone_vigorous" },
] as const satisfies readonly { zone: string; metric: MetricKey }[];

export type ActivityZoneMetric = (typeof ACTIVITY_ZONES)[number]["metric"];

/** Whether a metric is one of the activity zones (shown in their own chart, not as a single series). */
export function isZoneMetric(key: string): key is ActivityZoneMetric {
  return ACTIVITY_ZONES.some((z) => z.metric === key);
}

/**
 * Minutes per activity zone of one day from Polar's zone samples (each sample starts a segment
 * that lasts until the next one; the last one until `end`). Timestamps are local date-times
 * without offset, compared as such. Unknown zones are skipped.
 */
export function zoneMinutes(samples: { zone: string; timestamp: string }[], end: string): Partial<Record<ActivityZoneMetric, number>> {
  const ms = (t: string) => Date.parse(`${t.length === 16 ? `${t}:00` : t.slice(0, 19)}Z`);
  const sorted = samples.filter((s) => !Number.isNaN(ms(s.timestamp))).sort((a, b) => ms(a.timestamp) - ms(b.timestamp));
  const seconds: Partial<Record<ActivityZoneMetric, number>> = {};
  sorted.forEach((s, i) => {
    const zone = ACTIVITY_ZONES.find((z) => z.zone === s.zone);
    const until = i + 1 < sorted.length ? ms(sorted[i + 1]!.timestamp) : ms(end);
    const length = (until - ms(s.timestamp)) / 1000;
    if (zone && length > 0) seconds[zone.metric] = (seconds[zone.metric] ?? 0) + length;
  });
  const out: Partial<Record<ActivityZoneMetric, number>> = {};
  for (const [k, v] of Object.entries(seconds) as [ActivityZoneMetric, number][]) out[k] = Math.min(1440, Math.round(v / 60));
  return out;
}
