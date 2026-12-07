import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { authClient } from "../lib/auth.ts";
import { useDialogs } from "./Confirm.tsx";
import { Icon } from "./Icon.tsx";

type Step =
  | { kind: "idle" }
  /** Asks for the password before enabling, disabling or new backup codes */
  | { kind: "password"; action: "enable" | "disable" | "codes" }
  /** Scan the QR code, enter the first code */
  | { kind: "scan"; uri: string; secret: string; backupCodes: string[] }
  /** Backup codes, shown once */
  | { kind: "codes"; backupCodes: string[] };

/**
 * Profile → Security: two-factor authentication with an authenticator app (TOTP). Switching on
 * shows a QR code (and the secret for typing), takes one code to confirm and then shows the
 * backup codes once. A password sign-in then asks for a code; passkeys do not.
 */
export function TwoFactorCard() {
  const { t } = useI18n();
  const f = t.twoFactor;
  const { confirm } = useDialogs();
  const { data: session, refetch } = authClient.useSession();
  const enabled = !!session?.user.twoFactorEnabled;
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (step.kind !== "scan") return setQr(null);
    void QRCode.toDataURL(step.uri, { margin: 1, width: 200 }).then(setQr);
  }, [step]);

  const reset = () => {
    setStep({ kind: "idle" });
    setPassword("");
    setCode("");
    setError(null);
  };

  async function run<T>(call: Promise<{ data: T | null; error: unknown }>): Promise<T | null> {
    setBusy(true);
    setError(null);
    const { data, error } = await call;
    setBusy(false);
    if (error) {
      setError(error);
      return null;
    }
    return data;
  }

  async function onPassword(e: FormEvent) {
    e.preventDefault();
    if (step.kind !== "password") return;
    if (step.action === "enable") {
      const data = await run(authClient.twoFactor.enable({ password, method: "totp" }));
      if (!data || data.method !== "totp") return;
      const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
      setStep({ kind: "scan", uri: data.totpURI, secret, backupCodes: data.backupCodes });
    } else if (step.action === "codes") {
      const data = await run(authClient.twoFactor.generateBackupCodes({ password }));
      if (data) setStep({ kind: "codes", backupCodes: data.backupCodes });
    } else {
      const data = await run(authClient.twoFactor.disable({ password }));
      if (data) {
        reset();
        await refetch();
      }
    }
    setPassword("");
  }

  async function onCode(e: FormEvent) {
    e.preventDefault();
    if (step.kind !== "scan") return;
    const data = await run(authClient.twoFactor.verifyTotp({ code: code.trim() }));
    if (!data) return;
    setCode("");
    setStep({ kind: "codes", backupCodes: step.backupCodes });
    await refetch();
  }

  function downloadCodes(codes: string[]) {
    const blob = new Blob([`${f.codesFileTitle}\n\n${codes.join("\n")}\n`], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "trackalizer-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="lock" className="size-5 text-brand-700 dark:text-brand-500" />
          {f.title}
          {enabled && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{f.on}</span>}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{f.intro}</p>
      </div>

      {step.kind === "idle" &&
        (enabled ? (
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => setStep({ kind: "password", action: "codes" })}>
              {f.newCodes}
            </button>
            <button
              className="btn-secondary"
              onClick={async () => (await confirm(f.confirmDisable, { confirmLabel: f.disable })) && setStep({ kind: "password", action: "disable" })}
            >
              {f.disable}
            </button>
          </div>
        ) : (
          <button className="btn-primary" onClick={() => setStep({ kind: "password", action: "enable" })}>
            <Icon name="lock" className="size-4" />
            {f.enable}
          </button>
        ))}

      {step.kind === "password" && (
        <form onSubmit={onPassword} className="space-y-3">
          <div>
            <label className="label" htmlFor="tf-password">{f.passwordLabel}</label>
            <input id="tf-password" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus />
          </div>
          <div className="flex gap-2">
            <button className="btn-primary" disabled={busy}>{t.common.next}</button>
            <button type="button" className="btn-secondary" onClick={reset}>{t.common.cancel}</button>
          </div>
        </form>
      )}

      {step.kind === "scan" && (
        <form onSubmit={onCode} className="space-y-3">
          <p className="text-sm">{f.scan}</p>
          <div className="flex flex-wrap items-center gap-4">
            {qr && <img src={qr} alt={f.qrAlt} className="size-44 rounded-lg bg-white p-1" />}
            <div className="min-w-0 space-y-1 text-sm">
              <p className="text-stone-500">{f.manual}</p>
              <code className="block break-all rounded bg-stone-100 px-2 py-1.5 font-mono text-xs dark:bg-stone-800">{step.secret}</code>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="tf-code">{f.codeLabel}</label>
            <input
              id="tf-code"
              className="input max-w-40 font-mono tracking-widest"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              required
              autoFocus
            />
          </div>
          <div className="flex gap-2">
            <button className="btn-primary" disabled={busy || code.length !== 6}>{f.confirm}</button>
            <button type="button" className="btn-secondary" onClick={reset}>{t.common.cancel}</button>
          </div>
        </form>
      )}

      {step.kind === "codes" && (
        <div className="space-y-3">
          <p className="text-sm">{f.codesIntro}</p>
          <ul className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-3 font-mono text-sm sm:grid-cols-3 dark:bg-stone-800">
            {step.backupCodes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => downloadCodes(step.backupCodes)}>
              <Icon name="download" className="size-4" />
              {f.download}
            </button>
            <button className="btn-secondary" onClick={() => void navigator.clipboard.writeText(step.backupCodes.join("\n"))}>
              <Icon name="content_copy" className="size-4" />
              {f.copy}
            </button>
            <button className="btn-primary" onClick={reset}>{f.done}</button>
          </div>
        </div>
      )}

      {error != null && <p className="text-sm text-red-600">{errorText(t, error, f.failed)}</p>}
    </section>
  );
}
