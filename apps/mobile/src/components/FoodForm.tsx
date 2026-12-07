import { useMutation, useQuery } from "@tanstack/react-query";
import { NUTRIENTS, type FoodDto, type FoodUnit, type Nutrients } from "@trackalizer/shared";
import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, parseDecimal } from "../lib/format.ts";
import { pickPhoto, type Photo } from "../lib/photo.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Button, ErrorText, Input, Label, Muted, NutrientRow, Segmented } from "./ui.tsx";

/**
 * Creates an own food, or edits one (`food`); with AI set up, a photo of the nutrition label fills the form (name and
 * brand only where still empty). `initial` comes from the search, an unknown barcode, or an Open
 * Food Facts product whose values differ from the pack (own foods win on the next scan).
 */
export function FoodForm({
  initial = {},
  food,
  onSaved,
  sharedLabel,
  saveLabel,
}: {
  initial?: { name?: string; brand?: string | null; barcode?: string | null };
  /** Text of the save button for a new food (default: save and log). */
  saveLabel?: string;
  /** Photo of a nutrition label shared from another app; read right away. */
  sharedLabel?: Photo | null;
  /** Own food to edit; entries already logged keep their values. */
  food?: FoodDto;
  onSaved: (food: FoodDto) => void;
}) {
  const { t, lang, locale } = useI18n();
  const c = useTheme();
  const f = t.food;
  const { api } = useSession();
  const ai = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings, staleTime: 60_000 });
  const aiReady = !!ai.data?.enabled && ai.data.hasKey;

  const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : formatAmount(locale, v, 2));
  const [name, setName] = useState(food?.name ?? initial.name ?? "");
  const [brand, setBrand] = useState(food?.brand ?? initial.brand ?? "");
  const [barcode, setBarcode] = useState(food?.barcode ?? initial.barcode ?? "");
  const [unit, setUnit] = useState<FoodUnit>(food?.unit ?? "g");
  const [values, setValues] = useState<Record<string, string>>(
    food ? Object.fromEntries(NUTRIENTS.map((n) => [n.key, num(food.nutrients[n.key])])) : {},
  );
  // The app edits the first serving; further ones (from the web) are kept.
  const [servingLabel, setServingLabel] = useState(food?.servings[0]?.label ?? "");
  const [servingAmount, setServingAmount] = useState(num(food?.servings[0]?.amount));
  const [labelPhoto, setLabelPhoto] = useState<Photo | null>(null);
  const [packageAmount, setPackageAmount] = useState(num(food?.packageAmount));

  const scan = useMutation({
    mutationFn: async (source: "camera" | "gallery" | Photo) => {
      const photo = typeof source === "string" ? await pickPhoto(source) : source;
      if (!photo) return null;
      setLabelPhoto(photo);
      return api.aiLabel({ image: { mediaType: "image/jpeg", data: photo.data }, lang });
    },
    onSuccess: (label) => {
      if (!label) return;
      if (label.name && !name.trim()) setName(label.name);
      if (label.brand && !brand.trim()) setBrand(label.brand);
      setUnit(label.unit);
      setValues(Object.fromEntries(NUTRIENTS.map((n) => [n.key, num(label.nutrients[n.key])])));
      if (label.serving) {
        setServingLabel(label.serving.label ?? "");
        setServingAmount(num(label.serving.amount));
      }
    },
  });

  useEffect(() => {
    if (sharedLabel) scan.mutate(sharedLabel);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on open
  }, []);

  const save = useMutation({
    mutationFn: async () => {
      const nutrients = Object.fromEntries(NUTRIENTS.map((n) => [n.key, parseDecimal(values[n.key] ?? "")])) as Nutrients;
      const amount = parseDecimal(servingAmount);
      const input = {
        name: name.trim(),
        brand: brand.trim() || null,
        barcode: barcode.trim() || null,
        unit,
        nutrients: { ...nutrients, energyKcal: nutrients.energyKcal ?? Number.NaN },
        servings: [
          ...(amount && amount > 0 ? [{ label: servingLabel.trim() || null, amount }] : []),
          ...(food?.servings.slice(1) ?? []),
        ],
        packageAmount: parseDecimal(packageAmount) || null,
      };
      const saved = await (food ? api.updateFood(food.id, input) : api.createFood(input));
      // The label photo is kept for reporting the product to Open Food Facts (best effort)
      if (labelPhoto && saved.barcode) await api.saveOffPhoto(saved.id, { kind: "nutrition", image: { mediaType: "image/jpeg", data: labelPhoto.data } }).catch(() => null);
      return saved;
    },
    onSuccess: onSaved,
  });

  return (
    <View style={{ gap: 12 }}>
      {!food && <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{f.title}</Text>}
      {aiReady && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button
              title={scan.isPending ? f.scanning : f.scanLabel}
              icon="document-scanner"
              onPress={() => scan.mutate("camera")}
              busy={scan.isPending}
              style={{ flex: 1 }}
            />
            <Button
              title={f.fromGallery}
              icon="photo-library"
              variant="secondary"
              iconOnly
              onPress={() => scan.mutate("gallery")}
              disabled={scan.isPending}
            />
          </View>
          {labelPhoto && scan.isSuccess && scan.data && (
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <Image source={{ uri: labelPhoto.uri }} style={{ width: 48, height: 48, borderRadius: 6 }} />
              <Text style={{ color: c.brand, flex: 1 }}>{f.scanned}</Text>
            </View>
          )}
          <ErrorText>{scan.error && errorText(t, scan.error)}</ErrorText>
        </View>
      )}
      <View>
        <Label>{f.name}</Label>
        <Input value={name} onChangeText={setName} maxLength={200} />
      </View>
      <View>
        <Label>{f.brand}</Label>
        <Input value={brand} onChangeText={setBrand} maxLength={200} />
      </View>
      <View>
        <Label>{f.barcode}</Label>
        <Input value={barcode} onChangeText={setBarcode} keyboardType="number-pad" maxLength={14} />
      </View>
      <View style={{ gap: 6 }}>
        <Label>{f.per}</Label>
        <Segmented
          value={unit}
          options={[
            { value: "g", label: "100 g" },
            { value: "ml", label: "100 ml" },
          ]}
          onChange={setUnit}
        />
        <Muted>{f.hint}</Muted>
      </View>
      <View style={{ gap: 6 }}>
        {NUTRIENTS.map((n) => (
          <NutrientRow
            key={n.key}
            label={t.nutrients[n.key]}
            unit={n.unit}
            value={values[n.key] ?? ""}
            onChange={(v) => setValues({ ...values, [n.key]: v })}
          />
        ))}
      </View>
      <View>
        <Label>{f.servingLabel}</Label>
        <Input value={servingLabel} onChangeText={setServingLabel} placeholder={f.servingLabelPlaceholder} maxLength={60} />
      </View>
      <NutrientRow label={f.servingAmount} unit={unit} value={servingAmount} onChange={setServingAmount} />
      <NutrientRow label={f.packageAmount} unit={unit} value={packageAmount} onChange={setPackageAmount} />
      <Muted style={{ fontSize: 12 }}>{f.packageHint}</Muted>
      <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
      <Button
        title={food ? t.common.save : (saveLabel ?? f.save)}
        icon="check"
        onPress={() => save.mutate()}
        disabled={!name.trim() || parseDecimal(values.energyKcal ?? "") === null}
        busy={save.isPending}
      />
    </View>
  );
}
