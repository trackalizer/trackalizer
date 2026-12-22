import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BUDGET_ASSET_KINDS, type BudgetAssetDto, type BudgetAssetKind } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BUDGET_QUERY } from "../components/budget/categories.ts";
import { VEHICLES_QUERY } from "../components/vehicles/format.ts";
import { Button, Card, CheckRow, ChoiceGrid, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { ASSETS_QUERY } from "./assets.tsx";

/** A new asset or loan, or with `id` one to change (deleting stays in the browser). */
export default function AssetScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const assets = useQuery({ queryKey: ASSETS_QUERY, queryFn: api.budgetAssets, enabled: !!id });
  if (id && !assets.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {assets.error ? <ErrorText>{errorText(t, assets.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  return <AssetForm asset={id ? (assets.data?.find((x) => x.id === id) ?? null) : null} />;
}

function AssetForm({ asset }: { asset: BudgetAssetDto | null }) {
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const { t } = useI18n();
  const a = t.budget.assets;
  const c = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const vehicles = useQuery({ queryKey: VEHICLES_QUERY, queryFn: api.vehicles }).data ?? [];
  const [kind, setKind] = useState<BudgetAssetKind>(asset?.kind ?? "vehicle");
  const [vehicleId, setVehicleId] = useState(asset?.vehicleId ?? "");
  const [name, setName] = useState(asset?.name ?? "");
  const [notes, setNotes] = useState(asset?.notes ?? "");
  const [archived, setArchived] = useState(asset?.archived ?? false);
  const save = useMutation({
    mutationFn: () => api.saveBudgetAsset(asset?.id ?? null, { kind, name, vehicleId: kind === "vehicle" && vehicleId ? vehicleId : null, notes, archived }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY });
      void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY });
      // A new one goes on to its first value
      if (asset) router.back();
      else router.replace({ pathname: "/asset-value", params: { id: saved.id } });
    },
  });
  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: asset ? a.edit : a.add }} />
      <Card style={{ gap: 8 }}>
        <ChoiceGrid value={kind} options={BUDGET_ASSET_KINDS.map((k) => ({ value: k, label: a.kinds[k] }))} onChange={setKind} />
        {kind === "vehicle" && vehicles.length > 0 && (
          <>
            <Label>{a.vehicle}</Label>
            <ChoiceGrid
              value={vehicleId}
              options={[{ value: "", label: a.noVehicle }, ...vehicles.map((v) => ({ value: v.id, label: v.name }))]}
              onChange={(v) => {
                setVehicleId(v);
                if (!name) setName(vehicles.find((x) => x.id === v)?.name ?? "");
              }}
            />
          </>
        )}
        <Label>{a.name}</Label>
        <Input value={name} onChangeText={setName} maxLength={100} />
        <Label>{a.notes}</Label>
        <Input value={notes} onChangeText={setNotes} maxLength={1000} multiline />
        {asset && (
          <CheckRow checked={archived} onToggle={() => setArchived(!archived)}>
            <Text style={{ color: c.text, flex: 1 }}>{a.archived}</Text>
          </CheckRow>
        )}
        {!asset && <Muted style={{ fontSize: 12 }}>{a.firstValueHint}</Muted>}
      </Card>
      {save.error && <ErrorText>{errorText(t, save.error)}</ErrorText>}
      <Button title={t.common.save} icon="check" onPress={() => save.mutate()} busy={save.isPending} disabled={!name.trim()} />
    </ScrollView>
  );
}
