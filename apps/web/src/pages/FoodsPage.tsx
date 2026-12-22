import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "../components/Confirm.tsx";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { FoodDto } from "@trackalizer/shared";
import { useState } from "react";
import { DishesManager } from "../components/Dishes.tsx";
import { FavoriteButton } from "../components/FavoriteButton.tsx";
import { FoodForm } from "../components/FoodForm.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { NutritionTabs } from "../components/NutritionTabs.tsx";
import { OffCasesList, useOffCases } from "../components/OffReports.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, formatNutrient } from "../lib/nutrition.ts";

export const FOODS_LISTS = ["favorites", "own", "recipes", "dishes", "off"] as const;
export type FoodsListKey = (typeof FOODS_LISTS)[number];

/** Favourites, own foods, recipes and dishes: mark, edit, delete, create. The list is in the URL (?list=). */
export function FoodsPage() {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const f = t.foods;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const list = (useSearch({ strict: false }) as { list?: FoodsListKey }).list ?? "favorites";
  const setList = (next: FoodsListKey) => navigate({ to: "/nutrition/foods", search: { list: next }, replace: true });
  const [editing, setEditing] = useState<FoodDto | "new" | null>(null);

  const { data: foods = [], isLoading } = useQuery({
    queryKey: ["foods", "", list],
    queryFn: () => api.searchFoods("", list === "dishes" || list === "off" ? "own" : list),
    enabled: list !== "dishes" && list !== "off",
  });
  const { data: offCases = [] } = useOffCases();
  const offOpen = new Set(offCases.filter((c) => c.status === "open").map((c) => c.foodId));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["foods"] });
  const remove = useMutation({
    mutationFn: (food: FoodDto) => (food.source === "recipe" ? api.deleteRecipe(food.id) : api.deleteFood(food.id)),
    onSuccess: refresh,
  });
  const openRecipe = (id: string) => navigate({ to: "/nutrition/recipes/$id", params: { id } });

  return (
    <div className="space-y-6">
      <NutritionTabs />
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented value={list} options={FOODS_LISTS.map((l) => ({ value: l, label: f.lists[l] }))} onChange={setList} />
          {list === "dishes" || list === "off" ? null : list === "recipes" ? (
            <button className="btn-primary" onClick={() => openRecipe("new")}>
              <Icon name="add" className="size-4" />
              {t.recipes.create}
            </button>
          ) : (
            <button className="btn-primary" onClick={() => setEditing("new")}>
              <Icon name="add" className="size-4" />
              {t.nutrition.createFood}
            </button>
          )}
        </div>
        <p className="text-sm text-stone-500">{f.hints[list]}</p>

        {list === "dishes" ? (
          <DishesManager />
        ) : list === "off" ? (
          <OffCasesList />
        ) : isLoading ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : foods.length === 0 ? (
          <p className="py-2 text-sm text-stone-500">{f.emptyLists[list]}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {foods.map((food) => (
              <li key={food.id} className="flex items-center gap-2 py-2 text-sm">
                <FavoriteButton key={`${food.id}-${food.favorite}`} food={food} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-medium">
                    <span className="truncate">{food.name}</span>
                    {offOpen.has(food.id) && (
                      <button className="shrink-0 rounded bg-amber-50 px-1 text-[10px] font-normal text-amber-800 dark:bg-amber-900/20 dark:text-amber-300" title={t.off.markTitle} onClick={() => setList("off")}>
                        OFF
                      </button>
                    )}
                  </p>
                  <p className="truncate text-xs text-stone-500">
                    {food.source === "recipe"
                      ? t.recipes.servingInfo(formatAmount(locale, food.servings[0]?.amount ?? 0), formatNutrient(locale, "energyKcal", ((food.nutrients.energyKcal ?? 0) * (food.servings[0]?.amount ?? 0)) / 100))
                      : [food.source === "own" ? (food.ownerName ? t.nutrition.ownBy(food.ownerName) : t.nutrition.own) : null, food.brand]
                          .filter(Boolean)
                          .join(" · ")}
                  </p>
                </div>
                <span className="shrink-0 text-right text-xs text-stone-500 tabular-nums">
                  {formatNutrient(locale, "energyKcal", food.nutrients.energyKcal)}
                  <br />
                  {t.nutrition.per100(food.unit)}
                </span>
                {food.mine && (food.source === "own" || food.source === "recipe") && (
                  <>
                    <button
                      className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                      aria-label={f.edit}
                      title={f.edit}
                      onClick={() => (food.source === "recipe" ? openRecipe(food.id) : setEditing(food))}
                    >
                      <Icon name="edit" className="size-5" />
                    </button>
                    <button
                      className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                      aria-label={t.common.delete}
                      title={t.common.delete}
                      onClick={async () => {
                        if (await confirm((food.source === "recipe" ? t.recipes : f).confirmDelete(food.name))) remove.mutate(food);
                      }}
                    >
                      <Icon name="delete" className="size-5" />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {remove.error && <p className="text-sm text-red-600">{errorText(t, remove.error)}</p>}
      </section>

      {editing && (
        <Modal title={editing === "new" ? t.nutrition.foodForm.title : f.edit} onClose={() => setEditing(null)}>
          <FoodForm
            food={editing === "new" ? undefined : editing}
            onSaved={() => {
              setEditing(null);
              if (editing === "new") setList("own");
              void refresh();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
