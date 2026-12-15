import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { LanguageToggle } from "../components/LanguageToggle.tsx";
import { ThemeToggle } from "../components/ThemeToggle.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";
import { safeNextPath } from "@trackalizer/shared";
import { SOURCE_URL } from "../lib/source.ts";

export function LoginPage() {
  const { data: session } = authClient.useSession();
  const navigate = useNavigate();
  // Back to where sign-in was needed (e.g. the OAuth consent page), else the start page
  // (checked again here: the router merges the unchecked search of the root route into this one)
  const raw = useSearch({ from: "/login" }).next;
  const next = typeof raw === "string" ? safeNextPath(raw, window.location.origin) : null;
  const done = () => (next ? navigate({ href: next }) : navigate({ to: "/" }));
  const { t } = useI18n();
  const [chosenMode, setMode] = useState<"signin" | "signup">("signin");
  // "Create account" only for the first account; further ones are created under System → Users
  const signup = useQuery({ queryKey: ["signup"], queryFn: api.signupStatus });
  const signupOpen = signup.data?.open ?? false;
  const mode = signupOpen ? chosenMode : "signin";
  // Opened under another address than PUBLIC_URL: the browser would drop the session cookie silently
  const configuredOrigin = signup.data?.origin;
  const wrongAddress = configuredOrigin !== undefined && configuredOrigin !== window.location.origin;
  const [name, setName] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // Second step of a password sign-in with two-factor authentication: app code or backup code
  const [twoFactor, setTwoFactor] = useState<null | "totp" | "backup">(null);
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(false);

  if (session && next) {
    // Already signed in: straight on (a full load, the target may carry a query string)
    window.location.replace(next);
    return null;
  }
  if (session) return <Navigate to="/" />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (mode === "signin") {
      const { data, error } = await authClient.signIn.email({ email, password });
      setBusy(false);
      if (error) return setError(error);
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        setPassword("");
        return setTwoFactor("totp");
      }
    } else {
      // The first account needs the setup code from the server log (an extra body field)
      const input = { email, password, name, setupCode: setupCode.trim() };
      const { error } = await authClient.signUp.email(input);
      setBusy(false);
      if (error) return setError(error);
    }
    await done();
  }

  async function onCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const input = { code: code.trim(), trustDevice: trust };
    const { error } =
      twoFactor === "backup" ? await authClient.twoFactor.verifyBackupCode(input) : await authClient.twoFactor.verifyTotp(input);
    setBusy(false);
    if (error) return setError({ ...error, fallback: "code" });
    await done();
  }

  async function onPasskey() {
    setError(null);
    const result = await authClient.signIn.passkey();
    if (result?.error) return setError({ ...result.error, fallback: "passkey" });
    await done();
  }

  const errorMessage =
    error != null &&
    errorText(
      t,
      error,
      (error as { fallback?: string }).fallback === "passkey"
        ? t.errors.passkeyFailed
        : (error as { fallback?: string }).fallback === "code"
          ? t.errors.invalidCode
          : t.errors.signInFailed,
    );

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4">
      <div className="absolute right-4 top-4 flex gap-2">
        <LanguageToggle />
        <ThemeToggle />
      </div>
      <div className="card w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-9" />
          <div>
            <h1 className="text-lg font-semibold">Trackalizer</h1>
            <p className="text-sm text-stone-500">{mode === "signin" ? t.login.signIn : t.login.signUp}</p>
          </div>
        </div>
        {wrongAddress && (
          <div role="alert" className="mb-5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-200">
            <p>{t.login.wrongAddress(window.location.origin, configuredOrigin)}</p>
            <a className="mt-1 inline-block font-medium underline" href={`${configuredOrigin}${window.location.pathname}`}>
              {t.login.openConfigured(configuredOrigin)}
            </a>
          </div>
        )}

        {twoFactor ? (
          <form onSubmit={onCode} className="space-y-4">
            <div>
              <p className="font-medium">{t.twoFactor.loginTitle}</p>
              <p className="text-sm text-stone-500">{twoFactor === "totp" ? t.twoFactor.loginHint : t.twoFactor.loginBackupHint}</p>
            </div>
            <div>
              <label className="label" htmlFor="code">{twoFactor === "totp" ? t.twoFactor.codeLabel : t.twoFactor.backupLabel}</label>
              <input
                id="code"
                className="input font-mono tracking-widest"
                inputMode={twoFactor === "totp" ? "numeric" : "text"}
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(twoFactor === "totp" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value)}
                required
                autoFocus
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-brand-700" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
              {t.twoFactor.trust}
            </label>
            {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}
            <button type="submit" className="btn-primary w-full" disabled={busy || (twoFactor === "totp" && code.length !== 6)}>
              {t.login.signIn}
            </button>
            <div className="flex flex-col items-center gap-2 text-sm">
              <button
                type="button"
                className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                onClick={() => {
                  setCode("");
                  setError(null);
                  setTwoFactor(twoFactor === "totp" ? "backup" : "totp");
                }}
              >
                {twoFactor === "totp" ? t.twoFactor.useBackup : t.twoFactor.useApp}
              </button>
              <button
                type="button"
                className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                onClick={() => {
                  setCode("");
                  setError(null);
                  setTwoFactor(null);
                }}
              >
                {t.twoFactor.back}
              </button>
            </div>
          </form>
        ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {mode === "signup" && (
            <div>
              <label className="label" htmlFor="name">{t.login.name}</label>
              <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
          )}
          {mode === "signup" && (
            <div>
              <label className="label" htmlFor="setup-code">{t.login.setupCode}</label>
              <input id="setup-code" className="input" autoComplete="off" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} required />
              <p className="mt-1 text-xs text-stone-500">{t.login.setupCodeHint}</p>
            </div>
          )}
          <div>
            <label className="label" htmlFor="email">{t.login.email}</label>
            <input id="email" type="email" autoComplete="username webauthn" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="password">{t.login.password}</label>
            <input
              id="password"
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              minLength={12}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {mode === "signin" ? t.login.signIn : t.login.signUp}
          </button>
        </form>
        )}

        {mode === "signin" && !twoFactor && (
          <button className="btn-secondary mt-3 w-full" onClick={onPasskey}>
            {t.login.passkey}
          </button>
        )}

        {signupOpen && !twoFactor && (
          <button
            className="mt-4 w-full text-center text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
            onClick={() => {
              setError(null);
              setMode(mode === "signin" ? "signup" : "signin");
            }}
          >
            {mode === "signin" ? t.login.toSignUp : t.login.toSignIn}
          </button>
        )}
      </div>
      <footer className="absolute bottom-4 left-0 right-0 text-center text-xs text-stone-500">
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="hover:text-stone-900 dark:hover:text-stone-100">
          {t.common.sourceCode}
        </a>
      </footer>
    </div>
  );
}
