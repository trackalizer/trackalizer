import { useMutation } from "@tanstack/react-query";
import { scaleNutrients, servingChoices, type DiaryEntryDto, type FoodDto, type Meal } from "@trackalizer/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { FavoriteStar } from "./FavoriteStar.tsx";
import { Button, ChoiceGrid, ErrorText, Input, Label, Muted } from "./ui.tsx";

/** Amount in g/ml or as servings, with a live preview of the nutrients. */
export function AmountForm({
  food,
  date,
  meal,
  onDone,
  onCorrect,
}: {
  food: FoodDto;
  date: string;
  meal: Meal;
  onDone: (e: DiaryEntryDto) => void;
  /** Open Food Facts product: create an own version with the values from the pack. */
  onCorrect?: () => void;
}) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const choices = servingChoices(food, t.amount.pack);
  // "amount" = in the food's unit, otherwise the index of a serving (real servings first)
  const [mode, setMode] = useState(food.servings.length ? "0" : "amount");
  const [value, setValue] = useState(food.servings.length ? "1" : "100");
  const serving = mode === "amount" ? null : choices[Number(mode)]!;

  const n = parseDecimal(value);
  const amount = n === null || n <= 0 ? null : serving ? n * serving.amount : n;
  const preview = amount ? scaleNutrients(food.nutrients, amount) : null;

  const save = useMutation({
    mutationFn: () =>
      api.createEntry({
        date,
        meal,
        foodId: food.id,
        amount: amount!,
        servingLabel: serving ? (serving.label ?? `${formatAmount(locale, serving.amount)} ${food.unit}`) : null,
        servingCount: serving ? n : null,
      }),
    // only the entry: onSuccess also gets the variables, which the variadic done() would add as entries
    onSuccess: (entry) => onDone(entry),
  });

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{food.name}</Text>
          {food.brand && <Muted>{food.brand}</Muted>}
        </View>
        <FavoriteStar foodId={food.id} initial={food.favorite} />
      </View>
      {choices.length > 0 && (
        <ChoiceGrid
          value={mode}
          options={[
            { value: "amount", label: food.unit },
            ...choices.map((s, i) => ({ value: String(i), label: t.amount.serving(s.label, formatAmount(locale, s.amount), food.unit) })),
          ]}
          onChange={(m) => {
            setMode(m);
            setValue(m === "amount" ? String(serving?.amount ?? 100) : "1");
          }}
        />
      )}
      <View>
        <Label>{serving ? t.amount.serving(serving.label, formatAmount(locale, serving.amount), food.unit) : t.amount.amount(food.unit)}</Label>
        <Input value={value} onChangeText={setValue} keyboardType="decimal-pad" selectTextOnFocus autoFocus />
      </View>
      {preview && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {(["energyKcal", "protein", "carbs", "fat"] as const).map((k) => (
            <View key={k}>
              <Muted>{t.nutrients[k]}</Muted>
              <Text style={{ color: c.text, fontWeight: "600" }}>{formatNutrient(locale, k, preview[k])}</Text>
            </View>
          ))}
        </View>
      )}
      <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
      <Button title={t.amount.add} icon="check" onPress={() => save.mutate()} disabled={!amount} busy={save.isPending} />
      {food.source === "off" && onCorrect && (
        <View style={{ gap: 2 }}>
          <Button title={t.amount.correct} icon="edit" variant="ghost" onPress={onCorrect} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} />
          <Muted>{t.amount.correctHint}</Muted>
        </View>
      )}
    </View>
  );
}
