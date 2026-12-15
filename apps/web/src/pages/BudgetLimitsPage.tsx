import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { formatMoney, limitStatus, moneyInputValue, parseMoney, type BudgetLimitDto, type BudgetLimitStatus } from "@trackalizer/shared";
import { useState } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";
import { today } from "../lib/nutrition.ts";
import { BUDGET, CategorySelect, Frame, MonthNav, useCategories, type Categories } from "./BudgetPage.tsx";

const thisMonth = () => today().slice(0, 7);
const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
const monthLabel = (locale: string, month: string, short = false) =>
  new Date(`${month}-15T12:00:00`).toLocaleDateString(locale, short ? { month: "short", year: "2-digit" } : { month: "long", year: "numeric" });
const barColor = (s: BudgetLimitStatus) => (s === "over" ? "bg-red-600" : s === "warn" ? "bg-amber-500" : "bg-brand-600");
const textColor = (s: BudgetLimitStatus) => (s === "over" ? "text-red-600" : s === "warn" ? "text-amber-700 dark:text-amber-400" : "text-stone-500");
const limitsQuery = (month: string) => ({ queryKey: [...BUDGET, "limits", month], queryFn: () => api.budgetLimits(month) });

/** Spent against the budget; the line marks how much of the month has gone by. */
function LimitBar({ x, elapsed }: { x: BudgetLimitDto; elapsed: number }) {
  const { t } = useI18n();
  return (
    <div className="relative h-2.5 rounded-full bg-stone-200 dark:bg-stone-800">
      <div className={`h-full rounded-full ${barColor(x.status)}`} style={{ width: `${Math.min(1, Math.max(0, x.spent / x.amount)) * 100}%` }} />
      {elapsed > 0 && elapsed < 1 && (
        <div className="absolute -top-0.5 h-3.5 w-0.5 rounded bg-stone-700 dark:bg-stone-300" style={{ left: `${elapsed * 100}%` }} title={t.budget.limits.pace} />
      )}
    </div>
  );
}

function LimitRow({ x, elapsed, month, categories, onEdit }: { x: BudgetLimitDto; elapsed: number; month: string; categories: Categories; onEdit?: () => void }) {
  const { t, locale } = useI18n();
  const l = t.budget.limits;
  const left = x.amount - x.spent;
  const most = Math.max(1, ...x.history.flatMap((h) => [h.spent, h.amount ?? 0]));
  const name = categories.label(x.categoryId) ?? "?";
  return (
    <li className="space-y-1.5 py-2">
      <div className="flex items-center gap-2">
        <Link to="/finance/bookings" search={{ month, category: x.categoryId }} className="min-w-0 flex-1 truncate font-medium hover:underline">
          {name}
        </Link>
        <span className={`text-sm tabular-nums ${textColor(x.status)}`}>{left < 0 ? l.over(money(locale, -left)) : l.left(money(locale, left))}</span>
        {onEdit && (
          <button className="rounded p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100" title={l.edit} aria-label={`${l.edit}: ${name}`} onClick={onEdit}>
            <Icon name="edit" className="size-4" />
          </button>
        )}
      </div>
      <LimitBar x={x} elapsed={elapsed} />
      <div className="flex flex-wrap items-end gap-x-3 gap-y-1 text-xs text-stone-500">
        <span className="tabular-nums">
          {l.spentOf(money(locale, x.spent), money(locale, x.amount))} · {Math.round((x.spent / x.amount) * 100)} %
        </span>
        {x.mine !== null && <span className="tabular-nums">{l.mine(money(locale, x.mine))}</span>}
        {x.fromMonth !== month && <span>{l.since(monthLabel(locale, x.fromMonth))}</span>}
        {/* The months before: spent, coloured by how it went against that month's budget */}
        <span className="ml-auto flex h-6 items-end gap-0.5">
          {x.history.map((h) => (
            <span
              key={h.month}
              className={`w-2 rounded-sm ${h.amount === null ? "bg-stone-300 dark:bg-stone-700" : barColor(limitStatus(h.spent, h.amount))} ${h.month === month ? "" : "opacity-60"}`}
              style={{ height: `${Math.max(2, (Math.max(0, h.spent) / most) * 100)}%` }}
              title={l.history(monthLabel(locale, h.month, true), money(locale, h.spent), h.amount === null ? null : money(locale, h.amount))}
            />
          ))}
        </span>
      </div>
    </li>
  );
}

