import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { formatMoney, type ReceiptSummaryDto } from "@trackalizer/shared";
import { useState } from "react";
import { useAiAvailable } from "../components/AiEstimateForm.tsx";
import { Icon } from "../components/Icon.tsx";
import { ShoppingTabs } from "../components/ShoppingTabs.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { imageForAi, pdfForAi } from "../lib/image.ts";
import { today } from "../lib/nutrition.ts";

export const RECEIPTS_QUERY = ["receipts"] as const;

/** Receipts: scan one (image or PDF), open ones to work through, finished ones. */
export function ReceiptsPage() {
  const { t, lang } = useI18n();
  const k = t.receipts;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const aiAvailable = useAiAvailable();
  const [showDone, setShowDone] = useState(false);
  const open = useQuery({ queryKey: [...RECEIPTS_QUERY, "open"], queryFn: () => api.receipts("open") });
  const done = useQuery({ queryKey: [...RECEIPTS_QUERY, "done"], queryFn: () => api.receipts("done"), enabled: showDone });
  const scan = useMutation({
    mutationFn: async (file: File) => {
      // Receipts are long and finely printed: more pixels than for a dish photo
      const payload = file.type === "application/pdf" ? await pdfForAi(file) : await imageForAi(file, 2400);
      return api.scanReceipt({ file: payload, lang, today: today() });
    },
    onSuccess: (receipt) => {
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY });
      void navigate({ to: "/shopping/receipts/$id", params: { id: receipt.id } });
    },
  });

  return (
    <div className="space-y-4">
      <ShoppingTabs />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        {aiAvailable && (
          <label className={`btn-primary cursor-pointer ${scan.isPending ? "pointer-events-none opacity-50" : ""}`}>
            <Icon name="document_scanner" className="size-4" />
            {scan.isPending ? k.scanning : k.scan}
            <input
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              disabled={scan.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) scan.mutate(file);
              }}
            />
          </label>
        )}
      </div>
      <p className="text-sm text-stone-500">{k.intro}</p>
      {!aiAvailable && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {k.needsAi}{" "}
          <Link to="/profile/ai" className="underline">{t.datesImport.setupAi}</Link>
        </p>
      )}
      {scan.error && <p className="text-sm text-red-600">{errorText(t, scan.error)}</p>}

      <section className="card">
        {open.isLoading ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : open.error ? (
          <p className="text-sm text-red-600">{errorText(t, open.error)}</p>
        ) : open.data?.length ? (
          <ReceiptList receipts={open.data} />
        ) : (
          <p className="text-sm text-stone-500">{k.noOpen}</p>
        )}
      </section>

      <section className="space-y-2">
        <button className="inline-flex items-center gap-1 text-sm font-semibold text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={() => setShowDone(!showDone)}>
          <Icon name={showDone ? "expand_less" : "expand_more"} className="size-4" />
          {k.doneTitle}
        </button>
        {showDone && (
          <div className="card">
            {done.isLoading ? (
              <p className="text-sm text-stone-500">{t.common.loading}</p>
            ) : done.data?.length ? (
              <ReceiptList receipts={done.data} />
            ) : (
              <p className="text-sm text-stone-500">{k.noDone}</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function ReceiptList({ receipts }: { receipts: ReceiptSummaryDto[] }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  return (
    <ul className="divide-y divide-stone-200 dark:divide-stone-800">
      {receipts.map((r) => (
        <li key={r.id}>
          <Link to="/shopping/receipts/$id" params={{ id: r.id }} className="flex items-center gap-3 py-2 hover:text-brand-700">
            <Icon name={r.done ? "task_alt" : "receipt_long"} className={`size-5 ${r.done ? "text-brand-700 dark:text-brand-500" : "text-stone-400"}`} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{r.shopName || k.unknownShop}</span>
              <span className="block text-xs text-stone-500">
                {new Date(`${r.date}T12:00:00`).toLocaleDateString(locale)}
                {r.time && ` ${r.time}`} · {k.lineCount(r.lines)}
                {!r.done && r.openLines > 0 && <span className="text-amber-700 dark:text-amber-400"> · {k.openCount(r.openLines)}</span>}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">{formatMoney(r.total, "EUR", locale)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
