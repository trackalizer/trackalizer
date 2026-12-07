import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OffServer } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

const QUERY = ["off", "settings"] as const;

/** Profile → Connections → Open Food Facts: the user's OFF account for reporting products (password write-only). */
export function OffAccountCard() {
  const { t } = useI18n();
  const o = t.off.account;
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: QUERY, queryFn: api.offSettings });
  const [username, setUsername] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [server, setServer] = useState<OffServer | null>(null);
  const test = useMutation({ mutationFn: api.testOff });
  const save = useMutation({
    mutationFn: api.saveOffSettings,
    onSuccess: (s) => {
      qc.setQueryData(QUERY, s);
      void qc.invalidateQueries({ queryKey: ["off", "cases"] });
      setUsername(null);
      setPassword("");
      setServer(null);
      test.reset();
    },
  });

  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  const name = username ?? data.username ?? "";
  const target = server ?? data.server;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ username: name.trim() || null, server: target, ...(password ? { password } : {}) });
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="grocery" className="size-5 text-brand-700 dark:text-brand-500" />
          {o.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{o.intro}</p>
      </div>
      <div>
        <label className="label" htmlFor="off-user">{o.username}</label>
        <input id="off-user" className="input" value={name} onChange={(e) => setUsername(e.target.value)} autoComplete="off" maxLength={100} />
        <p className="mt-1 text-xs text-stone-500">{o.usernameHint}</p>
      </div>
      <div>
        <label className="label" htmlFor="off-password">{o.password}</label>
        <input
          id="off-password"
          type="password"
          className="input"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={data.hasPassword ? o.passwordKept : ""}
          autoComplete="new-password"
        />
      </div>
      <div>
        <label className="label" htmlFor="off-server">{o.server}</label>
        <select id="off-server" className="input" value={target} onChange={(e) => setServer(e.target.value as OffServer)}>
          <option value="production">{o.servers.production}</option>
          <option value="staging">{o.servers.staging}</option>
        </select>
        <p className="mt-1 text-xs text-stone-500">{o.serverHint}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
        {data.username && data.hasPassword && (
          <button type="button" className="btn-secondary" disabled={test.isPending} onClick={() => test.mutate()}>
            {o.test}
          </button>
        )}
        {data.username && (
          <button type="button" className="btn-secondary" disabled={save.isPending} onClick={() => save.mutate({ username: null, password: null, server: data.server })}>
            {o.remove}
          </button>
        )}
      </div>
      {test.isSuccess && (
        <p className="flex items-center gap-2 text-sm text-brand-700 dark:text-brand-500">
          <Icon name="check_circle" className="size-4" />
          {o.ok}
        </p>
      )}
      {test.error && <p className="text-sm text-red-600">{errorText(t, test.error)}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
    </form>
  );
}
