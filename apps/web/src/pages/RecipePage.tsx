import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "../components/Confirm.tsx";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { calculateRecipe, costOf, formatMoney, type FoodDto, type RecipeDto } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { FoodSearch } from "../components/FoodPicker.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { NutrientSummary } from "../components/NutrientSummary.tsx";
import { NutritionTabs } from "../components/NutritionTabs.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/nutrition.ts";

/** Create (`/nutrition/recipes/new`) or edit a recipe. */
export function RecipePage() {
  const { t } = useI18n();
  const { id } = useParams({ strict: false }) as { id: string };
  const isNew = id === "new";
  const { data, isLoading, error } = useQuery({ queryKey: ["recipe", id], queryFn: () => api.recipe(id), enabled: !isNew });

  return (
    <div className="space-y-6">
      <NutritionTabs />
      <Link
        to="/nutrition/foods"
        search={{ list: "recipes" }}
        className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
      >
        <Icon name="arrow_back" className="size-4" />
        {t.recipes.back}
      </Link>
      {isNew ? (
        <RecipeForm />
      ) : isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : data ? (
        <RecipeForm recipe={data} />
      ) : (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      )}
    </div>
  );
}

interface Row {
  key: string;
  food: FoodDto;
  amount: string;
}

let rowKey = 0;
const nextKey = () => `row-${++rowKey}`;

