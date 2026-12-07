import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "./Confirm.tsx";
import { DISH_FACTOR_MAX, formatMoney, sumNutrients, type DiaryEntryDto, type DishDto, type Meal, type Nutrients } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/nutrition.ts";
import { DishEditor } from "./DishEditor.tsx";
import { Icon } from "./Icon.tsx";
import { Modal } from "./Modal.tsx";
import { NutrientSummary } from "./NutrientSummary.tsx";

const scaled = (n: Nutrients, f: number) =>
  Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v === null ? null : v * f])) as Nutrients;

/** Saves chosen entries of a meal (all selected at first) as a dish under a name. */
export function SaveDishDialog({ entries, onDone }: { entries: DiaryEntryDto[]; onDone: () => void }) {
  const { t, locale } = useI18n();
  const d = t.dishes;
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [selected, setSelected] = useState(() => new Set(entries.map((e) => e.id)));
  const chosen = entries.filter((e) => selected.has(e.id));
  const save = useMutation({
    mutationFn: () => api.createDish({ name, entryIds: chosen.map((e) => e.id) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dishes"] });
      onDone();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim() && chosen.length) save.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="label" htmlFor="dish-name">{d.name}</label>
        <input
          id="dish-name"
          className="input"
          value={name}
          maxLength={100}
          placeholder={d.namePlaceholder}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          required
        />
      </div>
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
      <NutrientSummary nutrients={sumNutrients(chosen.map((e) => e.nutrients))} />
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary w-full" disabled={save.isPending || !name.trim() || chosen.length === 0}>
        <Icon name="bookmark_add" className="size-4" />
        {d.saveCount(chosen.length)}
      </button>
    </form>
  );
}

/** Dishes as a pickable list (name, parts, kcal for factor 1). */
export function DishList({ dishes, onPick }: { dishes: DishDto[]; onPick: (dish: DishDto) => void }) {
  const { t, locale } = useI18n();
  return (
    <ul className="divide-y divide-stone-200 dark:divide-stone-800">
      {dishes.map((dish) => (
        <li key={dish.id}>
          <button
            className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/50"
            onClick={() => onPick(dish)}
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1 truncate font-medium">
                <Icon name="bookmark" className="size-3.5 shrink-0 text-brand-700 dark:text-brand-500" />
                <span className="truncate">{dish.name}</span>
              </span>
              <span className="block truncate text-xs text-stone-500">
                {[dish.ownerName && t.nutrition.ownBy(dish.ownerName), t.dishes.parts(dish.items.length), dish.items.map((i) => i.name).join(", ")]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span className="shrink-0 text-xs text-stone-500 tabular-nums">{formatNutrient(locale, "energyKcal", dish.totals.energyKcal)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Logs a dish into a meal: amount factor, the parts with their scaled kcal, totals. */
export function DishLogForm({
  date,
  meal,
  dish,
  onDone,
}: {
  date: string;
  meal: Meal;
  dish: DishDto;
  onDone: (entries: DiaryEntryDto[]) => void;
}) {
  const { t, locale } = useI18n();
  const d = t.dishes;
  const [value, setValue] = useState("1");
  const factor = parseDecimal(value);
  const valid = factor !== null && factor > 0 && factor <= DISH_FACTOR_MAX;
  const log = useMutation({ mutationFn: () => api.logDish(dish.id, { date, meal, factor: factor! }), onSuccess: onDone });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (valid) log.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <p className="font-medium">{dish.name}</p>
        <p className="text-sm text-stone-500">
          {d.dish} · {d.parts(dish.items.length)}
          {dish.price !== null && <> · {formatMoney(Math.round(dish.price * (valid ? factor! : 1)), "EUR", locale)}</>}
        </p>
      </div>
      <div>
        <label className="label" htmlFor="dish-factor">{d.factor}</label>
        <input id="dish-factor" className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus required />
        <p className="mt-1 text-xs text-stone-500">{d.factorHint}</p>
      </div>
      <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
        {dish.items.map((item, i) => (
          <li key={i} className="flex justify-between gap-3 py-1.5">
            <span className="min-w-0 truncate">
              {item.name}
              {item.kind === "food" && (
                <span className="text-stone-500"> · {formatAmount(locale, item.amount * (valid ? factor : 1))} {item.unit}</span>
              )}
            </span>
            <span className="shrink-0 text-stone-500 tabular-nums">
              {formatNutrient(locale, "energyKcal", item.nutrients.energyKcal === null ? null : item.nutrients.energyKcal * (valid ? factor : 1))}
            </span>
          </li>
        ))}
      </ul>
      <NutrientSummary nutrients={valid ? scaled(dish.totals, factor) : null} />
      {log.error && <p className="text-sm text-red-600">{errorText(t, log.error)}</p>}
      <button className="btn-primary w-full" disabled={log.isPending || !valid}>
        <Icon name="add" className="size-4" />
        {d.add(dish.items.length)}
      </button>
    </form>
  );
}

/**
 * Foods page list: dishes with their parts; edit (name and parts), delete (diary entries stay)
 * and duplicate (also dishes of other accounts) – the copy opens in the editor right away.
 */
export function DishesManager() {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const d = t.dishes;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<DishDto | null>(null);
  const { data: dishes = [], isLoading } = useQuery({ queryKey: ["dishes", ""], queryFn: () => api.dishes() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["dishes"] });
  const remove = useMutation({ mutationFn: api.deleteDish, onSuccess: refresh });
  const duplicate = useMutation({
    mutationFn: (dish: DishDto) => api.copyDish(dish.id, { name: d.copyName(dish.name) }),
    onSuccess: (copy) => {
      void refresh();
      setEditing(copy);
    },
  });

  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (dishes.length === 0) return <p className="py-2 text-sm text-stone-500">{t.foods.emptyLists.dishes}</p>;
  return (
    <>
      <ul className="divide-y divide-stone-200 dark:divide-stone-800">
        {dishes.map((dish) => (
          <li key={dish.id} className="flex items-center gap-2 py-2 text-sm">
            <Icon name="bookmark" className="size-5 shrink-0 text-brand-700 dark:text-brand-500" />
            <button className="min-w-0 flex-1 text-left disabled:cursor-default" disabled={!dish.mine} onClick={() => setEditing(dish)}>
              <span className="block truncate font-medium">{dish.name}</span>
              <span className="block truncate text-xs text-stone-500">
                {[dish.ownerName && t.nutrition.ownBy(dish.ownerName), dish.items.map((i) => i.name).join(", ")].filter(Boolean).join(" · ")}
              </span>
            </button>
            <span className="shrink-0 text-right text-xs text-stone-500 tabular-nums">
              {formatNutrient(locale, "energyKcal", dish.totals.energyKcal)}
              {dish.price !== null && <> · {formatMoney(dish.price, "EUR", locale)}</>}
              <br />
              {d.parts(dish.items.length)}
            </span>
            <button
              className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50 dark:hover:bg-stone-800 dark:hover:text-stone-100"
              aria-label={d.duplicate}
              title={d.duplicate}
              disabled={duplicate.isPending}
              onClick={() => duplicate.mutate(dish)}
            >
              <Icon name="content_copy" className="size-5" />
            </button>
            {/* Dishes of other accounts can be logged by everyone, changed only by their creator */}
            {dish.mine && (
              <>
                <button
                  className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                  aria-label={d.edit}
                  title={d.edit}
                  onClick={() => setEditing(dish)}
                >
                  <Icon name="edit" className="size-5" />
                </button>
                <button
                  className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                  aria-label={t.common.delete}
                  title={t.common.delete}
                  onClick={async () => (await confirm(d.confirmDelete(dish.name))) && remove.mutate(dish.id)}
                >
                  <Icon name="delete" className="size-5" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {(remove.error || duplicate.error) && <p className="text-sm text-red-600">{errorText(t, (remove.error ?? duplicate.error)!)}</p>}
      {editing && (
        <Modal title={d.edit} onClose={() => setEditing(null)}>
          <DishEditor
            dish={editing}
            onDone={() => {
              setEditing(null);
              void refresh();
            }}
          />
        </Modal>
      )}
    </>
  );
}
