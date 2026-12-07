import { useMutation } from "@tanstack/react-query";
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
import { useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/nutrition.ts";
import { FoodSearch } from "./FoodPicker.tsx";
import { Icon } from "./Icon.tsx";
import { NutrientSummary } from "./NutrientSummary.tsx";

/** A part while editing: the saved values plus the size as typed (amount for foods, kcal otherwise). */
interface Row {
  item: DishItemDto;
  size: string;
}

const toRow = (item: DishItemDto, locale: string): Row => ({ item, size: formatAmount(locale, dishItemSize(item)) });

/** The part with the typed size applied, or null while the size is not a positive number. */
function applied(row: Row): DishItemDto | null {
  const size = parseDecimal(row.size);
  return size === null || size <= 0 ? null : resizeDishItem(row.item, size);
}

/**
 * Edits a dish: name, size of each part (g/ml for foods, kcal for parts without food), remove,
 * add a food from the search or a part without food. Saves everything at once.
 */
export function DishEditor({ dish, onDone }: { dish: DishDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const d = t.dishes;
  const [name, setName] = useState(dish.name);
  const [price, setPrice] = useState(dish.price === null ? "" : moneyInputValue(dish.price, locale));
  const [rows, setRows] = useState<Row[]>(() => dish.items.map((i) => toRow(i, locale)));
  const [adding, setAdding] = useState<"food" | "quick" | null>(null);
  const [query, setQuery] = useState("");
  const [quickName, setQuickName] = useState("");
  const [quickKcal, setQuickKcal] = useState("");

  const items = rows.map(applied);
  // Empty = no price; else cents (not negative).
  const priceCents = price.trim() ? parseMoney(price) : null;
  const priceValid = !price.trim() || (priceCents !== null && priceCents >= 0);
  const valid = items.every((i) => i !== null) && rows.every((r) => r.item.name.trim()) && rows.length > 0 && name.trim() && priceValid;
  const save = useMutation({
    mutationFn: () =>
      api.updateDish(dish.id, {
        name,
        price: priceCents,
        items: (items as DishItemDto[]).map((i) => ({ ...i, nutrients: { ...i.nutrients, energyKcal: i.nutrients.energyKcal ?? 0 } })),
      }),
    onSuccess: onDone,
  });
  const update = (index: number, patch: Partial<Row>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  function addQuick() {
    const kcal = parseDecimal(quickKcal);
    if (!quickName.trim() || kcal === null || kcal < 0) return;
    setRows([...rows, toRow(quickDishItem(quickName.trim(), kcal), locale)]);
    setQuickName("");
    setQuickKcal("");
    setAdding(null);
  }

  return (
    // No <form>: the food search inside has a form of its own (Enter searches Open Food Facts).
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor="dish-edit-name">{d.name}</label>
        <input id="dish-edit-name" className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
      </div>

      <div>
        <label className="label" htmlFor="dish-edit-price">{d.price}</label>
        <div className="flex items-center gap-2">
          <input
            id="dish-edit-price"
            className="input w-32 text-right"
            inputMode="decimal"
            value={price}
            aria-invalid={!priceValid}
            onChange={(e) => setPrice(e.target.value)}
          />
          <span className="text-sm text-stone-500">€</span>
        </div>
        <p className="mt-1 text-xs text-stone-500">{d.priceHint}</p>
      </div>

      <div>
        <p className="label">{d.partsTitle}</p>
        <p className="mb-2 text-xs text-stone-500">{d.editHint}</p>
        {rows.length === 0 && <p className="text-sm text-stone-500">{d.noParts}</p>}
        <ul className="space-y-2">
          {rows.map((row, index) => {
            const item = items[index];
            return (
              <li key={index} className="flex items-center gap-2 rounded-lg border border-stone-200 p-2 text-sm dark:border-stone-700">
                {row.item.kind === "food" ? (
                  <span className="min-w-0 flex-1 truncate" title={row.item.name}>
                    {row.item.name}
                    {row.item.brand && <span className="text-stone-500"> · {row.item.brand}</span>}
                  </span>
                ) : (
                  <input
                    className="input min-w-0 flex-1"
                    aria-label={d.partName}
                    value={row.item.name}
                    maxLength={200}
                    onChange={(e) => update(index, { item: { ...row.item, name: e.target.value } })}
                  />
                )}
                <label className="flex shrink-0 items-center gap-1">
                  <input
                    className="input w-20 text-right"
                    inputMode="decimal"
                    aria-label={row.item.kind === "food" ? `${t.nutrition.amount} (${row.item.unit})` : "kcal"}
                    value={row.size}
                    onChange={(e) => update(index, { size: e.target.value })}
                  />
                  <span className="w-8 text-xs text-stone-500">{row.item.kind === "food" ? row.item.unit : "kcal"}</span>
                </label>
                {row.item.kind === "food" && (
                  <span className="w-16 shrink-0 text-right text-xs text-stone-500 tabular-nums">
                    {item ? formatNutrient(locale, "energyKcal", item.nutrients.energyKcal) : "–"}
                  </span>
                )}
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                  aria-label={t.common.remove}
                  title={t.common.remove}
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  <Icon name="delete" className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {adding === "food" ? (
        <div className="space-y-2 rounded-lg border border-stone-200 p-3 dark:border-stone-700">
          <FoodSearch
            query={query}
            setQuery={setQuery}
            onPick={(food) => {
              setRows([...rows, toRow(dishItemFromFood(food), locale)]);
              setQuery("");
              setAdding(null);
            }}
          />
          <button type="button" className="btn-secondary w-full" onClick={() => setAdding(null)}>
            {t.common.cancel}
          </button>
        </div>
      ) : adding === "quick" ? (
        <div className="flex items-end gap-2 rounded-lg border border-stone-200 p-3 dark:border-stone-700">
          <label className="min-w-0 flex-1">
            <span className="label">{d.partName}</span>
            <input
              className="input"
              value={quickName}
              maxLength={200}
              onChange={(e) => setQuickName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addQuick()}
              autoFocus
            />
          </label>
          <label className="w-24 shrink-0">
            <span className="label">kcal</span>
            <input
              className="input text-right"
              inputMode="decimal"
              value={quickKcal}
              onChange={(e) => setQuickKcal(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addQuick()}
            />
          </label>
          <button type="button" className="btn-secondary shrink-0 px-3" aria-label={t.nutrition.add} onClick={addQuick}>
            <Icon name="check" className="size-4" />
          </button>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="btn-secondary" onClick={() => setAdding("food")}>
            <Icon name="search" className="size-4" />
            {d.addFood}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setAdding("quick")}>
            <Icon name="bolt" className="size-4" />
            {d.addQuick}
          </button>
        </div>
      )}

      <NutrientSummary nutrients={items.every((i) => i !== null) ? sumNutrients((items as DishItemDto[]).map((i) => i.nutrients)) : null} />
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button type="button" className="btn-primary w-full" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
        {t.common.save}
      </button>
    </div>
  );
}
