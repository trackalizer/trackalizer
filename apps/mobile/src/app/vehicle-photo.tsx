import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, suggestVehicle, type AiOdometerDto, type AiPumpDto, type VehicleDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { FitWarning } from "../components/vehicles/FitWarning.tsx";
import { usePhotoRead, type PhotoReadKind } from "../components/vehicles/PhotoRead.tsx";
import { VEHICLES_QUERY, intOrNull, kmText } from "../components/vehicles/format.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import type { Photo } from "../lib/photo.ts";
import { takeSharedPhoto } from "../lib/sharedPhoto.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

const LAST_KEY = "vehicle.lastPhoto";

/**
 * "Send to" → odometer or fuel pump: the AI reads the photo, the user picks the vehicle (the one the
 * odometer fits first, else the one of last time) and goes on to a reading, a trip or a fuel stop.
 */
export default function VehiclePhotoScreen() {
  const { kind } = useLocalSearchParams<{ kind: PhotoReadKind }>();
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const vehicles = useQuery({ queryKey: VEHICLES_QUERY, queryFn: api.vehicles });
  const active = (vehicles.data ?? []).filter((v) => !v.archived);
  const [photo] = useState<Photo | null>(() => takeSharedPhoto());
  const [odometer, setOdometer] = useState<AiOdometerDto | null>(null);
  const [pump, setPump] = useState<AiPumpDto | null>(null);
  const [km, setKm] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const read = usePhotoRead(kind, (r) => {
    if (kind === "odometer") {
      const o = r as AiOdometerDto;
      setOdometer(o);
      setKm(String(o.km));
    } else setPump(r as AiPumpDto);
  });

  useEffect(() => {
    if (photo) read.mutate(photo);
    SecureStore.getItemAsync(LAST_KEY)
      .then(setLast)
      .catch(() => setLast(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on open
  }, []);

  // The vehicle the odometer fits, else last time's, else the only one
  const n = intOrNull(km);
  const suggested = (n !== null ? suggestVehicle(active, n) : null) ?? active.find((v) => v.id === last) ?? (active.length === 1 ? active[0] : null);
  const vehicle: VehicleDto | null = active.find((v) => v.id === chosen) ?? suggested ?? null;

  const remember = (id: string) => SecureStore.setItemAsync(LAST_KEY, id).catch(() => undefined);
  const saveReading = useMutation({
    mutationFn: () => api.vehicleItem(vehicle!.id, "readings", null, { date: today(), km: n!, note: "" }),
    onSuccess: (d) => {
      void remember(d.id);
      queryClient.setQueryData([...VEHICLES_QUERY, d.id], d);
      void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY, exact: true });
      router.replace({ pathname: "/vehicle", params: { id: d.id } });
    },
  });
  const go = (pathname: "/vehicle-trip" | "/vehicle-cost", params: Record<string, string>) => {
    void remember(vehicle!.id);
    router.replace({ pathname, params: { id: vehicle!.id, ...params } });
  };
  const ready = kind === "odometer" ? n !== null : !!pump;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: kind === "odometer" ? k.photoOdometer : k.photoPump }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        {photo && <Image source={{ uri: `data:image/jpeg;base64,${photo.data}` }} style={{ width: "100%", height: 200, borderRadius: 10, backgroundColor: c.card }} resizeMode="contain" />}
        {!photo && !ready && (
          <View style={{ gap: 8 }}>
            <Button title={k.photoCamera} icon="photo-camera" onPress={() => read.mutate("camera")} busy={read.isPending} />
            <Button title={k.photoGallery} icon="photo-library" variant="secondary" onPress={() => read.mutate("gallery")} />
          </View>
        )}
        {read.isPending && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={c.brand} />
            <Muted>{k.photoReading}</Muted>
          </View>
        )}
        {read.error && <ErrorText>{errorText(t, read.error)}</ErrorText>}

        {kind === "odometer" && odometer && (
          <Card style={{ gap: 8 }}>
            <Label>{k.odometer}</Label>
            <Input value={km} onChangeText={setKm} keyboardType="number-pad" accessibilityLabel={k.odometer} />
            {odometer.unit === "mi" && <Muted style={{ fontSize: 12 }}>{k.milesConverted(new Intl.NumberFormat(locale).format(odometer.shown))}</Muted>}
          </Card>
        )}
        {kind === "pump" && pump && (
          <Card style={{ gap: 4 }}>
            {pump.product && <Muted>{pump.product}</Muted>}
            <Text style={{ color: c.text, fontSize: 22, fontWeight: "600" }}>{pump.amount !== null ? formatMoney(pump.amount, "EUR", locale) : "–"}</Text>
            <Text style={{ color: c.text }}>
              {[
                pump.quantity !== null ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(pump.quantity)} ${pump.unit}` : "",
                pump.unitPrice !== null ? `${new Intl.NumberFormat(locale, { minimumFractionDigits: 3 }).format(pump.unitPrice / 1000)} €/${pump.unit}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </Card>
        )}

        {ready && (
          <Card style={{ gap: 8 }}>
            <Label>{k.whichVehicle}</Label>
            {active.length === 0 ? (
              <Muted>{k.empty}</Muted>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {active.map((v) => (
                  <Chip key={v.id} label={v.km !== null ? `${v.name} · ${kmText(locale, v.km)}` : v.name} selected={vehicle?.id === v.id} onPress={() => setChosen(v.id)} />
                ))}
              </View>
            )}
            {kind === "odometer" && vehicle && <FitWarning v={vehicle} km={n} />}
          </Card>
        )}

        {ready && vehicle && kind === "odometer" && (
          <View style={{ gap: 8 }}>
            {vehicle.mode === "tax" ? (
              <Button title={k.tripToHere} icon="add-road" onPress={() => go("/vehicle-trip", { endKm: String(n) })} />
            ) : (
              <Button title={k.addReading} icon="speed" onPress={() => saveReading.mutate()} busy={saveReading.isPending} />
            )}
            <Button title={k.fuelWithKm} icon="local-gas-station" variant="secondary" onPress={() => go("/vehicle-cost", { km: String(n) })} />
            {saveReading.error && <ErrorText>{errorText(t, saveReading.error)}</ErrorText>}
          </View>
        )}
        {ready && vehicle && kind === "pump" && pump && (
          <Button
            title={k.toFuelStop}
            icon="local-gas-station"
            onPress={() =>
              go("/vehicle-cost", {
                ...(pump.amount !== null ? { amount: String(pump.amount) } : {}),
                ...(pump.quantity !== null ? { quantity: String(pump.quantity) } : {}),
                ...(pump.product ? { product: pump.product } : {}),
              })
            }
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
