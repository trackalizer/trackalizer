import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { healthConnectState, readDailyValues, type HcOrigins } from "./healthConnect.ts";
import { MEASUREMENTS_QUERY } from "./measurements.ts";
import { useSession } from "./session.tsx";

export const HC_STATE_QUERY = ["health-connect", "state"] as const;
export const HC_SYNC_QUERY = ["health-connect", "sync"] as const;
/** Which apps delivered which values at the last sync (kept in the app only). */
export const HC_ORIGINS_QUERY = ["health-connect", "origins"] as const;

/** First sync reaches back this far; later ones repeat the days since the last sync (min. 3). */
const FIRST_DAYS = 30;
const MIN_DAYS = 3;
/** Opening the app syncs again at most this often. */
const AUTO_INTERVAL_MS = 15 * 60_000;

/** State of Health Connect on the phone, the last sync on the server and the sync itself. */
export function useHealthSync() {
  const { api } = useSession();
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: HC_STATE_QUERY, queryFn: healthConnectState, staleTime: 60_000 });
  const status = useQuery({ queryKey: HC_SYNC_QUERY, queryFn: () => api.syncStatus("health_connect") });

  const sync = useMutation({
    mutationFn: async () => {
      const current = await healthConnectState();
      queryClient.setQueryData(HC_STATE_QUERY, current);
      if (current.status !== "ready") return null;
      const last = (await api.syncStatus("health_connect")).lastSyncAt;
      const days = last ? Math.max(MIN_DAYS, Math.ceil((Date.now() - Date.parse(last)) / 86_400_000) + 1) : FIRST_DAYS;
      const { values, origins } = await readDailyValues(current.granted, Math.min(days, FIRST_DAYS));
      queryClient.setQueryData<HcOrigins>(HC_ORIGINS_QUERY, origins);
      return api.syncMeasurements({ connector: "health_connect", values });
    },
    onSuccess: (result) => {
      if (!result) return;
      queryClient.setQueryData(HC_SYNC_QUERY, { lastSyncAt: result.lastSyncAt });
      void queryClient.invalidateQueries({ queryKey: MEASUREMENTS_QUERY });
      // Today's target can grow with today's active calories
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
    },
  });
  return { state, status, sync };
}

/** Syncs when the app starts and when it comes back to the foreground (at most every 15 min). */
export function HealthAutoSync() {
  const { state, status, sync } = useHealthSync();
  const lastRun = useRef(0);
  const ready = state.data?.status === "ready" && status.isSuccess;

  useEffect(() => {
    if (!ready) return;
    const run = () => {
      if (Date.now() - lastRun.current < AUTO_INTERVAL_MS || sync.isPending) return;
      lastRun.current = Date.now();
      sync.mutate();
    };
    run();
    const sub = AppState.addEventListener("change", (s) => s === "active" && run());
    return () => sub.remove();
    // sync is stable enough: mutate keeps its identity, isPending is read when it runs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  return null;
}
