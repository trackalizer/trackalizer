import { useQueryClient } from "@tanstack/react-query";
import { MEALS, type DiaryEntryDto, type DishDto, type FoodDto, type Meal } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AmountForm } from "../components/AmountForm.tsx";
import { DishLogForm } from "../components/Dishes.tsx";
import { EstimateForm } from "../components/EstimateForm.tsx";
import { takeSharedPhoto } from "../lib/sharedPhoto.ts";
import { FoodForm } from "../components/FoodForm.tsx";
import { FoodSearch } from "../components/FoodSearch.tsx";
import { QuickForm } from "../components/QuickForm.tsx";
import { Scanner } from "../components/Scanner.tsx";
import { ActionTile, Button, Icon } from "../components/ui.tsx";
import { useI18n } from "../i18n/index.ts";
import { formatNutrient, today } from "../lib/format.ts";
import { useTheme } from "../lib/theme.ts";

type Step =
  | { kind: "search" }
  | { kind: "scan" }
  | { kind: "quick" }
  | { kind: "estimate" }
  | { kind: "create"; initial: { name?: string; brand?: string | null; barcode?: string | null } }
  | { kind: "amount"; food: FoodDto }
  | { kind: "dish"; dish: DishDto };

/** Adds foods to a meal; stays open so several can be added in a row. */
export default function AddScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ date?: string; meal?: string; shared?: string }>();
  const date = params.date ?? today();
  const meal: Meal = MEALS.includes(params.meal as Meal) ? (params.meal as Meal) : "snacks";
  // "Send to" → Trackalizer → "Estimate dish": start with the shared image in the estimate
  const [sharedPhoto] = useState(() => (params.shared === "estimate" ? takeSharedPhoto() : null));
  const [step, setStep] = useState<Step>(sharedPhoto ? { kind: "estimate" } : { kind: "search" });
  const [added, setAdded] = useState<DiaryEntryDto[]>([]);
  // Edge-to-edge: keep the last button clear of Android's navigation bar
  const insets = useSafeAreaInsets();

  const done = (...entries: DiaryEntryDto[]) => {
    setAdded([...added, ...entries]);
    setStep({ kind: "search" });
    void queryClient.invalidateQueries({ queryKey: ["diary", date] });
    void queryClient.invalidateQueries({ queryKey: ["foods"] });
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t.add.title(t.meals[meal]) }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
        {added.length > 0 && step.kind === "search" && (
          <View style={{ backgroundColor: c.brandSoft, borderRadius: 10, padding: 10, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="check-circle" size={18} color={c.brand} />
              <Text style={{ color: c.brand, fontWeight: "600" }}>{t.add.added(added.length)}</Text>
            </View>
            {added.map((e) => (
              <View key={e.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>{e.name}</Text>
                <Text style={{ color: c.text }}>{formatNutrient(locale, "energyKcal", e.nutrients.energyKcal)}</Text>
              </View>
            ))}
            <Button title={t.add.done} icon="check" onPress={() => router.back()} style={{ marginTop: 6 }} />
          </View>
        )}

        {step.kind !== "search" && (
          <Button
            title={t.common.back}
            icon="arrow-back"
            variant="ghost"
            onPress={() => setStep({ kind: "search" })}
            style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
          />
        )}

        {step.kind === "search" && (
          <>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <ActionTile title={t.add.scan} icon="qr-code-scanner" onPress={() => setStep({ kind: "scan" })} />
              <ActionTile title={t.add.quick} icon="bolt" onPress={() => setStep({ kind: "quick" })} />
              <ActionTile title={t.add.estimate} icon="auto-awesome" onPress={() => setStep({ kind: "estimate" })} />
            </View>
            <FoodSearch onPick={(food) => setStep({ kind: "amount", food })} onPickDish={(dish) => setStep({ kind: "dish", dish })} />
            <Button
              title={t.add.createFood}
              icon="add"
              variant="secondary"
              onPress={() => setStep({ kind: "create", initial: {} })}
            />
          </>
        )}
        {step.kind === "scan" && (
          <Scanner
            onFound={(food) => setStep({ kind: "amount", food })}
            onUnknown={(barcode) => setStep({ kind: "create", initial: { barcode } })}
          />
        )}
        {step.kind === "create" && (
          <FoodForm
            initial={step.initial}
            onSaved={(food) => {
              void queryClient.invalidateQueries({ queryKey: ["foods"] });
              setStep({ kind: "amount", food });
            }}
          />
        )}
        {step.kind === "quick" && <QuickForm date={date} meal={meal} onDone={done} />}
        {step.kind === "dish" && <DishLogForm date={date} meal={meal} dish={step.dish} onDone={(entries) => done(...entries)} />}
        {step.kind === "estimate" && <EstimateForm date={date} meal={meal} initialPhoto={sharedPhoto} onDone={(entries) => done(...entries)} />}
        {step.kind === "amount" && (
          <AmountForm
            food={step.food}
            date={date}
            meal={meal}
            onDone={done}
            onCorrect={() =>
              setStep({ kind: "create", initial: { name: step.food.name, brand: step.food.brand, barcode: step.food.barcode } })
            }
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
