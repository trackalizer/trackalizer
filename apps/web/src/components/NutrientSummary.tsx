import { breakdownByMeal, type BreakdownKey, type DailyTargets, type DiaryEntryDto, type Nutrients } from "@trackalizer/shared";
import { useState, type ReactNode } from "react";
import { useI18n } from "../i18n/index.tsx";
import { formatAmount, formatNutrient } from "../lib/nutrition.ts";
import { Icon } from "./Icon.tsx";

const MACROS = ["protein", "carbs", "fat"] as const;

function Bar({ value, target, thick }: { value: number | null; target: number; thick?: boolean }) {
  const ratio = target > 0 ? (value ?? 0) / target : 0;
  return (
    <span
      className={`block overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700 ${thick ? "h-3" : "h-1"}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={target}
      aria-valuenow={Math.round(value ?? 0)}
    >
      <span
        className={`block h-full rounded-full transition-[width] ${ratio > 1.05 ? "bg-amber-500" : "bg-brand-600"}`}
        style={{ width: `${Math.min(100, ratio * 100)}%` }}
      />
    </span>
  );
}

/**
 * Calories prominent with a wide progress bar, macros small below. Without targets only the
 * values are shown (e.g. the preview when adding a food). With the day's `entries`, calories and
 * each macro open a breakdown by meal and entry.
 */
export function NutrientSummary({
  nutrients,
  targets,
  entries,
}: {
  nutrients: Nutrients | null;
  targets?: DailyTargets | null;
  entries?: DiaryEntryDto[];
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState<BreakdownKey | null>(null);
  // A label that toggles the breakdown when the day's entries are known, plain text otherwise.
  const toggle = (k: BreakdownKey, children: ReactNode, className = "") =>
    entries?.length ? (
      <button
        type="button"
        className={`inline-flex items-center gap-0.5 rounded hover:text-brand-700 dark:hover:text-brand-500 ${className}`}
        aria-expanded={open === k}
        title={t.nutrition.breakdown(t.nutrition.nutrients[k])}
        onClick={() => setOpen(open === k ? null : k)}
      >
        {children}
        <Icon name={open === k ? "expand_less" : "expand_more"} className="size-4" />
      </button>
    ) : (
      <span className={className}>{children}</span>
    );
  const fmt = (k: keyof DailyTargets, v: number | null, withUnit = true) => formatNutrient(locale, k, v, withUnit);
  const kcal = nutrients?.energyKcal ?? null;
  const kcalLeft = targets ? targets.energyKcal - (kcal ?? 0) : null;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          {toggle(
            "energyKcal",
            <span className="tabular-nums">
              <span className="text-3xl font-semibold">{fmt("energyKcal", kcal, false)}</span>{" "}
              <span className="text-sm text-stone-500">
                {targets ? t.goals.of(fmt("energyKcal", targets.energyKcal)) : "kcal"}
              </span>
            </span>,
            "items-baseline",
          )}
          {kcalLeft !== null && (
            <p className={`text-sm tabular-nums ${kcalLeft < 0 ? "text-amber-600" : "text-stone-500"}`}>
              {kcalLeft < 0 ? t.goals.over(fmt("energyKcal", -kcalLeft)) : t.goals.left(fmt("energyKcal", kcalLeft))}
            </p>
          )}
        </div>
        {targets && <Bar value={kcal} target={targets.energyKcal} thick />}
      </div>

      <dl className="grid grid-cols-3 gap-3 text-xs">
        {MACROS.map((k) => {
          const value = nutrients ? nutrients[k] : null;
          return (
            <div key={k} className="space-y-1">
              <dt className="truncate text-stone-500">{toggle(k, t.nutrition.nutrients[k], "max-w-full")}</dt>
              <dd className="tabular-nums">
                <span className="text-sm font-medium">{fmt(k, value, !targets)}</span>
                {targets && <span className="text-stone-500"> / {fmt(k, targets[k])}</span>}
              </dd>
              {targets && (
                <dd>
                  <Bar value={value} target={targets[k]} />
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      {open && entries?.length ? <Breakdown entries={entries} nutrient={open} target={targets ? targets[open] : null} /> : null}
    </div>
  );
}

/** One row per meal (amount, share), folded out: the meal's entries by contribution. */
function Breakdown({ entries, nutrient, target }: { entries: DiaryEntryDto[]; nutrient: BreakdownKey; target: number | null }) {
  const { t, locale } = useI18n();
  const percent = (share: number) => new Intl.NumberFormat(locale, { style: "percent" }).format(share);
  const rows = breakdownByMeal(entries, nutrient, target);
  return (
    <div className="space-y-1 border-t border-stone-200 pt-2 text-sm dark:border-stone-800">
      <p className="flex justify-between text-xs text-stone-500">
        <span>{t.nutrition.nutrients[nutrient]}</span>
        <span>{target ? t.nutrition.breakdownOfTarget : t.nutrition.breakdownOfTotal}</span>
      </p>
      {rows.map((row) => (
        <details key={row.meal} className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-1 [&::-webkit-details-marker]:hidden">
            <span className="text-stone-400 group-open:hidden">
              <Icon name="chevron_right" className="size-4" />
            </span>
            <span className="hidden text-stone-400 group-open:inline">
              <Icon name="expand_more" className="size-4" />
            </span>
            <span className="flex-1 font-medium">{t.nutrition.meals[row.meal]}</span>
            <span className="tabular-nums">{formatNutrient(locale, nutrient, row.value)}</span>
            <span className="w-12 text-right text-stone-500 tabular-nums">{row.share !== null ? percent(row.share) : ""}</span>
          </summary>
          <ul className="mb-1 ml-2 border-l border-stone-200 pl-3 dark:border-stone-800">
            {row.entries.map(({ entry: e, value }) => (
              <li key={e.id} className="flex items-baseline gap-2 py-0.5">
                <span className="min-w-0 flex-1 truncate">
                  {e.name}{" "}
                  <span className="text-xs text-stone-500">
                    {e.kind !== "food"
                      ? t.quick.kinds[e.kind]
                      : e.servingLabel && e.servingCount
                        ? t.nutrition.entryServings(formatAmount(locale, e.servingCount), e.servingLabel)
                        : t.nutrition.entryAmount(formatAmount(locale, e.amount), e.unit)}
                  </span>
                </span>
                <span className="tabular-nums">{formatNutrient(locale, nutrient, value)}</span>
                <span className="w-12" />
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
