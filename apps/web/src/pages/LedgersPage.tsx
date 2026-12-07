import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  LEDGER_CHARGE_KINDS,
  LEDGER_ENTRY_KINDS,
  LEDGER_KIND_SIGN,
  WEEKDAYS,
  contactName,
  contactSortKey,
  formatMoney,
  ledgerMonthlyAverage,
  signedMoney,
  ledgerMonths,
  previousMonth,
  moneyInputValue,
  parseMoney,
  weekdayIndex,
  type LedgerChargeDto,
  type LedgerChargeKind,
  type LedgerDetailDto,
  type LedgerDto,
  type LedgerEntryDto,
  type LedgerEntryKind,
  type Recurrence,
} from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { TakeFromStockDialog } from "./StockPage.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import type { Messages } from "../i18n/de.ts";
import { api } from "../lib/api.ts";
import { CategorySelect, useCategories } from "./BudgetPage.tsx";
import { dayDate } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";

const KIND_ICONS: Record<LedgerEntryKind, IconName> = { charge: "event_repeat", payment: "payments", purchase: "shopping_cart", other: "edit" };

/** Open items: running accounts per person; the list, or one account with ?id=. */
export function LedgersPage() {
  const search = useSearch({ from: "/app/ledgers" });
  return search.id ? <LedgerView id={search.id} /> : <LedgerList />;
}

function LedgerList() {
  const { t } = useI18n();
  const k = t.ledgers;
  const navigate = useNavigate();
  const { data: ledgers = [], isLoading } = useQuery({ queryKey: ["ledgers"], queryFn: api.ledgers });
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const active = ledgers.filter((l) => !l.archived);
  const archived = ledgers.filter((l) => l.archived);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}>
          <Icon name="add" className="size-4" />
          {k.add}
        </button>
      </div>
      <p className="text-sm text-stone-500">{k.intro}</p>
      {isLoading ? (
        <div className="card text-sm text-stone-500">{t.common.loading}</div>
      ) : ledgers.length === 0 ? (
        <div className="card text-sm text-stone-500">{k.empty}</div>
      ) : (
        <>
          <LedgerCards ledgers={active} />
          {archived.length > 0 && (
            <section className="space-y-2">
              <button className="flex items-center gap-1 text-sm font-semibold text-stone-500" onClick={() => setShowArchived(!showArchived)} aria-expanded={showArchived}>
                <Icon name={showArchived ? "expand_less" : "expand_more"} className="size-4" />
                {k.archived(archived.length)}
              </button>
              {showArchived && <LedgerCards ledgers={archived} />}
            </section>
          )}
        </>
      )}
      {creating && (
        <LedgerForm
          ledger={null}
          onClose={(id) => {
            setCreating(false);
            if (id) void navigate({ to: "/ledgers", search: { id } });
          }}
        />
      )}
    </div>
  );
}

