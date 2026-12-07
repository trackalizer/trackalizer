import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ABOVE_MAINTENANCE_KCAL, balanceMismatch, formatMoney, INSIGHT_WEEKS, type BudgetCategoryDto, type InsightsDto, type InsightWeeks } from "@trackalizer/shared";
import { useState } from "react";
import { LineChart } from "../components/LineChart.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";

const insightsQuery = (weeks: InsightWeeks) => ({ queryKey: ["insights", weeks], queryFn: () => api.insights(weeks) });

/** Noon of a day in ms, so a week's point sits on its Monday in the charts. */
const noon = (day: string) => Date.parse(`${day}T12:00:00`);

/**
 * Insights: intake and weight side by side over whole weeks – tiles (average intake, weight
 * change, maintenance level from the data, the goals' balance against the scale), weekly
 * calories above the weekly weight, and calories per weekday.
 */
export function InsightsPage() {
  const { t } = useI18n();
  const s = t.insights;
  const [weeks, setWeeks] = useState<InsightWeeks>(8);
  const { data, isLoading } = useQuery(insightsQuery(weeks));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{s.title}</h1>
        <Segmented
          value={String(weeks)}
          options={INSIGHT_WEEKS.map((w) => ({ value: String(w), label: s.weeks[w] }))}
          onChange={(v) => setWeeks(Number(v) as InsightWeeks)}
        />
      </div>
      {isLoading || !data ? (
        <div className="card text-sm text-stone-500">{t.common.loading}</div>
      ) : data.intake.loggedDays === 0 && !data.weight.end ? (
        <div className="card text-sm text-stone-500">{s.empty}</div>
      ) : (
        <>
          <Tiles data={data} />
          <KcalWeightCard data={data} />
          <WeekdaysCard data={data} />
          <div className="grid gap-6 lg:grid-cols-2">
            <ActivityCard data={data} />
            <FoodCostCard data={data} />
            <CashCard data={data} />
            <FuelCard data={data} />
          </div>
        </>
      )}
    </div>
  );
}

function Tiles({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const n = new Intl.NumberFormat(locale);
  const kg = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const kg1 = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const m = data.maintenance;
  const off = balanceMismatch(data.balance);
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <div className="card">
        <p className="text-sm text-stone-500">{s.intake}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums sm:text-3xl">{data.intake.average !== null ? `${n.format(data.intake.average)} kcal` : "–"}</p>
        <p className="mt-1 text-xs text-stone-500">
          {s.perDay(data.intake.loggedDays)}
          {data.intake.target !== null && ` · ${s.target(n.format(data.intake.target))}`}
        </p>
      </div>
      <div className="card">
        <p className="text-sm text-stone-500">{s.weight}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums sm:text-3xl">{data.weight.change !== null ? `${kg.format(data.weight.change)} kg` : "–"}</p>
        <p className="mt-1 text-xs text-stone-500">
          {data.weight.start && data.weight.end ? s.weightRange(kg1.format(data.weight.start.kg), kg1.format(data.weight.end.kg)) : s.noWeight}
        </p>
      </div>
      <div className="card">
        <p className="text-sm text-stone-500">{s.maintenance}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums sm:text-3xl">{m.status === "ok" ? `≈ ${n.format(m.tdee)} kcal` : "–"}</p>
        <p className="mt-1 text-xs text-stone-500">{m.status === "ok" ? s.maintenanceHint : (s.maintenanceMissing[m.reason] ?? "")}</p>
      </div>
      <div className={`card ${off ? "bg-amber-50 dark:bg-amber-950/40" : ""}`}>
        <p className={`text-sm ${off ? "text-amber-800 dark:text-amber-300" : "text-stone-500"}`}>{s.balance}</p>
        <p className={`mt-1 text-xl font-semibold tabular-nums sm:text-3xl ${off ? "text-amber-800 dark:text-amber-300" : ""}`}>
          {data.balance && data.balance.measuredKg !== null ? s.balanceValue(kg.format(data.balance.expectedKg), kg.format(data.balance.measuredKg)) : "–"}
        </p>
        <p className={`mt-1 text-xs ${off ? "text-amber-800 dark:text-amber-300" : "text-stone-500"}`}>
          {!data.balance ? s.balanceNone : off ? s.balanceOff : s.balanceOk}
        </p>
      </div>
    </div>
  );
}

