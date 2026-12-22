import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isLiability, moneyInputValue, parseMoney, type BudgetAssetDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BUDGET_QUERY, money } from "../components/budget/categories.ts";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { VEHICLES_QUERY } from "../components/vehicles/format.ts";
import { Button, Card, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { ASSETS_QUERY } from "./assets.tsx";

/** A value of an asset (or the open debt of a loan) from a day on, with its last values. */
export default function AssetValueScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const assets = useQuery({ queryKey: ASSETS_QUERY, queryFn: api.budgetAssets });
  const asset = assets.data?.find((x) => x.id === id);
  if (!asset) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {assets.error ? <ErrorText>{errorText(t, assets.error)}</ErrorText> : assets.data ? <ErrorText>{t.errors.not_found}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  return <ValueForm asset={asset} />;
}

function ValueForm({ asset }: { asset: BudgetAssetDto }) {
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const { t, locale } = useI18n();
  const a = t.budget.assets;
  const c = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const loan = isLiability(asset.kind);
  const [date, setDate] = useState(today());
  const [value, setValue] = useState(asset.value !== null ? moneyInputValue(asset.value, locale) : "");
  const [note, setNote] = useState("");
  const cents = parseMoney(value);
  const save = useMutation({
    mutationFn: () => api.addBudgetAssetValue(asset.id, { date, value: cents!, note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY });
      void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY });
      router.back();
    },
  });
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale);
  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: `${loan ? a.addDebt : a.addValue} · ${asset.name}` }} />
      <Card style={{ gap: 8 }}>
        <Label>{loan ? a.debt : a.value}</Label>
        <Input value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="0,00" autoFocus selectTextOnFocus accessibilityLabel={loan ? a.debt : a.value} />
        <DateTimeField mode="date" value={date} onChange={setDate} label={a.from} />
        <Label>{a.note}</Label>
        <Input value={note} onChangeText={setNote} maxLength={200} />
        <Muted style={{ fontSize: 12 }}>{loan ? a.paidOffHint : a.soldHint}</Muted>
      </Card>
      {save.error && <ErrorText>{errorText(t, save.error)}</ErrorText>}
      <Button title={t.common.save} icon="check" onPress={() => save.mutate()} busy={save.isPending} disabled={cents === null || cents < 0} />
      {asset.values.length > 0 && (
        <Card style={{ gap: 4 }}>
          {asset.values.slice(0, 10).map((v) => (
            <View key={v.id} style={{ flexDirection: "row", gap: 8 }}>
              <Muted style={{ width: 90 }}>{day(v.date)}</Muted>
              <Text style={{ color: c.muted, flex: 1 }} numberOfLines={1}>{v.note}</Text>
              <Text style={{ color: c.text }}>{money(locale, v.value)}</Text>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
