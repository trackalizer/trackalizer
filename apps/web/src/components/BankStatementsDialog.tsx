import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, type BankStatementDocumentDto, type BankStatementReadDto, type BudgetAccountDto } from "@trackalizer/shared";
import { useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { Icon } from "./Icon.tsx";

type RowState = { status: "reading" } | { status: "read"; read: BankStatementReadDto } | { status: "importing"; read: BankStatementReadDto } | { status: "done"; added: number } | { status: "error"; error: unknown };

const BUDGET = ["budget"] as const;

/**
 * Older bookings of an account from its bank statements in Paperless: the statements before the
 * first imported booking, each read by the AI (balance check) and taken over on request – or all
 * in a row, newest first, taking over those that add up.
 */
export function BankStatementsDialog({ account }: { account: BudgetAccountDto }) {
  const { t, locale } = useI18n();
  const s = t.budget.statements;
  const qc = useQueryClient();
  const list = useQuery({ queryKey: [...BUDGET, "statements", account.id], queryFn: () => api.bankStatements(account.id) });
  const [rows, setRows] = useState<Record<number, RowState>>({});
  const [running, setRunning] = useState(false);
  const set = (id: number, state: RowState) => setRows((r) => ({ ...r, [id]: state }));
  const money = (cents: number) => formatMoney(cents, "EUR", locale);
  const day = (d: string) => dayDate(d).toLocaleDateString(locale);

  async function read(doc: BankStatementDocumentDto): Promise<BankStatementReadDto | null> {
    set(doc.documentId, { status: "reading" });
    try {
      const r = await api.readBankStatement(account.id, doc.documentId);
      set(doc.documentId, { status: "read", read: r });
      return r;
    } catch (error) {
      set(doc.documentId, { status: "error", error });
      return null;
    }
  }

  async function take(doc: BankStatementDocumentDto, r: BankStatementReadDto) {
    set(doc.documentId, { status: "importing", read: r });
    try {
      const res = await api.importBankStatement(account.id, {
        documentId: doc.documentId,
        openingBalance: r.openingBalance,
        closingBalance: r.closingBalance,
        bookings: r.bookings.map(({ fresh: _, ...b }) => b),
      });
      set(doc.documentId, { status: "done", added: res.added });
      await qc.invalidateQueries({ queryKey: BUDGET });
    } catch (error) {
      set(doc.documentId, { status: "error", error });
    }
  }

  const all = useMutation({
    mutationFn: async () => {
      setRunning(true);
      try {
        for (const doc of list.data?.documents ?? []) {
          if (doc.imported || rows[doc.documentId]?.status === "done") continue;
          const r = await read(doc);
          if (r && r.balanced && r.bookings.some((b) => b.fresh)) await take(doc, r);
        }
      } finally {
        setRunning(false);
      }
    },
  });

  if (list.isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (list.error) return <p className="text-sm text-red-600">{errorText(t, list.error)}</p>;
  const data = list.data!;
  if (!data.accountNumber) return <p className="text-sm text-stone-500">{s.noIban}</p>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">{data.before ? s.intro(day(data.before)) : s.introAll}</p>
      {data.documents.length === 0 ? (
        <p className="text-sm text-stone-500">{s.none(data.accountNumber)}</p>
      ) : (
        <>
          <button className="btn-primary" disabled={running} onClick={() => all.mutate()}>
            <Icon name="wand_stars" className="size-4" />
            {running ? s.running : s.all}
          </button>
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {data.documents.map((doc) => {
              const row = rows[doc.documentId];
              const r = row && "read" in row ? row.read : null;
              const fresh = r ? r.bookings.filter((b) => b.fresh) : [];
              return (
                <li key={doc.documentId} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium" title={doc.title}>{doc.title}</span>
                      <span className="text-xs text-stone-500">{day(doc.created)}</span>
                    </span>
                    {doc.imported || row?.status === "done" ? (
                      <span className="flex items-center gap-1 text-xs text-brand-700 dark:text-brand-500">
                        <Icon name="check_circle" className="size-4" />
                        {row?.status === "done" ? s.added(row.added) : s.imported}
                      </span>
                    ) : row?.status === "reading" || row?.status === "importing" ? (
                      <span className="text-xs text-stone-500">{row.status === "reading" ? s.reading : s.importing}</span>
                    ) : (
                      <>
                        <button className="btn-secondary py-1" disabled={running} onClick={() => void read(doc)}>
                          {r ? s.again : s.read}
                        </button>
                        {r && r.balanced && fresh.length > 0 && (
                          <button className="btn-primary py-1" disabled={running} onClick={() => void take(doc, r)}>
                            {s.take(fresh.length)}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {row?.status === "error" && (
                    <p className="text-xs text-red-600">{(row.error as { code?: string }).code === "ai_unreadable" ? s.unreadable : errorText(t, row.error)}</p>
                  )}
                  {r && (
                    <details className="text-xs">
                      <summary className={`cursor-pointer ${r.balanced ? "text-stone-500" : "text-red-600"}`}>
                        {r.balanced ? s.balanced(money(r.openingBalance), money(r.closingBalance)) : s.unbalanced(money(r.openingBalance + r.sum - r.closingBalance))}
                        {" · "}
                        {s.counts(r.bookings.length, fresh.length)}
                      </summary>
                      <table className="mt-1 w-full tabular-nums">
                        <tbody>
                          {r.bookings.map((b, i) => (
                            <tr key={i} className={b.fresh ? "" : "text-stone-400"}>
                              <td className="py-0.5 pr-2 align-top whitespace-nowrap">{day(b.date)}</td>
                              <td className="max-w-64 truncate pr-2 align-top" title={b.purpose}>{[b.counterparty, b.purpose].filter(Boolean).join(" · ")}</td>
                              <td className={`py-0.5 text-right align-top whitespace-nowrap ${b.amount < 0 ? "" : "text-brand-700 dark:text-brand-500"}`}>{money(b.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="text-xs text-stone-500">{s.note}</p>
    </div>
  );
}