function RecipeForm({ recipe }: { recipe?: RecipeDto }) {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const r = t.recipes;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState(recipe?.food.name ?? "");
  const [servings, setServings] = useState(recipe ? formatAmount(locale, recipe.servings) : "2");
  const [cookedWeight, setCookedWeight] = useState(recipe?.cookedWeight ? formatAmount(locale, recipe.cookedWeight) : "");
  const [rows, setRows] = useState<Row[]>(
    () => recipe?.ingredients.map((i) => ({ key: nextKey(), food: i.food, amount: formatAmount(locale, i.amount) })) ?? [],
  );
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");

  const servingCount = parseDecimal(servings);
  const valid = rows.filter((row) => (parseDecimal(row.amount) ?? 0) > 0);
  const totals =
    valid.length && servingCount && servingCount > 0
      ? calculateRecipe(
          valid.map((row) => ({ nutrients: row.food.nutrients, amount: parseDecimal(row.amount)! })),
          servingCount,
          parseDecimal(cookedWeight),
        )
      : null;
  // Prices per 100 g of the saved ingredients (from the receipts) give a live cost while editing.
  const prices = new Map(recipe?.ingredients.filter((i) => i.cost !== null && i.amount > 0).map((i) => [i.food.id, (i.cost! * 100) / i.amount]) ?? []);
  const priced = valid.filter((row) => prices.has(row.food.id));
  const cost =
    totals && priced.length
      ? {
          total: priced.reduce((a, row) => a + costOf(prices.get(row.food.id)!, parseDecimal(row.amount)!), 0),
          unpriced: [...new Set(valid.filter((row) => !prices.has(row.food.id)).map((row) => row.food.name))],
        }
      : null;

  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ["foods"] });
    await queryClient.invalidateQueries({ queryKey: ["recipe"] });
    await navigate({ to: "/nutrition/foods", search: { list: "recipes" } });
  };
  const save = useMutation({
    mutationFn: () => {
      const input = {
        name,
        servings: servingCount ?? 0,
        cookedWeight: parseDecimal(cookedWeight),
        ingredients: rows.map((row) => ({ foodId: row.food.id, amount: parseDecimal(row.amount) ?? 0 })),
      };
      return recipe ? api.updateRecipe(recipe.food.id, input) : api.createRecipe(input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteRecipe(recipe!.food.id), onSuccess: done });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  function addIngredient(food: FoodDto) {
    setRows([...rows, { key: nextKey(), food, amount: formatAmount(locale, food.servings[0]?.amount ?? 100) }]);
    setPicking(false);
    setQuery("");
  }

  const kcalOf = (row: Row) => {
    const amount = parseDecimal(row.amount);
    const per100 = row.food.nutrients.energyKcal;
    return amount && per100 !== null ? formatNutrient(locale, "energyKcal", (per100 * amount) / 100) : "–";
  };

  // The ingredient dialog lives outside the form: the search brings its own <form>.
  return (
    <>
    <form onSubmit={onSubmit} className="mx-auto max-w-2xl space-y-6">
      <section className="card space-y-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="menu_book" className="size-5 text-brand-700 dark:text-brand-500" />
          {recipe ? r.edit : r.create}
        </h2>
        <div>
          <label className="label" htmlFor="recipe-name">{r.name}</label>
          <input id="recipe-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus={!recipe} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="recipe-servings">{r.servings}</label>
            <input id="recipe-servings" className="input" inputMode="decimal" value={servings} onChange={(e) => setServings(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="recipe-weight">{r.cookedWeight}</label>
            <input
              id="recipe-weight"
              className="input"
              inputMode="decimal"
              placeholder={totals ? formatAmount(locale, totals.rawWeight) : ""}
              value={cookedWeight}
              onChange={(e) => setCookedWeight(e.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-stone-500">{r.cookedWeightHint}</p>
      </section>

      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="grocery" className="size-5 text-brand-700 dark:text-brand-500" />
          {r.ingredients}
        </h2>
        {rows.length === 0 ? (
          <p className="text-sm text-stone-500">{r.noIngredients}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {rows.map((row, index) => (
              <li key={row.key} className="flex items-center gap-2 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{row.food.name}</p>
                  {row.food.brand && <p className="truncate text-xs text-stone-500">{row.food.brand}</p>}
                </div>
                <input
                  className="input w-20 text-right"
                  inputMode="decimal"
                  aria-label={`${t.nutrition.amount} ${row.food.name}`}
                  value={row.amount}
                  onChange={(e) => setRows(rows.map((x, i) => (i === index ? { ...x, amount: e.target.value } : x)))}
                  required
                />
                <span className="w-6 text-stone-500">{row.food.unit}</span>
                <span className="w-16 text-right text-xs text-stone-500 tabular-nums">
                  {kcalOf(row)}
                  {prices.has(row.food.id) && (parseDecimal(row.amount) ?? 0) > 0 && (
                    <span className="block">{formatMoney(Math.round(costOf(prices.get(row.food.id)!, parseDecimal(row.amount)!)), "EUR", locale)}</span>
                  )}
                </span>
                <button
                  type="button"
                  className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                  aria-label={r.removeIngredient}
                  title={r.removeIngredient}
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  <Icon name="delete" className="size-5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn-secondary" onClick={() => setPicking(true)}>
          <Icon name="add" className="size-4" />
          {r.addIngredient}
        </button>
      </section>

      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="calculate" className="size-5 text-brand-700 dark:text-brand-500" />
          {r.perServing}
        </h2>
        <NutrientSummary nutrients={totals?.perServing ?? null} />
        {totals && (
          <p className="text-xs text-stone-500 tabular-nums">
            {r.summary(
              formatAmount(locale, Math.round(totals.servingAmount)),
              formatNutrient(locale, "energyKcal", totals.per100.energyKcal),
              formatAmount(locale, Math.round(totals.weight)),
            )}
          </p>
        )}
        {cost && servingCount && (
          <div className="text-sm" title={t.nutrition.costHint}>
            <p className="flex items-center gap-2 tabular-nums">
              <Icon name="payments" className="size-4 text-stone-500" />
              {r.cost(formatMoney(Math.round(cost.total / servingCount), "EUR", locale), formatMoney(Math.round(cost.total), "EUR", locale))}
            </p>
            {cost.unpriced.length > 0 && <p className="text-xs text-stone-500">{r.costUnpriced(cost.unpriced.join(", "))}</p>}
          </div>
        )}
      </section>

      {recipe && <p className="text-xs text-stone-500">{r.changeHint}</p>}
      {(save.error || remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
      <div className="flex gap-3">
        <button className="btn-primary flex-1" disabled={save.isPending || !totals}>{t.common.save}</button>
        {recipe && (
          <button
            type="button"
            className="btn-secondary text-red-600"
            disabled={remove.isPending}
            onClick={async () => {
              if (await confirm(r.confirmDelete(recipe.food.name))) remove.mutate();
            }}
          >
            <Icon name="delete" className="size-4" />
            {t.common.delete}
          </button>
        )}
      </div>
    </form>
    {picking && (
      <Modal title={r.addIngredient} onClose={() => setPicking(false)}>
        <FoodSearch query={query} setQuery={setQuery} onPick={addIngredient} noRecipes />
      </Modal>
    )}
    </>
  );
}
