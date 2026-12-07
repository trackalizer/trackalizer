import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ACTIVITY_LEVELS,
  BMR_FORMULAS,
  SEXES,
  type ActivityLevel,
  type BmrFormula,
  type Profile,
  type Sex,
} from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal, today } from "../lib/nutrition.ts";
import { Icon } from "./Icon.tsx";
import { Segmented } from "./Segmented.tsx";

/** Body data for the energy calculation (profile → body data). */
export function BodyCard() {
  const { t } = useI18n();
  const { data, isLoading } = useQuery({ queryKey: ["profile", "body"], queryFn: api.bodyProfile });
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="monitor_weight" className="size-5 text-brand-700 dark:text-brand-500" />
          {t.goals.profile}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{t.goals.profileHint}</p>
      </div>
      {isLoading ? <p className="text-sm text-stone-500">{t.common.loading}</p> : <BodyForm initial={data ?? null} />}
    </section>
  );
}

function BodyForm({ initial }: { initial: Profile | null }) {
  const { t, locale } = useI18n();
  const g = t.goals;
  const queryClient = useQueryClient();
  const [sex, setSex] = useState<Sex>(initial?.sex ?? "male");
  const [birthDate, setBirthDate] = useState(initial?.birthDate ?? "");
  const [height, setHeight] = useState(initial ? formatAmount(locale, initial.heightCm) : "");
  const [activity, setActivity] = useState<ActivityLevel>(initial?.activityLevel ?? "light");
  const [formula, setFormula] = useState<BmrFormula>(initial?.bmrFormula ?? "mifflin_st_jeor");
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      api.saveBodyProfile({ sex, birthDate, heightCm: parseDecimal(height) ?? 0, activityLevel: activity, bmrFormula: formula }),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    save.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <span className="label">{g.sex}</span>
        <Segmented value={sex} options={SEXES.map((s) => ({ value: s, label: g.sexes[s] }))} onChange={setSex} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="body-birth">{g.birthDate}</label>
          <input id="body-birth" type="date" className="input" value={birthDate} max={today()} onChange={(e) => setBirthDate(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="body-height">{g.height}</label>
          <input id="body-height" className="input" inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} required />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="body-activity">{g.activity}</label>
        <select id="body-activity" className="input" value={activity} onChange={(e) => setActivity(e.target.value as ActivityLevel)}>
          {ACTIVITY_LEVELS.map((a) => (
            <option key={a.key} value={a.key}>{g.activities[a.key]}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="body-formula">{g.formula}</label>
        <select id="body-formula" className="input" value={formula} onChange={(e) => setFormula(e.target.value as BmrFormula)}>
          {BMR_FORMULAS.map((f) => (
            <option key={f} value={f}>{g.formulas[f]}</option>
          ))}
        </select>
        <p className={`mt-1 text-xs ${formula === "katch_mcardle" ? "text-amber-600" : "text-stone-500"}`}>{g.formulaHints[formula]}</p>
      </div>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
        {saved && <span className="text-sm text-stone-500">{t.common.saved}</span>}
      </div>
    </form>
  );
}
