import { z } from "zod";
import { dateSchema } from "./nutrition.ts";

/** Factors on the basal metabolic rate (physical activity level). */
export const ACTIVITY_LEVELS = [
  { key: "sedentary", factor: 1.2 },
  { key: "light", factor: 1.375 },
  { key: "moderate", factor: 1.55 },
  { key: "active", factor: 1.725 },
  { key: "very_active", factor: 1.9 },
] as const;

export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number]["key"];
const ACTIVITY_KEYS = ACTIVITY_LEVELS.map((a) => a.key) as [ActivityLevel, ...ActivityLevel[]];

export const SEXES = ["male", "female"] as const;
export type Sex = (typeof SEXES)[number];

export const GOAL_DIRECTIONS = ["lose", "maintain", "gain"] as const;
export type GoalDirection = (typeof GOAL_DIRECTIONS)[number];

/** Energy in 1 kg of body fat, used to turn a weekly rate into a daily surplus or deficit. */
export const KCAL_PER_KG = 7700;

export const DEFAULT_PROTEIN_PER_KG = 1.8;

/**
 * Where the total expenditure comes from: BMR × the factor of the profile; BMR + the measured
 * active calories (Polar, Health Connect) – of the day itself once it is over, the average of
 * the last 7 full days for today and later; or "adaptive": estimated from the logged intake and
 * the weight trend of the last 84 full days (see `estimateAdaptiveTdee`).
 */
export const ACTIVITY_SOURCES = ["factor", "measured", "adaptive"] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];
/** Share of the measured active calories that counts (watches tend to overestimate). */
export const ACTIVE_SHARES = [100, 75, 50] as const;
export const DEFAULT_ACTIVE_SHARE = 75;
/** Days the average for today is taken over, and how many of them need a value. */
/**
 * Which measured active calories count for a day: the day's own value (past days), today's value
 * so far (when above the average) or the 7-day average.
 */
export type ActiveCountBasis = "day" | "today" | "average";

/** Adaptive TDEE: window of full days, logged days and weighings it needs, and their span. */
export const ADAPTIVE_DAYS = 84;
export const ADAPTIVE_MIN_LOGGED_DAYS = 14;
export const ADAPTIVE_MIN_WEIGHINGS = 3;
export const ADAPTIVE_MIN_SPAN_DAYS = 14;
/** An estimate outside BMR … BMR × this is taken as a sign of incomplete logging. */
export const ADAPTIVE_MAX_BMR_FACTOR = 2.5;

/** Why there is no usable adaptive estimate. */
export type AdaptiveMissing = "few_days" | "few_weighings" | "implausible";

/**
 * Expenditure estimated from the user's own data over the window `from`…`to` (full days):
 * average intake of the logged days minus the weight trend (slope of a straight line through
 * all weighings, so single water swings count less) × 7700 kcal/kg.
 */
export type AdaptiveTdee =
  | {
      status: "ok";
      from: string;
      to: string;
      tdee: number;
      intakeAverage: number;
      loggedDays: number;
      weighings: number;
      /** kg per week from the trend line (negative: losing). */
      weightChangePerWeek: number;
    }
  | { status: "missing"; reason: AdaptiveMissing; from: string; to: string; loggedDays: number; weighings: number };

const DAY_MS = 86_400_000;

/**
 * Pure estimate from the window's data: `intake` holds the kcal of the logged days (days without
 * entries are left out, not counted as 0), `weighings` the weights with their moment (ms).
 */
