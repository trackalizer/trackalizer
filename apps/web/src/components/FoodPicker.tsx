import { useMutation, useQuery } from "@tanstack/react-query";
import { scaleNutrients, servingChoices, type DiaryEntryDto, type DishDto, type FoodDto, type Meal } from "@trackalizer/shared";
import { useEffect, useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api, ApiError } from "../lib/api.ts";
import { formatAmount, formatNutrient, parseDecimal } from "../lib/nutrition.ts";
import { AiEstimateForm, useAiAvailable } from "./AiEstimateForm.tsx";
import { DishList, DishLogForm } from "./Dishes.tsx";
import { FavoriteButton } from "./FavoriteButton.tsx";
import { FoodForm } from "./FoodForm.tsx";
import { Icon } from "./Icon.tsx";
import { NutrientSummary } from "./NutrientSummary.tsx";
import { QuickEntryForm } from "./QuickEntryForm.tsx";
import { Segmented } from "./Segmented.tsx";

/** Lists shown in the picker without a search term. */
const PICKER_LISTS = ["recent", "favorites", "recipes", "dishes"] as const;
type FoodListKey = (typeof PICKER_LISTS)[number];

const isBarcode = (q: string) => /^\d{8,14}$/.test(q);

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

/**
 * Adds foods to a meal: search (own foods and cache while typing, Open Food Facts on request,
 * barcodes directly), create an own food or log a quick entry; then choose the amount. The dialog
 * stays open after adding, so several foods can be added in a row.
 */
