import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

const QUERY = ["booking-source", "settings"] as const;

/** Profile → Connections → Booking source: address and token (write-only), and a test that shows which accounts it feeds. */
export function BookingSourceCard() {
  const { t } = useI18n();
  const s = t.bookingSource;
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: QUERY, queryFn: api.bookingSourceSettings });
  const [url, setUrl] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const test = useMutation({ mutationFn: api.bookingSourceBanks });
  const save = useMutation({
    mutationFn: api.saveBookingSourceSettings,
    onSuccess: (saved) => {
      qc.setQueryData(QUERY, saved);
      void qc.invalidateQueries({ queryKey: ["booking-source", "banks"] });
      setToken("");
      setUrl(null);
      test.reset();
    },
  });

  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  const address = url ?? data.url ?? "";

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ url: address.trim() || null, ...(token.trim() ? { token: token.trim() } : {}) });
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="account_balance" className="size-5 text-brand-700 dark:text-brand-500" />
          {s.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{s.intro}</p>
      </div>
      <div>
        <label className="label" htmlFor="booking-source-url">{s.url}</label>
        <input id="booking-source-url" className="input" type="url" inputMode="url" placeholder="http://booking-source:8080" value={address} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
      </div>
      <div>
        <label className="label" htmlFor="booking-source-token">{s.token}</label>
        <input id="booking-source-token" type="password" className="input" value={token} onChange={(e) => setToken(e.target.value)} placeholder={data.hasToken ? s.tokenKept(data.tokenHint ?? "") : ""} autoComplete="new-password" />
        <p className="mt-1 text-xs text-stone-500">{s.tokenHint}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
        {data.url && data.hasToken && (
          <button type="button" className="btn-secondary" disabled={test.isPending} onClick={() => test.mutate()}>{s.test}</button>
        )}
        {data.hasToken && (
          <button type="button" className="btn-secondary" disabled={save.isPending} onClick={() => save.mutate({ url: data.url, token: null })}>{s.removeToken}</button>
        )}
      </div>
      {test.data && (
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 text-brand-700 dark:text-brand-500">
            <Icon name="check_circle" className="size-4" />
            {s.ok}
          </p>
          <ul className="space-y-1">
            {test.data.flatMap((bank) =>
              bank.accounts.map((a) => (
                <li key={`${bank.id}-${a.id}`}>
                  {bank.name} · {a.name}: <span className={a.accountId ? "" : "text-amber-700 dark:text-amber-500"}>{a.accountId ? s.assigned : s.notAssigned}</span>
                </li>
              )),
            )}
          </ul>
        </div>
      )}
      {test.error && <p className="text-sm text-red-600">{errorText(t, test.error)}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
    </form>
  );
}
