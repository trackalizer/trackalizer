import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AI_EFFORTS, AI_MODELS, type AiEffort, type AiFeature, type AiSettingsDto } from "@trackalizer/shared";
import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

const ICONS = { estimate: "restaurant", label: "document_scanner", body: "monitor_weight", dates: "event", receipt: "receipt_long", vehicle: "directions_car", statement: "account_balance" } as const;

/** Profile → AI → one function: model and effort, each either its own or the general one. */
export function AiFeatureCard({ feature }: { feature: AiFeature }) {
  const { t } = useI18n();
  const { data } = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings });
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name={ICONS[feature]} className="size-5 text-brand-700 dark:text-brand-500" />
          {t.ai.features[feature]}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{t.ai.featureIntro[feature]}</p>
      </div>
      {!data ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : (
        <FeatureForm key={feature} feature={feature} settings={data} />
      )}
    </section>
  );
}

function FeatureForm({ feature, settings }: { feature: AiFeature; settings: AiSettingsDto }) {
  const { t } = useI18n();
  const a = t.ai;
  const queryClient = useQueryClient();
  const initial = settings.features[feature];
  const [model, setModel] = useState(initial.model ?? "");
  const [effort, setEffort] = useState<AiEffort | "">(initial.effort ?? "");
  const [saved, setSaved] = useState(false);
  const models = AI_MODELS[settings.provider];
  const generalModel = models.find((m) => m.id === settings.model)?.label ?? settings.model;

  const save = useMutation({
    mutationFn: () => api.saveAiFeature(feature, { model: model || null, effort: effort || null }),
    onSuccess: (result) => {
      queryClient.setQueryData(["ai", "settings"], result);
      setSaved(true);
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    save.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {!(settings.enabled && settings.hasKey) && (
        <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
          {a.notReady}{" "}
          <Link to="/profile/ai" className="underline">{a.general}</Link>
        </p>
      )}
      <div>
        <label className="label" htmlFor={`ai-${feature}-model`}>{a.model}</label>
        <select id={`ai-${feature}-model`} className="input" value={model} onChange={(e) => setModel(e.target.value)}>
          <option value="">{a.inherit(generalModel)}</option>
          {models.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`ai-${feature}-effort`}>{a.effort}</label>
        <select
          id={`ai-${feature}-effort`}
          className="input"
          value={effort}
          onChange={(e) => setEffort(e.target.value as AiEffort | "")}
        >
          <option value="">{a.inherit(a.efforts[settings.effort])}</option>
          {AI_EFFORTS.map((e) => (
            <option key={e} value={e}>{a.efforts[e]}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-stone-500">{a.featureHint[feature]}</p>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
        {saved && <span className="text-sm text-stone-500">{t.common.saved}</span>}
      </div>
    </form>
  );
}
