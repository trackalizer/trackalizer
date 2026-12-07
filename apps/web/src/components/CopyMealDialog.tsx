import { useMutation, useQuery } from "@tanstack/react-query";
import { MEALS, type Meal } from "@trackalizer/shared";
import { useEffect, useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { addDays, formatNutrient } from "../lib/nutrition.ts";
import { Icon } from "./Icon.tsx";

/** Copies entries of another day and meal (default: same meal yesterday) into `date`/`meal`. */
export function CopyMealDialog({ date, meal, onDone }: { date: string; meal: Meal; onDone: () => void }) {
  const { t, locale } = useI18n();
  const c = t.copy;
  const [fromDate, setFromDate] = useState(addDays(date, -1));
  const [fromMeal, setFromMeal] = useState<Meal>(meal);
  const { data: day, isLoading } = useQuery({ queryKey: ["diary", fromDate], queryFn: () => api.diary(fromDate) });
  const entries = (day?.entries ?? []).filter((e) => e.meal === fromMeal);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Everything is selected whenever the source changes.
  const ids = entries.map((e) => e.id).join(",");
  useEffect(() => setSelected(new Set(ids ? ids.split(",") : [])), [ids]);

  const copy = useMutation({
    mutationFn: () => api.copyEntries({ entryIds: [...selected], date, meal }),
    onSuccess: onDone,
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="copy-date">{c.fromDate}</label>
          <input id="copy-date" type="date" className="input" value={fromDate} onChange={(e) => e.target.value && setFromDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="copy-meal">{c.fromMeal}</label>
          <select id="copy-meal" className="input" value={fromMeal} onChange={(e) => setFromMeal(e.target.value as Meal)}>
            {MEALS.map((m) => (
              <option key={m} value={m}>{t.nutrition.meals[m]}</option>
            ))}
          </select>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-stone-500">{c.nothing}</p>
      ) : (
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {entries.map((e) => (
            <li key={e.id}>
              <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-brand-700"
                  checked={selected.has(e.id)}
                  onChange={(ev) => {
                    const next = new Set(selected);
                    if (ev.target.checked) next.add(e.id);
                    else next.delete(e.id);
                    setSelected(next);
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{e.name}</span>
                <span className="text-stone-500 tabular-nums">{formatNutrient(locale, "energyKcal", e.nutrients.energyKcal)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {copy.error && <p className="text-sm text-red-600">{errorText(t, copy.error)}</p>}
      <button className="btn-primary w-full" disabled={copy.isPending || selected.size === 0} onClick={() => copy.mutate()}>
        <Icon name="content_copy" className="size-4" />
        {c.copy(selected.size, t.nutrition.meals[meal])}
      </button>
    </div>
  );
}
