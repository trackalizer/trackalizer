import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "./Confirm.tsx";
import {
  AI_EFFORTS,
  AI_MODELS,
  AI_PROVIDERS,
  type AiEffort,
  type AiProvider,
  type AiSettingsDto,
} from "@trackalizer/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";
import { Segmented } from "./Segmented.tsx";

/** Profile → AI: provider, model, API key (stored encrypted), options, connection test. */
export function AiSettingsCard() {
  const { t } = useI18n();
  const { data, isLoading } = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings });
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="wand_stars" className="size-5 text-brand-700 dark:text-brand-500" />
          {t.ai.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{t.ai.intro}</p>
      </div>
      {isLoading || !data ? <p className="text-sm text-stone-500">{t.common.loading}</p> : <AiForm initial={data} />}
    </section>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-stone-500">{hint}</span>
      </span>
    </label>
  );
}

function AiForm({ initial }: { initial: AiSettingsDto }) {
  const { t } = useI18n();
  const { confirm } = useDialogs();
  const a = t.ai;
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [provider, setProvider] = useState<AiProvider>(initial.provider);
  const [model, setModel] = useState(initial.model);
  const [effort, setEffort] = useState<AiEffort>(initial.effort);
  const [promptCaching, setPromptCaching] = useState(initial.promptCaching);
  const [refusalFallback, setRefusalFallback] = useState(initial.refusalFallback);
  const [apiKey, setApiKey] = useState("");
  const [saved, setSaved] = useState<AiSettingsDto>(initial);
  const [message, setMessage] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (removeKey: boolean) =>
      api.saveAiSettings({
        enabled,
        provider,
        model,
        effort,
        promptCaching,
        refusalFallback,
        apiKey: removeKey ? null : apiKey.trim() || undefined,
      }),
    onSuccess: (result) => {
      setSaved(result);
      setApiKey("");
      setMessage(t.common.saved);
      queryClient.setQueryData(["ai", "settings"], result);
    },
  });
  const test = useMutation({ mutationFn: api.testAi });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    test.reset();
    save.mutate(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <Toggle checked={enabled} onChange={setEnabled} label={a.enabled} hint={a.enabledHint} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="ai-provider">{a.provider}</label>
          <select id="ai-provider" className="input" value={provider} onChange={(e) => setProvider(e.target.value as AiProvider)}>
            {AI_PROVIDERS.map((p) => (
              <option key={p} value={p}>{a.providers[p]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-model">{a.model}</label>
          <select id="ai-model" className="input" value={model} onChange={(e) => setModel(e.target.value)}>
            {AI_MODELS[provider].map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="-mt-2 text-xs text-stone-500">{a.modelHint}</p>


      <div>
        <label className="label" htmlFor="ai-key">{a.apiKey}</label>
        <div className="flex gap-2">
          <input
            id="ai-key"
            type="password"
            autoComplete="off"
            className="input font-mono"
            placeholder={saved.hasKey ? a.keyStored(saved.keyHint ?? "") : "sk-ant-…"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          {saved.hasKey && (
            <button
              type="button"
              className="btn-secondary shrink-0"
              disabled={save.isPending}
              onClick={async () => {
                if (await confirm(a.confirmRemoveKey, { confirmLabel: t.common.remove })) save.mutate(true);
              }}
            >
              <Icon name="delete" className="size-4" />
              {t.common.remove}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-stone-500">{a.apiKeyHint}</p>
      </div>

      <div>
        <span className="label">{a.effort}</span>
        <Segmented value={effort} options={AI_EFFORTS.map((e) => ({ value: e, label: a.efforts[e] }))} onChange={setEffort} />
        <p className="mt-1 text-xs text-stone-500">{a.effortHint}</p>
      </div>

      <div className="space-y-3">
        <Toggle checked={promptCaching} onChange={setPromptCaching} label={a.promptCaching} hint={a.promptCachingHint} />
        <Toggle checked={refusalFallback} onChange={setRefusalFallback} label={a.refusalFallback} hint={a.refusalFallbackHint} />
      </div>

      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      {test.data && (
        <p className={`flex items-center gap-1.5 text-sm ${test.data.ok ? "text-brand-700 dark:text-brand-500" : "text-red-600"}`}>
          <Icon name={test.data.ok ? "check_circle" : "error"} className="size-4" />
          {test.data.ok ? a.testOk(test.data.model ?? model) : a.testErrors[test.data.error ?? "unknown"]}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
        <button
          type="button"
          className="btn-secondary"
          disabled={test.isPending || !saved.hasKey}
          title={saved.hasKey ? undefined : a.testNeedsKey}
          onClick={() => {
            setMessage(null);
            test.mutate();
          }}
        >
          <Icon name="network_check" className="size-4" />
          {test.isPending ? a.testing : a.test}
        </button>
        {message && <span className="text-sm text-stone-500">{message}</span>}
      </div>
    </form>
  );
}
