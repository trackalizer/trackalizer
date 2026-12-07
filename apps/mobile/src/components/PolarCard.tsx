import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { MEASUREMENTS_QUERY } from "../lib/measurements.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Button, Card, ErrorText, Icon, Muted } from "./ui.tsx";

export const POLAR_QUERY = ["polar"] as const;

/**
 * Polar in the activity area: the server fetches it on its own every hour; this shows the
 * connection and last sync and lets the user sync now. Connecting happens on the web (OAuth).
 */
export function PolarCard() {
  const { t, locale } = useI18n();
  const p = t.polar;
  const c = useTheme();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: POLAR_QUERY, queryFn: api.polar });
  const sync = useMutation({
    mutationFn: api.syncPolar,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: POLAR_QUERY });
      void queryClient.invalidateQueries({ queryKey: MEASUREMENTS_QUERY });
      void queryClient.invalidateQueries({ queryKey: ["exercises"] });
      // Today's target can grow with today's active calories
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
    },
  });
  const s = status.data;

  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="watch" size={20} color={c.brand} />
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }}>{p.title}</Text>
      </View>
      {!s ? (
        <Muted>{status.error ? errorText(t, status.error) : t.common.loading}</Muted>
      ) : !s.connected ? (
        <Muted>{p.notConnected}</Muted>
      ) : (
        <>
          <Muted>{p.intro}</Muted>
          <Muted>
            {p.connected(s.polarUserId!)} ·{" "}
            {s.lastSyncAt ? p.lastSync(new Date(s.lastSyncAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })) : p.never}
          </Muted>
          {sync.data && <Muted>{p.result(sync.data.values, sync.data.exercises)}</Muted>}
          {s.lastError && !sync.isPending && <ErrorText>{t.errors[s.lastError as keyof typeof t.errors] ?? t.errors.generic}</ErrorText>}
          <Button title={p.sync} icon="sync" onPress={() => sync.mutate()} busy={sync.isPending} />
        </>
      )}
      <ErrorText>{sync.error && errorText(t, sync.error)}</ErrorText>
    </Card>
  );
}
