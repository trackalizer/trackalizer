import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

const QUERY = ["paperless", "settings"] as const;

/** Profile → Connections → Paperless: address and API token (write-only) of the user's Paperless-ngx, and a test. */
export function PaperlessCard() {
  const { t, locale } = useI18n();
  const p = t.paperless;
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: QUERY, queryFn: api.paperlessSettings });
  const [url, setUrl] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: api.savePaperlessSettings,
    onSuccess: (s) => {
      qc.setQueryData(QUERY, s);
      setToken("");
      setUrl(null);
      setTag(null);
      test.reset();
    },
  });
  const test = useMutation({ mutationFn: api.testPaperless });

  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  const address = url ?? data.url ?? "";
  const release = tag ?? data.tag ?? "";

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ url: address.trim() || null, tag: release.trim() || null, ...(token.trim() ? { token: token.trim() } : {}) });
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="description" className="size-5 text-brand-700 dark:text-brand-500" />
          {p.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{p.intro}</p>
      </div>
      <div>
        <label className="label" htmlFor="paperless-url">{p.url}</label>
        <input id="paperless-url" className="input" type="url" inputMode="url" placeholder="https://paperless.example.org" value={address} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
      </div>
      <div>
        <label className="label" htmlFor="paperless-token">{p.token}</label>
        <input
          id="paperless-token"
          type="password"
          className="input"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={data.hasToken ? p.tokenKept(data.tokenHint ?? "") : ""}
          autoComplete="new-password"
        />
        <p className="mt-1 text-xs text-stone-500">{p.tokenHint}</p>
      </div>
      <div>
        <label className="label" htmlFor="paperless-tag">{p.tag}</label>
        <input id="paperless-tag" className="input" value={release} placeholder="Trackalizer" onChange={(e) => setTag(e.target.value)} autoComplete="off" maxLength={100} />
        <p className="mt-1 text-xs text-stone-500">{data.tag || tag ? p.tagHint : p.tagNone}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
        {data.url && data.hasToken && (
          <button type="button" className="btn-secondary" disabled={test.isPending} onClick={() => test.mutate()}>
            {p.test}
          </button>
        )}
        {data.hasToken && (
          <button type="button" className="btn-secondary" disabled={save.isPending} onClick={() => save.mutate({ url: data.url, token: null })}>
            {p.removeToken}
          </button>
        )}
      </div>
      {test.data && (
        <p className="flex items-center gap-2 text-sm text-brand-700 dark:text-brand-500">
          <Icon name="check_circle" className="size-4" />
          {p.ok(test.data.documents.toLocaleString(locale))}
        </p>
      )}
      {test.error && <p className="text-sm text-red-600">{errorText(t, test.error)}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
    </form>
  );
}
