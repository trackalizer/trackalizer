import { useQuery } from "@tanstack/react-query";
import type { DishDto, FoodDto, FoodList } from "@trackalizer/shared";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatNutrient } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { DishRow } from "./Dishes.tsx";
import { Button, ErrorText, Icon, Input, Muted, Segmented } from "./ui.tsx";

const ALL_LISTS = ["recent", "favorites", "recipes", "dishes"] as const;

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * Own foods and cache while typing, Open Food Facts on request; lists without a term. Saved dishes
 * have their own list and show up above the foods while typing.
 */
export function FoodSearch({
  onPick,
  onPickDish,
  initialQuery = "",
}: {
  onPick: (food: FoodDto) => void;
  onPickDish?: (dish: DishDto) => void;
  /** Search term to start with (e.g. the readable name of a receipt line). */
  initialQuery?: string;
}) {
  const { t, lang } = useI18n();
  const { api } = useSession();
  const [query, setQuery] = useState(initialQuery);
  // Dishes only where they can be picked (not inside the dish editor)
  const LISTS = onPickDish ? ALL_LISTS : ALL_LISTS.filter((l) => l !== "dishes");
  const [list, setList] = useState<(typeof ALL_LISTS)[number]>("recent");
  const [offTerm, setOffTerm] = useState<string | null>(null);
  const term = useDebounced(query.trim(), 250);

  const dishMode = !term && list === "dishes";
  const local = useQuery({
    queryKey: ["foods", term, list],
    queryFn: () => api.searchFoods(term, list === "dishes" ? "recent" : (list satisfies FoodList)),
    enabled: !dishMode,
  });
  const showDishes = !!onPickDish && (!!term || list === "dishes");
  const dishes = useQuery({ queryKey: ["dishes", term], queryFn: () => api.dishes(term), enabled: showDishes });
  const dishList = showDishes ? (dishes.data ?? []) : [];
  const off = useQuery({
    queryKey: ["foods", "off", offTerm, lang],
    queryFn: () => api.searchOpenFoodFacts(offTerm!, lang),
    enabled: !!offTerm,
    staleTime: 5 * 60_000,
  });

  const localIds = new Set(local.data?.map((f) => f.id));
  const offResults = offTerm === query.trim() ? (off.data ?? []).filter((f) => !localIds.has(f.id)) : [];

  return (
    <View style={{ gap: 10 }}>
      <Input
        value={query}
        onChangeText={(v) => {
          setQuery(v);
          setOffTerm(null);
        }}
        placeholder={t.add.search}
        returnKeyType="search"
        onSubmitEditing={() => query.trim().length >= 2 && setOffTerm(query.trim())}
        autoCorrect={false}
      />
      {!query.trim() && (
        <Segmented
          value={list}
          options={LISTS.map((l) => ({ value: l, label: t.add[l] }))}
          onChange={setList}
        />
      )}
      {dishList.map((d) => (
        <DishRow key={d.id} dish={d} onPress={() => onPickDish?.(d)} />
      ))}
      {dishMode ? (
        dishes.isPending ? (
          <ActivityIndicator />
        ) : (
          dishList.length === 0 && <Muted>{t.dishes.empty}</Muted>
        )
      ) : local.isPending ? (
        <ActivityIndicator />
      ) : (
        local.data?.map((f) => <FoodRow key={f.id} food={f} onPress={() => onPick(f)} />)
      )}
      {query.trim() && local.data?.length === 0 && dishList.length === 0 && !offTerm && <Muted>{t.add.nothing}</Muted>}
      {query.trim().length >= 2 && offTerm !== query.trim() && (
        <Button title={t.add.searchOff} icon="travel-explore" variant="secondary" onPress={() => setOffTerm(query.trim())} />
      )}
      {offTerm && off.isFetching && <ActivityIndicator />}
      {off.error && <ErrorText>{errorText(t, off.error)}</ErrorText>}
      {offResults.map((f) => (
        <FoodRow key={f.id} food={f} onPress={() => onPick(f)} />
      ))}
      {offTerm && off.data && off.data.length === 0 && <Muted>{t.add.nothing}</Muted>}
      {offResults.length > 0 && <Muted>{t.add.attribution}</Muted>}
    </View>
  );
}

export function FoodRow({ food, onPress }: { food: FoodDto; onPress?: () => void }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.border },
        pressed && { opacity: 0.6 },
      ]}
    >
      {food.favorite && <Icon name="star" size={16} color={c.warn} />}
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text }} numberOfLines={1}>{food.name}</Text>
        {(food.brand || food.ownerName) && <Muted>{[food.ownerName && t.add.ownBy(food.ownerName), food.brand].filter(Boolean).join(" · ")}</Muted>}
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={{ color: c.text }}>{formatNutrient(locale, "energyKcal", food.nutrients.energyKcal)}</Text>
        <Muted>{t.add.per100(food.unit)}</Muted>
      </View>
    </Pressable>
  );
}