/** Weekly average intake and the weekly weight as two lines on the same weeks (one scale each). */
function KcalWeightCard({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const n = new Intl.NumberFormat(locale);
  const kcal = data.weekList.flatMap((w) => (w.intakeAverage !== null ? [{ t: noon(w.start), v: w.intakeAverage, id: w.start }] : []));
  const weight = data.weekList.flatMap((w) => (w.weight !== null ? [{ t: noon(w.start), v: w.weight, id: w.start }] : []));
  const m = data.maintenance;
  const counted = data.weekList.filter((w) => w.intakeAverage !== null);
  const above = m.status === "ok" ? counted.filter((w) => w.intakeAverage! > m.tdee + ABOVE_MAINTENANCE_KCAL).length : 0;
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="font-semibold">{s.kcalWeight}</h2>
        <p className="text-sm text-stone-500">{s.kcalWeightHint}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-sm font-medium">{s.weeklyKcal}</p>
          <LineChart points={kcal} unit="kcal" precision={0} locale={locale} height={180} daily />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">{s.weeklyWeight}</p>
          <LineChart points={weight} unit="kg" precision={1} locale={locale} height={180} daily />
        </div>
      </div>
      {m.status === "ok" && counted.length > 1 && <p className="text-sm text-stone-600 dark:text-stone-400">{s.aboveWeeks(above, counted.length, `${n.format(m.tdee)} kcal`)}</p>}
    </section>
  );
}

