import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LATE_DAYS, TRIP_KINDS, type TripDto, type TripInput, type TripKind, type VehicleDetailDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, ErrorText, Input, Label, Muted, Segmented } from "../components/ui.tsx";
import { PhotoReadButton } from "../components/vehicles/PhotoRead.tsx";
import { VEHICLES_QUERY, intOrNull } from "../components/vehicles/format.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** A trip of the tax logbook: new (start km follows the chain), or changed with a reason / cancelled. */
export default function VehicleTripScreen() {
  const { id, tripId, endKm } = useLocalSearchParams<{ id: string; tripId?: string; endKm?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const query = useQuery({ queryKey: [...VEHICLES_QUERY, id], queryFn: () => api.vehicle(id) });
  if (!query.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {query.error ? <ErrorText>{errorText(t, query.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const trip = tripId ? (query.data.trips.find((tr) => tr.id === tripId) ?? null) : null;
  return <TripForm v={query.data} trip={trip} initialEnd={endKm} />;
}

function TripForm({ v, trip, initialEnd }: { v: VehicleDetailDto; trip: TripDto | null; initialEnd?: string }) {
  const { api } = useSession();
  const { t } = useI18n();
  const k = t.vehicles;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const nextStart = v.trips.filter((tr) => !tr.cancelledAt).reduce((m, tr) => Math.max(m, tr.endKm), v.logbookStartKm ?? 0);
  const [kind, setKind] = useState<TripKind>(trip?.kind ?? "business");
  const [date, setDate] = useState(trip?.date ?? today());
  const [startKm, setStartKm] = useState(String(trip?.startKm ?? nextStart));
  const [endKm, setEndKm] = useState(trip ? String(trip.endKm) : (initialEnd ?? ""));
  const [distance, setDistance] = useState("");
  const [destination, setDestination] = useState(trip?.destination ?? "");
  const [purpose, setPurpose] = useState(trip?.purpose ?? "");
  const [partner, setPartner] = useState(trip?.partner ?? "");
  const [note, setNote] = useState(trip?.note ?? "");
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const finish = (d: VehicleDetailDto) => {
    queryClient.setQueryData([...VEHICLES_QUERY, v.id], d);
    void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY, exact: true });
    router.back();
  };
  const save = useMutation({
    mutationFn: (input: TripInput) => (trip ? api.updateTrip(v.id, trip.id, { trip: input, reason }) : api.createTrip(v.id, input)),
    onSuccess: finish,
  });
  const cancel = useMutation({ mutationFn: () => api.cancelTrip(v.id, trip!.id, { reason }), onSuccess: finish });
  const business = kind === "business";
  const readOnly = !!trip?.cancelledAt;

  const submit = () => {
    const s = intOrNull(startKm);
    const e = intOrNull(endKm) ?? (s !== null && intOrNull(distance) !== null ? s + intOrNull(distance)! : null);
    if (s === null || e === null || e <= s) return setInvalid(k.distanceOrEnd);
    if (business && (!destination.trim() || !purpose.trim())) return setInvalid(t.errors.invalid_input);
    if (trip && reason.trim().length < 3) return setInvalid(k.reasonHint);
    setInvalid(null);
    save.mutate({ date, startKm: s, endKm: e, kind, destination, purpose, partner, note });
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: trip ? k.editTrip : `${k.addTrip} · ${v.name}` }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 8 }}>
          <Segmented value={kind} stretch options={TRIP_KINDS.map((x) => ({ value: x, label: k.tripKinds[x] }))} onChange={setKind} />
          <DateTimeField mode="date" value={date} onChange={setDate} label={k.date} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Label>{k.startKm}</Label>
              <Input value={startKm} onChangeText={setStartKm} keyboardType="number-pad" accessibilityLabel={k.startKm} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Label>{k.endKm}</Label>
              <Input value={endKm} onChangeText={setEndKm} keyboardType="number-pad" accessibilityLabel={k.endKm} autoFocus={!trip && !initialEnd} />
            </View>
          </View>
          {!readOnly && <PhotoReadButton kind="odometer" onRead={(r) => setEndKm(String(r.km))} />}
          {!trip && (
            <>
              <Label>{k.orDistance}</Label>
              <Input value={distance} onChangeText={setDistance} keyboardType="number-pad" editable={!endKm.trim()} accessibilityLabel={k.orDistance} />
            </>
          )}
          {business && (
            <>
              <Label>{k.destination}</Label>
              <Input value={destination} onChangeText={setDestination} maxLength={300} placeholder={k.destinationPlaceholder} />
              <Label>{k.purpose}</Label>
              <Input value={purpose} onChangeText={setPurpose} maxLength={300} />
              <Label>{k.partner}</Label>
              <Input value={partner} onChangeText={setPartner} maxLength={200} />
            </>
          )}
          <Label>{k.tripNote}</Label>
          <Input value={note} onChangeText={setNote} maxLength={500} placeholder={business ? k.tripNotePlaceholder : ""} />
          {trip && !readOnly && (
            <>
              <Label>{k.reason}</Label>
              <Input value={reason} onChangeText={setReason} maxLength={300} />
              <Muted style={{ fontSize: 12 }}>{k.reasonHint}</Muted>
            </>
          )}
        </Card>
        {trip?.late && <Muted style={{ fontSize: 12 }}>{k.late(LATE_DAYS)}</Muted>}
        {readOnly && <Muted>{k.cancelled(trip!.cancelReason ?? "")}</Muted>}
        {invalid && <ErrorText>{invalid}</ErrorText>}
        {(save.error ?? cancel.error) && <ErrorText>{errorText(t, save.error ?? cancel.error)}</ErrorText>}
        {!readOnly && <Button title={trip ? t.common.save : k.addTrip} icon="check" onPress={submit} busy={save.isPending} />}
        {trip && !readOnly && (
          <Button
            title={k.cancelTrip}
            icon="block"
            variant="secondary"
            busy={cancel.isPending}
            onPress={() =>
              reason.trim().length < 3
                ? setInvalid(k.cancelNeedsReason)
                : Alert.alert(k.cancelTitle, reason, [
                    { text: t.common.cancel, style: "cancel" },
                    { text: k.cancel, style: "destructive", onPress: () => cancel.mutate() },
                  ])
            }
          />
        )}
        {!trip && <Muted style={{ fontSize: 12 }}>{k.logbookHint(LATE_DAYS)}</Muted>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