/** `household`: whether the household's budget may be chosen (admins only). */
function LimitForm({
  limit,
  month,
  existing,
  categories,
  household,
  onDone,
}: {
  limit: BudgetLimitDto | null;
  month: string;
  existing: BudgetLimitDto[];
  categories: Categories;
  household: boolean;
  onDone: () => void;
}) {
  const { t, locale } = useI18n();
  const l = t.budget.limits;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ categoryId: limit?.categoryId ?? null, household: limit?.household ?? false, amount: limit ? moneyInputValue(limit.amount, locale) : "" });
  const cents = parseMoney(form.amount);
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: [...BUDGET, "limits"] });
    onDone();
  };
  const save = useMutation({ mutationFn: (amount: number | null) => api.saveBudgetLimit({ categoryId: form.categoryId!, household: form.household, fromMonth: month, amount }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.deleteBudgetLimit(limit!.categoryId, limit!.household), onSuccess: done });
  const valid = !!form.categoryId && cents !== null && cents > 0;
  const exists = !limit && existing.some((e) => e.categoryId === form.categoryId && e.household === form.household);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate(cents);
      }}
    >
      {limit ? (
        <p className="font-medium">
          {categories.label(limit.categoryId)} · {limit.household ? l.household : l.own}
        </p>
      ) : (
        <>
          <div>
            <label className="label" htmlFor="limit-category">{l.category}</label>
            <CategorySelect id="limit-category" value={form.categoryId} onChange={(categoryId) => setForm({ ...form, categoryId })} categories={categories} />
          </div>
          {household && (
            <div>
              <p className="label">{l.scope}</p>
              <Segmented
                value={form.household ? "household" : "own"}
                options={[
                  { value: "own", label: l.scopeOwn },
                  { value: "household", label: l.scopeHousehold },
                ]}
                onChange={(v) => setForm({ ...form, household: v === "household" })}
              />
            </div>
          )}
        </>
      )}
      <div>
        <label className="label" htmlFor="limit-amount">{l.amount}</label>
        <input id="limit-amount" className="input" inputMode="decimal" required placeholder="0,00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <p className="mt-1 text-xs text-stone-500">{l.fromMonth(monthLabel(locale, month))}</p>
        {exists && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{l.exists}</p>}
      </div>
      {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!valid || save.isPending}>{t.common.save}</button>
        {limit && (
          <>
            <button type="button" className="btn-secondary" disabled={save.isPending} onClick={() => save.mutate(null)}>
              {l.end}
            </button>
            <button
              type="button"
              className="btn-secondary text-red-600"
              disabled={remove.isPending}
              onClick={async () => (await confirm(l.confirmRemove(categories.label(limit.categoryId) ?? ""))) && remove.mutate()}
            >
              {l.remove}
            </button>
          </>
        )}
      </div>
    </form>
  );
}

export function BudgetLimitsPage() {
  const { t } = useI18n();
  const l = t.budget.limits;
  const search = useSearch({ strict: false }) as { month?: string };
  const navigate = useNavigate();
  const month = search.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month) ? search.month : thisMonth();
  const setMonth = (m: string) => void navigate({ to: "/finance/limits", search: m === thisMonth() ? {} : { month: m } });
  const { data, error } = useQuery({ ...limitsQuery(month), placeholderData: (prev) => prev });
  const categories = useCategories();
  const [editing, setEditing] = useState<BudgetLimitDto | "new" | null>(null);
  const isAdmin = authClient.useSession().data?.user.role === "admin";

  const section = (title: string, limits: BudgetLimitDto[]) =>
    limits.length > 0 && (
      <section className="card">
        <h2 className="font-semibold">{title}</h2>
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {limits.map((x) => (
            <LimitRow
              key={`${x.household}:${x.categoryId}`}
              x={x}
              elapsed={data!.elapsed}
              month={month}
              categories={categories}
              // Household budgets are set by admins; everyone else sees them
              onEdit={!x.household || isAdmin ? () => setEditing(x) : undefined}
            />
          ))}
        </ul>
      </section>
    );
  return (
    <Frame>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <MonthNav month={month} onChange={setMonth} />
        </div>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {l.add}
        </button>
      </div>
      <p className="text-sm text-stone-500">{l.hint}</p>
      {error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !data ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : !data.limits.length ? (
        <div className="card text-sm text-stone-500">{l.none}</div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {section(l.household, data.limits.filter((x) => x.household))}
          {section(l.own, data.limits.filter((x) => !x.household))}
        </div>
      )}
      {editing && (
        <Modal title={editing === "new" ? l.add : l.edit} onClose={() => setEditing(null)}>
          <LimitForm limit={editing === "new" ? null : editing} month={month} existing={data?.limits ?? []} categories={categories} household={isAdmin} onDone={() => setEditing(null)} />
        </Modal>
      )}
    </Frame>
  );
}

/**
 * Budgets of the month that are over or nearly used up: a card on the overview, or one line for
 * the dashboard tile (`compact`). Nothing when all are fine.
 */
export function LimitAlerts({ month, compact = false }: { month: string; compact?: boolean }) {
  const { t, locale } = useI18n();
  const l = t.budget.limits;
  const { data } = useQuery(limitsQuery(month));
  const categories = useCategories();
  const hot = data?.limits.filter((x) => x.status !== "ok") ?? [];
  if (!data || !hot.length) return null;
  const over = hot.filter((x) => x.status === "over").length;
  const link = { to: "/finance/limits" as const, search: month === thisMonth() ? {} : { month } };
  const tone = textColor(over ? "over" : "warn");
  if (compact) {
    return (
      <Link {...link} className={`block font-medium hover:underline ${tone}`}>
        {l.alertTitle}: {l.alerts(over, hot.length - over)}
      </Link>
    );
  }
  return (
    <Link {...link} className="card block space-y-2 hover:border-stone-400 dark:hover:border-stone-600">
      <p className={`flex items-center gap-2 text-sm font-medium ${tone}`}>
        <Icon name="warning" className="size-5" />
        <span className="flex-1">
          {l.alertTitle}: {l.alerts(over, hot.length - over)}
        </span>
        <Icon name="chevron_right" className="size-4" />
      </p>
      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {hot.map((x) => (
          <li key={`${x.household}:${x.categoryId}`} className="space-y-1 text-sm">
            <p className="flex gap-2">
              <span className="min-w-0 flex-1 truncate">
                {categories.label(x.categoryId)}
                {x.household && <span className="ml-1 text-xs text-stone-500">· {l.household}</span>}
              </span>
              <span className={`tabular-nums ${textColor(x.status)}`}>{l.spentOf(money(locale, x.spent), money(locale, x.amount))}</span>
            </p>
            <LimitBar x={x} elapsed={data.elapsed} />
          </li>
        ))}
      </ul>
    </Link>
  );
}
