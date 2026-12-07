import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MEALS, sumNutrients, type Meal } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, CheckRow, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatNutrient, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Saves chosen entries of a meal (all selected at first) as a dish under a name. */
export default function SaveDishScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; meal?: string }>();
  const date = params.date ?? today();
  const meal: Meal = MEALS.includes(params.meal as Meal) ? (params.meal as Meal) : "snacks";

  const day = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });
  const entries = (day.data?.entries ?? []).filter((e) => e.meal === meal);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const ids = entries.map((e) => e.id).join(",");
  useEffect(() => setSelected(new Set(ids ? ids.split(",") : [])), [ids]);
  const chosen = entries.filter((e) => selected.has(e.id));
  const total = sumNutrients(chosen.map((e) => e.nutrients));

  const save = useMutation({
    mutationFn: () => api.createDish({ name, entryIds: chosen.map((e) => e.id) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dishes"] });
      router.back();
    },
  });

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t.dishes.saveTitle(t.meals[meal]) }} />
      <View>
        <Label>{t.dishes.name}</Label>
        <Input value={name} onChangeText={setName} placeholder={t.dishes.namePlaceholder} maxLength={100} autoFocus />
      </View>
      {day.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : day.error ? (
        <ErrorText>{errorText(t, day.error)}</ErrorText>
      ) : entries.length === 0 ? (
        <Muted>{t.day.empty}</Muted>
      ) : (
        <View>
          {entries.map((e) => (
            <CheckRow
              key={e.id}
              checked={selected.has(e.id)}
              onToggle={() => {
                const next = new Set(selected);
                if (next.has(e.id)) next.delete(e.id);
                else next.add(e.id);
                setSelected(next);
              }}
            >
              <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>{e.name}</Text>
              <Text style={{ color: c.muted }}>{formatNutrient(locale, "energyKcal", e.nutrients.energyKcal)}</Text>
            </CheckRow>
          ))}
          <Text style={{ color: c.text, fontWeight: "600", marginTop: 8 }}>
            {formatNutrient(locale, "energyKcal", total.energyKcal)} ·{" "}
            {(["protein", "carbs", "fat"] as const).map((k) => `${t.nutrients[k]} ${formatNutrient(locale, k, total[k])}`).join(" · ")}
          </Text>
        </View>
      )}
      <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
      <Button
        title={t.dishes.saveCount(chosen.length)}
        icon="bookmark-add"
        onPress={() => save.mutate()}
        disabled={!name.trim() || chosen.length === 0}
        busy={save.isPending}
      />
    </ScrollView>
  );
}
