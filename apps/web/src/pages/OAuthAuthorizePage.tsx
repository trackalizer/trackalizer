import { useMutation, useQuery } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import { oauthAuthorizeQuerySchema, TOKEN_SCOPES, type TokenScope } from "@trackalizer/shared";
import { useState } from "react";
import { Icon } from "../components/Icon.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";

/**
 * OAuth consent (`/oauth/authorize`): an MCP client such as the claude.ai connector sends the
 * browser here. After signing in the user sees which app asks, picks the rights and allows or
 * denies; the browser then goes back to the app with a code (or with access_denied).
 */
export function OAuthAuthorizePage() {
  const { data: session, isPending } = authClient.useSession();
  const { t } = useI18n();
  const o = t.oauth;
  const search = window.location.search.slice(1);
  const parsed = oauthAuthorizeQuerySchema.safeParse(Object.fromEntries(new URLSearchParams(search)));
  const info = useQuery({ queryKey: ["oauth", search], queryFn: () => api.oauthRequest(search), enabled: !!session && parsed.success, retry: false });
  const settings = useQuery({ queryKey: ["mcp-settings"], queryFn: api.mcpSettings, enabled: !!session });
  const [grant, setGrant] = useState<TokenScope | null>(null);
  const decide = useMutation({
    mutationFn: (approve: boolean) => api.oauthDecide({ ...parsed.data!, approve, grant: grant ?? info.data!.requested }),
    onSuccess: ({ redirect }) => window.location.assign(redirect),
  });

  if (isPending) return <Shell><p className="text-sm text-stone-500">{t.common.loading}</p></Shell>;
  // Not signed in: the login page brings the browser back here
  if (!session) return <Navigate to="/login" search={{ next: `/oauth/authorize?${search}` }} />;
  if (!parsed.success || info.error) {
    return (
      <Shell>
        <p className="text-sm text-red-600">{o.invalid}</p>
        {info.error && <p className="text-xs text-stone-500">{errorText(t, info.error)}</p>}
      </Shell>
    );
  }
  if (!info.data) return <Shell><p className="text-sm text-stone-500">{t.common.loading}</p></Shell>;

  const chosen = grant ?? info.data.requested;
  const target = info.data.returnTo;
  const reachable = settings.data?.access === "any";
  return (
    <Shell>
      <div className="space-y-2">
        <p className="font-medium">{o.asks(info.data.clientName)}</p>
        <p className="text-sm text-stone-500">{o.nameUnchecked}</p>
        <p className="text-sm wrap-anywhere text-stone-500">
          {target.kind === "web" ? o.returnsTo(target.host) : o.returnsToApp(target.scheme)}
        </p>
        {info.data.existing && <p className="text-sm text-stone-500">{o.existing}</p>}
      </div>
      <fieldset className="space-y-2">
        <legend className="label">{o.rights}</legend>
        {TOKEN_SCOPES.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm">
            <input type="radio" name="grant" checked={chosen === s} onChange={() => setGrant(s)} />
            {o.scopes[s]}
          </label>
        ))}
        <p className="text-xs text-stone-500">{o.rightsHint}</p>
      </fieldset>
      {settings.data && !reachable && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
          <Icon name="warning" className="size-4 shrink-0" />
          {o.notReachable}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={decide.isPending || decide.isSuccess} onClick={() => decide.mutate(true)}>
          {o.allow}
        </button>
        <button className="btn-secondary" disabled={decide.isPending || decide.isSuccess} onClick={() => decide.mutate(false)}>
          {o.deny}
        </button>
      </div>
      {decide.isSuccess && <p className="text-sm text-stone-500">{o.redirecting}</p>}
      {decide.error && <p className="text-sm text-red-600">{errorText(t, decide.error)}</p>}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-md space-y-5">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <img src="/favicon.svg" alt="" className="size-7" />
          {t.oauth.title}
        </h1>
        {children}
      </div>
    </div>
  );
}
