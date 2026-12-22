import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type VehicleDetailDto, type VehicleReadingDto, type VehicleReadingInput } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { PhotoReadButton } from "../components/vehicles/PhotoRead.tsx";
import { FitWarning } from "../components/vehicles/FitWarning.tsx";
import { VEHICLES_QUERY, intOrNull } from "../components/vehicles/format.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** An odometer reading (private mode): new, or with `readingId` changed or deleted. */
export default function VehicleReadingScreen() {
  const { id, readingId, km } = useLocalSearchParams<{ id: string; readingId?: string; km?: string }>();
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
  const reading = readingId ? (query.data.readings.find((r) => r.id === readingId) ?? null) : null;
  return <ReadingForm v={query.data} reading={reading} initialKm={km} />;
}

function ReadingForm({ v, reading, initialKm }: { v: VehicleDetailDto; reading: VehicleReadingDto | null; initialKm?: string }) {
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const { t } = useI18n();
  const k = t.vehicles;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(reading?.date ?? today());
  const [km, setKm] = useState(reading ? String(reading.km) : (initialKm ?? ""));
  const [note, setNote] = useState(reading?.note ?? "");
  const [invalid, setInvalid] = useState(false);
  const finish = (d: VehicleDetailDto) => {
    queryClient.setQueryData([...VEHICLES_QUERY, v.id], d);
    void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY, exact: true });
    router.back();
  };
  const save = useMutation({ mutationFn: (input: VehicleReadingInput) => api.vehicleItem(v.id, "readings", reading?.id ?? null, input), onSuccess: finish });
  const remove = useMutation({ mutationFn: () => api.vehicleItem(v.id, "readings", reading!.id, null), onSuccess: finish });
  const submit = () => {
    const n = intOrNull(km);
    setInvalid(n === null);
    if (n !== null) save.mutate({ date, km: n, note });
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: `${k.odometer} · ${v.name}` }} />
      <Card style={{ gap: 8 }}>
        <Label>{k.odometer}</Label>
        <Input value={km} onChangeText={setKm} keyboardType="number-pad" placeholder={v.km !== null ? String(v.km) : ""} autoFocus={!reading && !initialKm} accessibilityLabel={k.odometer} />
        {!reading && <FitWarning v={v} km={intOrNull(km)} />}
        <PhotoReadButton kind="odometer" onRead={(r) => setKm(String(r.km))} />
        <DateTimeField mode="date" value={date} onChange={setDate} label={k.date} />
        <Label>{k.note}</Label>
        <Input value={note} onChangeText={setNote} maxLength={300} />
        <Muted style={{ fontSize: 12 }}>{k.readingsHint}</Muted>
      </Card>
      {invalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
      {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
      <Button title={t.common.save} icon="check" onPress={submit} busy={save.isPending} />
      {reading && (
        <Button
          title={k.deleteItem}
          icon="delete-outline"
          variant="secondary"
          busy={remove.isPending}
          onPress={() =>
            Alert.alert(k.confirmDeleteReading, undefined, [
              { text: t.common.cancel, style: "cancel" },
              { text: k.deleteItem, style: "destructive", onPress: () => remove.mutate() },
            ])
          }
        />
      )}
    </ScrollView>
  );
}