function LedgerCards({ ledgers }: { ledgers: LedgerDto[] }) {
  const { t, locale } = useI18n();
  const k = t.ledgers;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {ledgers.map((l) => (
        <li key={l.id}>
          <Link to="/ledgers" search={{ id: l.id }} className="card block space-y-2 hover:border-brand-600">
            <div className="flex items-center gap-2">
              <Icon name="account_balance_wallet" className="size-5 text-brand-700 dark:text-brand-500" />
              <p className="flex-1 truncate font-semibold">{l.name}</p>
            </div>
            <BalanceText ledger={l} />
            <p className="text-xs text-stone-500">
              {[l.nextDue && k.nextDue(shortDate(l.nextDue, locale)), l.lastEntryDate && k.lastEntry(shortDate(l.lastEntryDate, locale))].filter(Boolean).join(" · ")}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "You owe Anna 45,00 €" in amber, "Anna owes you …" in green, or "settled". */
export function BalanceText({ ledger, large = false }: { ledger: Pick<LedgerDto, "name" | "balance" | "currency">; large?: boolean }) {
  const { t, locale } = useI18n();
  const k = t.ledgers;
  const amount = formatMoney(Math.abs(ledger.balance), ledger.currency, locale);
  const size = large ? "text-2xl font-semibold" : "text-sm font-medium";
  if (ledger.balance === 0) return <p className={`${size} text-stone-500`}>{k.settled}</p>;
  return ledger.balance > 0 ? (
    <p className={`${size} text-amber-700 dark:text-amber-400`}>{k.youOwe(ledger.name, amount)}</p>
  ) : (
    <p className={`${size} text-emerald-700 dark:text-emerald-400`}>{k.owesYou(ledger.name, amount)}</p>
  );
}

const shortDate = (day: string, locale: string) => dayDate(day).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });

/** Rhythm of a recurring entry in words ("Weekly, Thu"). */
export function rhythmText(k: Messages["ledgers"], weekdaysShort: readonly string[], c: Pick<LedgerChargeDto, "start" | "recurrence">, locale: string): string {
  const r = c.recurrence;
  if (r.freq === "weekly") {
    const days = r.byDay.length ? r.byDay : [WEEKDAYS[weekdayIndex(c.start)]!];
    return k.weekly(r.interval, days.map((d) => weekdaysShort[WEEKDAYS.indexOf(d)]).join(", "));
  }
  if (r.freq === "monthly") return k.monthly(r.interval, +c.start.slice(8, 10));
  return k.yearly(r.interval, dayDate(c.start).toLocaleDateString(locale, { day: "numeric", month: "long" }));
}

function LedgerView({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const k = t.ledgers;
  const { data: ledger, isLoading, error } = useQuery({ queryKey: ["ledgers", id], queryFn: () => api.ledger(id) });
  const [editing, setEditing] = useState(false);
  const [entry, setEntry] = useState<LedgerEntryDto | "new" | null>(null);
  const [charge, setCharge] = useState<LedgerChargeDto | "new" | null>(null);
  const [fromStock, setFromStock] = useState(false);

  const back = (
    <Link to="/ledgers" className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
      <Icon name="arrow_back" className="size-4" />
      {k.back}
    </Link>
  );
  if (isLoading) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  if (!ledger) return <div className="space-y-4">{back}<div className="card text-sm text-red-600">{errorText(t, error)}</div></div>;
  const money = (cents: number) => formatMoney(cents, ledger.currency, locale);
  const average = ledgerMonthlyAverage(ledger.entries, today());

  return (
    <div className="space-y-4">
      {back}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-semibold">{ledger.name}</h1>
          <button className="btn-secondary" onClick={() => setEditing(true)} aria-label={k.edit} title={k.edit}>
            <Icon name="edit" className="size-4" />
          </button>
        </div>
        {ledger.contactName && (
          <Link to="/contacts" search={{ id: ledger.contactId! }} className="inline-flex items-center gap-1 text-sm text-stone-500 hover:underline">
            <Icon name="contacts" className="size-4" />
            {ledger.contactName}
          </Link>
        )}
        <BalanceText ledger={ledger} large />
        {average && (
          <p className="text-sm text-stone-500" title={k.averageHint}>
            {k.average(average.months, signedMoney(average.plus, money), signedMoney(average.minus, money))}
          </p>
        )}
        {ledger.notes && <p className="whitespace-pre-wrap text-sm text-stone-500">{ledger.notes}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => setEntry("new")}>
            <Icon name="add" className="size-4" />
            {k.addEntry}
          </button>
          <button className="btn-secondary" onClick={() => setCharge("new")}>
            <Icon name="event_repeat" className="size-4" />
            {k.addCharge}
          </button>
          <button className="btn-secondary" onClick={() => setFromStock(true)}>
            <Icon name="inventory_2" className="size-4" />
            {t.stock.fromStock}
          </button>
        </div>
      </div>

      <section className="card space-y-2">
        <h2 className="font-semibold">{k.charges}</h2>
        {ledger.charges.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noCharges}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {ledger.charges.map((c) => (
              <li key={c.id}>
                <button className="flex w-full items-center gap-3 py-2 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/50" onClick={() => setCharge(c)}>
                  <Icon name={c.kind === "payment" ? "payments" : "event_repeat"} className="size-4 text-stone-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.description}</span>
                    <span className="block text-xs text-stone-500">
                      {rhythmText(k, t.calendar.weekdaysShort, c, locale)} · {c.nextDue ? k.nextDue(shortDate(c.nextDue, locale)) : k.ended}
                    </span>
                  </span>
                  <span className="tabular-nums">{money(c.kind === "payment" ? -c.amount : c.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-stone-500">{k.chargesHint}</p>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">{k.entries}</h2>
        {ledger.entries.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noEntries}</p>
        ) : (
          <EntryMonths ledger={ledger} onEdit={setEntry} />
        )}
      </section>

      {editing && <LedgerForm ledger={ledger} onClose={() => setEditing(false)} />}
      {entry && <EntryForm ledger={ledger} entry={entry === "new" ? null : entry} onClose={() => setEntry(null)} />}
      {charge && <ChargeForm ledger={ledger} charge={charge === "new" ? null : charge} onClose={() => setCharge(null)} />}
      {fromStock && <TakeFromStockDialog ledger={ledger} onClose={() => setFromStock(false)} />}
    </div>
  );
}

function LedgerForm({ ledger, onClose }: { ledger: LedgerDetailDto | null; onClose: (createdId?: string) => void }) {
  const { t } = useI18n();
  const k = t.ledgers;
  const { confirm } = useDialogs();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: contacts = [] } = useQuery({ queryKey: ["contacts"], queryFn: () => api.contacts() });
  const [name, setName] = useState(ledger?.name ?? "");
  const [contactId, setContactId] = useState(ledger?.contactId ?? "");
  const [notes, setNotes] = useState(ledger?.notes ?? "");
  const [archived, setArchived] = useState(ledger?.archived ?? false);
  const [budgetCategoryId, setBudgetCategoryId] = useState(ledger?.budgetCategoryId ?? null);
  const categories = useCategories();
  const save = useMutation({
    mutationFn: () => {
      const input = { name, contactId: contactId || null, notes, archived, currency: ledger?.currency ?? "EUR", budgetCategoryId };
      return ledger ? api.updateLedger(ledger.id, input) : api.createLedger(input);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["ledgers"] });
      onClose(ledger ? undefined : saved.id);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteLedger(ledger!.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ledgers"] });
      onClose();
      void navigate({ to: "/ledgers", search: {} });
    },
  });
  const sorted = [...contacts].sort((a, b) => contactSortKey(a).localeCompare(contactSortKey(b)));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={ledger ? k.edit : k.add} onClose={() => onClose()}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div>
          <label className="label" htmlFor="ledger-contact">{k.contact}</label>
          <select
            id="ledger-contact"
            className="input"
            value={contactId}
            onChange={(e) => {
              setContactId(e.target.value);
              const c = contacts.find((x) => x.id === e.target.value);
              if (c && !name.trim()) setName(c.nickname || c.firstName || contactName(c));
            }}
          >
            <option value="">{k.noContact}</option>
            {sorted.map((c) => (
              <option key={c.id} value={c.id}>{contactName(c)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ledger-name">{k.name}</label>
          <input id="ledger-name" className="input" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ledger-notes">{k.notes}</label>
          <textarea id="ledger-notes" className="input min-h-16" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ledger-category">{k.budgetCategory}</label>
          <CategorySelect id="ledger-category" value={budgetCategoryId} onChange={setBudgetCategoryId} categories={categories} />
          <p className="mt-1 text-xs text-stone-500">{k.budgetCategoryHint}</p>
        </div>
        {ledger && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            {k.archive}
          </label>
        )}
        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          {ledger && (
            <button
              type="button"
              className="btn-secondary text-red-700 dark:text-red-400"
              disabled={remove.isPending}
              onClick={async () => (await confirm(k.confirmDelete(ledger.name))) && remove.mutate()}
            >
              <Icon name="delete" className="size-4" />
              {t.common.delete}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Two buttons: in the person's favour (+) or in mine (−). */
function DirectionField({ name, sign, onChange }: { name: string; sign: 1 | -1; onChange: (s: 1 | -1) => void }) {
  const { t } = useI18n();
  const k = t.ledgers;
  return (
    <div>
      <span className="label">{k.direction}</span>
      <div className="segmented w-fit" role="radiogroup" aria-label={k.direction}>
        {([1, -1] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={sign === s} className="segmented-item px-3 py-1 text-sm" onClick={() => onChange(s)}>
            {s === 1 ? k.forThem(name) : k.forMe}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-stone-500">{k.directionHint(name)}</p>
    </div>
  );
}

function useLedgerSaved(id: string, onClose: () => void) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["ledgers"] });
    void queryClient.invalidateQueries({ queryKey: ["ledgers", id] });
    onClose();
  };
}

function EntryForm({ ledger, entry, onClose }: { ledger: LedgerDetailDto; entry: LedgerEntryDto | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const k = t.ledgers;
  const { confirm } = useDialogs();
  const done = useLedgerSaved(ledger.id, onClose);
  const [date, setDate] = useState(entry?.date ?? today());
  const [kind, setKind] = useState<LedgerEntryKind>(entry?.kind ?? "purchase");
  const [sign, setSign] = useState<1 | -1>(entry ? (entry.amount > 0 ? 1 : -1) : LEDGER_KIND_SIGN.purchase);
  const [description, setDescription] = useState(entry?.description ?? "");
  const [amount, setAmount] = useState(entry ? moneyInputValue(entry.amount, locale) : "");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (cents: number) => {
      const input = { date, kind, description, amount: sign * Math.abs(cents) };
      return entry ? api.updateLedgerEntry(ledger.id, entry.id, input) : api.createLedgerEntry(ledger.id, input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteLedgerEntry(ledger.id, entry!.id), onSuccess: done });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(amount);
    setInvalid(!cents);
    if (cents) save.mutate(cents);
  }

  return (
    <Modal title={entry ? k.editEntry : k.addEntry} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="entry-date">{k.date}</label>
            <input id="entry-date" type="date" className="input" value={date} required onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="entry-kind">{k.kind}</label>
            <select
              id="entry-kind"
              className="input"
              value={kind}
              onChange={(e) => {
                const next = e.target.value as LedgerEntryKind;
                setKind(next);
                setSign(LEDGER_KIND_SIGN[next]);
              }}
            >
              {LEDGER_ENTRY_KINDS.map((x) => (
                <option key={x} value={x}>{k.kinds[x]}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="entry-description">{k.description}</label>
          <input id="entry-description" className="input" value={description} maxLength={300} placeholder={k.descriptionPlaceholder[kind]} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="entry-amount">{k.amount} ({ledger.currency})</label>
          <input id="entry-amount" className="input w-40" inputMode="decimal" value={amount} required onChange={(e) => setAmount(e.target.value)} />
          {invalid && <p className="mt-1 text-sm text-red-600">{k.invalidAmount}</p>}
        </div>
        <DirectionField name={ledger.name} sign={sign} onChange={setSign} />
        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          {entry && (
            <button
              type="button"
              className="btn-secondary text-red-700 dark:text-red-400"
              disabled={remove.isPending}
              onClick={async () => (await confirm(k.confirmDeleteEntry)) && remove.mutate()}
            >
              <Icon name="delete" className="size-4" />
              {t.common.delete}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

type ChargeFreq = "weekly" | "monthly" | "yearly";

function ChargeForm({ ledger, charge, onClose }: { ledger: LedgerDetailDto; charge: LedgerChargeDto | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const k = t.ledgers;
  const c = t.calendar;
  const { confirm } = useDialogs();
  const done = useLedgerSaved(ledger.id, onClose);
  const [kind, setKind] = useState<LedgerChargeKind>(charge?.kind ?? "charge");
  const [description, setDescription] = useState(charge?.description ?? "");
  const [amount, setAmount] = useState(charge ? moneyInputValue(charge.amount, locale) : "");
  const [start, setStart] = useState(charge?.start ?? today());
  const [freq, setFreq] = useState<ChargeFreq>((charge?.recurrence.freq as ChargeFreq | undefined) ?? "weekly");
  const [interval, setInterval] = useState(String(charge?.recurrence.interval ?? 1));
  const [byDay, setByDay] = useState<Recurrence["byDay"]>(charge?.recurrence.byDay ?? []);
  const [until, setUntil] = useState(charge?.recurrence.until ?? "");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (cents: number) => {
      const recurrence = {
        freq,
        interval: Math.max(1, Number(interval) || 1),
        byDay: freq === "weekly" ? byDay : [],
        until: until || null,
        count: null,
      };
      const input = { kind, description, amount: Math.abs(cents), start, recurrence };
      return charge ? api.updateLedgerCharge(ledger.id, charge.id, input) : api.createLedgerCharge(ledger.id, input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteLedgerCharge(ledger.id, charge!.id), onSuccess: done });
  const toggleDay = (d: Recurrence["byDay"][number]) => setByDay(byDay.includes(d) ? byDay.filter((x) => x !== d) : [...byDay, d]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(amount);
    setInvalid(!cents);
    if (cents) save.mutate(cents);
  }

  return (
    <Modal title={k.editCharge} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div>
          <label className="label" htmlFor="charge-kind">{k.kind}</label>
          <select id="charge-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as LedgerChargeKind)}>
            {LEDGER_CHARGE_KINDS.map((x) => (
              <option key={x} value={x}>{k.chargeKinds[x]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="charge-description">{k.description}</label>
          <input id="charge-description" className="input" value={description} maxLength={300} required placeholder={k.descriptionPlaceholder[kind]} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="charge-amount">{k.amount} ({ledger.currency})</label>
            <input id="charge-amount" className="input" inputMode="decimal" value={amount} required onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="charge-start">{k.start}</label>
            <input
              id="charge-start"
              type="date"
              className="input"
              value={start}
              required
              onChange={(e) => {
                setStart(e.target.value);
                if (freq === "weekly" && byDay.length <= 1 && e.target.value) setByDay([WEEKDAYS[weekdayIndex(e.target.value)]!]);
              }}
            />
          </div>
        </div>
        {invalid && <p className="text-sm text-red-600">{k.invalidAmount}</p>}
        <div className="space-y-2">
          <label className="label" htmlFor="charge-freq">{k.rhythm}</label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              id="charge-freq"
              className="input w-auto"
              value={freq}
              onChange={(e) => {
                const f = e.target.value as ChargeFreq;
                setFreq(f);
                if (f === "weekly" && byDay.length === 0) setByDay([WEEKDAYS[weekdayIndex(start)]!]);
              }}
            >
              <option value="weekly">{c.freq.weekly}</option>
              <option value="monthly">{c.freq.monthly}</option>
              <option value="yearly">{c.freq.yearly}</option>
            </select>
            <label className="flex items-center gap-2 text-sm">
              {c.every}
              <input className="input w-16" inputMode="numeric" value={interval} onChange={(e) => setInterval(e.target.value.replace(/\D/g, ""))} />
              {c.unit[freq](Number(interval) || 1)}
            </label>
          </div>
          {freq === "weekly" && (
            <div className="flex flex-wrap gap-1">
              {WEEKDAYS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={byDay.includes(d)}
                  className={`rounded-full px-3 py-1 text-sm ${byDay.includes(d) ? "bg-brand-600 text-white" : "bg-stone-100 dark:bg-stone-800"}`}
                  onClick={() => toggleDay(d)}
                >
                  {c.weekdaysShort[i]}
                </button>
              ))}
            </div>
          )}
          <label className="flex flex-wrap items-center gap-2 text-sm">
            {c.endUntil}
            <input type="date" className="input w-auto" value={until} min={start} onChange={(e) => setUntil(e.target.value)} aria-label={c.endUntil} />
            {!until && <span className="text-stone-500">{c.endNever}</span>}
          </label>
        </div>
        <p className="text-xs text-stone-500">{k.chargesHint}</p>
        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          {charge && (
            <button
              type="button"
              className="btn-secondary text-red-700 dark:text-red-400"
              disabled={remove.isPending}
              onClick={async () => (await confirm(k.confirmDeleteCharge(charge.description))) && remove.mutate()}
            >
              <Icon name="delete" className="size-4" />
              {t.common.delete}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/**
 * Bookings by month, newest first: the current and the previous month open, older ones folded
 * to one line with their sums and the balance at the month's end.
 */
function EntryMonths({ ledger, onEdit }: { ledger: LedgerDetailDto; onEdit: (e: LedgerEntryDto) => void }) {
  const { t, locale } = useI18n();
  const k = t.ledgers;
  const thisMonth = today().slice(0, 7);
  const [toggled, setToggled] = useState<string[]>([]);
  const money = (cents: number) => formatMoney(cents, ledger.currency, locale);
  const isOpen = (month: string) => (month >= previousMonth(thisMonth)) !== toggled.includes(month);
  const toggle = (month: string) => setToggled(toggled.includes(month) ? toggled.filter((m) => m !== month) : [...toggled, month]);

  return (
    <table className="w-full text-sm">
      {ledgerMonths(ledger.entries).map((m) => {
        const label = dayDate(`${m.month}-01`).toLocaleDateString(locale, { month: "long", year: "numeric" });
        const open = isOpen(m.month);
        return (
          <tbody key={m.month} className="divide-y divide-stone-200 dark:divide-stone-800">
            <tr className="cursor-pointer bg-stone-50 hover:bg-stone-100 dark:bg-stone-800/40 dark:hover:bg-stone-800" onClick={() => toggle(m.month)}>
              <td colSpan={4} className="px-2 py-2">
                <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 text-left" aria-expanded={open} aria-label={open ? label : k.showMonth(label)}>
                  <Icon name={open ? "expand_less" : "expand_more"} className="size-4 text-stone-400" />
                  <span className="font-semibold">{label}</span>
                  <span className="text-xs text-stone-500">{k.monthSums(signedMoney(m.plus, money), signedMoney(m.minus, money))}</span>
                  <span className="ml-auto text-xs text-stone-500 tabular-nums">{k.monthEnd(money(m.endBalance))}</span>
                </button>
              </td>
            </tr>
            {open &&
              m.entries.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-stone-50 dark:hover:bg-stone-800/50" onClick={() => onEdit(e)}>
                  <td className="py-2 pr-2 pl-2 whitespace-nowrap text-stone-500">{dayDate(e.date).toLocaleDateString(locale, { day: "2-digit", month: "2-digit" })}</td>
                  <td className="py-2 pr-2">
                    <span className="flex items-center gap-2">
                      <Icon name={KIND_ICONS[e.kind]} className="size-4 shrink-0 text-stone-400" />
                      <span className="min-w-0">
                        <span className="block truncate">{e.description || k.kinds[e.kind]}</span>
                        {e.chargeId && <span className="block text-xs text-stone-500">{k.auto}</span>}
                      </span>
                    </span>
                  </td>
                  <td className={`py-2 text-right whitespace-nowrap tabular-nums ${e.amount > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                    {e.amount > 0 ? "+" : "−"}
                    {money(Math.abs(e.amount))}
                  </td>
                  <td className="hidden py-2 pr-2 text-right whitespace-nowrap text-stone-500 tabular-nums sm:table-cell">{money(e.balance)}</td>
                </tr>
              ))}
          </tbody>
        );
      })}
    </table>
  );
}
