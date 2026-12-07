import { useMutation } from "@tanstack/react-query";
import { MEALS, NUTRIENTS, type DiaryEntryDto, type Meal, type NutrientKey, type Nutrients } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal } from "../lib/nutrition.ts";

const MAIN = ["energyKcal", "protein", "carbs", "fat"] as const;

/**
 * Entry without food: a name and the nutrients. Creates one for `date`/`meal`, or edits
 * `entry` (quick entry or AI estimate; there the meal can be changed as well).
 */
export function QuickEntryForm({
  date,
  meal,
  entry,
  onDone,
}: {
  date: string;
  meal: Meal;
  entry?: DiaryEntryDto;
  onDone: (entry: DiaryEntryDto) => void;
}) {
  const { t, locale } = useI18n();
  const q = t.quick;
  const [name, setName] = useState(entry?.name ?? "");
  const [entryMeal, setEntryMeal] = useState<Meal>(entry?.meal ?? meal);
  const [values, setValues] = useState<Record<NutrientKey, string>>(
    () =>
      Object.fromEntries(
        NUTRIENTS.map((n) => {
          const v = entry?.nutrients[n.key];
          return [n.key, v === null || v === undefined ? "" : formatAmount(locale, v)];
        }),
      ) as Record<NutrientKey, string>,
  );
  const [more, setMore] = useState(false);

  const save = useMutation({
    mutationFn: () => {
      const nutrients = Object.fromEntries(NUTRIENTS.map((n) => [n.key, parseDecimal(values[n.key])])) as Nutrients;
      const input = { name: name.trim() || q.defaultName, nutrients: { ...nutrients, energyKcal: nutrients.energyKcal ?? Number.NaN } };
      return entry
        ? api.updateEntry(entry.id, { ...input, meal: entryMeal })
        : api.quickEntry({ date, meal, kind: "quick", ...input });
    },
    // only the entry: onSuccess also gets the variables, which the variadic done() would add as entries
    onSuccess: (entry) => onDone(entry),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const field = (key: NutrientKey) => {
    const unit = NUTRIENTS.find((n) => n.key === key)!.unit;
    return (
      <div key={key}>
        <label className="label text-xs" htmlFor={`quick-${key}`}>
          {t.nutrition.nutrients[key]} ({unit})
        </label>
        <input
          id={`quick-${key}`}
          className="input"
          inputMode="decimal"
          value={values[key]}
          onChange={(e) => setValues({ ...values, [key]: e.target.value })}
          required={key === "energyKcal"}
          autoFocus={key === "energyKcal" && !entry}
        />
      </div>
    );
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {!entry && <p className="text-sm text-stone-500">{q.hint}</p>}
      <div className={entry ? "grid grid-cols-2 gap-3" : ""}>
        <div>
          <label className="label" htmlFor="quick-name">{q.name}</label>
          <input
            id="quick-name"
            className="input"
            placeholder={q.defaultName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
          />
        </div>
        {entry && (
          <div>
            <label className="label" htmlFor="quick-meal">{t.nutrition.meal}</label>
            <select id="quick-meal" className="input" value={entryMeal} onChange={(e) => setEntryMeal(e.target.value as Meal)}>
              {MEALS.map((m) => (
                <option key={m} value={m}>{t.nutrition.meals[m]}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">{MAIN.map(field)}</div>
      {more ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {NUTRIENTS.filter((n) => !(MAIN as readonly string[]).includes(n.key)).map((n) => field(n.key))}
        </div>
      ) : (
        <button type="button" className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={() => setMore(true)}>
          {t.nutrition.details} …
        </button>
      )}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary w-full" disabled={save.isPending}>
        {entry ? t.common.save : t.nutrition.add}
      </button>
    </form>
  );
}
