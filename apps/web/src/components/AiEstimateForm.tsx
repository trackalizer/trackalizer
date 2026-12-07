import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { scaleNutrients, sumNutrients, type AiEstimateDto, type AiImage, type DiaryEntryDto, type Meal, type Nutrients } from "@trackalizer/shared";
import { useEffect, useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { imageForAi } from "../lib/image.ts";
import { formatNutrient, parseDecimal } from "../lib/nutrition.ts";
import { Icon } from "./Icon.tsx";
import { NutrientSummary } from "./NutrientSummary.tsx";

/** True when AI is switched on and has a key (Profile → AI). */
export function useAiAvailable(): boolean {
  const { data } = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings, staleTime: 60_000 });
  return !!data?.enabled && data.hasKey;
}

/** Hidden file input behind a button; `onFile` receives the chosen photo. */
export function PhotoButton({
  label,
  icon = "photo_camera",
  disabled,
  onFile,
}: {
  label: string;
  icon?: "photo_camera" | "document_scanner";
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  return (
    <label className={`btn-secondary cursor-pointer ${disabled ? "pointer-events-none opacity-50" : ""}`}>
      <Icon name={icon} className="size-4" />
      {label}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

interface ReviewItem {
  name: string;
  grams: string;
  /** Estimated grams and the nutrients for them; edited grams scale these. */
  baseGrams: number;
  base: Nutrients;
}

const toReview = (result: AiEstimateDto): ReviewItem[] =>
  result.items.map((i) => ({ name: i.name, grams: String(i.grams), baseGrams: i.grams, base: i.nutrients }));

/** Nutrients of an item for its current amount (per gram of the estimate). */
function itemNutrients(item: ReviewItem): Nutrients | null {
  const grams = parseDecimal(item.grams);
  if (grams === null || grams <= 0) return null;
  // scaleNutrients takes values per 100: factor grams/baseGrams, expressed as an amount per 100
  return scaleNutrients(item.base, (grams / item.baseGrams) * 100);
}

/**
 * Meal estimate by AI: photo and/or description → editable list of components → diary entries of
 * kind "estimate" (one per component, so each can be corrected or removed later).
 */
export function AiEstimateForm({ date, meal, onDone }: { date: string; meal: Meal; onDone: (entries: DiaryEntryDto[]) => void }) {
  const { t, locale, lang } = useI18n();
  const e = t.estimate;
  const [image, setImage] = useState<AiImage | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [note, setNote] = useState("");
  // Optionally also kept as a dish, to log the same combination again later
  const [asDish, setAsDish] = useState(false);
  const [dishName, setDishName] = useState("");
  const queryClient = useQueryClient();

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const prepare = useMutation({
    mutationFn: (file: File) => imageForAi(file),
    onSuccess: (img, file) => {
      setImage(img);
      setPreview(URL.createObjectURL(file));
    },
  });

  const estimate = useMutation({
    mutationFn: () => api.aiEstimate({ image: image ?? undefined, text: text.trim() || undefined, lang }),
    onSuccess: (result) => {
      setItems(toReview(result));
      setNote(result.note);
    },
  });

  const save = useMutation({
    mutationFn: async (list: { name: string; nutrients: Nutrients }[]) => {
      const entries: DiaryEntryDto[] = [];
      for (const item of list) {
        entries.push(
          await api.quickEntry({
            date,
            meal,
            kind: "estimate",
            name: item.name,
            nutrients: { ...item.nutrients, energyKcal: item.nutrients.energyKcal ?? 0 },
          }),
        );
      }
      if (asDish && dishName.trim()) {
        await api.createDish({ name: dishName.trim(), entryIds: entries.map((x) => x.id) });
        void queryClient.invalidateQueries({ queryKey: ["dishes"] });
      }
      return entries;
    },
    onSuccess: onDone,
  });

  function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    estimate.mutate();
  }

  if (items) {
    const valid = items.flatMap((i) => {
      const nutrients = itemNutrients(i);
      return nutrients && i.name.trim() ? [{ name: i.name.trim(), nutrients }] : [];
    });
    const total = sumNutrients(valid.map((v) => v.nutrients));
    return (
      <div className="space-y-4">
        <h3 className="font-semibold">{e.review}</h3>
        {note && <p className="rounded-lg bg-stone-100 p-3 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">{note}</p>}
        {items.length === 0 && <p className="text-sm text-stone-500">{e.nothing}</p>}
        <ul className="space-y-3">
          {items.map((item, idx) => {
            const n = itemNutrients(item);
            const update = (patch: Partial<ReviewItem>) => setItems(items.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
            return (
              <li key={idx} className="space-y-1.5 rounded-lg border border-stone-200 p-3 dark:border-stone-700">
                <div className="flex items-end gap-2">
                  <input
                    className="input flex-1"
                    aria-label={t.quick.name}
                    value={item.name}
                    maxLength={200}
                    onChange={(ev) => update({ name: ev.target.value })}
                  />
                  <label className="w-24 shrink-0">
                    <span className="label text-xs">{e.grams}</span>
                    <input
                      className="input text-right"
                      inputMode="decimal"
                      value={item.grams}
                      onChange={(ev) => update({ grams: ev.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className="shrink-0 rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                    aria-label={t.common.remove}
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                  >
                    <Icon name="delete" className="size-4" />
                  </button>
                </div>
                <p className="text-xs tabular-nums text-stone-500">
                  {n
                    ? (["energyKcal", "protein", "carbs", "fat"] as const)
                        .map((k) => `${t.nutrition.nutrients[k]} ${formatNutrient(locale, k, n[k])}`)
                        .join(" · ")
                    : "–"}
                </p>
              </li>
            );
          })}
        </ul>
        {valid.length > 0 && (
          <div>
            <p className="label">{e.total}</p>
            <NutrientSummary nutrients={total} />
          </div>
        )}
        {valid.length > 0 && (
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-brand-700" checked={asDish} onChange={(ev) => setAsDish(ev.target.checked)} />
              {t.dishes.alsoSave}
            </label>
            {asDish && (
              <input
                className="input"
                aria-label={t.dishes.name}
                placeholder={t.dishes.namePlaceholder}
                value={dishName}
                maxLength={100}
                onChange={(ev) => setDishName(ev.target.value)}
                autoFocus
              />
            )}
          </div>
        )}
        {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="btn-secondary" onClick={() => setItems(null)}>
            <Icon name="arrow_back" className="size-4" />
            {e.again}
          </button>
          <button
            className="btn-primary"
            disabled={valid.length === 0 || save.isPending || (asDish && !dishName.trim())}
            onClick={() => save.mutate(valid)}
          >
            <Icon name="check" className="size-4" />
            {e.add(valid.length)}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm text-stone-500">{e.hint}</p>
      {preview ? (
        <div className="flex items-center gap-3">
          <img src={preview} alt="" className="size-24 rounded-lg object-cover" />
          <div className="flex flex-col gap-2">
            <PhotoButton label={e.changePhoto} onFile={(f) => prepare.mutate(f)} disabled={estimate.isPending} />
            <button
              type="button"
              className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
              onClick={() => {
                setImage(null);
                setPreview(null);
              }}
            >
              {e.removePhoto}
            </button>
          </div>
        </div>
      ) : (
        <PhotoButton label={e.photo} onFile={(f) => prepare.mutate(f)} disabled={prepare.isPending} />
      )}
      {prepare.error && <p className="text-sm text-red-600">{t.errors.invalidImage}</p>}
      <div>
        <label className="label" htmlFor="estimate-text">{e.description}</label>
        <textarea
          id="estimate-text"
          className="input min-h-20"
          placeholder={e.descriptionPlaceholder}
          value={text}
          maxLength={1000}
          onChange={(ev) => setText(ev.target.value)}
        />
      </div>
      {estimate.error && <p className="text-sm text-red-600">{errorText(t, estimate.error)}</p>}
      <button className="btn-primary w-full" disabled={estimate.isPending || (!image && !text.trim())}>
        <Icon name="wand_stars" className="size-4" />
        {estimate.isPending ? e.running : e.run}
      </button>
    </form>
  );
}
