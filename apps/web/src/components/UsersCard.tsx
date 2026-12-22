import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserAdminDto } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";
import { useDialogs } from "./Confirm.tsx";
import { Icon } from "./Icon.tsx";

const USERS_QUERY = ["users"] as const;

/** Better Auth client calls return { error } instead of throwing; turn that into a thrown error. */
async function unwrap<T>(call: Promise<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw error;
  return data as T;
}

/**
 * System → Users (admins): the accounts, a new account (sign-up is only open for the first
 * one), disable/enable and set a new password. The own account cannot be changed here.
 */
export function UsersCard() {
  const { t, locale } = useI18n();
  const u = t.users;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const { data: users, isLoading, error } = useQuery({ queryKey: USERS_QUERY, queryFn: api.users });
  const refresh = () => queryClient.invalidateQueries({ queryKey: USERS_QUERY });
  const [passwordFor, setPasswordFor] = useState<string | null>(null);

  const ban = useMutation({
    mutationFn: (user: UserAdminDto) =>
      unwrap(user.banned ? authClient.admin.unbanUser({ userId: user.id }) : authClient.admin.banUser({ userId: user.id })),
    onSettled: refresh,
  });
  const resetTwoFactor = useMutation({ mutationFn: (user: UserAdminDto) => api.resetTwoFactor(user.id), onSettled: refresh });
  const date = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Icon name="group" className="size-5 text-brand-700 dark:text-brand-500" />
            {u.title}
          </h2>
          <p className="mt-1 text-sm text-stone-500">{u.intro}</p>
        </div>
        {isLoading ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : error ? (
          <p className="text-sm text-red-600">{errorText(t, error)}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {(users ?? []).map((user) => {
              const self = user.id === session?.user.id;
              return (
                <li key={user.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-48 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {user.name}
                        {user.role === "admin" && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{u.admin}</span>}
                        {user.banned && <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-400">{u.disabled}</span>}
                        {user.twoFactor && <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">{u.twoFactor}</span>}
                        {self && <span className="text-xs font-normal text-stone-500">{u.you}</span>}
                      </p>
                      <p className="truncate text-stone-500">{user.email}</p>
                      <p className="text-xs text-stone-500">
                        {u.created(date(user.createdAt))} · {user.lastSignInAt ? u.lastSignIn(date(user.lastSignInAt)) : u.neverSignedIn}
                      </p>
                    </div>
                    {!self && (
                      <div className="flex flex-wrap gap-2">
                        <button className="btn-secondary" onClick={() => setPasswordFor(passwordFor === user.id ? null : user.id)}>
                          <Icon name="lock_reset" className="size-4" />
                          {u.setPassword}
                        </button>
                        {user.twoFactor && (
                          <button
                            className="btn-secondary"
                            disabled={resetTwoFactor.isPending}
                            onClick={async () => (await confirm(u.confirmResetTwoFactor(user.name), { confirmLabel: u.resetTwoFactor })) && resetTwoFactor.mutate(user)}
                          >
                            {u.resetTwoFactor}
                          </button>
                        )}
                        <button
                          className="btn-secondary"
                          disabled={ban.isPending}
                          onClick={async () => {
                            if (user.banned || (await confirm(u.confirmDisable(user.name), { confirmLabel: u.disable }))) ban.mutate(user);
                          }}
                        >
                          <Icon name={user.banned ? "lock_open" : "block"} className="size-4" />
                          {user.banned ? u.enable : u.disable}
                        </button>
                      </div>
                    )}
                  </div>
                  {passwordFor === user.id && <PasswordForm user={user} onDone={() => setPasswordFor(null)} />}
                </li>
              );
            })}
          </ul>
        )}
        {(ban.error ?? resetTwoFactor.error) && <p className="text-sm text-red-600">{errorText(t, ban.error ?? resetTwoFactor.error)}</p>}
      </section>
      <CreateUserForm onCreated={refresh} />
    </div>
  );
}

/**
 * New password for another account: the server ends its sessions; API tokens, OAuth grants,
 * passkeys and the calendar address go too unless unticked (an account someone else got into).
 * Password first: the second call ends the sessions again, so nothing opened in between stays.
 */
function PasswordForm({ user, onDone }: { user: UserAdminDto; onDone: () => void }) {
  const { t } = useI18n();
  const u = t.users;
  const [password, setPassword] = useState("");
  const [deleteTokens, setDeleteTokens] = useState(true);
  const save = useMutation({
    mutationFn: async () => {
      await unwrap(authClient.admin.setUserPassword({ userId: user.id, newPassword: password }));
      if (deleteTokens) await api.deleteUserTokens(user.id);
    },
    onSuccess: onDone,
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 rounded-lg bg-stone-50 p-3 dark:bg-stone-800/50">
      <div className="min-w-48 flex-1">
        <label className="label" htmlFor={`pw-${user.id}`}>{u.newPassword(user.name)}</label>
        <input
          id={`pw-${user.id}`}
          type="password"
          className="input"
          value={password}
          minLength={12}
          autoComplete="new-password"
          onChange={(e) => setPassword(e.target.value)}
          required
          autoFocus
        />
      </div>
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
      <button type="button" className="btn-secondary" onClick={onDone}>{t.common.cancel}</button>
      <label className="flex w-full items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 shrink-0 accent-brand-700" checked={deleteTokens} onChange={(e) => setDeleteTokens(e.target.checked)} />
        {u.deleteTokens}
      </label>
      {save.error && <p className="w-full text-sm text-red-600">{errorText(t, save.error)}</p>}
    </form>
  );
}

/** Creates an account with role "user"; the person signs in with the password given here. */
function CreateUserForm({ onCreated }: { onCreated: () => void }) {
  const { t } = useI18n();
  const u = t.users;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const create = useMutation({
    mutationFn: () => unwrap(authClient.admin.createUser({ name: name.trim(), email: email.trim(), password, role: "user" })),
    onSuccess: () => {
      setName("");
      setEmail("");
      setPassword("");
      onCreated();
    },
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }
  return (
    <form onSubmit={onSubmit} className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="person_add" className="size-5 text-brand-700 dark:text-brand-500" />
          {u.create}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{u.createIntro}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="new-user-name">{t.login.name}</label>
          <input id="new-user-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" />
        </div>
        <div>
          <label className="label" htmlFor="new-user-email">{t.login.email}</label>
          <input id="new-user-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="new-user-password">{u.initialPassword}</label>
          <input
            id="new-user-password"
            type="password"
            className="input"
            value={password}
            minLength={12}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
          />
        </div>
      </div>
      {create.error && <p className="text-sm text-red-600">{errorText(t, create.error)}</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={create.isPending}>
          <Icon name="person_add" className="size-4" />
          {u.createButton}
        </button>
        {create.isSuccess && <span className="text-sm text-brand-700 dark:text-brand-500">{u.createdOk}</span>}
      </div>
    </form>
  );
}
