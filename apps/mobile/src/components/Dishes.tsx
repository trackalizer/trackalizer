import { useMutation } from "@tanstack/react-query";
import { DISH_FACTOR_MAX, formatMoney, type DiaryEntryDto, type DishDto, type Meal } from "@trackalizer/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Button, ErrorText, Icon, Input, Label, Muted } from "./ui.tsx";

/** A saved dish in a list: name, parts, kcal for factor 1. */
export function DishRow({ dish, onPress, onLongPress }: { dish: DishDto; onPress?: () => void; onLongPress?: () => void }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.border },
        pressed && { opacity: 0.6 },
      ]}
    >
      <Icon name="bookmark" size={16} color={c.brand} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text }} numberOfLines={1}>{dish.name}</Text>
        <Muted>
          {[dish.ownerName && t.add.ownBy(dish.ownerName), t.dishes.parts(dish.items.length), dish.items.map((i) => i.name).join(", ")]
            .filter(Boolean)
            .join(" · ")}
        </Muted>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={{ color: c.text }}>{formatNutrient(locale, "energyKcal", dish.totals.energyKcal)}</Text>
        {dish.price !== null && <Muted>{formatMoney(dish.price, "EUR", locale)}</Muted>}
      </View>
    </Pressable>
  );
}

/** Logs a dish into a meal with an amount factor; shows the parts and the resulting kcal. */
export function DishLogForm({ date, meal, dish, onDone }: { date: string; meal: Meal; dish: DishDto; onDone: (entries: DiaryEntryDto[]) => void }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const [value, setValue] = useState("1");
  const factor = parseDecimal(value);
  const valid = factor !== null && factor > 0 && factor <= DISH_FACTOR_MAX;
  const f = valid ? factor : 1;
  const log = useMutation({ mutationFn: () => api.logDish(dish.id, { date, meal, factor: factor! }), onSuccess: onDone });

  return (
    <View style={{ gap: 12 }}>
      <View>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{dish.name}</Text>
        <Muted>
          {t.dishes.dish} · {t.dishes.parts(dish.items.length)}
          {dish.price !== null && ` · ${formatMoney(Math.round(dish.price * f), "EUR", locale)}`}
        </Muted>
      </View>
      <View>
        <Label>{t.dishes.factor}</Label>
        <Input value={value} onChangeText={setValue} keyboardType="decimal-pad" selectTextOnFocus />
        <Muted style={{ fontSize: 12, marginTop: 4 }}>{t.dishes.factorHint}</Muted>
      </View>
      <View>
        {dish.items.map((item, i) => (
          <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8, paddingVertical: 3 }}>
            <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>
              {item.name}
              {item.kind === "food" && <Text style={{ color: c.muted }}> · {formatAmount(locale, item.amount * f)} {item.unit}</Text>}
            </Text>
            <Muted>{formatNutrient(locale, "energyKcal", item.nutrients.energyKcal === null ? null : item.nutrients.energyKcal * f)}</Muted>
          </View>
        ))}
      </View>
      <Text style={{ color: c.text, fontWeight: "600" }}>
        {formatNutrient(locale, "energyKcal", (dish.totals.energyKcal ?? 0) * f)} ·{" "}
        {(["protein", "carbs", "fat"] as const)
          .map((k) => `${t.nutrients[k]} ${formatNutrient(locale, k, dish.totals[k] === null ? null : dish.totals[k]! * f)}`)
          .join(" · ")}
      </Text>
      <ErrorText>{log.error && errorText(t, log.error)}</ErrorText>
      <Button title={t.dishes.add(dish.items.length)} icon="add" onPress={() => log.mutate()} disabled={!valid} busy={log.isPending} />
    </View>
  );
}
