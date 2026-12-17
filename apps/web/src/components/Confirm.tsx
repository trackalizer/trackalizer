import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/index.tsx";

interface ConfirmOptions {
  /** Button text; default "Delete". */
  confirmLabel?: string;
  /** Red confirm button (default) – false for harmless actions. */
  danger?: boolean;
}

interface PromptOptions {
  label: string;
  initial?: string;
  maxLength?: number;
}

type Request =
  | { kind: "confirm"; message: string; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { kind: "prompt"; title: string; options: PromptOptions; resolve: (value: string | null) => void };

interface Dialogs {
  /** Asks in a small modal; resolves true when confirmed. Replaces `window.confirm`. */
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
  /** Asks for a line of text; resolves the trimmed text or null when cancelled. Replaces `window.prompt`. */
  prompt: (title: string, options: PromptOptions) => Promise<string | null>;
}

const DialogContext = createContext<Dialogs | null>(null);

export function useDialogs(): Dialogs {
  const value = useContext(DialogContext);
  if (!value) throw new Error("useDialogs needs a DialogProvider");
  return value;
}

/** Holds the one open confirm/prompt dialog of the app. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);

  const confirm = useCallback(
    (message: string, options: ConfirmOptions = {}) =>
      new Promise<boolean>((resolve) => setRequest({ kind: "confirm", message, options, resolve })),
    [],
  );
  const prompt = useCallback(
    (title: string, options: PromptOptions) =>
      new Promise<string | null>((resolve) => setRequest({ kind: "prompt", title, options, resolve })),
    [],
  );
  const [dialogs] = useState<Dialogs>(() => ({ confirm, prompt }));

  return (
    <DialogContext.Provider value={dialogs}>
      {children}
      {request && (
        <DialogView
          request={request}
          onDone={(value) => {
            setRequest(null);
            if (request.kind === "confirm") request.resolve(value === true);
            else request.resolve(typeof value === "string" ? value : null);
          }}
        />
      )}
    </DialogContext.Provider>
  );
}

function DialogView({ request, onDone }: { request: Request; onDone: (value: boolean | string | null) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(request.kind === "prompt" ? (request.options.initial ?? "") : "");
  const confirmButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (request.kind === "confirm") confirmButton.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone(request.kind === "confirm" ? false : null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [request, onDone]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (request.kind === "confirm") onDone(true);
    else if (text.trim()) onDone(text.trim());
  }

  const cancel = () => onDone(request.kind === "confirm" ? false : null);
  const danger = request.kind === "confirm" && request.options.danger !== false;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-sm dark:bg-black/70" onClick={cancel}>
      <form
        role="alertdialog"
        aria-modal="true"
        aria-label={request.kind === "confirm" ? request.message : request.title}
        className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 shadow-xl ring-1 ring-stone-900/10 dark:bg-stone-900 dark:ring-stone-700"
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
      >
        {request.kind === "confirm" ? (
          <p className="text-sm">{request.message}</p>
        ) : (
          <div>
            <label className="label" htmlFor="dialog-text">{request.title}</label>
            <input
              id="dialog-text"
              className="input"
              value={text}
              maxLength={request.options.maxLength}
              aria-label={request.options.label}
              onChange={(e) => setText(e.target.value)}
              autoFocus
              required
            />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={cancel}>
            {t.common.cancel}
          </button>
          <button
            ref={confirmButton}
            className={danger ? "btn-danger" : "btn-primary"}
            disabled={request.kind === "prompt" && !text.trim()}
          >
            {request.kind === "confirm" ? (request.options.confirmLabel ?? t.common.delete) : t.common.save}
          </button>
        </div>
      </form>
    </div>
  );
}
