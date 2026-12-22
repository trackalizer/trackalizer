import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState } from "react";
import { FoodForm } from "../components/FoodForm.tsx";
import { Button, ErrorText, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { takeSharedPhoto } from "../lib/sharedPhoto.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Edits an own food (`id`) or creates a new one; delete is refused while a recipe uses it or another account has stock or prices for it. */
export default function FoodScreen() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; shared?: string }>();
  const id = params.id;
  // "Send to" → Trackalizer → "Nutrition label": new food read from the shared image
  const [sharedLabel] = useState(() => (params.shared === "label" ? takeSharedPhoto() : null));
  const food = useQuery({ queryKey: ["food", id], queryFn: () => api.food(id!), enabled: !!id });

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["foods"] });
    void queryClient.invalidateQueries({ queryKey: ["food", id] });
    router.back();
  };
  const remove = useMutation({ mutationFn: () => api.deleteFood(id!), onSuccess: done });

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: id ? t.foods.edit : t.food.title }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
        {id && food.isPending ? (
          <ActivityIndicator color={c.brand} style={{ marginTop: 30 }} />
        ) : id && food.error ? (
          <ErrorText>{errorText(t, food.error)}</ErrorText>
        ) : (
          <>
            <FoodForm key={food.data?.id ?? "new"} food={food.data} sharedLabel={sharedLabel} onSaved={done} />
            {food.data && (
              <View style={{ gap: 4 }}>
                <Muted>{t.foods.keepsEntries}</Muted>
                <ErrorText>{remove.error && errorText(t, remove.error)}</ErrorText>
                <Button
                  title={t.day.delete}
                  icon="delete"
                  variant="ghost"
                  busy={remove.isPending}
                  onPress={() =>
                    Alert.alert(t.foods.confirmDelete(food.data.name), t.foods.deleteAlso, [
                      { text: t.common.cancel, style: "cancel" },
                      { text: t.day.delete, style: "destructive", onPress: () => remove.mutate() },
                    ])
                  }
                  style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
                />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
