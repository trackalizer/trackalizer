import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "../components/Confirm.tsx";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { formatMoney, groupEntries, MEALS, NUTRIENTS, sumCosts, sumNutrients, type DiaryDayDto, type DiaryEntryDto, type Meal } from "@trackalizer/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { CopyMealDialog } from "../components/CopyMealDialog.tsx";
import { SaveDishDialog } from "../components/Dishes.tsx";
import { FoodPicker } from "../components/FoodPicker.tsx";
import { Columns } from "../components/Columns.tsx";
import { Icon } from "../components/Icon.tsx";
import { ManualPriceForm, type PriceTarget } from "../components/ManualPriceForm.tsx";
import { NutrientSummary } from "../components/NutrientSummary.tsx";
import { NutritionTabs } from "../components/NutritionTabs.tsx";
import { QuickEntryForm } from "../components/QuickEntryForm.tsx";
import { Modal } from "../components/Modal.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { addDays, formatAmount, formatNutrient, parseDecimal, today } from "../lib/nutrition.ts";

const MACROS = ["protein", "carbs", "fat"] as const;

export function NutritionPage() {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const search = useSearch({ strict: false }) as { date?: string };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const date = search.date ?? today();
  const [adding, setAdding] = useState<Meal | null>(null);
  const [editing, setEditing] = useState<DiaryEntryDto | null>(null);
  const [copying, setCopying] = useState<Meal | null>(null);
  const [savingDish, setSavingDish] = useState<Meal | null>(null);
  const [pricing, setPricing] = useState<PriceTarget | null>(null);
  const [showMissing, setShowMissing] = useState(false);

  const { data: day, isLoading } = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["diary", date] });
    void queryClient.invalidateQueries({ queryKey: ["foods"] });
  };
  const remove = useMutation({ mutationFn: api.deleteEntry, onSuccess: refresh });
  const removeGroup = useMutation({ mutationFn: api.deleteEntryGroup, onSuccess: refresh });

  const goTo = (d: string) => navigate({ to: "/nutrition", search: d === today() ? {} : { date: d } });
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const dateLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(
    new Date(y, m - 1, d),
  );
  const entries = day?.entries ?? [];
  const money = (cents: number) => formatMoney(Math.round(cents), "EUR", locale);
  const percent = (share: number) => new Intl.NumberFormat(locale, { style: "percent" }).format(share);
  // Foods logged this day that have no price yet (each food once; quick entries never have one)
  const missing = [...new Map(entries.filter((e) => e.kind === "food" && e.foodId && e.cost === null).map((e) => [e.foodId!, e])).values()];

  const entryRow = (e: DiaryEntryDto) => (
    <li key={e.id} className="flex items-center gap-2 py-2 text-sm">
      <button className="min-w-0 flex-1 text-left" aria-label={t.nutrition.editEntry} onClick={() => setEditing(e)}>
        <span className="block truncate font-medium">{e.name}</span>
        <span className="block truncate text-xs text-stone-500">
          {e.kind !== "food"
            ? t.quick.kinds[e.kind]
            : e.servingLabel && e.servingCount
              ? t.nutrition.entryServings(formatAmount(locale, e.servingCount), e.servingLabel)
              : t.nutrition.entryAmount(formatAmount(locale, e.amount), e.unit)}
          {e.brand ? ` · ${e.brand}` : ""}
          {e.cost !== null ? ` · ${money(e.cost)}` : ""}
        </span>
      </button>
      <span className="tabular-nums">{formatNutrient(locale, "energyKcal", e.nutrients.energyKcal)}</span>
      <button className="px-1 text-stone-400 hover:text-red-600" aria-label={t.nutrition.deleteEntry} title={t.nutrition.deleteEntry} onClick={async () => (await confirm(t.nutrition.confirmDeleteEntry(e.name))) && remove.mutate(e.id)}>
        <Icon name="delete" className="size-4" />
      </button>
    </li>
  );
  const totals = day?.totals ?? null;

  return (
    <div className="space-y-6">
      <NutritionTabs />
      <div className="flex items-center gap-2">
        <button className="btn-secondary px-3" aria-label={t.nutrition.previousDay} onClick={() => goTo(addDays(date, -1))}>
          <Icon name="chevron_left" />
        </button>
        <h1 className="flex-1 text-center font-semibold">{dateLabel}</h1>
        {date !== today() && (
          <button className="btn-secondary" onClick={() => goTo(today())}>
            {t.nutrition.today}
          </button>
        )}
        <button className="btn-secondary px-3" aria-label={t.nutrition.nextDay} onClick={() => goTo(addDays(date, 1))}>
          <Icon name="chevron_right" />
        </button>
      </div>

      <div className="card space-y-3">
        <NutrientSummary nutrients={totals} targets={day?.targets.status === "ok" ? day.targets.targets : null} entries={entries} />
        {day && (
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-500">
            <span>{day.targets.status === "missing" ? t.goals.missing[day.targets.reason] : <WeekLine day={day} />}</span>
            <Link
              to="/nutrition/goals"
              className="inline-flex items-center gap-1 font-medium text-brand-700 hover:text-brand-600 dark:text-brand-500"
            >
              <Icon name="flag" className="size-4" />
              {day.targets.status === "missing" ? t.goals.setGoals : t.goals.link}
            </Link>
          </p>
        )}
        {(day?.cost || missing.length > 0) && (
          <div className="space-y-1 text-sm">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <Icon name="payments" className="size-4 self-center text-stone-500" />
              {day?.cost && (
                <span className="font-medium tabular-nums" title={t.nutrition.costHint}>
                  {t.nutrition.cost} {money(day.cost.cents)}
                </span>
              )}
              {day?.cost && day.cost.coverage < 1 && <span className="text-xs text-stone-500">{t.nutrition.costCoverage(percent(day.cost.coverage))}</span>}
              {missing.length > 0 && (
                <button
                  type="button"
                  className="inline-flex items-center text-xs text-brand-700 hover:text-brand-600 dark:text-brand-500"
                  aria-expanded={showMissing}
                  onClick={() => setShowMissing(!showMissing)}
                >
                  {t.nutrition.missingPrices(missing.length)}
                  <Icon name={showMissing ? "expand_less" : "expand_more"} className="size-4" />
                </button>
              )}
            </p>
            {showMissing && missing.length > 0 && (
              <div className="ml-6 space-y-1">
                <p className="text-xs text-stone-500">{t.nutrition.missingPricesHint}</p>
                <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                  {missing.map((e) => (
                    <li key={e.foodId} className="flex items-center gap-2 py-1">
                      <span className="min-w-0 flex-1 truncate">
                        {e.name}
                        {e.brand && <span className="ml-2 text-xs text-stone-500">{e.brand}</span>}
                      </span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:text-brand-600 dark:text-brand-500"
                        onClick={async () => {
                          // The entry does not carry the package; "1 pack" is the quickest when it is known
                          const food = await api.food(e.foodId!).catch(() => null);
                          setPricing({ kind: "food", id: e.foodId!, name: e.name, unit: e.unit, packageAmount: food?.packageAmount ?? null });
                        }}
                      >
                        <Icon name="add" className="size-4" />
                        {t.receipts.addPrice}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer text-stone-500">{t.nutrition.details}</summary>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {NUTRIENTS.map((n) => (
              <div key={n.key} className="contents">
                <dt className={n.key === "saturatedFat" || n.key === "sugar" ? "pl-3 text-stone-500" : ""}>
                  {t.nutrition.nutrients[n.key]}
                </dt>
                <dd className="text-right tabular-nums">{formatNutrient(locale, n.key, totals ? totals[n.key] : null)}</dd>
              </div>
            ))}
          </dl>
        </details>
      </div>

      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : (
        <Columns gap="gap-4">
          {MEALS.map((meal) => {
            const items = entries.filter((e) => e.meal === meal);
            const sums = sumNutrients(items.map((e) => e.nutrients));
            const kcal = sums.energyKcal;
            const cost = sumCosts(items.map((e) => ({ cost: e.cost, energyKcal: e.nutrients.energyKcal })));
            return (
              <section key={meal} className="card">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-semibold">{t.nutrition.meals[meal]}</h2>
                    {items.length > 0 && (
                      <p className="text-xs text-stone-500 tabular-nums">
                        {MACROS.map((k) => `${t.nutrition.macroShort[k]} ${formatNutrient(locale, k, sums[k] === null ? null : Math.round(sums[k]), false)}`).join(" · ")}
                      </p>
                    )}
                  </div>
                  <span className="flex items-center gap-1">
                    <span className="text-sm text-stone-500 tabular-nums">
                      {items.length ? formatNutrient(locale, "energyKcal", kcal) : ""}
                      {cost ? ` · ${money(cost.cents)}` : ""}
                    </span>
                    {items.length > 0 && (
                      <button
                        className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                        aria-label={t.dishes.saveTitle(t.nutrition.meals[meal])}
                        title={t.dishes.saveTitle(t.nutrition.meals[meal])}
                        onClick={() => setSavingDish(meal)}
                      >
                        <Icon name="bookmark_add" className="size-4" />
                      </button>
                    )}
                    <button
                      className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-stone-100"
                      aria-label={t.copy.title(t.nutrition.meals[meal])}
                      title={t.copy.title(t.nutrition.meals[meal])}
                      onClick={() => setCopying(meal)}
                    >
                      <Icon name="content_copy" className="size-4" />
                    </button>
                  </span>
                </div>
                {items.length === 0 ? (
                  <p className="py-2 text-sm text-stone-500">{t.nutrition.emptyMeal}</p>
                ) : (
                  <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                    {groupEntries(items).map((row) =>
                      row.kind === "group" ? (
                        <li key={row.id} className="py-2 text-sm">
                          <div className="flex items-center gap-2">
                            <Icon name="bookmark" className="size-4 shrink-0 text-brand-700 dark:text-brand-500" />
                            {/* Marked as a dish: its name is often the same as one of its parts */}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{row.name}</span>
                              <span className="block text-xs text-stone-500">{t.dishes.groupInfo(row.entries.length)}</span>
                            </span>
                            <span className="tabular-nums">
                              {formatNutrient(locale, "energyKcal", sumNutrients(row.entries.map((e) => e.nutrients)).energyKcal)}
                            </span>
                            <button
                              className="px-1 text-stone-400 hover:text-red-600"
                              aria-label={t.dishes.deleteGroup(row.name)}
                              title={t.dishes.deleteGroup(row.name)}
                              onClick={async () => (await confirm(t.dishes.confirmDeleteGroup(row.name, row.entries.length))) && removeGroup.mutate(row.id)}
                            >
                              <Icon name="delete" className="size-4" />
                            </button>
                          </div>
                          <ul className="mt-1 ml-2 border-l border-stone-200 pl-3 dark:border-stone-800">
                            {row.entries.map((e) => entryRow(e))}
                          </ul>
                        </li>
                      ) : (
                        entryRow(row.entry)
                      ),
                    )}
                  </ul>
                )}
                <button
                  className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-500"
                  onClick={() => setAdding(meal)}
                >
                  <Icon name="add" className="size-4" />
                  {t.nutrition.add}
                </button>
              </section>
            );
          })}
        </Columns>
      )}

      {adding && (
        <Modal title={t.nutrition.addTo(t.nutrition.meals[adding])} onClose={() => setAdding(null)}>
          <FoodPicker date={date} meal={adding} onAdded={refresh} onClose={() => setAdding(null)} />
        </Modal>
      )}
      {editing && (
        <Modal title={t.nutrition.editEntry} onClose={() => setEditing(null)}>
          {editing.kind === "food" ? (
            <EntryEditor
              entry={editing}
              onDone={() => {
                setEditing(null);
                refresh();
              }}
            />
          ) : (
            <QuickEntryForm
              date={date}
              meal={editing.meal}
              entry={editing}
              onDone={() => {
                setEditing(null);
                refresh();
              }}
            />
          )}
        </Modal>
      )}
      {savingDish && (
        <Modal title={t.dishes.saveTitle(t.nutrition.meals[savingDish])} onClose={() => setSavingDish(null)}>
          <SaveDishDialog entries={entries.filter((e) => e.meal === savingDish)} onDone={() => setSavingDish(null)} />
        </Modal>
      )}
      {pricing && (
        <Modal title={t.receipts.addPrice} onClose={() => setPricing(null)}>
          <ManualPriceForm target={pricing} onSaved={() => setPricing(null)} />
        </Modal>
      )}
      {copying && (
        <Modal title={t.copy.title(t.nutrition.meals[copying])} onClose={() => setCopying(null)}>
          <CopyMealDialog
            date={date}
            meal={copying}
            onDone={() => {
              setCopying(null);
              refresh();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

/** Changes amount and meal of an entry; servings stay servings. */
function EntryEditor({ entry, onDone }: { entry: DiaryEntryDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const perServing = entry.servingLabel && entry.servingCount ? entry.amount / entry.servingCount : null;
  const [value, setValue] = useState(formatAmount(locale, perServing ? entry.servingCount! : entry.amount));
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const update = useMutation({ mutationFn: () => api.updateEntry(entry.id, input()), onSuccess: onDone });

  const parsed = parseDecimal(value);
  const amount = parsed === null ? null : perServing ? parsed * perServing : parsed;
  const scale = amount && amount > 0 ? amount / entry.amount : null;
  const preview = scale
    ? (Object.fromEntries(
        Object.entries(entry.nutrients).map(([k, v]) => [k, v === null ? null : v * scale]),
      ) as DiaryEntryDto["nutrients"])
    : null;

  function input() {
    return { meal, amount: amount!, servingCount: perServing ? parsed : null, servingLabel: perServing ? entry.servingLabel : null };
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (amount && amount > 0) update.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <p className="font-medium">{entry.name}</p>
        {entry.brand && <p className="text-sm text-stone-500">{entry.brand}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="edit-amount">
            {perServing ? `${t.nutrition.servings} · ${entry.servingLabel}` : `${t.nutrition.amount} (${entry.unit})`}
          </label>
          <input id="edit-amount" className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus required />
        </div>
        <div>
          <label className="label" htmlFor="edit-meal">{t.nutrition.meal}</label>
          <select id="edit-meal" className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
            {MEALS.map((m) => (
              <option key={m} value={m}>{t.nutrition.meals[m]}</option>
            ))}
          </select>
        </div>
      </div>
      <NutrientSummary nutrients={preview} />
      {update.error && <p className="text-sm text-red-600">{errorText(t, update.error)}</p>}
      <button className="btn-primary w-full" disabled={update.isPending || !amount || amount <= 0}>{t.common.save}</button>
    </form>
  );
}

/**
 * The day's place in its week: with a weekend extra which part of the split it is, and from
 * Tuesday on what was eaten so far against the plan and the day's budget for the week's target.
 */
function WeekLine({ day }: { day: DiaryDayDto }) {
  const { t, locale } = useI18n();
  const w = t.nutrition.week;
  const n = new Intl.NumberFormat(locale);
  const split = day.targets.status === "ok" ? day.targets.split : null;
  const week = day.week;
  const parts: ReactNode[] = [];
  if (split) parts.push(<span key="split" className={split.belowBmr ? "text-amber-600" : ""}>{split.weekend ? w.weekend(n.format(split.extra)) : w.weekday(n.format(Math.round((2 * split.extra) / 5)))}</span>);
  if (week && week.plannedBefore > 0) {
    const diff = week.eatenBefore - week.plannedBefore;
    parts.push(<span key="so-far" className="tabular-nums">{w.soFar(n.format(week.eatenBefore), n.format(week.plannedBefore), `${diff > 0 ? "+" : ""}${n.format(diff)}`)}</span>);
    parts.push(<span key="budget" className="font-medium text-stone-700 tabular-nums dark:text-stone-300">{w.budget(n.format(week.budget))}</span>);
  }
  return parts.length ? <span className="flex flex-wrap gap-x-3">{parts}</span> : null;
}
