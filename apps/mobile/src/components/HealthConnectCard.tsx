import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { openHealthConnectSettings } from "react-native-health-connect";
import { errorText, useI18n } from "../i18n/index.ts";
import { HC_RECORDS, requestHealthConnect, type HcOrigins } from "../lib/healthConnect.ts";
import { HC_ORIGINS_QUERY, HC_STATE_QUERY, useHealthSync } from "../lib/healthSync.tsx";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { POLAR_QUERY } from "./PolarCard.tsx";
import { Button, Card, ErrorText, Icon, Muted } from "./ui.tsx";

/** Readable names of apps that write to Health Connect; unknown ones keep their package name. */
const APP_NAMES: Record<string, string> = {
  "fi.polar.polarflow": "Polar Flow",
  "com.google.android.apps.fitness": "Google Fit",
  "com.google.android.apps.healthdata": "Health Connect",
  "com.sec.android.app.shealth": "Samsung Health",
  "com.huawei.health": "Huawei Health",
  "nl.appyhapps.healthsync": "Health Sync",
  "com.fitbit.FitbitMobile": "Fitbit",
  "com.garmin.android.apps.connectmobile": "Garmin Connect",
  android: "Android",
};

/** App name for a package; Android's own step counter writes as com.android.healthconnect.phone.<id>. */
function appName(pkg: string, phone: string): string {
  return pkg.startsWith("com.android.healthconnect.phone") ? phone : (APP_NAMES[pkg] ?? pkg);
}

/** Values Polar delivers to the server directly (active kcal, night heart rate, sleep), so Health Connect need not have them. */
const POLAR_RECORDS = new Set(["ActiveCaloriesBurned", "RestingHeartRate", "SleepSession"]);

/** Health Connect in the activity area: access, which app delivered what, last sync, sync now. */
export function HealthConnectCard() {
  const { t, locale } = useI18n();
  const h = t.healthConnect;
  const c = useTheme();
  const queryClient = useQueryClient();
  const { api } = useSession();
  const { state, status, sync } = useHealthSync();
  const polarConnected = useQuery({ queryKey: POLAR_QUERY, queryFn: api.polar }).data?.connected === true;
  // Filled by the last sync in this app session (which apps delivered which values)
  const origins = useQuery<HcOrigins | null>({ queryKey: HC_ORIGINS_QUERY, queryFn: () => null, enabled: false }).data;
  const allow = useMutation({
    mutationFn: requestHealthConnect,
    onSuccess: (next) => {
      queryClient.setQueryData(HC_STATE_QUERY, next);
      if (next.status === "ready") sync.mutate();
    },
  });

  const s = state.data;
  const last = status.data?.lastSyncAt;
  const missing = s ? HC_RECORDS.filter((r) => !s.granted.includes(r)) : [];

  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="favorite-border" size={20} color={c.brand} />
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }}>{h.title}</Text>
      </View>
      {!s ? (
        <Muted>{state.error ? errorText(t, state.error) : t.common.loading}</Muted>
      ) : s.status === "unavailable" ? (
        <Muted>{h.unavailable}</Muted>
      ) : s.status === "update" ? (
        <Muted>{h.update}</Muted>
      ) : s.status === "denied" ? (
        <>
          <Muted>{h.intro}</Muted>
          <Button title={h.allow} icon="check" onPress={() => allow.mutate()} busy={allow.isPending} />
        </>
      ) : (
        <>
          {origins ? (
            <View style={{ gap: 2 }}>
              {s.granted.map((r) => (
                <Muted key={r}>
                  {h.records[r]}: {origins[r]?.length
                    ? origins[r]!.map((a) => appName(a, h.phone)).join(", ")
                    : polarConnected && POLAR_RECORDS.has(r)
                      ? h.fromPolar
                      : h.noData}
                </Muted>
              ))}
            </View>
          ) : (
            <Muted>
              {h.reads}: {s.granted.map((r) => h.records[r]).join(", ")}
            </Muted>
          )}
          <Muted>
            {last
              ? h.lastSync(new Date(last).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }))
              : h.never}
            {sync.data ? ` · ${h.result(sync.data.created + sync.data.updated + sync.data.unchanged, sync.data.created + sync.data.updated)}` : ""}
          </Muted>
          <Button title={h.sync} icon="sync" onPress={() => sync.mutate()} busy={sync.isPending} />
          {missing.length > 0 && <Button title={h.allowMore} variant="secondary" onPress={() => allow.mutate()} busy={allow.isPending} />}
          <Button
            title={h.settings}
            icon="open-in-new"
            variant="ghost"
            onPress={() => openHealthConnectSettings()}
            style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
          />
        </>
      )}
      <ErrorText>{(sync.error && errorText(t, sync.error)) || (allow.error && errorText(t, allow.error))}</ErrorText>
    </Card>
  );
}
