import { useQueryClient } from "@tanstack/react-query";
import type { BookingSourceBankDto, BookingSourceImportDto } from "@trackalizer/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api, ApiError } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { Icon } from "./Icon.tsx";
import { Modal } from "./Modal.tsx";

const POLL_MS = 1500;
type Step = "pin" | "running" | "waiting_approval" | "done";

/**
 * Fetches a bank's bookings through the booking source: PIN, wait (with the approval in the
 * banking app), result. The PIN lives in this component's state only until it is sent – on purpose
 * no useMutation, which would keep its variables in the cache.
 */
export function BookingSourceDialog({ bank, onClose }: { bank: BookingSourceBankDto; onClose: () => void }) {
  const { t, locale } = useI18n();
  const s = t.bookingSource;
  const qc = useQueryClient();
  const [pin, setPin] = useState("");
  const [step, setStep] = useState<Step>("pin");
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<BookingSourceImportDto | null>(null);
  const job = useRef<string | null>(null);
  const open = useRef(true);

  // Closing the dialog or leaving the page cancels a running fetch
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      if (job.current) void api.cancelBookingSourceFetch(job.current).catch(() => undefined);
    };
  }, []);

  async function run(secret: string) {
    setError(null);
    setStep("running");
    try {
      const { id } = await api.startBookingSourceFetch({ bank: bank.id, secret });
      job.current = id;
      if (!open.current) return void api.cancelBookingSourceFetch(id).catch(() => undefined);
      for (;;) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (!open.current) return;
        const now = await api.bookingSourceFetch(id);
        if (now.state === "failed") throw new ApiError(502, now.error ?? "booking_source_failed");
        if (now.state === "done") break;
        setStep(now.state);
      }
      const taken = await api.importBookingSourceFetch(id);
      job.current = null;
      setResult(taken);
      setStep("done");
      void qc.invalidateQueries({ queryKey: ["budget"] });
    } catch (err) {
      job.current = null;
      setError(err);
      setStep("pin");
    } finally {
      void qc.invalidateQueries({ queryKey: ["booking-source", "banks"] });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const secret = pin;
    setPin("");
    void run(secret);
  }

  const money = (cents: number) => (cents / 100).toLocaleString(locale, { style: "currency", currency: "EUR" });

  return (
    <Modal title={s.dialogTitle(bank.name)} onClose={onClose}>
      {step === "pin" && (
        <form onSubmit={onSubmit} className="space-y-4">
          {error !== null && <p role="alert" className="text-sm text-red-600">{errorText(t, error)}</p>}
          <div>
            <label className="label" htmlFor="booking-source-pin">{s.pinLabel(bank.prompt, bank.name)}</label>
            <input id="booking-source-pin" type="password" className="input" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="off" autoFocus maxLength={200} />
            <p className="mt-1 text-xs text-stone-500">{s.pinHint}</p>
          </div>
          <button className="btn-primary" disabled={!pin}>{s.fetch}</button>
        </form>
      )}
      {(step === "running" || step === "waiting_approval") && (
        <div className="space-y-4" role="status">
          <p className="flex items-start gap-2">
            <Icon name={step === "running" ? "sync" : "mobile"} className="mt-0.5 size-5 shrink-0 text-brand-700 dark:text-brand-500" />
            <span>{step === "running" ? s.running : s.approve}</span>
          </p>
          <button className="btn-secondary" onClick={onClose}>{t.common.cancel}</button>
        </div>
      )}
      {step === "done" && result && (
        <div className="space-y-4">
          {result.accounts.map((a) => (
            <div key={a.accountId} className="space-y-1">
              <p className="font-medium">{a.name}</p>
              <p className="text-sm">{s.added(a.added)}</p>
              {a.balance && a.difference === 0 && (
                <p className="flex items-center gap-1 text-sm text-brand-700 dark:text-brand-500">
                  <Icon name="check_circle" className="size-4" />
                  {s.balanceOk(money(a.balance.amount))}
                </p>
              )}
              {a.balance && a.difference !== 0 && a.difference !== null && (
                <p className="text-sm text-amber-700 dark:text-amber-500">
                  {s.balanceOff(money(a.balance.amount), dayDate(a.balance.date).toLocaleDateString(locale), money(a.difference))}
                </p>
              )}
            </div>
          ))}
          <button className="btn-primary" onClick={onClose}>{t.nutrition.close}</button>
        </div>
      )}
    </Modal>
  );
}
