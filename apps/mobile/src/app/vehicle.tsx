import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, type VehicleCostKind, type VehicleReminderDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, Label, Muted, Segmented, type IconName } from "../components/ui.tsx";
import { VEHICLES_QUERY, dateText, kmText, reminderText } from "../components/vehicles/format.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

const COST_ICONS: Partial<Record<VehicleCostKind, IconName>> = { fuel: "local-gas-station", charging: "ev-station", service: "build", repair: "build", inspection: "task-alt" };

/**
 * One vehicle: odometer, what is due (mark done), and the quick entries of the road – a trip (tax
 * logbook) or an odometer reading (private), fuel and costs. Reminders, export and settings stay on
 * the web. Below the header a switch: overview (due, statistics) · logbook or readings · costs,
 * kept in the route (`tab`).
 */
export default function VehicleScreen() {
  const insets = useSafeAreaInsets();
  const { id, tab: param } = useLocalSearchParams<{ id: string; tab?: string }>();
  const tab = param === "log" || param === "costs" ? param : "overview";
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: [...VEHICLES_QUERY, id], queryFn: () => api.vehicle(id) });
  const done = useMutation({
    mutationFn: (r: VehicleReminderDto) => api.reminderDone(id, r.id, { date: today(), km: query.data?.km ?? null }),
    onSuccess: (d) => {
      queryClient.setQueryData([...VEHICLES_QUERY, id], d);
      void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY, exact: true });
    },
  });
  const v = query.data;
  if (!v) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {query.error ? <ErrorText>{errorText(t, query.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const nf = new Intl.NumberFormat(locale);
  const unit = v.fuel === "electric" ? "kWh" : "l";
  const markDone = (r: VehicleReminderDto) =>
    Alert.alert(k.doneConfirm(r.title, v.km !== null ? kmText(locale, v.km) : ""), undefined, [
      { text: t.common.cancel, style: "cancel" },
      { text: k.done, onPress: () => done.mutate(r) },
    ]);
  const row = (key: string, onPress: () => void, icon: IconName, title: string, sub: string, right: string, struck = false) => (
    <Pressable key={key} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 }, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} size={18} color={c.muted} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: struck ? c.muted : c.text, textDecorationLine: struck ? "line-through" : "none" }} numberOfLines={1}>
          {title}
        </Text>
        {sub ? <Muted style={{ fontSize: 12 }}>{sub}</Muted> : null}
      </View>
      <Text style={{ color: struck ? c.muted : c.text, fontVariant: ["tabular-nums"] }}>{right}</Text>
    </Pressable>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}>
      <Stack.Screen options={{ title: v.name }} />
      <Card style={{ gap: 8 }}>
        {(v.plate || v.model) && <Muted>{[v.plate, v.model].filter(Boolean).join(" · ")}</Muted>}
        <Text style={{ color: c.text, fontSize: 26, fontWeight: "600" }}>{v.km !== null ? kmText(locale, v.km) : k.noKm}</Text>
        {v.kmDate && <Muted style={{ fontSize: 12 }}>{dateText(locale, v.kmDate)}</Muted>}
        {v.value && (
          <Pressable onPress={() => router.push({ pathname: "/asset-value", params: { id: v.value!.assetId } })}>
            <Text style={{ color: c.text }}>{k.valueOn(formatMoney(v.value.amount, "EUR", locale), dateText(locale, v.value.date))}</Text>
          </Pressable>
        )}
        {v.mode === "tax" && <Muted style={{ fontSize: 12 }}>{k.taxSince(dateText(locale, v.logbookStart!), kmText(locale, v.logbookStartKm!))}</Muted>}
        {v.gaps > 0 && <Text style={{ color: "#b45309", fontWeight: "600" }}>{k.gapsShort(v.gaps)}</Text>}
        {v.mode === "tax" ? (
          <Button title={k.addTrip} icon="add-road" onPress={() => router.push({ pathname: "/vehicle-trip", params: { id } })} />
        ) : (
          <Button title={k.addReading} icon="speed" onPress={() => router.push({ pathname: "/vehicle-reading", params: { id } })} />
        )}
        <Button title={k.addCost} icon={v.fuel === "electric" ? "ev-station" : "local-gas-station"} variant="secondary" onPress={() => router.push({ pathname: "/vehicle-cost", params: { id } })} />
      </Card>

      <Segmented
        stretch
        value={tab}
        options={[
          { value: "overview", label: k.tabs.overview },
          { value: "log", label: v.mode === "tax" ? k.tabs.logbook : k.tabs.readings },
          { value: "costs", label: k.tabs.costs },
        ]}
        onChange={(x) => router.setParams({ tab: x })}
      />

      {tab === "overview" && v.reminders.length === 0 && !v.years[0] && <Muted>{k.noReminders}</Muted>}
      {tab === "overview" && v.reminders.length > 0 && (
        <Card style={{ gap: 6 }}>
          <Label>{k.nextDue}</Label>
          {v.reminders.map((r) => (
            <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: r.overdue ? c.danger : c.text, flex: 1 }}>{reminderText(t, locale, r)}</Text>
              <Button title={k.done} icon="check" variant="secondary" busy={done.isPending && done.variables?.id === r.id} onPress={() => markDone(r)} />
            </View>
          ))}
          {done.error && <ErrorText>{errorText(t, done.error)}</ErrorText>}
        </Card>
      )}

      {tab !== "log" ? null : v.mode === "tax" ? (
        <Card style={{ gap: 0 }}>
          <Label>{k.recentTrips}</Label>
          {v.trips.length === 0 && <Muted style={{ paddingVertical: 6 }}>{k.noTrips}</Muted>}
          {v.trips
            .slice(0, 15)
            .map((tr) =>
              row(
                tr.id,
                () => router.push({ pathname: "/vehicle-trip", params: { id, tripId: tr.id } }),
                tr.kind === "business" ? "work" : tr.kind === "commute" ? "home" : "person",
                tr.kind === "business" ? `${tr.destination} · ${tr.purpose}` : k.tripKinds[tr.kind],
                [
                  dateText(locale, tr.date),
                  `${nf.format(tr.startKm)}–${nf.format(tr.endKm)}`,
                  tr.cancelledAt ? k.cancelled(tr.cancelReason ?? "") : "",
                  tr.revisions.length ? k.changed(tr.revisions.length) : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
                kmText(locale, tr.endKm - tr.startKm),
                !!tr.cancelledAt,
              ),
            )}
        </Card>
      ) : (
        <Card style={{ gap: 0 }}>
          <Label>{k.recentReadings}</Label>
          {v.readings.length === 0 && <Muted style={{ paddingVertical: 6 }}>{k.noReadings}</Muted>}
          {v.readings
            .slice(0, 10)
            .map((r) => row(r.id, () => router.push({ pathname: "/vehicle-reading", params: { id, readingId: r.id } }), "speed", dateText(locale, r.date), r.note, kmText(locale, r.km)))}
        </Card>
      )}

      {tab === "costs" && (
        <Card style={{ gap: 0 }}>
          <Label>{k.recentCosts}</Label>
          {v.costs.length === 0 && <Muted style={{ paddingVertical: 6 }}>{k.noCosts}</Muted>}
          {v.costs
            .slice(0, 15)
            .map((x) =>
              row(
                x.id,
                () => (x.bookingId ? Alert.alert(k.fromBudget, k.fromBudgetHint) : router.push({ pathname: "/vehicle-cost", params: { id, costId: x.id } })),
                COST_ICONS[x.kind] ?? "payments",
                x.bookingId ? k.costKinds[x.kind] : x.note || k.costKinds[x.kind],
                [
                  dateText(locale, x.date),
                  x.bookingId ? `${x.note} · ${k.fromBudget}` : "",
                  x.payment ? k.paidWith(x.payment.accountName) : "",
                  x.quantity !== null ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(x.quantity)} ${unit}` : "",
                  x.km !== null ? kmText(locale, x.km) : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
                formatMoney(x.amount, "EUR", locale),
              ),
            )}
        </Card>
      )}

      {tab === "overview" && v.years[0] && (
        <Card style={{ gap: 4 }}>
          <Label>{`${k.statistics} · ${v.years[0].year}`}</Label>
          <Text style={{ color: c.text }}>
            {[
              v.years[0].km !== null ? kmText(locale, v.years[0].km) : "",
              formatMoney(v.years[0].costs, "EUR", locale),
              v.years[0].costPerKm !== null ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v.years[0].costPerKm)} ct ${k.costPerKm}` : "",
              v.years[0].consumption !== null ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(v.years[0].consumption)} ${k.consumption(unit)}` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Card>
      )}

      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/vehicles/${v.id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand }}>{k.manageInBrowser}</Text>
      </Pressable>
    </ScrollView>
  );
}
