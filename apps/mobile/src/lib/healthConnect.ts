import type { MetricKey, SyncMeasurementsInput } from "@trackalizer/shared";
import {
  aggregateGroupByPeriod,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from "react-native-health-connect";

/** What the app reads from Health Connect (read access only; declared in app.json). */
export const HC_RECORDS = ["Steps", "ActiveCaloriesBurned", "RestingHeartRate", "SleepSession"] as const;
type HcRecord = (typeof HC_RECORDS)[number];

const PERMISSIONS = HC_RECORDS.map((recordType) => ({ accessType: "read" as const, recordType }));

/**
 * unavailable = no Health Connect on the phone, update = the Health Connect app needs an update,
 * denied = no read permission granted yet, ready = at least one value type may be read.
 */
export type HcStatus = "unavailable" | "update" | "denied" | "ready";

export interface HcState {
  status: HcStatus;
  granted: HcRecord[];
}

async function ensureClient(): Promise<HcStatus | null> {
  const sdk = await getSdkStatus();
  if (sdk === SdkAvailabilityStatus.SDK_UNAVAILABLE) return "unavailable";
  if (sdk === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return "update";
  return (await initialize()) ? null : "unavailable";
}

export async function healthConnectState(): Promise<HcState> {
  const problem = await ensureClient();
  if (problem) return { status: problem, granted: [] };
  const granted = (await getGrantedPermissions())
    .filter((p) => p.accessType === "read")
    .map((p) => p.recordType as HcRecord)
    .filter((r) => HC_RECORDS.includes(r));
  return { status: granted.length ? "ready" : "denied", granted };
}

/** Opens the Health Connect permission screen for all value types; returns the new state. */
export async function requestHealthConnect(): Promise<HcState> {
  const problem = await ensureClient();
  if (problem) return { status: problem, granted: [] };
  await requestPermission(PERMISSIONS);
  return healthConnectState();
}

type SyncValue = SyncMeasurementsInput["values"][number];

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Start of a local day "YYYY-MM-DD…" as ISO timestamp – daily values are stored at midnight. */
function dayStart(key: string): string {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toISOString();
}
const value = (metric: MetricKey, day: string, v: number): SyncValue => ({
  metric,
  value: v,
  measuredAt: dayStart(day),
  externalId: `${metric}:${day.slice(0, 10)}`,
});

/** Apps that delivered values per value type (package names), for the diagnosis in the card. */
export type HcOrigins = Partial<Record<HcRecord, string[]>>;

/**
 * Daily values of the last `days` days (today included): steps, active kcal and resting heart
 * rate summed/averaged per local day by Health Connect (it removes overlaps of several apps),
 * sleep per night counted on the day it ends. Days without data are left out.
 */
export async function readDailyValues(granted: HcRecord[], days: number): Promise<{ values: SyncValue[]; origins: HcOrigins }> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const range = { operator: "between" as const, startTime: start.toISOString(), endTime: new Date().toISOString() };
  const slicer = { period: "DAYS" as const, length: 1 };
  const out: SyncValue[] = [];
  const origins: HcOrigins = {};
  const note = (record: HcRecord, apps: string[]) => (origins[record] = [...new Set([...(origins[record] ?? []), ...apps])]);

  if (granted.includes("Steps")) {
    for (const g of await aggregateGroupByPeriod({ recordType: "Steps", timeRangeFilter: range, timeRangeSlicer: slicer })) {
      note("Steps", g.result.dataOrigins);
      if (g.result.dataOrigins.length) out.push(value("activity.steps", g.startTime, Math.round(g.result.COUNT_TOTAL)));
    }
  }
  if (granted.includes("ActiveCaloriesBurned")) {
    for (const g of await aggregateGroupByPeriod({ recordType: "ActiveCaloriesBurned", timeRangeFilter: range, timeRangeSlicer: slicer })) {
      note("ActiveCaloriesBurned", g.result.dataOrigins);
      if (g.result.dataOrigins.length) {
        out.push(value("activity.active_energy", g.startTime, Math.round(g.result.ACTIVE_CALORIES_TOTAL.inKilocalories)));
      }
    }
  }
  if (granted.includes("RestingHeartRate")) {
    for (const g of await aggregateGroupByPeriod({ recordType: "RestingHeartRate", timeRangeFilter: range, timeRangeSlicer: slicer })) {
      note("RestingHeartRate", g.result.dataOrigins);
      if (g.result.dataOrigins.length) out.push(value("vitals.resting_heart_rate", g.startTime, Math.round(g.result.BPM_AVG)));
    }
  }
  if (granted.includes("SleepSession")) {
    // A night starts the evening before the first day of the range
    const from = new Date(start);
    from.setHours(-12);
    const minutes = new Map<string, number>();
    let pageToken: string | undefined;
    do {
      const page = await readRecords("SleepSession", {
        timeRangeFilter: { operator: "between", startTime: from.toISOString(), endTime: range.endTime },
        pageToken,
      });
      for (const s of page.records) {
        note("SleepSession", [s.metadata?.dataOrigin ?? "?"]);
        const end = new Date(s.endTime);
        if (end < start) continue;
        const key = dayKey(end);
        minutes.set(key, (minutes.get(key) ?? 0) + (end.getTime() - new Date(s.startTime).getTime()) / 60_000);
      }
      pageToken = page.pageToken || undefined;
    } while (pageToken);
    for (const [day, m] of minutes) out.push(value("sleep.duration", day, Math.min(1440, Math.round(m))));
  }
  for (const r of granted) origins[r] ??= [];
  return { values: out, origins };
}