export function FoodPicker({
  date,
  meal,
  onAdded,
  onClose,
}: {
  date: string;
  meal: Meal;
  onAdded: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<
    | { kind: "search" }
    | { kind: "create" }
    | { kind: "quick" }
    | { kind: "estimate" }
    | { kind: "amount"; food: FoodDto }
    | { kind: "dish"; dish: DishDto }
  >({
    kind: "search",
  });
  const [query, setQuery] = useState("");
  const [added, setAdded] = useState<DiaryEntryDto[]>([]);
  const { t, locale } = useI18n();
  const aiAvailable = useAiAvailable();

  const done = (...entries: DiaryEntryDto[]) => {
    setAdded([...added, ...entries]);
    setQuery("");
    setStep({ kind: "search" });
    onAdded();
  };

  if (step.kind === "quick") {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => setStep({ kind: "search" })} />
        <QuickEntryForm date={date} meal={meal} onDone={done} />
      </div>
    );
  }

  if (step.kind === "estimate") {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => setStep({ kind: "search" })} />
        <AiEstimateForm date={date} meal={meal} onDone={(entries) => done(...entries)} />
      </div>
    );
  }

  if (step.kind === "dish") {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => setStep({ kind: "search" })} />
        <DishLogForm date={date} meal={meal} dish={step.dish} onDone={(entries) => done(...entries)} />
      </div>
    );
  }

  if (step.kind === "create") {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => setStep({ kind: "search" })} />
        <FoodForm
          initial={isBarcode(query.trim()) ? { barcode: query.trim() } : { name: query.trim() }}
          onSaved={(food) => setStep({ kind: "amount", food })}
        />
      </div>
    );
  }
  if (step.kind === "amount") {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => setStep({ kind: "search" })} />
        <AmountForm date={date} meal={meal} food={step.food} onDone={done} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {added.length > 0 && (
        <div className="space-y-2 rounded-lg bg-brand-600/10 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-brand-700 dark:text-brand-500">
            <Icon name="check_circle" className="size-4" />
            {t.picker.added(added.length)}
          </p>
          <ul className="space-y-0.5 text-stone-600 dark:text-stone-300">
            {added.map((e) => (
              <li key={e.id} className="flex justify-between gap-3">
                <span className="truncate">{e.name}</span>
                <span className="shrink-0 tabular-nums">{formatNutrient(locale, "energyKcal", e.nutrients.energyKcal)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <FoodSearch
        query={query}
        setQuery={setQuery}
        onPick={(food) => setStep({ kind: "amount", food })}
        onPickDish={(dish) => setStep({ kind: "dish", dish })}
      />
      <div className={`grid gap-2 ${aiAvailable ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {aiAvailable && (
          <button className="btn-secondary" onClick={() => setStep({ kind: "estimate" })}>
            <Icon name="wand_stars" className="size-4" />
            {t.estimate.title}
          </button>
        )}
        <button className="btn-secondary" onClick={() => setStep({ kind: "quick" })}>
          <Icon name="bolt" className="size-4" />
          {t.quick.title}
        </button>
        <button className="btn-secondary" onClick={() => setStep({ kind: "create" })}>
          <Icon name="add" className="size-4" />
          {t.nutrition.createFood}
        </button>
      </div>
      {added.length > 0 && (
        <button className="btn-primary w-full" onClick={onClose}>
          <Icon name="check" className="size-4" />
          {t.picker.done}
        </button>
      )}
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={onClick}>
      <Icon name="arrow_back" className="size-4" />
      {t.nutrition.back}
    </button>
  );
}

/**
 * Search over own foods, cache, Open Food Facts and barcodes. `noRecipes` hides recipes (for
 * picking recipe ingredients – recipes are not nested). With `onPickDish` saved dishes are offered
 * too (own list, and matching ones while typing).
 */
export function FoodSearch({
  query,
  setQuery,
  onPick,
  onPickDish,
  noRecipes = false,
}: {
  query: string;
  setQuery: (q: string) => void;
  onPick: (food: FoodDto) => void;
  onPickDish?: (dish: DishDto) => void;
  noRecipes?: boolean;
}) {
  const { t, lang } = useI18n();
  const q = useDebounced(query.trim(), 250);

  const lists = PICKER_LISTS.filter((l) => !(noRecipes && l === "recipes") && !(!onPickDish && l === "dishes"));
  const [list, setList] = useState<FoodListKey>("recent");
  const showDishes = !!onPickDish && (!!q || list === "dishes");
  const dishes = useQuery({ queryKey: ["dishes", q], queryFn: () => api.dishes(q), enabled: showDishes });
  const dishList = showDishes ? (dishes.data ?? []) : [];
  const local = useQuery({
    queryKey: ["foods", q, q ? "search" : list],
    queryFn: () => api.searchFoods(q, list === "dishes" ? "recent" : list),
    select: (foods) => (noRecipes ? foods.filter((f) => f.source !== "recipe") : foods),
    enabled: !!q || list !== "dishes",
  });
  const barcode = useQuery({
    queryKey: ["foods", "barcode", q, lang],
    queryFn: () => api.foodByBarcode(q, lang),
    enabled: isBarcode(q),
    retry: false,
  });
  const off = useMutation({ mutationFn: (term: string) => api.searchOpenFoodFacts(term, lang) });

  // Results of Open Food Facts only count for the term they were searched with.
  // Products already listed from the local cache are not repeated.
  const localIds = new Set(local.data?.map((f) => f.id));
  const offData = off.variables === query.trim() ? off.data?.filter((f) => !localIds.has(f.id)) : undefined;
  const offError = off.variables === query.trim() ? off.error : null;
  const searchOff = () => {
    const term = query.trim();
    if (term.length >= 2 && !isBarcode(term)) off.mutate(term);
  };

  const barcodeMissing = barcode.error instanceof ApiError && barcode.error.status === 404;

  return (
    <div className="space-y-4">
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          searchOff();
        }}
      >
        <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
        <input
          className="input pl-9"
          type="search"
          placeholder={t.nutrition.searchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </form>

      {isBarcode(q) ? (
        barcode.isFetching ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : barcode.data ? (
          <FoodList foods={[barcode.data]} onPick={onPick} />
        ) : barcodeMissing ? (
          <p className="text-sm text-stone-500">{t.nutrition.barcodeNotFound}</p>
        ) : barcode.error ? (
          <p className="text-sm text-red-600">{errorText(t, barcode.error)}</p>
        ) : null
      ) : (
        <>
          <div>
            {!q && (
              <div className="mb-2">
                <Segmented
                  value={list}
                  options={lists.map((l) => ({ value: l, label: t.foods.lists[l] }))}
                  onChange={setList}
                />
              </div>
            )}
            {!q && list === "dishes" ? (
              dishes.isLoading ? (
                <p className="text-sm text-stone-500">{t.common.loading}</p>
              ) : dishList.length ? (
                <DishList dishes={dishList} onPick={onPickDish!} />
              ) : (
                <p className="text-sm text-stone-500">{t.foods.emptyLists.dishes}</p>
              )
            ) : (
              <>
                {q && onPickDish && dishList.length > 0 && <DishList dishes={dishList} onPick={onPickDish} />}
                {local.isLoading ? (
                  <p className="text-sm text-stone-500">{t.common.loading}</p>
                ) : local.data?.length ? (
                  <FoodList foods={local.data} onPick={onPick} />
                ) : (
                  dishList.length === 0 && (
                    <p className="text-sm text-stone-500">{q ? t.nutrition.noLocalResults : t.foods.emptyLists[list]}</p>
                  )
                )}
              </>
            )}
          </div>

          {query.trim().length >= 2 && (
            <div>
              {offData ? (
                <>
                  <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-stone-500">{t.nutrition.offResults}</h3>
                  {offData.length ? (
                    <FoodList foods={offData} onPick={onPick} />
                  ) : (
                    <p className="text-sm text-stone-500">{t.nutrition.noOffResults}</p>
                  )}
                  <p className="mt-2 text-xs text-stone-400">{t.nutrition.attribution}</p>
                </>
              ) : (
                <button className="btn-secondary w-full" disabled={off.isPending && off.variables === query.trim()} onClick={searchOff}>
                  <Icon name="search" className="size-4" />
                  {off.isPending && off.variables === query.trim() ? t.nutrition.searchingOff : t.nutrition.searchOff}
                </button>
              )}
              {offError && <p className="mt-2 text-sm text-red-600">{errorText(t, offError)}</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function FoodList({ foods, onPick }: { foods: FoodDto[]; onPick: (food: FoodDto) => void }) {
  const { t, locale } = useI18n();
  return (
    <ul className="divide-y divide-stone-200 dark:divide-stone-800">
      {foods.map((food) => (
        <li key={food.id}>
          <button
            className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/50"
            onClick={() => onPick(food)}
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1 truncate font-medium">
                {food.favorite && <Icon name="star_fill" className="size-3.5 shrink-0 text-amber-500" />}
                <span className="truncate">{food.name}</span>
              </span>
              <span className="block truncate text-xs text-stone-500">
                {[
                  food.source === "own" ? (food.ownerName ? t.nutrition.ownBy(food.ownerName) : t.nutrition.own) : food.source === "recipe" ? t.recipes.recipe : null,
                  food.brand,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span className="shrink-0 text-right text-xs text-stone-500 tabular-nums">
              {formatNutrient(locale, "energyKcal", food.nutrients.energyKcal)}
              <br />
              {t.nutrition.per100(food.unit)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Amount in g/ml or as a number of servings; shows the resulting nutrients. */
function AmountForm({ date, meal, food, onDone }: { date: string; meal: Meal; food: FoodDto; onDone: (entry: DiaryEntryDto) => void }) {
  const { t, locale } = useI18n();
  const choices = servingChoices(food, t.nutrition.pack);
  // "" = amount in the food's unit, otherwise the index of a serving (real servings first)
  const [mode, setMode] = useState(food.servings.length ? "0" : "");
  const [value, setValue] = useState(food.servings.length ? "1" : "100");
  // only the entry: onSuccess also gets the variables, which the variadic done() would add as entries
  const create = useMutation({ mutationFn: api.createEntry, onSuccess: (entry) => onDone(entry) });

  const serving = mode === "" ? null : choices[Number(mode)]!;
  const count = parseDecimal(value);
  const amount = count === null ? null : serving ? count * serving.amount : count;
  const preview = amount ? scaleNutrients(food.nutrients, amount) : null;
  const servingName = (s: { label: string | null; amount: number }) =>
    `${s.label ?? t.nutrition.serving} (${formatAmount(locale, s.amount)} ${food.unit})`;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!amount || amount <= 0) return;
    create.mutate({
      date,
      meal,
      foodId: food.id,
      amount,
      servingLabel: serving ? servingName(serving) : null,
      servingCount: serving ? count : null,
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{food.name}</p>
          {food.brand && <p className="text-sm text-stone-500">{food.brand}</p>}
        </div>
        <FavoriteButton food={food} />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div>
          <label className="label" htmlFor="entry-amount">{serving ? t.nutrition.servings : t.nutrition.amount}</label>
          <input
            id="entry-amount"
            className="input"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="entry-unit">&nbsp;</label>
          <select
            id="entry-unit"
            className="input"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setValue(e.target.value === "" ? "100" : "1");
            }}
          >
            <option value="">{food.unit}</option>
            {choices.map((s, i) => (
              <option key={i} value={String(i)}>{servingName(s)}</option>
            ))}
          </select>
        </div>
      </div>

      <NutrientSummary nutrients={preview} />

      {create.error && <p className="text-sm text-red-600">{errorText(t, create.error)}</p>}
      <button className="btn-primary w-full" disabled={create.isPending || !amount || amount <= 0}>
        {t.nutrition.add}
      </button>
      {food.source === "off" && <p className="text-center text-xs text-stone-400">{t.nutrition.attribution}</p>}
    </form>
  );
}
