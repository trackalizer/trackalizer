import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ACTIVE_SHARES,
  MIN_KCAL_LIMIT,
  MAX_WEEKEND_EXTRA,
  WEEKDAY_BMR_WARN_SHARE,
  ACTIVITY_SOURCES,
  ageOn,
  calculateTargets,
  DEFAULT_ACTIVE_SHARE,
  DEFAULT_FAT_PERCENT,
  DEFAULT_GOAL_SETTINGS,
  DEFAULT_PROTEIN_PER_KG,
  GOAL_DIRECTIONS,
  type ActivitySource,
  type AdaptiveTdee,
  type GoalDirection,
  type GoalsDto,
  type GoalSettings,
} from "@trackalizer/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "../components/Icon.tsx";
import { NutritionTabs } from "../components/NutritionTabs.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal, today } from "../lib/nutrition.ts";

const RATES = [0.25, 0.5, 0.75, 1];

/** Up to three decimals (rates like 0.25, factors like 1.375), no thousands separator. */
const precise = (locale: string, n: number) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(n);

export function GoalsPage() {
  const { t } = useI18n();
  const date = today();
  const { data, isLoading } = useQuery({ queryKey: ["goals", date], queryFn: () => api.goals(date) });
  return (
    <div className="space-y-6">
      <NutritionTabs />
      {isLoading || !data ? <p className="text-sm text-stone-500">{t.common.loading}</p> : <GoalsForm data={data} />}
    </div>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

function GoalsForm({ data }: { data: GoalsDto }) {
  const { t, locale } = useI18n();
  const g = t.goals;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const date = today();
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const profile = data.profile;

  // Only asked for when there is no measurement yet; saved as measurements.
  const [weight, setWeight] = useState("");
  const [bodyFat, setBodyFat] = useState("");

  const initial: GoalSettings = data.goal ?? DEFAULT_GOAL_SETTINGS;
  const auto = initial.mode === "auto" ? initial : DEFAULT_GOAL_SETTINGS;
  const manualInitial = initial.mode === "manual" ? initial : null;
  const [mode, setMode] = useState<GoalSettings["mode"]>(initial.mode);
  const [direction, setDirection] = useState<GoalDirection>(auto.mode === "auto" ? auto.direction : "maintain");
  const [rate, setRate] = useState(auto.mode === "auto" && auto.ratePerWeek > 0 ? auto.ratePerWeek : 0.5);
  const [proteinPerKg, setProteinPerKg] = useState(precise(locale, auto.mode === "auto" ? auto.proteinPerKg : DEFAULT_PROTEIN_PER_KG));
  const [fatPercent, setFatPercent] = useState(precise(locale, auto.mode === "auto" ? auto.fatPercent : DEFAULT_FAT_PERCENT));
  const [activity, setActivity] = useState<ActivitySource>(auto.mode === "auto" ? (auto.activity ?? "factor") : "factor");
  const [activeShare, setActiveShare] = useState<number>(auto.mode === "auto" ? (auto.activeShare ?? DEFAULT_ACTIVE_SHARE) : DEFAULT_ACTIVE_SHARE);
  // Empty = the BMR is the lower limit
  const [minKcal, setMinKcal] = useState(auto.mode === "auto" && auto.minKcal ? String(auto.minKcal) : "");
  // 0 = the same target every day
  const [weekendExtra, setWeekendExtra] = useState(String(initial.weekendExtra ?? 0));
  const extra = Math.min(MAX_WEEKEND_EXTRA, Math.max(0, Math.round((parseDecimal(weekendExtra) ?? 0) / 10) * 10));
  const [manual, setManual] = useState({
    energyKcal: manualInitial ? String(manualInitial.energyKcal) : "",
    protein: manualInitial ? String(manualInitial.protein) : "",
    carbs: manualInitial ? String(manualInitial.carbs) : "",
    fat: manualInitial ? String(manualInitial.fat) : "",
  });

  const weightKg = data.latestWeight?.value ?? parseDecimal(weight);
  const katch = profile?.bmrFormula === "katch_mcardle";
  const bodyFatPercent = data.latestBodyFat?.value ?? parseDecimal(bodyFat);
  const autoGoal = {
    mode: "auto" as const,
    direction,
    ratePerWeek: direction === "maintain" ? 0 : rate,
    proteinPerKg: parseDecimal(proteinPerKg) ?? DEFAULT_PROTEIN_PER_KG,
    fatPercent: parseDecimal(fatPercent) ?? DEFAULT_FAT_PERCENT,
    activity,
    activeShare,
    minKcal: minKcal.trim() && Number(minKcal) >= MIN_KCAL_LIMIT ? Math.round(Number(minKcal)) : null,
    weekendExtra: extra,
  };
  const result =
    profile && weightKg && (!katch || bodyFatPercent !== null)
      ? calculateTargets(
          profile,
          autoGoal,
          weightKg,
          date,
          bodyFatPercent,
          // Today's target uses the 7-day average, like the server
          data.activeAverage && { kcal: data.activeAverage.kcal, basis: "average" },
          data.adaptive,
        )
      : null;

  const save = useMutation({
    mutationFn: async () => {
      if (mode === "auto" && !data.latestWeight && weightKg) {
        await api.createMeasurement({ metric: "body.weight", value: weightKg });
      }
      if (mode === "auto" && katch && !data.latestBodyFat && bodyFatPercent !== null) {
        await api.createMeasurement({ metric: "body.fat_percentage", value: bodyFatPercent });
      }
      const num = (s: string) => Math.round(parseDecimal(s) ?? 0);
      const goal: GoalSettings =
        mode === "auto"
          ? autoGoal
          : {
              mode: "manual",
              energyKcal: num(manual.energyKcal),
              protein: num(manual.protein),
              carbs: num(manual.carbs),
              fat: num(manual.fat),
              weekendExtra: extra,
            };
      return api.saveGoals({ validFrom: date, goal });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["goals"] });
      await queryClient.invalidateQueries({ queryKey: ["diary"] });
      await queryClient.invalidateQueries({ queryKey: ["measurements"] });
      await navigate({ to: "/nutrition" });
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const kcal = (v: number) => `${new Intl.NumberFormat(locale).format(v)} kcal`;
  const grams = (v: number) => `${new Intl.NumberFormat(locale).format(v)} g`;
  const measured = (value: number, unit: string, at: string) =>
    g.measuredOn(`${formatAmount(locale, value)} ${unit}`, dateFormat.format(new Date(at)));

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-2xl space-y-6">
      <section className="card space-y-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="flag" className="size-5 text-brand-700 dark:text-brand-500" />
          {g.goal}
        </h2>
        <Segmented value={mode} options={(["auto", "manual"] as const).map((m) => ({ value: m, label: g.modes[m] }))} onChange={setMode} />
        <p className="text-sm text-stone-500">{g.modeHints[mode]}</p>

        {mode === "auto" ? (
          <div className="space-y-4">
            <Segmented value={direction} options={GOAL_DIRECTIONS.map((d) => ({ value: d, label: g.directions[d] }))} onChange={setDirection} />
            {direction !== "maintain" && (
              <Field label={g.rate} htmlFor="goal-rate">
                <select id="goal-rate" className="input" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
                  {RATES.map((r) => (
                    <option key={r} value={r}>{g.perWeek(precise(locale, r))}</option>
                  ))}
                </select>
              </Field>
            )}
            {direction === "lose" && (
              <div>
                <Field label={g.lowerLimit} htmlFor="goal-min-kcal">
                  <input
                    id="goal-min-kcal"
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={MIN_KCAL_LIMIT}
                    max={5000}
                    step={10}
                    value={minKcal}
                    placeholder={result ? g.lowerLimitBmr(kcal(result.calculation.bmr)) : g.lowerLimitBmr("")}
                    onChange={(e) => setMinKcal(e.target.value)}
                  />
                </Field>
                <p className="mt-1 text-xs text-stone-500">{g.lowerLimitHint(MIN_KCAL_LIMIT)}</p>
              </div>
            )}
            <div className="space-y-2">
              <Field label={g.activitySource} htmlFor="goal-activity">
                <select id="goal-activity" className="input" value={activity} onChange={(e) => setActivity(e.target.value as ActivitySource)}>
                  {ACTIVITY_SOURCES.map((s) => (
                    <option key={s} value={s}>{g.activitySources[s]}</option>
                  ))}
                </select>
              </Field>
              <p className="text-xs text-stone-500">{g.activitySourceHints[activity]}</p>
              {activity === "adaptive" && <AdaptiveInfo estimate={result?.calculation.adaptive ?? data.adaptive} />}
              {activity === "measured" && (
                <>
                  <p className="text-sm">
                    {data.activeAverage
                      ? g.activeAverage(kcal(data.activeAverage.kcal), data.activeAverage.days)
                      : <span className="text-amber-600">{g.activeNone}</span>}
                  </p>
                  <div>
                    <p className="label">{g.activeShare}</p>
                    <Segmented
                      value={String(activeShare)}
                      options={ACTIVE_SHARES.map((s) => ({ value: String(s), label: `${s} %` }))}
                      onChange={(v) => setActiveShare(Number(v))}
                    />
                    <p className="mt-1 text-xs text-stone-500">{g.activeShareHint}</p>
                  </div>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={g.proteinPerKg} htmlFor="goal-protein">
                <input id="goal-protein" className="input" inputMode="decimal" value={proteinPerKg} onChange={(e) => setProteinPerKg(e.target.value)} />
              </Field>
              <Field label={g.fatPercent} htmlFor="goal-fat">
                <input id="goal-fat" className="input" inputMode="decimal" value={fatPercent} onChange={(e) => setFatPercent(e.target.value)} />
              </Field>
            </div>
            <p className="text-xs text-stone-500">
              {g.macroHint}{" "}
              <button
                type="button"
                className="text-brand-700 hover:underline dark:text-brand-500"
                onClick={() => {
                  setProteinPerKg(precise(locale, DEFAULT_PROTEIN_PER_KG));
                  setFatPercent(precise(locale, DEFAULT_FAT_PERCENT));
                }}
              >
                {g.resetDefaults}
              </button>
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {(["energyKcal", "protein", "carbs", "fat"] as const).map((k) => (
              <Field key={k} label={`${t.nutrition.nutrients[k]} (${k === "energyKcal" ? "kcal" : "g"})`} htmlFor={`manual-${k}`}>
                <input
                  id={`manual-${k}`}
                  className="input"
                  inputMode="numeric"
                  value={manual[k]}
                  onChange={(e) => setManual({ ...manual, [k]: e.target.value })}
                  required
                />
              </Field>
            ))}
          </div>
        )}
        <WeekSplitField
          value={weekendExtra}
          onChange={setWeekendExtra}
          extra={extra}
          daily={mode === "auto" ? (result?.targets.energyKcal ?? null) : (parseDecimal(manual.energyKcal) ?? null)}
          bmr={mode === "auto" ? (result?.calculation.bmr ?? null) : null}
        />
      </section>

      {mode === "auto" && (
        <section className="card space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="flex items-center gap-2 font-semibold">
              <Icon name="monitor_weight" className="size-5 text-brand-700 dark:text-brand-500" />
              {g.profile}
            </h2>
            <Link
              to="/profile/body"
              className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-500"
            >
              <Icon name="edit" className="size-4" />
              {profile ? g.editInProfile : g.enterInProfile}
            </Link>
          </div>
          {profile ? (
            <p className="text-sm">
              {[
                g.sexes[profile.sex],
                g.age(ageOn(profile.birthDate, date)),
                `${formatAmount(locale, profile.heightCm)} cm`,
                g.activityShort[profile.activityLevel],
                g.formulaShort[profile.bmrFormula],
              ].join(" · ")}
            </p>
          ) : (
            <p className="text-sm text-amber-600">{g.missing.no_profile}</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label={g.weight} htmlFor="goal-weight">
              {data.latestWeight ? (
                <p className="py-2 text-sm tabular-nums">{measured(data.latestWeight.value, "kg", data.latestWeight.measuredAt)}</p>
              ) : (
                <input id="goal-weight" className="input" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} required />
              )}
            </Field>
            {katch && (
              <Field label={g.bodyFat} htmlFor="goal-bodyfat">
                {data.latestBodyFat ? (
                  <p className="py-2 text-sm tabular-nums">{measured(data.latestBodyFat.value, "%", data.latestBodyFat.measuredAt)}</p>
                ) : (
                  <input id="goal-bodyfat" className="input" inputMode="decimal" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} required />
                )}
              </Field>
            )}
          </div>
        </section>
      )}

      {mode === "auto" && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <Icon name="calculate" className="size-5 text-brand-700 dark:text-brand-500" />
            {g.calculation}
          </h2>
          {result ? (
            <>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                <dt className="text-stone-500">
                  {g.bmr} · {g.formulaShort[result.calculation.formula]} · {g.age(result.calculation.age)}
                </dt>
                <dd className="text-right tabular-nums">{kcal(result.calculation.bmr)}</dd>
                {result.calculation.adaptive?.status === "ok" ? (
                  <dt className="text-stone-500">{g.tdeeAdaptive}</dt>
                ) : result.calculation.active ? (
                  <>
                    <dt className="text-stone-500">{g.activeLine(result.calculation.active.share, result.calculation.active.basis)}</dt>
                    <dd className="text-right tabular-nums">+{kcal(result.calculation.active.counted)}</dd>
                    <dt className="text-stone-500">{g.tdeeMeasured}</dt>
                  </>
                ) : (
                  <dt className="text-stone-500">{g.tdee(precise(locale, result.calculation.activityFactor))}</dt>
                )}
                <dd className="text-right tabular-nums">{kcal(result.calculation.tdee)}</dd>
                <dt className="text-stone-500">
                  {g.adjustment}
                  {result.calculation.limited && (
                    <span className="text-amber-600"> · {g.adjustmentChosen(kcal(result.calculation.adjustment))}</span>
                  )}
                </dt>
                <dd className="text-right tabular-nums">
                  {result.calculation.effectiveAdjustment > 0 ? "+" : ""}
                  {kcal(result.calculation.effectiveAdjustment)}
                </dd>
                <dt className="border-t border-stone-200 pt-1 font-semibold dark:border-stone-800">{g.target}</dt>
                <dd className="border-t border-stone-200 pt-1 text-right font-semibold tabular-nums dark:border-stone-800">
                  {kcal(result.targets.energyKcal)}
                </dd>
              </dl>
              <dl className="grid grid-cols-3 gap-2 rounded-lg bg-stone-100 p-3 text-center text-sm dark:bg-stone-800">
                {(["protein", "carbs", "fat"] as const).map((k) => (
                  <div key={k}>
                    <dt className="text-xs text-stone-500">{t.nutrition.nutrients[k]}</dt>
                    <dd className="font-semibold tabular-nums">{grams(result.targets[k])}</dd>
                  </div>
                ))}
              </dl>
              {result.calculation.limited && (
                <p className="text-sm text-amber-600">
                  {result.calculation.lowerLimitIsBmr
                    ? g.limitedToBmr(precise(locale, result.calculation.maxRatePerWeek ?? 0))
                    : g.limitedToOwn(kcal(result.calculation.lowerLimit), precise(locale, result.calculation.maxRatePerWeek ?? 0))}
                </p>
              )}
              {result.calculation.belowBmr && <p className="text-sm text-amber-600">{g.belowBmr(kcal(result.calculation.bmr))}</p>}
              {result.calculation.activeMissing && <p className="text-sm text-amber-600">{g.activeMissing}</p>}
              {result.calculation.adaptive?.status === "missing" && <p className="text-sm text-amber-600">{g.adaptiveFallback}</p>}
            </>
          ) : (
            <p className="text-sm text-stone-500">{g.incomplete}</p>
          )}
          {/* For comparison while another source is chosen */}
          {activity !== "adaptive" && <AdaptiveInfo estimate={data.adaptive} />}
        </section>
      )}

      <p className="text-xs text-stone-500">{g.validFrom}</p>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary w-full" disabled={save.isPending || (mode === "auto" && !result)}>
        {t.common.save}
      </button>
    </form>
  );
}

/** The expenditure estimated from the user's own data (or why it is missing). */
function AdaptiveInfo({ estimate: a }: { estimate: AdaptiveTdee }) {
  const { t, locale } = useI18n();
  const g = t.goals;
  const number = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: 2 });
  return (
    <div className="rounded-lg bg-stone-100 p-3 text-sm dark:bg-stone-800">
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{g.adaptiveTitle}</span>
        {a.status === "ok" && <span className="font-semibold tabular-nums">{g.adaptiveValue(`${number.format(a.tdee)} kcal`)}</span>}
      </p>
      <p className="mt-0.5 text-xs text-stone-500">
        {a.status === "ok"
          ? g.adaptiveDetail(a.loggedDays, a.weighings, signed.format(a.weightChangePerWeek), `${number.format(a.intakeAverage)} kcal`)
          : a.reason === "few_days"
            ? g.adaptiveMissing.few_days(a.loggedDays)
            : a.reason === "few_weighings"
              ? g.adaptiveMissing.few_weighings(a.weighings)
              : g.adaptiveMissing.implausible()}
      </p>
    </div>
  );
}

/** Weekend extra: Saturday and Sunday get more, Monday to Friday give it up – the week stays the same. */
function WeekSplitField({ value, onChange, extra, daily, bmr }: { value: string; onChange: (v: string) => void; extra: number; daily: number | null; bmr: number | null }) {
  const { t, locale } = useI18n();
  const g = t.goals;
  const kcal = (v: number) => `${new Intl.NumberFormat(locale).format(v)} kcal`;
  const weekday = daily !== null ? Math.round((daily - (2 * extra) / 5) / 10) * 10 : null;
  const weekend = daily !== null ? Math.round((daily + extra) / 10) * 10 : null;
  return (
    <div className="space-y-1 border-t border-stone-200 pt-4 dark:border-stone-800">
      <Field label={g.weekendExtra} htmlFor="goal-weekend-extra">
        <input
          id="goal-weekend-extra"
          className="input"
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_WEEKEND_EXTRA}
          step={50}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <p className="text-xs text-stone-500">{g.weekendExtraHint}</p>
      {extra > 0 && weekday !== null && weekend !== null && (
        <p className="text-sm">{g.weekSplit(kcal(weekday), kcal(weekend), kcal(daily! * 7))}</p>
      )}
      {extra > 0 && weekday !== null && bmr !== null && weekday < bmr * WEEKDAY_BMR_WARN_SHARE && (
        <p className="text-sm text-amber-600">{g.weekdayBelowBmr(kcal(bmr))}</p>
      )}
    </div>
  );
}