export function estimateAdaptiveTdee(
  window: { from: string; to: string },
  intake: number[],
  weighings: { at: number; kg: number }[],
): AdaptiveTdee {
  const base = { from: window.from, to: window.to, loggedDays: intake.length, weighings: weighings.length };
  if (intake.length < ADAPTIVE_MIN_LOGGED_DAYS) return { status: "missing", reason: "few_days", ...base };
  const xs = weighings.map((w) => w.at / DAY_MS);
  const span = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
  if (weighings.length < ADAPTIVE_MIN_WEIGHINGS || span < ADAPTIVE_MIN_SPAN_DAYS) return { status: "missing", reason: "few_weighings", ...base };
  // Least squares: slope in kg per day
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = weighings.reduce((a, w) => a + w.kg, 0) / weighings.length;
  const slope =
    weighings.reduce((a, w, i) => a + (xs[i]! - mx) * (w.kg - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const intakeAverage = intake.reduce((a, b) => a + b, 0) / intake.length;
  return {
    status: "ok",
    ...base,
    tdee: Math.round(intakeAverage - slope * KCAL_PER_KG),
    intakeAverage: Math.round(intakeAverage),
    weightChangePerWeek: Number((slope * 7).toFixed(2)),
  };
}

export const ACTIVE_AVERAGE_DAYS = 7;
export const ACTIVE_AVERAGE_MIN_DAYS = 3;
export const DEFAULT_FAT_PERCENT = 30;

/**
 * Formulas for the basal metabolic rate: Mifflin-St Jeor (default, recommended today),
 * Harris-Benedict (revised 1984) and Katch-McArdle (from lean mass, needs the body fat).
 */
export const BMR_FORMULAS = ["mifflin_st_jeor", "harris_benedict", "katch_mcardle"] as const;
export type BmrFormula = (typeof BMR_FORMULAS)[number];

export const profileSchema = z.object({
  sex: z.enum(SEXES),
  birthDate: dateSchema,
  heightCm: z.number().min(100).max(250),
  activityLevel: z.enum(ACTIVITY_KEYS),
  bmrFormula: z.enum(BMR_FORMULAS).default("mifflin_st_jeor"),
});

export type Profile = z.infer<typeof profileSchema>;
export type ProfileInput = z.input<typeof profileSchema>;

/** Lowest own lower limit that can be set. */
export const MIN_KCAL_LIMIT = 1200;

/** Highest extra for Saturday and Sunday (kcal per day). */
export const MAX_WEEKEND_EXTRA = 1000;
/**
 * Extra kcal for Saturday and Sunday each; Monday to Friday give up the same amount in total, so
 * the week keeps 7 × the daily target. The lower limit applies to the week's average.
 */
const weekendExtraSchema = z.number().int().min(0).max(MAX_WEEKEND_EXTRA).default(0);
/** A weekday target below this share of the BMR is pointed out. */
export const WEEKDAY_BMR_WARN_SHARE = 0.9;

export const goalSettingsSchema = z.discriminatedUnion("mode", [
  z.object({
    /** Targets follow weight and age: recalculated for every day. */
    mode: z.literal("auto"),
    direction: z.enum(GOAL_DIRECTIONS),
    /** kg per week; ignored for "maintain". */
    ratePerWeek: z.number().min(0).max(1.5),
    proteinPerKg: z.number().min(0.6).max(4),
    fatPercent: z.number().min(10).max(60),
    activity: z.enum(ACTIVITY_SOURCES).default("factor"),
    activeShare: z
      .number()
      .int()
      .refine((v) => (ACTIVE_SHARES as readonly number[]).includes(v))
      .default(DEFAULT_ACTIVE_SHARE),
    /** Lowest daily target in kcal; null = the BMR (default). Lower values allow a bigger deficit. */
    minKcal: z.number().int().min(MIN_KCAL_LIMIT).max(5000).nullable().default(null),
    weekendExtra: weekendExtraSchema,
  }),
  z.object({
    /** Fixed targets entered by hand. */
    mode: z.literal("manual"),
    energyKcal: z.number().int().min(800).max(10000),
    protein: z.number().int().min(0).max(1000),
    carbs: z.number().int().min(0).max(2000),
    fat: z.number().int().min(0).max(1000),
    weekendExtra: weekendExtraSchema,
  }),
]);

export type GoalSettings = z.infer<typeof goalSettingsSchema>;

export const DEFAULT_GOAL_SETTINGS: GoalSettings = {
  mode: "auto",
  direction: "maintain",
  ratePerWeek: 0.5,
  proteinPerKg: DEFAULT_PROTEIN_PER_KG,
  fatPercent: DEFAULT_FAT_PERCENT,
  activity: "factor",
  activeShare: DEFAULT_ACTIVE_SHARE,
  minKcal: null,
  weekendExtra: 0,
};

export const saveGoalsSchema = z.object({
  /** Day from which these settings apply (the client's "today"). */
  validFrom: dateSchema,
  goal: goalSettingsSchema,
});

export type SaveGoalsInput = z.infer<typeof saveGoalsSchema>;

/** Full years between birth date and `date` (both "YYYY-MM-DD"). */
export function ageOn(birthDate: string, date: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number) as [number, number, number];
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** Basal metabolic rate after Mifflin-St Jeor. */
export function mifflinStJeor(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
}

/** Basal metabolic rate after Harris-Benedict, revised by Roza and Shizgal (1984). */
export function harrisBenedict(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return sex === "male"
    ? 88.362 + 13.397 * weightKg + 4.799 * heightCm - 5.677 * age
    : 447.593 + 9.247 * weightKg + 3.098 * heightCm - 4.33 * age;
}

/** Basal metabolic rate after Katch-McArdle, from the lean body mass. */
export function katchMcArdle(weightKg: number, bodyFatPercent: number): number {
  return 370 + 21.6 * weightKg * (1 - bodyFatPercent / 100);
}

export interface DailyTargets {
  energyKcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** How automatic targets came about, for the explanation in the UI. */
export interface TargetCalculation {
  formula: BmrFormula;
  weightKg: number;
  /** Only for Katch-McArdle. */
  bodyFatPercent: number | null;
  age: number;
  bmr: number;
  activityFactor: number;
  /**
   * Measured active calories used instead of the factor: the value counted (after the share),
   * the measured value, the share and whether it is the day's own value or the 7-day average.
   * Null when the factor applies.
   */
  active: { counted: number; measured: number; share: number; basis: ActiveCountBasis } | null;
  /** Measured activity was chosen but there were no values – the factor applies. */
  activeMissing: boolean;
  /**
   * With activity "adaptive": the estimate (status "ok": its TDEE is used; "missing": the factor
   * applies, with the reason – "implausible" when it lies outside BMR … 2.5 × BMR). Null otherwise.
   */
  adaptive: AdaptiveTdee | null;
  tdee: number;
  /** Daily surplus (+) or deficit (−) from the weekly rate, before the lower limit. */
  adjustment: number;
  /** What remains of it in the target: target − TDEE (after the lower limit and rounding). */
  effectiveAdjustment: number;
  /** The target never goes below this: the own lower limit, or the BMR. */
  lowerLimit: number;
  /** True when `lowerLimit` is the BMR (no own limit set). */
  lowerLimitIsBmr: boolean;
  /** True when the target was raised to the lower limit. */
  limited: boolean;
  /** `limited` with the BMR as limit (kept for app versions before the own lower limit). */
  limitedToBmr: boolean;
  /** When limited: the fastest pace (kg per week) that stays above the lower limit, else null. */
  maxRatePerWeek: number | null;
  /** The target lies below the BMR (only possible with an own lower limit). */
  belowBmr: boolean;
}

export function calculateTargets(
  profile: Profile,
  /** Settings as stored; activity and share may be missing in older ones. */
  goal: Extract<z.input<typeof goalSettingsSchema>, { mode: "auto" }>,
  weightKg: number,
  date: string,
  /** Required for Katch-McArdle, ignored otherwise. */
  bodyFatPercent: number | null = null,
  /** Measured active calories for the day (only used with activity "measured"). */
  measuredActive: { kcal: number; basis: ActiveCountBasis } | null = null,
  /** Estimate from intake and weight trend (only used with activity "adaptive"). */
  adaptiveEstimate: AdaptiveTdee | null = null,
): { targets: DailyTargets; calculation: TargetCalculation } {
  const age = ageOn(profile.birthDate, date);
  const formula = profile.bmrFormula;
  if (formula === "katch_mcardle" && bodyFatPercent === null) throw new Error("Katch-McArdle needs the body fat");
  const bmr =
    formula === "katch_mcardle"
      ? katchMcArdle(weightKg, bodyFatPercent!)
      : formula === "harris_benedict"
        ? harrisBenedict(profile.sex, weightKg, profile.heightCm, age)
        : mifflinStJeor(profile.sex, weightKg, profile.heightCm, age);
  const activityFactor = ACTIVITY_LEVELS.find((a) => a.key === profile.activityLevel)!.factor;
  const share = goal.activeShare ?? DEFAULT_ACTIVE_SHARE;
  const useMeasured = goal.activity === "measured" && measuredActive !== null;
  const active = useMeasured
    ? { counted: Math.round((measuredActive.kcal * share) / 100), measured: Math.round(measuredActive.kcal), share, basis: measuredActive.basis }
    : null;
  let adaptive: AdaptiveTdee | null = goal.activity === "adaptive" ? adaptiveEstimate : null;
  if (adaptive?.status === "ok" && (adaptive.tdee < bmr || adaptive.tdee > bmr * ADAPTIVE_MAX_BMR_FACTOR)) {
    const { from, to, loggedDays, weighings } = adaptive;
    adaptive = { status: "missing", reason: "implausible", from, to, loggedDays, weighings };
  }
  const tdee = active ? bmr + active.counted : adaptive?.status === "ok" ? adaptive.tdee : bmr * activityFactor;
  const sign = goal.direction === "lose" ? -1 : goal.direction === "gain" ? 1 : 0;
  const adjustment = (sign * goal.ratePerWeek * KCAL_PER_KG) / 7;
  const lowerLimit = goal.minKcal ?? bmr;
  const limited = tdee + adjustment < lowerLimit;
  // Rounded to 10 kcal – more precision than the estimate has would only suggest accuracy.
  const energyKcal = Math.round(Math.max(tdee + adjustment, lowerLimit) / 10) * 10;

  const protein = Math.round(goal.proteinPerKg * weightKg);
  const fat = Math.round((energyKcal * goal.fatPercent) / 100 / 9);
  const carbs = Math.max(0, Math.round((energyKcal - protein * 4 - fat * 9) / 4));

  return {
    targets: { energyKcal, protein, carbs, fat },
    calculation: {
      formula,
      weightKg,
      bodyFatPercent: formula === "katch_mcardle" ? bodyFatPercent : null,
      age,
      bmr: Math.round(bmr),
      activityFactor,
      active,
      activeMissing: goal.activity === "measured" && !useMeasured,
      adaptive,
      tdee: Math.round(tdee),
      adjustment: Math.round(adjustment),
      effectiveAdjustment: energyKcal - Math.round(tdee),
      lowerLimit: Math.round(lowerLimit),
      lowerLimitIsBmr: goal.minKcal == null,
      limited,
      limitedToBmr: limited && goal.minKcal == null,
      maxRatePerWeek: limited ? Number(Math.max(0, ((tdee - lowerLimit) * 7) / KCAL_PER_KG).toFixed(2)) : null,
      belowBmr: energyKcal < Math.round(bmr),
    },
  };
}

/** How a day's target came from the week's split (only with a weekend extra). */
export interface WeekSplit {
  /** The daily target before the split (the week's average). */
  average: number;
  extra: number;
  weekend: boolean;
  /** Weekday target below `WEEKDAY_BMR_WARN_SHARE` × BMR (automatic targets only). */
  belowBmr: boolean;
}

const isWeekend = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};

/**
 * A day's targets with the weekend extra: Saturday and Sunday get `extra` more, Monday to Friday
 * 2 × extra ÷ 5 less (rounded to 10 kcal). Protein stays; carbs and fat follow the kcal left after it.
 */
export function splitWeek(targets: DailyTargets, date: string, extra: number, bmr: number | null = null): { targets: DailyTargets; split: WeekSplit } {
  const weekend = isWeekend(date);
  const energyKcal = Math.round((targets.energyKcal + (weekend ? extra : (-2 * extra) / 5)) / 10) * 10;
  const rest = targets.energyKcal - targets.protein * 4;
  const factor = rest > 0 ? Math.max(0, energyKcal - targets.protein * 4) / rest : 1;
  return {
    targets: { energyKcal, protein: targets.protein, carbs: Math.round(targets.carbs * factor), fat: Math.round(targets.fat * factor) },
    split: { average: targets.energyKcal, extra, weekend, belowBmr: bmr !== null && energyKcal < bmr * WEEKDAY_BMR_WARN_SHARE },
  };
}

/** The diary day's week (Monday to Sunday): its target and what is left for the day. */
export interface WeekStatusDto {
  from: string;
  to: string;
  /** Sum of the seven daily targets. */
  target: number;
  /** Eaten on the days before this one, and their targets. */
  eatenBefore: number;
  plannedBefore: number;
  /** kcal for this day so the week ends on its target: target − eaten before − the later days' targets. */
  budget: number;
}

/** Why there are no targets for a day. */
export type MissingTargets = "no_goal" | "no_profile" | "no_weight" | "no_body_fat";

export type TargetsDto =
  | { status: "ok"; mode: "auto"; targets: DailyTargets; calculation: TargetCalculation; split?: WeekSplit | null }
  | { status: "ok"; mode: "manual"; targets: DailyTargets; split?: WeekSplit | null }
  | { status: "missing"; reason: MissingTargets };

export interface GoalsDto {
  profile: Profile | null;
  /** Settings that apply today (null if none were saved yet). */
  goal: (GoalSettings & { validFrom: string }) | null;
  /** Latest weight measurement, used for automatic targets. */
  latestWeight: { value: number; measuredAt: string } | null;
  /** Latest body fat measurement, used by Katch-McArdle. */
  latestBodyFat: { value: number; measuredAt: string } | null;
  /** Average measured active calories of the last 7 full days (null: fewer than 3 days with values). */
  activeAverage: { kcal: number; days: number } | null;
  /** Adaptive estimate over the 84 full days before the date (shown whatever the activity source). */
  adaptive: AdaptiveTdee;
}
