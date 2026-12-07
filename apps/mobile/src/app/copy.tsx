import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MEALS, type Meal } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, CheckRow, ChoiceGrid, ErrorText, Icon, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { addDays, formatNutrient, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Copies entries of another day and meal (default: same meal the day before) into date/meal. */
export default function CopyScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; meal?: string }>();
  const date = params.date ?? today();
  const meal: Meal = MEALS.includes(params.meal as Meal) ? (params.meal as Meal) : "snacks";

  const [fromDate, setFromDate] = useState(addDays(date, -1));
  const [fromMeal, setFromMeal] = useState<Meal>(meal);
  const source = useQuery({ queryKey: ["diary", fromDate], queryFn: () => api.diary(fromDate) });
  const entries = (source.data?.entries ?? []).filter((e) => e.meal === fromMeal);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Everything is selected whenever the source changes.
  const ids = entries.map((e) => e.id).join(",");
  useEffect(() => setSelected(new Set(ids ? ids.split(",") : [])), [ids]);

  const copy = useMutation({
    mutationFn: () => api.copyEntries({ entryIds: entries.filter((e) => selected.has(e.id)).map((e) => e.id), date, meal }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["diary", date] });
      router.back();
    },
  });

  const fromLabel = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(
    new Date(`${fromDate}T12:00:00`),
  );
  const count = entries.filter((e) => selected.has(e.id)).length;

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }}>
      <Stack.Screen options={{ title: t.copy.title(t.meals[meal]) }} />
      <View>
        <Label>{t.copy.fromDate}</Label>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Pressable onPress={() => setFromDate(addDays(fromDate, -1))} hitSlop={12} accessibilityLabel="−1">
            <Icon name="chevron-left" size={28} />
          </Pressable>
          <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{fromLabel}</Text>
          <Pressable onPress={() => setFromDate(addDays(fromDate, 1))} hitSlop={12} accessibilityLabel="+1">
            <Icon name="chevron-right" size={28} />
          </Pressable>
        </View>
      </View>
      <View>
        <Label>{t.copy.fromMeal}</Label>
        <ChoiceGrid value={fromMeal} options={MEALS.map((m) => ({ value: m, label: t.meals[m] }))} onChange={setFromMeal} />
      </View>

      {source.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : source.error ? (
        <ErrorText>{errorText(t, source.error)}</ErrorText>
      ) : entries.length === 0 ? (
        <Muted>{t.copy.nothing}</Muted>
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
        </View>
      )}

      <ErrorText>{copy.error && errorText(t, copy.error)}</ErrorText>
      <Button title={t.copy.copy(count)} icon="content-copy" onPress={() => copy.mutate()} disabled={count === 0} busy={copy.isPending} />
    </ScrollView>
  );
}
