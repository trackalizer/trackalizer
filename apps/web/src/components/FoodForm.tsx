import { useMutation } from "@tanstack/react-query";
import { NUTRIENTS, type FoodDto, type FoodUnit, type NutrientKey, type Nutrients } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { imageForAi } from "../lib/image.ts";
import { offPhoto } from "./OffReports.tsx";
import { formatAmount, parseDecimal } from "../lib/nutrition.ts";
import { PhotoButton, useAiAvailable } from "./AiEstimateForm.tsx";
import { Icon } from "./Icon.tsx";

/**
 * Creates an own food (`initial` pre-fills name or barcode from the search) or edits one
 * (`food`); `onSaved` receives the stored food.
 */
export function FoodForm({
  initial = {},
  food,
  onSaved,
}: {
  initial?: { name?: string; barcode?: string; brand?: string; packageAmount?: number | null };
  food?: FoodDto;
  onSaved: (food: FoodDto) => void;
}) {
  const { t, locale, lang } = useI18n();
  const f = t.nutrition.foodForm;
  const aiAvailable = useAiAvailable();
  const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : formatAmount(locale, v));
  const serving = food?.servings[0];
  const [name, setName] = useState(food?.name ?? initial.name ?? "");
  const [brand, setBrand] = useState(food?.brand ?? initial.brand ?? "");
  const [barcode, setBarcode] = useState(food?.barcode ?? initial.barcode ?? "");
  const [unit, setUnit] = useState<FoodUnit>(food?.unit ?? "g");
  const [values, setValues] = useState<Record<NutrientKey, string>>(
    () => Object.fromEntries(NUTRIENTS.map((n) => [n.key, num(food?.nutrients[n.key])])) as Record<NutrientKey, string>,
  );
  const [servingLabel, setServingLabel] = useState(serving?.label ?? "");
  const [servingAmount, setServingAmount] = useState(num(serving?.amount));
  const [packageAmount, setPackageAmount] = useState(num(food?.packageAmount ?? initial.packageAmount));

  /** The label photo, kept for Open Food Facts when the food has a barcode. */
  const [labelFile, setLabelFile] = useState<File | null>(null);
  /** Fills the form from a photo of the nutrition table; keeps what the label does not show. */
  const scan = useMutation({
    mutationFn: async (file: File) => {
      setLabelFile(file);
      return api.aiLabel({ image: await imageForAi(file), lang });
    },
    onSuccess: (label) => {
      if (label.name && !name.trim()) setName(label.name);
      if (label.brand && !brand.trim()) setBrand(label.brand);
      setUnit(label.unit);
      setValues(Object.fromEntries(NUTRIENTS.map((n) => [n.key, num(label.nutrients[n.key])])) as Record<NutrientKey, string>);
      if (label.serving) {
        setServingLabel(label.serving.label ?? "");
        setServingAmount(num(label.serving.amount));
      }
    },
  });

  const create = useMutation({
    mutationFn: async (input: Parameters<typeof api.createFood>[0]) => {
      const saved = await (food ? api.updateFood(food.id, input) : api.createFood(input));
      // Best effort: the food is saved either way
      if (labelFile && saved.barcode) await api.saveOffPhoto(saved.id, { kind: "nutrition", image: await offPhoto(labelFile) }).catch(() => null);
      return saved;
    },
    onSuccess: onSaved,
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nutrients = Object.fromEntries(NUTRIENTS.map((n) => [n.key, parseDecimal(values[n.key])])) as Nutrients;
    const amount = parseDecimal(servingAmount);
    create.mutate({
      name,
      brand: brand.trim() || null,
      barcode: barcode.trim() || null,
      unit,
      nutrients: { ...nutrients, energyKcal: nutrients.energyKcal ?? Number.NaN },
      servings: amount ? [{ label: servingLabel.trim() || null, amount }] : [],
      packageAmount: parseDecimal(packageAmount) || null,
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {aiAvailable && (
        <div className="space-y-2">
          <PhotoButton
            label={scan.isPending ? f.scanning : f.scanLabel}
            icon="document_scanner"
            disabled={scan.isPending}
            onFile={(file) => scan.mutate(file)}
          />
          {scan.isSuccess && (
            <p className="flex items-center gap-1.5 text-sm text-brand-700 dark:text-brand-500">
              <Icon name="check_circle" className="size-4" />
              {f.scanned}
            </p>
          )}
          {scan.error && <p className="text-sm text-red-600">{errorText(t, scan.error)}</p>}
        </div>
      )}
      <div>
        <label className="label" htmlFor="food-name">{f.name}</label>
        <input id="food-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus={!food} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="food-brand">{f.brand}</label>
          <input id="food-brand" className="input" value={brand} onChange={(e) => setBrand(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="food-barcode">{f.barcode}</label>
          <input id="food-barcode" className="input" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
        </div>
      </div>

      <div>
        <span className="label">{f.unit}</span>
        <div className="segmented w-fit" role="radiogroup">
          {(["g", "ml"] as const).map((u) => (
            <button
              key={u}
              type="button"
              role="radio"
              aria-checked={unit === u}
              className="segmented-item px-3 py-1 text-sm"
              onClick={() => setUnit(u)}
            >
              100 {u}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-stone-500">{f.nutrientsHint}</p>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {NUTRIENTS.map((n) => (
          <div key={n.key}>
            <label className="label text-xs" htmlFor={`food-${n.key}`}>
              {t.nutrition.nutrients[n.key]} ({n.unit})
            </label>
            <input
              id={`food-${n.key}`}
              className="input"
              inputMode="decimal"
              value={values[n.key]}
              onChange={(e) => setValues({ ...values, [n.key]: e.target.value })}
              required={n.key === "energyKcal"}
            />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label text-xs" htmlFor="food-serving-label">{f.servingLabel}</label>
          <input id="food-serving-label" className="input" value={servingLabel} onChange={(e) => setServingLabel(e.target.value)} />
        </div>
        <div>
          <label className="label text-xs" htmlFor="food-serving-amount">{f.servingAmount(unit)}</label>
          <input
            id="food-serving-amount"
            className="input"
            inputMode="decimal"
            value={servingAmount}
            onChange={(e) => setServingAmount(e.target.value)}
          />
        </div>
      </div>

      <div>
        <label className="label text-xs" htmlFor="food-package">{f.packageAmount(unit)}</label>
        <input id="food-package" className="input" inputMode="decimal" value={packageAmount} onChange={(e) => setPackageAmount(e.target.value)} />
        <p className="mt-1 text-xs text-stone-500">{f.packageHint}</p>
      </div>

      {create.error && <p className="text-sm text-red-600">{errorText(t, create.error)}</p>}
      <button className="btn-primary w-full" disabled={create.isPending}>{t.common.save}</button>
    </form>
  );
}
