import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { VEHICLE_COST_KINDS, moneyInputValue, parseMoney, type VehicleCostDto, type VehicleCostInput, type VehicleCostKind, type VehicleDetailDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { FitWarning } from "../components/vehicles/FitWarning.tsx";
import { PhotoReadButton } from "../components/vehicles/PhotoRead.tsx";
import { VEHICLES_QUERY, intOrNull } from "../components/vehicles/format.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import { parseDecimal, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Fuel stop, charging or another cost: new, or with `costId` changed or deleted. */
export default function VehicleCostScreen() {
  const { id, costId, ...prefill } = useLocalSearchParams<{ id: string; costId?: string; km?: string; amount?: string; quantity?: string; product?: string }>();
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
  const cost = costId ? (query.data.costs.find((x) => x.id === costId) ?? null) : null;
  return <CostForm v={query.data} cost={cost} prefill={prefill} />;
}

/** Prefill from "Send to" (fuel pump or dashboard photo): km, amount in cents, quantity, product. */
interface Prefill {
  km?: string;
  amount?: string;
  quantity?: string;
  product?: string;
}

function CostForm({ v, cost, prefill }: { v: VehicleDetailDto; cost: VehicleCostDto | null; prefill: Prefill }) {
  const { api } = useSession();
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<VehicleCostKind>(cost?.kind ?? (v.fuel === "electric" ? "charging" : "fuel"));
  const [date, setDate] = useState(cost?.date ?? today());
  const qtyText = (q: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false }).format(q);
  const [amount, setAmount] = useState(cost ? moneyInputValue(cost.amount, locale) : prefill.amount ? moneyInputValue(Number(prefill.amount), locale) : "");
  const [km, setKm] = useState(cost?.km != null ? String(cost.km) : (prefill.km ?? ""));
  const [quantity, setQuantity] = useState(cost?.quantity != null ? qtyText(cost.quantity) : prefill.quantity ? qtyText(Number(prefill.quantity)) : "");
  const [fullTank, setFullTank] = useState(cost?.fullTank ?? true);
  const [note, setNote] = useState(cost?.note ?? prefill.product ?? "");
  const [invalid, setInvalid] = useState(false);
  const finish = (d: VehicleDetailDto) => {
    queryClient.setQueryData([...VEHICLES_QUERY, v.id], d);
    void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY, exact: true });
    router.back();
  };
  const save = useMutation({ mutationFn: (input: VehicleCostInput) => api.vehicleItem(v.id, "costs", cost?.id ?? null, input), onSuccess: finish });
  const remove = useMutation({ mutationFn: () => api.vehicleItem(v.id, "costs", cost!.id, null), onSuccess: finish });
  const refuel = kind === "fuel" || kind === "charging";
  const unit = kind === "charging" ? "kWh" : "l";

  const submit = () => {
    const cents = parseMoney(amount);
    const q = quantity.trim() ? parseDecimal(quantity) : null;
    const n = km.trim() ? intOrNull(km) : null;
    const ok = cents !== null && cents >= 0 && (!quantity.trim() || (q !== null && q > 0)) && (!km.trim() || n !== null);
    setInvalid(!ok);
    if (ok) save.mutate({ date, kind, amount: cents!, km: n, quantity: refuel ? q : null, fullTank: refuel ? fullTank : true, note });
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: cost ? k.editCost : `${k.addCost} · ${v.name}` }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!cost && (
          <View style={{ gap: 8 }}>
            <PhotoReadButton
              kind="pump"
              onRead={(r) => {
                setKind(r.unit === "kWh" ? "charging" : "fuel");
                if (r.amount !== null) setAmount(moneyInputValue(r.amount, locale));
                if (r.quantity !== null) setQuantity(qtyText(r.quantity));
                if (r.product && !note.trim()) setNote(r.product);
              }}
            />
            <PhotoReadButton kind="odometer" onRead={(r) => setKm(String(r.km))} />
          </View>
        )}
        <Card style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {VEHICLE_COST_KINDS.map((x) => (
              <Chip key={x} label={k.costKinds[x]} selected={kind === x} onPress={() => setKind(x)} />
            ))}
          </View>
          <Label>{k.amount}</Label>
          <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel={k.amount} autoFocus={!cost} />
          {refuel && (
            <>
              <Label>{k.quantity(unit)}</Label>
              <Input value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" accessibilityLabel={k.quantity(unit)} />
            </>
          )}
          <Label>{k.odometer}</Label>
          <Input value={km} onChangeText={setKm} keyboardType="number-pad" placeholder={v.km !== null ? String(v.km) : ""} accessibilityLabel={k.odometer} />
          {!cost && <FitWarning v={v} km={intOrNull(km)} />}
          {refuel && (
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Chip label={kind === "charging" ? k.fullCharge : k.fullTank} selected={fullTank} onPress={() => setFullTank(!fullTank)} />
            </View>
          )}
          <DateTimeField mode="date" value={date} onChange={setDate} label={k.date} />
          <Label>{k.note}</Label>
          <Input value={note} onChangeText={setNote} maxLength={300} />
          {refuel && <Muted style={{ fontSize: 12 }}>{k.fuelHint}</Muted>}
        </Card>
        {invalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
        {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={submit} busy={save.isPending} />
        {cost && (
          <Button
            title={k.deleteItem}
            icon="delete-outline"
            variant="secondary"
            busy={remove.isPending}
            onPress={() =>
              Alert.alert(k.confirmDeleteCost, undefined, [
                { text: t.common.cancel, style: "cancel" },
                { text: k.deleteItem, style: "destructive", onPress: () => remove.mutate() },
              ])
            }
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
