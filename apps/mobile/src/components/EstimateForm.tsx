import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { scaleNutrients, sumNutrients, type AiEstimateDto, type DiaryEntryDto, type Meal, type Nutrients } from "@trackalizer/shared";
import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatNutrient, parseDecimal } from "../lib/format.ts";
import { pickPhoto, type Photo } from "../lib/photo.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Body, Button, Card, CheckRow, ErrorText, Icon, Input, Label, Muted } from "./ui.tsx";

interface ReviewItem {
  name: string;
  grams: string;
  baseGrams: number;
  base: Nutrients;
}

const itemNutrients = (i: ReviewItem): Nutrients | null => {
  const g = parseDecimal(i.grams);
  return g === null || g <= 0 ? null : scaleNutrients(i.base, (g / i.baseGrams) * 100);
};

/** AI estimate: photo (camera or gallery) and/or description → review → "estimate" entries. */
export function EstimateForm({
  date,
  meal,
  onDone,
  initialPhoto,
}: {
  date: string;
  meal: Meal;
  onDone: (entries: DiaryEntryDto[]) => void;
  /** Image shared from another app. */
  initialPhoto?: Photo | null;
}) {
  const { t, lang, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const settings = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings });
  const [photo, setPhoto] = useState<Photo | null>(initialPhoto ?? null);
  const [text, setText] = useState("");
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [note, setNote] = useState("");
  // Optionally also kept as a dish, to log the same combination again later
  const [asDish, setAsDish] = useState(false);
  const [dishName, setDishName] = useState("");
  const queryClient = useQueryClient();

  const pick = useMutation({
    mutationFn: (source: "camera" | "gallery") => pickPhoto(source),
    onSuccess: (p) => p && setPhoto(p),
  });

  const estimate = useMutation({
    mutationFn: () =>
      api.aiEstimate({ image: photo ? { mediaType: "image/jpeg", data: photo.data } : undefined, text: text.trim() || undefined, lang }),
    onSuccess: (r: AiEstimateDto) => {
      setItems(r.items.map((i) => ({ name: i.name, grams: String(i.grams), baseGrams: i.grams, base: i.nutrients })));
      setNote(r.note);
    },
  });

  const save = useMutation({
    mutationFn: async (list: { name: string; nutrients: Nutrients }[]) => {
      const out: DiaryEntryDto[] = [];
      for (const i of list) {
        out.push(
          await api.quickEntry({ date, meal, kind: "estimate", name: i.name, nutrients: { ...i.nutrients, energyKcal: i.nutrients.energyKcal ?? 0 } }),
        );
      }
      if (asDish && dishName.trim()) {
        await api.createDish({ name: dishName.trim(), entryIds: out.map((e) => e.id) });
        void queryClient.invalidateQueries({ queryKey: ["dishes"] });
      }
      return out;
    },
    onSuccess: onDone,
  });

  if (settings.data && !(settings.data.enabled && settings.data.hasKey)) return <Body>{t.estimate.unavailable}</Body>;

  if (items) {
    const valid = items.flatMap((i) => {
      const n = itemNutrients(i);
      return n && i.name.trim() ? [{ name: i.name.trim(), nutrients: n }] : [];
    });
    const total = sumNutrients(valid.map((v) => v.nutrients));
    return (
      <View style={{ gap: 12 }}>
        {note ? <Muted>{note}</Muted> : null}
        {items.length === 0 && <Body>{t.estimate.nothing}</Body>}
        {items.map((item, idx) => {
          const n = itemNutrients(item);
          const update = (patch: Partial<ReviewItem>) => setItems(items.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
          return (
            <Card key={idx} style={{ padding: 10, gap: 6 }}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Input style={{ flex: 1 }} value={item.name} onChangeText={(v) => update({ name: v })} maxLength={200} />
                <Input
                  style={{ width: 72, textAlign: "right" }}
                  value={item.grams}
                  onChangeText={(v) => update({ grams: v })}
                  keyboardType="decimal-pad"
                />
                <Muted>{t.estimate.grams}</Muted>
                <Pressable hitSlop={10} onPress={() => setItems(items.filter((_, i) => i !== idx))} accessibilityLabel={t.common.remove}>
                  <Icon name="delete-outline" color={c.muted} />
                </Pressable>
              </View>
              <Muted>
                {n
                  ? (["energyKcal", "protein", "carbs", "fat"] as const).map((k) => `${t.nutrients[k]} ${formatNutrient(locale, k, n[k])}`).join(" · ")
                  : "–"}
              </Muted>
            </Card>
          );
        })}
        {valid.length > 0 && (
          <Text style={{ color: c.text, fontWeight: "600" }}>
            {t.estimate.total}: {formatNutrient(locale, "energyKcal", total.energyKcal)} ·{" "}
            {(["protein", "carbs", "fat"] as const).map((k) => `${t.nutrients[k]} ${formatNutrient(locale, k, total[k])}`).join(" · ")}
          </Text>
        )}
        {valid.length > 0 && (
          <View style={{ gap: 6 }}>
            <CheckRow checked={asDish} onToggle={() => setAsDish(!asDish)}>
              <Text style={{ color: c.text, flex: 1 }}>{t.dishes.alsoSave}</Text>
            </CheckRow>
            {asDish && (
              <Input value={dishName} onChangeText={setDishName} placeholder={t.dishes.namePlaceholder} maxLength={100} autoFocus />
            )}
          </View>
        )}
        <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
        <Button
          title={t.estimate.add(valid.length)}
          icon="check"
          onPress={() => save.mutate(valid)}
          disabled={valid.length === 0 || (asDish && !dishName.trim())}
          busy={save.isPending}
        />
        <Button title={t.estimate.again} icon="arrow-back" variant="secondary" onPress={() => setItems(null)} />
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <Muted>{t.estimate.hint}</Muted>
      {photo ? (
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Image source={{ uri: photo.uri }} style={{ width: 96, height: 96, borderRadius: 8 }} />
          <Button title={t.estimate.removePhoto} variant="ghost" onPress={() => setPhoto(null)} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title={t.estimate.camera} icon="photo-camera" variant="secondary" onPress={() => pick.mutate("camera")} busy={pick.isPending} style={{ flex: 1 }} />
          <Button title={t.estimate.gallery} icon="photo-library" variant="secondary" iconOnly onPress={() => pick.mutate("gallery")} />
        </View>
      )}
      <View>
        <Label>{t.estimate.description}</Label>
        <Input value={text} onChangeText={setText} placeholder={t.estimate.descriptionPlaceholder} multiline maxLength={1000} style={{ minHeight: 70, textAlignVertical: "top" }} />
      </View>
      <ErrorText>{(estimate.error && errorText(t, estimate.error)) || (pick.error && t.errors.generic)}</ErrorText>
      <Button
        title={estimate.isPending ? t.estimate.running : t.estimate.run}
        icon="auto-awesome"
        onPress={() => estimate.mutate()}
        disabled={!photo && !text.trim()}
        busy={estimate.isPending}
      />
    </View>
  );
}
