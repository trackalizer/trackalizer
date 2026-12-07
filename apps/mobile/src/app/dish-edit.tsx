import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dishItemFromFood,
  dishItemSize,
  moneyInputValue,
  parseMoney,
  quickDishItem,
  resizeDishItem,
  sumNutrients,
  type DishDto,
  type DishItemDto,
} from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FoodSearch } from "../components/FoodSearch.tsx";
import { Button, Card, ErrorText, Icon, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

interface Row {
  item: DishItemDto;
  size: string;
}

const toRow = (item: DishItemDto, locale: string): Row => ({ item, size: formatAmount(locale, dishItemSize(item)) });

function applied(row: Row): DishItemDto | null {
  const size = parseDecimal(row.size);
  return size === null || size <= 0 ? null : resizeDishItem(row.item, size);
}

/** Edits a saved dish (`id`): name, parts (size, remove, add), duplicate, delete. */
export default function DishEditScreen() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const insets = useSafeAreaInsets();
  const id = useLocalSearchParams<{ id: string }>().id;
  const dish = useQuery({ queryKey: ["dishes", "one", id], queryFn: () => api.dish(id) });

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t.dishes.edit }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
        {dish.isPending ? (
          <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
        ) : dish.error ? (
          <ErrorText>{errorText(t, dish.error)}</ErrorText>
        ) : (
          <Editor dish={dish.data} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Editor({ dish }: { dish: DishDto }) {
  const { t, locale } = useI18n();
  const d = t.dishes;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState(dish.name);
  const [price, setPrice] = useState(dish.price === null ? "" : moneyInputValue(dish.price, locale));
  const [rows, setRows] = useState<Row[]>(() => dish.items.map((i) => toRow(i, locale)));
  const [adding, setAdding] = useState<"food" | "quick" | null>(null);
  const [quickName, setQuickName] = useState("");
  const [quickKcal, setQuickKcal] = useState("");

  const items = rows.map(applied);
  const complete = items.every((i) => i !== null);
  // Empty = no price; else cents (not negative).
  const priceCents = price.trim() ? parseMoney(price) : null;
  const priceValid = !price.trim() || (priceCents !== null && priceCents >= 0);
  const valid = complete && rows.length > 0 && rows.every((r) => r.item.name.trim()) && !!name.trim() && priceValid;
  const total = complete ? sumNutrients((items as DishItemDto[]).map((i) => i.nutrients)) : null;
  const update = (index: number, patch: Partial<Row>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["dishes"] });
    router.back();
  };
  const save = useMutation({
    mutationFn: () =>
      api.updateDish(dish.id, {
        name,
        price: priceCents,
        items: (items as DishItemDto[]).map((i) => ({ ...i, nutrients: { ...i.nutrients, energyKcal: i.nutrients.energyKcal ?? 0 } })),
      }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteDish(dish.id), onSuccess: done });
  // Copies the saved dish (unsaved changes here stay out) and continues in the copy's editor.
  const duplicate = useMutation({
    mutationFn: () => api.copyDish(dish.id, { name: d.copyName(dish.name) }),
    onSuccess: (copy) => {
      void queryClient.invalidateQueries({ queryKey: ["dishes"] });
      router.replace({ pathname: "/dish-edit", params: { id: copy.id } });
    },
  });

  function addQuick() {
    const kcal = parseDecimal(quickKcal);
    if (!quickName.trim() || kcal === null || kcal < 0) return;
    setRows([...rows, toRow(quickDishItem(quickName.trim(), kcal), locale)]);
    setQuickName("");
    setQuickKcal("");
    setAdding(null);
  }

  return (
    <View style={{ gap: 14 }}>
      <View>
        <Label>{d.name}</Label>
        <Input value={name} onChangeText={setName} maxLength={100} />
      </View>
      <View>
        <Label>{d.price}</Label>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Input style={{ width: 110, textAlign: "right" }} value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
          <Muted>€</Muted>
        </View>
        <Muted style={{ fontSize: 12, marginTop: 4 }}>{d.priceHint}</Muted>
      </View>
      <View style={{ gap: 8 }}>
        <Label>{d.partsTitle}</Label>
        <Muted style={{ fontSize: 12 }}>{d.editHint}</Muted>
        {rows.length === 0 && <Muted>{d.noParts}</Muted>}
        {rows.map((row, index) => {
          const item = items[index];
          const food = row.item.kind === "food";
          return (
            <Card key={index} style={{ padding: 10, gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {food ? (
                  <Text style={{ color: c.text, flex: 1 }} numberOfLines={2}>{row.item.name}</Text>
                ) : (
                  <Input style={{ flex: 1 }} value={row.item.name} maxLength={200} onChangeText={(v) => update(index, { item: { ...row.item, name: v } })} />
                )}
                <Input
                  style={{ width: 72, textAlign: "right" }}
                  value={row.size}
                  onChangeText={(v) => update(index, { size: v })}
                  keyboardType="decimal-pad"
                />
                <Muted style={{ width: 32 }}>{food ? row.item.unit : "kcal"}</Muted>
                <Pressable hitSlop={10} onPress={() => setRows(rows.filter((_, i) => i !== index))} accessibilityLabel={t.common.remove}>
                  <Icon name="delete-outline" color={c.muted} />
                </Pressable>
              </View>
              {food && <Muted>{item ? formatNutrient(locale, "energyKcal", item.nutrients.energyKcal) : "–"}</Muted>}
            </Card>
          );
        })}
      </View>

      {adding === "food" ? (
        <View style={{ gap: 8 }}>
          <FoodSearch
            onPick={(f) => {
              setRows([...rows, toRow(dishItemFromFood(f), locale)]);
              setAdding(null);
            }}
          />
          <Button title={t.common.cancel} variant="secondary" onPress={() => setAdding(null)} />
        </View>
      ) : adding === "quick" ? (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Input style={{ flex: 1 }} value={quickName} onChangeText={setQuickName} placeholder={d.partName} maxLength={200} autoFocus />
          <Input style={{ width: 72, textAlign: "right" }} value={quickKcal} onChangeText={setQuickKcal} placeholder="kcal" keyboardType="decimal-pad" />
          <Button title={t.day.add} icon="check" iconOnly variant="secondary" onPress={addQuick} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title={d.addFood} icon="search" variant="secondary" onPress={() => setAdding("food")} style={{ flex: 1 }} />
          <Button title={d.addQuick} icon="bolt" variant="secondary" onPress={() => setAdding("quick")} style={{ flex: 1 }} />
        </View>
      )}

      {total && (
        <Text style={{ color: c.text, fontWeight: "600" }}>
          {formatNutrient(locale, "energyKcal", total.energyKcal)} ·{" "}
          {(["protein", "carbs", "fat"] as const).map((k) => `${t.nutrients[k]} ${formatNutrient(locale, k, total[k])}`).join(" · ")}
        </Text>
      )}
      <ErrorText>
        {(save.error && errorText(t, save.error)) || (remove.error && errorText(t, remove.error)) || (duplicate.error && errorText(t, duplicate.error))}
      </ErrorText>
      <Button title={t.common.save} icon="check" onPress={() => save.mutate()} disabled={!valid} busy={save.isPending} />
      <Button title={d.duplicate} icon="content-copy" variant="secondary" onPress={() => duplicate.mutate()} busy={duplicate.isPending} />
      <Button
        title={d.delete}
        icon="delete"
        variant="ghost"
        busy={remove.isPending}
        onPress={() =>
          Alert.alert(d.confirmDelete(dish.name), undefined, [
            { text: t.common.cancel, style: "cancel" },
            { text: t.day.delete, style: "destructive", onPress: () => remove.mutate() },
          ])
        }
        style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
      />
    </View>
  );
}
