import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MEALS, NUTRIENTS, scaleNutrients, type DiaryEntryDto, type Meal, type NutrientKey } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FavoriteStar } from "../components/FavoriteStar.tsx";
import { Button, ChoiceGrid, ErrorText, Input, Label, Muted, NutrientRow, Segmented } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, formatNutrient, parseDecimal, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

const MAIN = ["energyKcal", "protein", "carbs", "fat"] as const;

/** Edits a diary entry: meal and amount (food) or name and nutrients (quick entry, estimate). */
export default function EntryScreen() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const params = useLocalSearchParams<{ id: string; date?: string }>();
  const date = params.date ?? today();
  const day = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });
  const entry = day.data?.entries.find((e) => e.id === params.id);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t.entry.title }} />
      {day.isPending ? (
        <ActivityIndicator color={c.brand} style={{ marginTop: 40 }} />
      ) : !entry ? (
        <View style={{ padding: 14 }}>
          <ErrorText>{day.error ? errorText(t, day.error) : t.entry.gone}</ErrorText>
        </View>
      ) : (
        <EntryForm entry={entry} />
      )}
    </KeyboardAvoidingView>
  );
}

function EntryForm({ entry }: { entry: DiaryEntryDto }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const isFood = entry.kind === "food";

  const [meal, setMeal] = useState<Meal>(entry.meal);
  // Food: amount in g/ml or servings (serving size follows from the logged amount).
  const servingSize = entry.servingCount ? entry.amount / entry.servingCount : null;
  const [mode, setMode] = useState<"amount" | "servings">(servingSize ? "servings" : "amount");
  const [value, setValue] = useState(formatAmount(locale, servingSize ? entry.servingCount! : entry.amount, 2));
  // Quick entry / estimate: name and main nutrients.
  const [name, setName] = useState(entry.name);
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(MAIN.map((k) => [k, entry.nutrients[k] === null ? "" : formatAmount(locale, entry.nutrients[k]!, 1)])),
  );

  const n = parseDecimal(value);
  const amount = n === null || n <= 0 ? null : mode === "servings" && servingSize ? n * servingSize : n;
  const preview = isFood && amount ? scaleNutrients(entry.nutrients, (amount / entry.amount) * 100) : null;
  const kcal = parseDecimal(values.energyKcal ?? "");
  const valid = isFood ? amount !== null : kcal !== null && kcal >= 0 && name.trim() !== "";

  const food = useQuery({
    queryKey: ["food", entry.foodId],
    queryFn: () => api.food(entry.foodId!),
    enabled: isFood && !!entry.foodId,
  });

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["diary", entry.date] });
    router.back();
  };
  const save = useMutation({
    mutationFn: () =>
      isFood
        ? api.updateEntry(entry.id, {
            meal,
            amount: amount!,
            servingCount: mode === "servings" && servingSize ? n : null,
            servingLabel: mode === "servings" && servingSize ? entry.servingLabel : null,
          })
        : api.updateEntry(entry.id, {
            meal,
            name: name.trim(),
            nutrients: {
              ...entry.nutrients,
              ...(Object.fromEntries(MAIN.map((k) => [k, parseDecimal(values[k] ?? "")])) as Record<(typeof MAIN)[number], number | null>),
              energyKcal: kcal!,
            },
          }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteEntry(entry.id), onSuccess: done });

  const unit = (k: NutrientKey) => NUTRIENTS.find((x) => x.key === k)!.unit;

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{entry.name}</Text>
          {entry.brand ? <Muted>{entry.brand}</Muted> : !isFood && <Muted>{entry.kind === "estimate" ? t.add.estimate : t.add.quick}</Muted>}
        </View>
        {food.data && <FavoriteStar foodId={food.data.id} initial={food.data.favorite} />}
      </View>

      <View>
        <Label>{t.entry.meal}</Label>
        <ChoiceGrid value={meal} options={MEALS.map((m) => ({ value: m, label: t.meals[m] }))} onChange={setMeal} />
      </View>

      {isFood ? (
        <>
          {servingSize && (
            <Segmented
              value={mode}
              options={[
                { value: "servings", label: t.amount.servings },
                { value: "amount", label: entry.unit },
              ]}
              onChange={(m) => {
                if (amount) setValue(formatAmount(locale, m === "servings" ? amount / servingSize : amount, 2));
                setMode(m);
              }}
            />
          )}
          <View>
            <Label>
              {mode === "servings" && servingSize
                ? t.amount.serving(entry.servingLabel, formatAmount(locale, servingSize), entry.unit)
                : t.amount.amount(entry.unit)}
            </Label>
            <Input value={value} onChangeText={setValue} keyboardType="decimal-pad" selectTextOnFocus />
          </View>
          {preview && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {MAIN.map((k) => (
                <View key={k}>
                  <Muted>{t.nutrients[k]}</Muted>
                  <Text style={{ color: c.text, fontWeight: "600" }}>{formatNutrient(locale, k, preview[k])}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      ) : (
        <>
          <View>
            <Label>{t.quick.name}</Label>
            <Input value={name} onChangeText={setName} maxLength={200} />
          </View>
          <View style={{ gap: 6 }}>
            {MAIN.map((k) => (
              <NutrientRow key={k} label={t.nutrients[k]} unit={unit(k)} value={values[k] ?? ""} onChange={(v) => setValues({ ...values, [k]: v })} />
            ))}
          </View>
        </>
      )}

      <ErrorText>{(save.error || remove.error) && errorText(t, save.error ?? remove.error)}</ErrorText>
      <Button title={t.common.save} icon="check" onPress={() => save.mutate()} disabled={!valid} busy={save.isPending} />
      <Button
        title={t.day.delete}
        icon="delete"
        variant="ghost"
        busy={remove.isPending}
        onPress={() =>
          Alert.alert(t.day.deleteEntry(entry.name), undefined, [
            { text: t.common.cancel, style: "cancel" },
            { text: t.day.delete, style: "destructive", onPress: () => remove.mutate() },
          ])
        }
        style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
      />
    </ScrollView>
  );
}