/** Average intake per weekday as horizontal bars, the highest one in the brand colour. */
function WeekdaysCard({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const n = new Intl.NumberFormat(locale);
  const values = data.weekdays.map((d) => d.average ?? 0);
  const max = Math.max(...values, 1);
  const top = Math.max(...values);
  const target = data.intake.target;
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="font-semibold">{s.weekdays}</h2>
        <p className="text-sm text-stone-500">
          {s.weekdaysHint}
          {target !== null && ` · ${s.target(`${n.format(target)} kcal`)}`}
        </p>
      </div>
      <div className="space-y-2">
        {data.weekdays.map((d) => (
          <div key={d.weekday} className="grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-3 text-sm">
            <span>{s.weekdayNames[d.weekday]}</span>
            <div className="relative h-4 rounded bg-stone-100 dark:bg-stone-800">
              {d.average !== null && (
                <div
                  className={`h-4 rounded ${d.average === top ? "bg-brand-600" : "bg-stone-400 dark:bg-stone-600"}`}
                  style={{ width: `${(d.average / max) * 100}%` }}
                  title={s.days(d.days)}
                />
              )}
              {target !== null && <div className="absolute inset-y-[-3px] w-0.5 bg-stone-900 dark:bg-stone-100" style={{ left: `${Math.min(100, (target / max) * 100)}%` }} />}
            </div>
            <span className="text-right tabular-nums">{d.average !== null ? `${n.format(d.average)} kcal` : "–"}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Overview tile: maintenance level and weight change of the last 8 weeks. */
export function InsightsTile() {
  const { t, locale } = useI18n();
  const s = t.insights;
  const { data } = useQuery(insightsQuery(8));
  if (!data) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  const n = new Intl.NumberFormat(locale);
  const kg = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const m = data.maintenance;
  return (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <p className="text-sm text-stone-500">{s.tileMaintenance}</p>
        <p className="text-xl font-semibold tabular-nums">{m.status === "ok" ? `≈ ${n.format(m.tdee)} kcal` : "–"}</p>
      </div>
      <div>
        <p className="text-sm text-stone-500">{s.tileWeight}</p>
        <p className="text-xl font-semibold tabular-nums">{data.weight.change !== null ? `${kg.format(data.weight.change)} kg` : "–"}</p>
      </div>
      {balanceMismatch(data.balance) && <p className="col-span-2 text-sm text-amber-700 dark:text-amber-400">{s.balanceOff}</p>}
    </div>
  );
}

function CardHead({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm text-stone-500">{hint}</p>
    </div>
  );
}

/** Weekly steps and active kcal, and the weight change in weeks with more or fewer steps. */
function ActivityCard({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const n = new Intl.NumberFormat(locale);
  const kg = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
  const steps = data.activity.weeks.flatMap((w) => (w.steps !== null ? [{ t: noon(w.start), v: w.steps, id: w.start }] : []));
  const active = data.activity.weeks.flatMap((w) => (w.activeKcal !== null ? [{ t: noon(w.start), v: w.activeKcal, id: w.start }] : []));
  const split = data.activity.split;
  return (
    <section className="card space-y-4">
      <CardHead title={s.activity} hint={s.activityHint} />
      {steps.length === 0 && active.length === 0 ? (
        <p className="text-sm text-stone-500">{s.activityNone}</p>
      ) : (
        <>
          {steps.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">{s.steps}</p>
              <LineChart points={steps} unit="" precision={0} locale={locale} height={140} daily />
            </div>
          )}
          {active.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">{s.activeKcal}</p>
              <LineChart points={active} unit="kcal" precision={0} locale={locale} height={140} daily />
            </div>
          )}
          {split && <p className="text-sm text-stone-600 dark:text-stone-400">{s.stepsSplit(n.format(split.medianSteps), kg.format(split.above), kg.format(split.below))}</p>}
        </>
      )}
    </section>
  );
}

/** What 1,000 kcal of the logged food cost, per week and in all. */
function FoodCostCard({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const pct = new Intl.NumberFormat(locale, { style: "percent" });
  const f = data.foodCost;
  const points = f.weeks.flatMap((w) => (w.centsPer1000 !== null ? [{ t: noon(w.start), v: w.centsPer1000 / 100, id: w.start }] : []));
  return (
    <section className="card space-y-4">
      <CardHead title={s.foodCost} hint={s.foodCostHint} />
      {f.centsPer1000 === null ? (
        <p className="text-sm text-stone-500">{s.foodCostNone}</p>
      ) : (
        <>
          <p className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums">{formatMoney(f.centsPer1000, "EUR", locale)}</span>
            <span className="text-sm text-stone-500">{s.per1000}</span>
            {f.coverage !== null && <span className="text-xs text-stone-500">{s.coverage(pct.format(f.coverage))}</span>}
          </p>
          {points.length > 1 && <LineChart points={points} unit="€" precision={2} locale={locale} height={140} daily />}
        </>
      )}
    </section>
  );
}

/** Cash withdrawals per week against the days over the target; the cash category can be picked. */
function CashCard({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ["budget", "categories"], queryFn: api.budgetCategories });
  const save = useMutation({
    mutationFn: (cashCategoryId: string | null) => api.saveInsightSettings({ cashCategoryId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["insights"] }),
  });
  const name = (c: BudgetCategoryDto) => c.name ?? (c.preset ? t.budget.presets[c.preset] : "?");
  const c = data.cash;
  const dec = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const withdrawn = c.weeks.filter((w) => w.withdrawn > 0);
  const points = c.weeks.map((w) => ({ t: noon(w.start), v: w.withdrawn / 100, id: w.start }));
  return (
    <section className="card space-y-4">
      <CardHead title={s.cash} hint={s.cashHint} />
      <label className="flex flex-wrap items-center gap-2 text-sm">
        {s.cashCategory}
        <select className="input w-auto" value={c.category?.id ?? ""} onChange={(e) => save.mutate(e.target.value || null)}>
          <option value="">{s.cashCategoryNone}</option>
          {(categories.data ?? []).map((cat) => (
            <option key={cat.id} value={cat.id}>
              {name(cat)}
            </option>
          ))}
        </select>
      </label>
      {c.category && (
        <>
          {withdrawn.length > 0 && <LineChart points={points} unit="€" precision={0} locale={locale} height={140} bars />}
          {c.withWithdrawal !== null && c.without !== null ? (
            <p className="text-sm text-stone-600 dark:text-stone-400">{s.cashSplit(dec.format(c.withWithdrawal), dec.format(c.without))}</p>
          ) : (
            <p className="text-sm text-stone-500">{withdrawn.length ? s.cashAllWeeks : s.cashNone}</p>
          )}
        </>
      )}
    </section>
  );
}

/** Fuel and charging cost per 100 km per vehicle, in all and by month. */
function FuelCard({ data }: { data: InsightsDto }) {
  const { t, locale } = useI18n();
  const s = t.insights;
  const n = new Intl.NumberFormat(locale);
  const money = (cents: number) => formatMoney(cents, "EUR", locale);
  return (
    <section className="card space-y-4">
      <CardHead title={s.fuel} hint={s.fuelHint} />
      {data.fuel.vehicles.length === 0 ? (
        <p className="text-sm text-stone-500">{s.fuelNone}</p>
      ) : (
        data.fuel.vehicles.map((v) => {
          const points = v.months.flatMap((m) => (m.centsPer100Km !== null ? [{ t: noon(`${m.month}-15`), v: m.centsPer100Km / 100, id: m.month }] : []));
          return (
            <div key={v.id} className="space-y-2">
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-medium">{v.name}</span>
                <span className="text-xl font-semibold tabular-nums">{v.centsPer100Km !== null ? `${money(v.centsPer100Km)} ${s.per100Km}` : "–"}</span>
                <span className="text-xs text-stone-500">{s.fuelTotals(money(v.cost), v.km !== null ? `${n.format(v.km)} km` : "– km")}</span>
              </p>
              {points.length > 1 && <LineChart points={points} unit="€" precision={2} locale={locale} height={120} daily />}
            </div>
          );
        })
      )}
    </section>
  );
}
