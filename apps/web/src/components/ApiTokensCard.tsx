import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "./Confirm.tsx";
import { TOKEN_SCOPES, type CreatedApiTokenDto, type TokenScope } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

/** Profile → API tokens: create (shown once), list, change rights, delete. */
export function ApiTokensCard() {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const k = t.tokens;
  const queryClient = useQueryClient();
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const { data: tokens } = useQuery({ queryKey: ["tokens"], queryFn: api.tokens });
  const [name, setName] = useState("");
  const [scope, setScope] = useState<TokenScope>("read");
  const [created, setCreated] = useState<CreatedApiTokenDto | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tokens"] });
  const create = useMutation({
    mutationFn: api.createToken,
    onSuccess: (token) => {
      setCreated(token);
      setName("");
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: api.deleteToken, onSettled: refresh });
  const changeScope = useMutation({
    mutationFn: ({ id, scope }: { id: string; scope: TokenScope }) => api.updateToken(id, { scope }),
    onSettled: refresh,
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ name, scope });
  }

  return (
    <div className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="key" className="size-5 text-brand-700 dark:text-brand-500" />
          {k.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{k.intro}</p>
      </div>

      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="token-name">{k.name}</label>
          <input
            id="token-name"
            className="input"
            required
            maxLength={60}
            placeholder={k.namePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="token-scope">{k.scope}</label>
          <select id="token-scope" className="input" value={scope} onChange={(e) => setScope(e.target.value as TokenScope)}>
            {TOKEN_SCOPES.map((s) => (
              <option key={s} value={s}>
                {k.scopes[s]}
              </option>
            ))}
          </select>
        </div>
        <button className="btn-primary" disabled={create.isPending}>
          {k.create}
        </button>
      </form>
      {create.error && <p className="text-sm text-red-600">{errorText(t, create.error)}</p>}

      {created && <CreatedToken token={created} onClose={() => setCreated(null)} />}

      <OauthHint />

      {tokens?.length === 0 && <p className="text-sm text-stone-500">{k.none}</p>}
      {!!tokens?.length && (
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {tokens.map((token) => (
            <li key={token.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {token.name}{" "}
                  {token.kind === "oauth" ? (
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-normal text-stone-600 dark:bg-stone-800 dark:text-stone-400">{k.oauth}</span>
                  ) : (
                    <span className="text-xs font-normal text-stone-500">· …{token.hint}</span>
                  )}
                </p>
                <p className="text-xs text-stone-500">
                  {k.created} {dateTime.format(new Date(token.createdAt))} ·{" "}
                  {token.lastUsedAt
                    ? `${k.lastUsed} ${dateTime.format(new Date(token.lastUsedAt))}${token.lastUsedIp ? ` (${token.lastUsedIp})` : ""}`
                    : k.neverUsed}
                </p>
              </div>
              <select
                className="input w-auto py-1 text-sm"
                aria-label={k.scopeOf(token.name)}
                value={token.scope}
                disabled={changeScope.isPending}
                onChange={(e) => changeScope.mutate({ id: token.id, scope: e.target.value as TokenScope })}
              >
                {TOKEN_SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {k.scopes[s]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-sm text-stone-400 hover:text-red-600"
                onClick={async () => (await confirm(token.kind === "oauth" ? k.confirmDeleteOauth(token.name) : k.confirmDelete(token.name))) && remove.mutate(token.id)}
              >
                <Icon name="delete" className="size-4" />
                {t.common.delete}
              </button>
            </li>
          ))}
        </ul>
      )}
      {changeScope.isSuccess && <p className="text-sm text-stone-500">{k.scopeChanged}</p>}
      {(changeScope.error || remove.error) && <p className="text-sm text-red-600">{errorText(t, (changeScope.error ?? remove.error)!)}</p>}
    </div>
  );
}

function CreatedToken({ token, onClose }: { token: CreatedApiTokenDto; onClose: () => void }) {
  const { t } = useI18n();
  const k = t.tokens;
  const [copied, setCopied] = useState<string | null>(null);
  const command = `claude mcp add --transport http trackalizer ${window.location.origin}/api/mcp --header "Authorization: Bearer ${token.token}"`;

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => setCopied(text));
  };

  return (
    <div className="space-y-3 rounded-lg bg-brand-50 p-4 text-sm dark:bg-brand-700/15">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <p className="font-semibold">{k.createdTitle}</p>
          <p className="text-stone-600 dark:text-stone-400">{k.createdHint}</p>
        </div>
        <button type="button" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200" aria-label={t.common.cancel} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <CopyLine text={token.token} copied={copied === token.token} onCopy={copy} />
      <p className="text-stone-600 dark:text-stone-400">{k.example}</p>
      <CopyLine text={command} copied={copied === command} onCopy={copy} />
    </div>
  );
}

function CopyLine({ text, copied, onCopy }: { text: string; copied: boolean; onCopy: (text: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 rounded bg-white px-2 py-1.5 text-xs break-all dark:bg-stone-900">{text}</code>
      <button type="button" className="text-stone-500 hover:text-brand-700" aria-label={copied ? t.tokens.copied : t.tokens.copy} onClick={() => onCopy(text)}>
        <Icon name={copied ? "check" : "content_copy"} />
      </button>
    </div>
  );
}

/** claude.ai, ChatGPT: no token, the connector address is enough – the app signs in via OAuth. */
function OauthHint() {
  const { t } = useI18n();
  const k = t.tokens;
  const url = `${window.location.origin}/api/mcp`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-stone-200 p-4 text-sm dark:border-stone-800">
      <p className="font-semibold">{k.oauthTitle}</p>
      <p className="text-stone-600 dark:text-stone-400">{k.oauthHint}</p>
      <CopyLine text={url} copied={copied} onCopy={(text) => void navigator.clipboard.writeText(text).then(() => setCopied(true))} />
    </div>
  );
}
