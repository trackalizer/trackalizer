import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DishDto } from "@trackalizer/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, View } from "react-native";
import { DishRow } from "../Dishes.tsx";
import { FoodRow } from "../FoodSearch.tsx";
import { Button, Card, ErrorText, Icon, Input, Label, Muted } from "../ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { missingPhotos, OFF_CASES_QUERY, takeOffPhoto, type OffUploadState } from "../../lib/off.ts";
import { OffUploadStatus } from "../OffUploadStatus.tsx";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/**
 * Saved dishes and own foods (not recipes) with a filter; a tap opens the editor. A dish of another
 * account can only be duplicated (the copy is the user's own and opens in the editor).
 */
export function FoodsView() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const [filter, setFilter] = useState("");
  const foods = useQuery({ queryKey: ["foods", "", "own"], queryFn: () => api.searchFoods("", "own") });
  const dishes = useQuery({ queryKey: ["dishes", ""], queryFn: () => api.dishes() });
  const offCases = useQuery({ queryKey: OFF_CASES_QUERY, queryFn: () => api.offCases() });
  const openCases = (offCases.data ?? []).filter((x) => x.status === "open");
  // Upload status per food, shown on its card
  const [upload, setUpload] = useState<{ foodId: string; status: OffUploadState } | null>(null);
  const photo = useMutation({
    mutationFn: ({ foodId, kind }: { foodId: string; kind: Parameters<typeof takeOffPhoto>[2] }) =>
      takeOffPhoto(api, foodId, kind, () => setUpload({ foodId, status: { state: "uploading", kind, index: 1, total: 1 } })),
    onSuccess: (saved, { foodId }) => {
      if (!saved) return setUpload(null);
      setUpload({ foodId, status: { state: "done", saved: 1 } });
      setTimeout(() => setUpload((u) => (u?.foodId === foodId && u.status?.state === "done" ? null : u)), 2500);
    },
    onError: (_e, { foodId }) => setUpload({ foodId, status: { state: "failed" } }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: OFF_CASES_QUERY }),
  });
  const queryClient = useQueryClient();
  const duplicate = useMutation({
    mutationFn: (dish: DishDto) => api.copyDish(dish.id, { name: t.dishes.copyName(dish.name) }),
    onSuccess: (copy) => {
      void queryClient.invalidateQueries({ queryKey: ["dishes"] });
      router.push({ pathname: "/dish-edit", params: { id: copy.id } });
    },
  });
  const offerCopy = (dish: DishDto) =>
    Alert.alert(dish.name, dish.ownerName ? t.add.ownBy(dish.ownerName) : undefined, [
      { text: t.common.cancel, style: "cancel" },
      { text: t.dishes.duplicate, onPress: () => duplicate.mutate(dish) },
    ]);

  const term = filter.trim().toLowerCase();
  const shown = (foods.data ?? []).filter(
    (f) => !term || f.name.toLowerCase().includes(term) || f.brand?.toLowerCase().includes(term) || f.barcode === term,
  );

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, gap: 10 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={foods.isRefetching} onRefresh={() => void Promise.all([foods.refetch(), offCases.refetch()])} />}
    >
      {openCases.length > 0 && (
        <>
          <Label>{t.off.title}</Label>
          <Muted>{t.off.intro}</Muted>
          {openCases.map((x) => (
            <Card key={x.foodId} style={{ gap: 6 }}>
              <Text style={{ color: c.text, fontWeight: "600" }}>{x.name}</Text>
              <Muted>{[x.brand, x.kind === "new" ? t.off.kinds.new : t.off.kinds.correction, x.ready ? t.off.ready : null].filter(Boolean).join(" · ")}</Muted>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {x.photos.map((p) => {
                  const have = p.ours || p.atOff;
                  return (
                    <View key={p.kind} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Icon name={have ? "check-circle" : p.need === "not_needed" ? "remove" : "radio-button-unchecked"} size={16} color={have ? c.brand : p.need === "required" ? c.danger : c.muted} />
                      <Muted>{`${t.off.photoKinds[p.kind]}${!have && p.need !== "not_needed" ? ` (${t.off.needs[p.need]})` : ""}`}</Muted>
                    </View>
                  );
                })}
              </View>
              {upload?.foodId === x.foodId && <OffUploadStatus status={upload.status} />}
              {missingPhotos(x).map((kind) => (
                <Button
                  key={kind}
                  variant="secondary"
                  icon="photo-camera"
                  title={t.off.takeKind(t.off.photoKinds[kind])}
                  disabled={photo.isPending}
                  onPress={() => photo.mutate({ foodId: x.foodId, kind })}
                />
              ))}
            </Card>
          ))}
          {photo.error && <ErrorText>{errorText(t, photo.error)}</ErrorText>}
          <Muted>{t.off.sendInWeb}</Muted>
        </>
      )}
      {(dishes.data?.length ?? 0) > 0 && (
        <>
          <Label>{t.dishes.title}</Label>
          {dishes.data!.map((d) => (
            <DishRow
              key={d.id}
              dish={d}
              // Dishes of other accounts: usable when adding and as a copy, changed only by their creator
              onPress={d.mine ? () => router.push({ pathname: "/dish-edit", params: { id: d.id } }) : () => offerCopy(d)}
            />
          ))}
          {duplicate.error && <ErrorText>{errorText(t, duplicate.error)}</ErrorText>}
          <Label>{t.foods.title}</Label>
        </>
      )}
      <Button title={t.add.createFood} icon="add" onPress={() => router.push("/food")} />
      {(foods.data?.length ?? 0) > 5 && (
        <Input value={filter} onChangeText={setFilter} placeholder={t.foods.filter} autoCorrect={false} />
      )}
      {foods.isPending ? (
        <ActivityIndicator color={c.brand} style={{ marginTop: 20 }} />
      ) : foods.error ? (
        <ErrorText>{errorText(t, foods.error)}</ErrorText>
      ) : foods.data.length === 0 ? (
        <Muted>{t.foods.empty}</Muted>
      ) : shown.length === 0 ? (
        <Muted>{t.add.nothing}</Muted>
      ) : (
        // Own foods of other accounts are shown (and usable when adding) but only their creator edits them
        shown.map((f) => (
          <FoodRow key={f.id} food={f} onPress={f.mine ? () => router.push({ pathname: "/food", params: { id: f.id } }) : undefined} />
        ))
      )}
    </ScrollView>
  );
}
