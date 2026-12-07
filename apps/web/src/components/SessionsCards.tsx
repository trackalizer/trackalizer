import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "./Confirm.tsx";
import { describeUserAgent, type LoginEventDto } from "@trackalizer/shared";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import type { Messages } from "../i18n/de.ts";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";
import { Icon } from "./Icon.tsx";

/** Days the server keeps sign-in attempts (LOGIN_EVENT_DAYS in apps/server/src/auth.ts). */
const HISTORY_DAYS = 180;

function deviceLabel(t: Messages, userAgent: string | null | undefined) {
  const d = describeUserAgent(userAgent);
  const name = d.app ? t.sessions.app : d.client && d.os ? t.sessions.on(d.client, d.os) : (d.client ?? d.os ?? t.sessions.unknownDevice);
  return { name, icon: d.mobile ? ("mobile" as const) : ("computer" as const) };
}

function useDateTime() {
  const { locale } = useI18n();
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (d: Date | string) => fmt.format(new Date(d));
}

/** Profile → Devices & sign-ins: active sessions (sign out) and the sign-in history. */
export function SessionsCards() {
  return (
    <>
      <DevicesCard />
      <HistoryCard />
    </>
  );
}

function DevicesCard() {
  const { t } = useI18n();
  const { confirm } = useDialogs();
  const s = t.sessions;
  const when = useDateTime();
  const queryClient = useQueryClient();
  const { data: current } = authClient.useSession();
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: api.sessions,
  });
  const revoke = useMutation({
    mutationFn: async (id: string | null) => {
      if (id) return api.deleteSession(id);
      const { error } = await authClient.revokeOtherSessions();
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const others = sessions.data?.filter((x) => x.id !== current?.session.id) ?? [];

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="devices" className="size-5 text-brand-700 dark:text-brand-500" />
          {s.devices}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{s.devicesIntro}</p>
      </div>
      {sessions.isPending ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : sessions.error ? (
        <p className="text-sm text-red-600">{errorText(t, sessions.error)}</p>
      ) : (
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {sessions.data.map((x) => {
            const device = deviceLabel(t, x.userAgent);
            const isCurrent = x.id === current?.session.id;
            return (
              <li key={x.id} className="flex items-center gap-3 py-3">
                <Icon name={device.icon} className="size-6 shrink-0 text-stone-500" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {device.name}
                    {isCurrent && (
                      <span className="rounded-full bg-brand-600/15 px-2 py-0.5 text-xs text-brand-700 dark:text-brand-500">
                        {s.thisDevice}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-stone-500">
                    {s.signedIn(when(x.createdAt))}
                    {x.ipAddress && ` · ${s.ip(x.ipAddress)}`}
                  </p>
                </div>
                {!isCurrent && (
                  <button
                    className="btn-secondary shrink-0"
                    disabled={revoke.isPending}
                    onClick={async () => (await confirm(s.confirmSignOut, { confirmLabel: t.nav.signOut })) && revoke.mutate(x.id)}
                  >
                    <Icon name="logout" className="size-4" />
                    {s.signOut}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {revoke.error && <p className="text-sm text-red-600">{errorText(t, revoke.error)}</p>}
      {others.length > 1 && (
        <button className="btn-secondary" disabled={revoke.isPending} onClick={async () => (await confirm(s.confirmSignOutOthers, { confirmLabel: t.nav.signOut })) && revoke.mutate(null)}>
          <Icon name="logout" className="size-4" />
          {s.signOutOthers}
        </button>
      )}
    </section>
  );
}

function HistoryCard() {
  const { t } = useI18n();
  const s = t.sessions;
  const when = useDateTime();
  const logins = useQuery({ queryKey: ["logins"], queryFn: api.logins });

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="history" className="size-5 text-brand-700 dark:text-brand-500" />
          {s.history}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{s.historyIntro(HISTORY_DAYS)}</p>
      </div>
      {logins.isPending ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : logins.error ? (
        <p className="text-sm text-red-600">{errorText(t, logins.error)}</p>
      ) : logins.data.length === 0 ? (
        <p className="text-sm text-stone-500">{s.empty}</p>
      ) : (
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {logins.data.map((l) => (
            <HistoryRow key={l.id} login={l} when={when(l.createdAt)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function HistoryRow({ login, when }: { login: LoginEventDto; when: string }) {
  const { t } = useI18n();
  const s = t.sessions;
  const device = deviceLabel(t, login.userAgent);
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon
        name={login.success ? "check_circle" : "cancel"}
        className={`mt-0.5 size-5 shrink-0 ${login.success ? "text-brand-700 dark:text-brand-500" : "text-red-600"}`}
      />
      <div className="min-w-0 flex-1 text-sm">
        <p>
          <span className="font-medium">{login.success ? s.success : s.failed}</span>
          <span className="text-stone-500"> · {s.methods[login.method]} · {when}</span>
        </p>
        <p className="text-xs text-stone-500">
          {device.name}
          {login.ipAddress && ` · ${s.ip(login.ipAddress)}`}
        </p>
      </div>
    </li>
  );
}
