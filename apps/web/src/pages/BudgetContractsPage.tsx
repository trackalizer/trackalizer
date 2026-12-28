import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CONTRACT_INTERVALS,
  CONTRACT_KINDS,
  type BudgetBookingDto,
  CONTRACT_YEARS,
  formatMoney,
  moneyInputValue,
  NOTICE_TO,
  parseMoney,
  type ContractDto,
  type ContractInput,
  type ContractInterval,
  type ContractKind,
  type ContractSuggestionDto,
  type NoticeTo,
  FLOW_PALETTE,
  suggestionFromBooking,
} from "@trackalizer/shared";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState, type InputHTMLAttributes } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { addDays, today } from "../lib/nutrition.ts";
import { BookingForm, BookingList, BUDGET, CategorySelect, Donut, Frame, useCategories, type Categories } from "./BudgetPage.tsx";

const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);

/** How the contracts page and its fixed costs breakdown group the contracts; remembered in the browser. */
type GroupBy = "kind" | "category";
const GROUP_KEY = "trackalizer.contractsGroupBy";
function savedGroupBy(): GroupBy {
  try {
    return localStorage.getItem(GROUP_KEY) === "category" ? "category" : "kind";
  } catch {
    return "kind";
  }
}

type ContractGroup<T> = { key: string; label: string; icon?: IconName; items: T[] };

/** Contracts by kind (fixed order) or by top category (in the categories' order, those without one last). */
function groupContracts<T extends { kind: ContractKind; categoryId: string | null }>(
  list: T[],
  by: GroupBy,
  categories: Categories,
  k: { kinds: Record<ContractKind, string>; groupNoCategory: string },
): ContractGroup<T>[] {
  const groups: ContractGroup<T>[] =
    by === "kind"
      ? CONTRACT_KINDS.map((kind) => ({ key: kind, label: k.kinds[kind], icon: CONTRACT_ICONS[kind], items: list.filter((c) => c.kind === kind) }))
      : [
          ...categories.tops.map((top) => ({ key: top.id, label: categories.name(top), items: list.filter((c) => categories.topOf(c.categoryId) === top.id) })),
          { key: "__none", label: k.groupNoCategory, items: list.filter((c) => !categories.topOf(c.categoryId)) },
        ];
  return groups.filter((g) => g.items.length);
}
const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
export const CONTRACT_ICONS: Record<ContractKind, IconName> = {
  housing: "house",
  insurance: "shield",
  telecom: "wifi",
  energy: "bolt",
  subscription: "subscriptions",
  hosting: "dns",
  membership: "card_membership",
  donation: "volunteer_activism",
  loan: "request_quote",
  tax: "account_balance",
  other: "contract",
};

/** Date inputs: the browser already refuses years outside what the server accepts. */
const DATE = { type: "date", min: `${CONTRACT_YEARS.min}-01-01`, max: `${CONTRACT_YEARS.max}-12-31` } as const;

const ended = (c: ContractDto, day: string) => c.archived || (!!c.endDate && c.endDate <= day);

/** Running contracts with their costs, warnings and cancellation dates, and suggestions from the bookings. */
export function BudgetContractsPage() {
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const { data, isLoading, error } = useQuery({ queryKey: [...BUDGET, "contracts"], queryFn: api.contracts });
  const [editing, setEditing] = useState<ContractDto | ContractSuggestionDto | "new" | null>(null);
  // A booking of a contract or suggestion, opened in the booking dialog
  const [booking, setBooking] = useState<BudgetBookingDto | null>(null);
  // A contract whose bookings are listed in a dialog (more than fit in its card)
  const [listing, setListing] = useState<ContractDto | null>(null);
  // A suggestion whose bookings are shown, and the contract whose price history is open
  const [showing, setShowing] = useState<ContractSuggestionDto | null>(null);
  const [pricing, setPricing] = useState<string | null>(null);
  // The fixed costs broken down by kind, per month or per year
  const [breakdown, setBreakdown] = useState<"month" | "year" | null>(null);
  const { data: bookingAccounts = [] } = useQuery({ queryKey: [...BUDGET, "accounts"], queryFn: api.budgetAccounts });
  const openBooking = async (b: { id: string; date: string; accountId?: string }) => {
    const list = await api.budgetBookings({ month: b.date.slice(0, 7), ...(b.accountId ? { accountId: b.accountId } : {}) });
    setBooking(list.find((x) => x.id === b.id) ?? null);
  };
  // "New contract from this booking" (booking dialog): opens the form filled from that booking
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { fromBooking?: string; month?: string; account?: string; contract?: string };
  useEffect(() => {
    const { fromBooking, month, account } = search;
    if (!fromBooking || !month) return;
    void navigate({ to: "/finance/contracts", search: {} as never, replace: true });
    void api.budgetBookings({ month, ...(account ? { accountId: account } : {}) }).then((list) => {
      const b = list.find((x) => x.id === fromBooking);
      const draft = b && suggestionFromBooking(b);
      if (!draft) return;
      setBooking(null);
      setListing(null);
      setShowing(null);
      setPricing(null);
      setEditing(draft);
    });
  }, [search.fromBooking]);
  // Opened for one contract (overview, "ending soon"): scroll to its card once the list is there
  useEffect(() => {
    if (!search.contract || !data) return;
    document.getElementById(`contract-${search.contract}`)?.scrollIntoView({ block: "start" });
    void navigate({ to: "/finance/contracts", search: {} as never, replace: true, resetScroll: false });
  }, [search.contract, !data]);
  const [showEnded, setShowEnded] = useState(false);
  const [groupBy, setGroupByState] = useState<GroupBy>(savedGroupBy);
  const setGroupBy = (by: GroupBy) => {
    setGroupByState(by);
    try {
      localStorage.setItem(GROUP_KEY, by);
    } catch {
      // private mode: the choice holds until the page is left
    }
  };
  const refresh = () => void queryClient.invalidateQueries({ queryKey: BUDGET });
  const remove = useMutation({ mutationFn: api.deleteContract, onSuccess: refresh });
  const dismiss = useMutation({ mutationFn: api.dismissContractSuggestion, onSuccess: refresh });
  const restore = useMutation({ mutationFn: api.restoreContractSuggestion, onSuccess: refresh });
  const confirmPrice = useMutation({ mutationFn: (x: { id: string; date: string; amount: number }) => api.confirmContractPrice(x.id, { date: x.date, amount: x.amount, fromBooking: true }), onSuccess: refresh });
  // What the last "read the price history" click found, shown under its button
  const [rebuilt, setRebuilt] = useState<{ id: string; text: string } | null>(null);
  const rebuildPrices = useMutation({
    mutationFn: async (c: ContractDto) => ({ before: c.prices, after: await api.rebuildContractPrices(c.id) }),
    onSuccess: ({ before, after }) => {
      const key = (ps: ContractDto["prices"]) => ps.map((p) => `${p.fromDate}:${p.amount}`).join("|");
      const first = after.prices.at(-1);
      const text =
        after.prices.length === 1 && first
          ? k.rebuildNoChange(money(locale, first.amount), dateText(locale, first.fromDate))
          : key(before) === key(after.prices)
            ? k.rebuildSame(after.prices.length)
            : k.rebuildDone(after.prices.length);
      setRebuilt({ id: after.id, text });
      refresh();
    },
  });
  const removePrice = useMutation({ mutationFn: (x: { id: string; priceId: string }) => api.deleteContractPrice(x.id, x.priceId), onSuccess: refresh });
  const day = today();
  const contracts = data?.contracts ?? [];
  const pricingContract = contracts.find((c) => c.id === pricing);
  const running = contracts.filter((c) => !ended(c, day));
  // Latest end first; archived ones without an end date last
  const endedContracts = contracts.filter((c) => ended(c, day)).sort((a, b) => (b.endDate ?? "").localeCompare(a.endDate ?? ""));
  const deadline = running
    .filter((c) => c.status.cancellation?.deadline)
    .sort((a, b) => (a.status.cancellation!.cancelBy < b.status.cancellation!.cancelBy ? -1 : 1))[0];

  const card = (c: ContractDto) => {
    const s = c.status;
    const isEnded = ended(c, day);
    return (
      <section key={c.id} id={`contract-${c.id}`} className={`card scroll-mt-20 space-y-2 ${isEnded ? "opacity-60" : ""}`}>
        <div className="flex items-start gap-2">
          <Icon name={CONTRACT_ICONS[c.kind]} className="mt-0.5 size-5 text-brand-700 dark:text-brand-500" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold">{c.name}</h3>
            <p className="truncate text-xs text-stone-500">{[c.provider !== c.name ? c.provider : "", c.contractNumber, categories.label(c.categoryId)].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold tabular-nums">{money(locale, c.interval ? c.amount : s.yearly)}</p>
            <p className="text-xs text-stone-500">{c.interval ? k.intervals[c.interval] : `${k.intervals[0]} · ${t.budget.contracts.yearlyTotal}`}</p>
            {c.interval > 1 && <p className="text-xs text-stone-500 tabular-nums">{money(locale, s.monthly)} {k.perMonth}</p>}
          </div>
        </div>
        <p className="text-xs text-stone-500">
          {[
            isEnded && c.endDate ? k.ended(dateText(locale, c.endDate)) : "",
            s.lastDate ? k.lastPayment(dateText(locale, s.lastDate)) : "",
            s.nextDue && !s.missing ? k.nextDue(dateText(locale, s.nextDue)) : "",
            hasConditions(c) ? "" : k.byHand,
            !isEnded && c.retirementMonthly !== null ? (c.retirementMonthly === 0 ? k.retirementEnds : k.retirementAmount(money(locale, c.retirementMonthly))) : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {s.missing && s.nextDue && (
          <p className="flex items-start gap-1.5 rounded bg-red-500/10 px-2 py-1 text-sm text-red-700 dark:text-red-400" title={k.missingHint(dateText(locale, s.nextDue))}>
            <Icon name="event_busy" className="mt-0.5 size-4 shrink-0" />
            <span>
              {k.missing} – {k.missingHint(dateText(locale, s.nextDue))}
            </span>
          </p>
        )}
        {s.priceChange && (
          <div className="flex flex-wrap items-center gap-2 rounded bg-amber-500/10 px-2 py-1 text-sm text-amber-800 dark:text-amber-400">
            <Icon name="trending_up" className="size-4 shrink-0" />
            <span className="flex-1">{k.priceChange(money(locale, s.priceChange.from), money(locale, s.priceChange.to), dateText(locale, s.priceChange.date))}</span>
            <button className="btn-secondary py-0.5" disabled={confirmPrice.isPending} onClick={() => confirmPrice.mutate({ id: c.id, date: s.priceChange!.date, amount: s.priceChange!.to })}>
              {k.confirmPrice}
            </button>
          </div>
        )}
        {s.upcomingPrice && (
          <p className={`flex items-center gap-1.5 text-sm ${s.upcomingPrice.soon ? "font-medium text-amber-700 dark:text-amber-400" : "text-stone-600 dark:text-stone-300"}`}>
            <Icon name="trending_up" className="size-4 shrink-0" />
            {k.upcomingPrice(dateText(locale, s.upcomingPrice.date), money(locale, s.upcomingPrice.to), money(locale, s.upcomingPrice.from))}
          </p>
        )}
        {!isEnded && c.endDate && (
          <p className="flex items-center gap-1.5 text-sm font-medium text-stone-700 dark:text-stone-200">
            <Icon name="event_busy" className="size-4 shrink-0" />
            {k.endsOn(dateText(locale, c.endDate))}
          </p>
        )}
        {s.cancellation && (
          <p className={`flex items-center gap-1.5 text-sm ${s.cancellation.soon ? "font-medium text-amber-700 dark:text-amber-400" : "text-stone-600 dark:text-stone-300"}`}>
            <Icon name={s.cancellation.soon ? "warning" : "schedule"} className="size-4 shrink-0" />
            {s.cancellation.deadline ? k.cancelBy(dateText(locale, s.cancellation.cancelBy), dateText(locale, s.cancellation.endsAt)) : k.cancelAnytime(dateText(locale, s.cancellation.endsAt))}
          </p>
        )}
        {/* Two lines on the card; the whole note on hover and in the form */}
        {c.notes && (
          <p className="line-clamp-2 text-sm whitespace-pre-line text-stone-500" title={c.notes}>
            {c.notes}
          </p>
        )}
        {(c.bookingCount > 0 || c.prices.length > 0) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-brand-700 dark:text-brand-500">
            {c.bookingCount > 0 && (
              <button type="button" className="inline-flex items-center gap-1" onClick={() => setListing(c)}>
                <Icon name="receipt_long" className="size-4" />
                {k.bookings(c.bookingCount)}
              </button>
            )}
            {c.prices.length > 0 && (
              <button type="button" className="inline-flex items-center gap-1" onClick={() => setPricing(c.id)}>
                <Icon name="history" className="size-4" />
                {k.prices(c.prices.length)}
              </button>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => setEditing(c)}>
            <Icon name="edit" className="size-4" />
            {t.budget.edit}
          </button>
          <button className="btn-secondary text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={async () => (await confirm(k.confirmDelete(c.name))) && remove.mutate(c.id)}>
            <Icon name="delete" className="size-4" />
          </button>
        </div>
      </section>
    );
  };

  const groups = groupContracts(running, groupBy, categories, k);

  return (
    <Frame>
      {data && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {[
            { label: k.monthlyTotal, value: money(locale, data.totals.monthly), strong: true, unit: "month" as const },
            { label: k.yearlyTotal, value: money(locale, data.totals.yearly), unit: "year" as const },
            { label: k.count, value: String(data.totals.count) },
            { label: k.nextDeadline, value: deadline ? dateText(locale, deadline.status.cancellation!.cancelBy) : k.noDeadline, sub: deadline?.name },
          ].map((x) => {
            const body = (
              <>
                <p className="text-xs text-stone-500">{x.label}</p>
                <p className={`tabular-nums ${x.strong ? "text-xl" : "text-lg"} font-semibold`}>{x.value}</p>
                {x.sub && <p className="truncate text-xs text-stone-500">{x.sub}</p>}
              </>
            );
            return x.unit && data.totals.count > 0 ? (
              <button key={x.label} type="button" className="card py-3 text-left transition-colors hover:border-brand-500 sm:py-4" title={k.openBreakdown} onClick={() => setBreakdown(x.unit)}>
                {body}
              </button>
            ) : (
              <div key={x.label} className="card py-3 sm:py-4">
                {body}
              </div>
            );
          })}
        </div>
      )}
      {data && (data.suggestions.length > 0 || data.dismissed.length > 0) && (
        <section className="card space-y-2">
          <h2 className="font-semibold">{k.suggestions}</h2>
          <p className="text-sm text-stone-500">{k.suggestionsHint}</p>
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {data.suggestions.map((s) => (
              <li key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="truncate text-xs text-stone-500">
                    {[s.name !== s.provider ? s.provider : "", k.suggestionLine(s.count, dateText(locale, s.first)), categories.label(s.categoryId)].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums">{money(locale, s.amount)}</p>
                  <p className="text-xs text-stone-500">{k.intervals[s.interval]}</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn-primary" onClick={() => setEditing(s)}>
                    <Icon name="add" className="size-4" />
                    {k.takeOver}
                  </button>
                  <button className="btn-secondary" disabled={dismiss.isPending} onClick={() => dismiss.mutate(s.key)}>
                    {k.dismiss}
                  </button>
                </div>
                <button type="button" className="inline-flex w-full items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-500" onClick={() => setShowing(s)}>
                  <Icon name="receipt_long" className="size-4" />
                  {k.showBookings}
                </button>
              </li>
            ))}
          </ul>
          {data.dismissed.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-stone-500">{k.dismissed(data.dismissed.length)}</summary>
              <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
                {data.dismissed.map((s) => (
                  <li key={s.key} className="flex items-center gap-3 py-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{s.name}</p>
                      <p className="truncate text-xs text-stone-500">
                        <span className="tabular-nums">{money(locale, s.amount)}</span> {k.intervals[s.interval]} · {k.suggestionLine(s.count, dateText(locale, s.first))}
                      </p>
                    </div>
                    <button className="btn-secondary shrink-0" disabled={restore.isPending} onClick={() => restore.mutate(s.key)}>
                      {k.restore}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-500">{k.hint}</p>
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {k.add}
        </button>
      </div>
      {contracts.length > 0 && (
        <Segmented
          value={groupBy}
          options={[
            { value: "kind", label: k.groupByKind },
            { value: "category", label: k.groupByCategory },
          ]}
          onChange={setGroupBy}
        />
      )}
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : !contracts.length ? (
        <p className="card text-sm text-stone-500">{k.none}</p>
      ) : (
        groups.map((g) => (
          <div key={g.key} className="space-y-2">
            <h2 className="font-semibold">{g.label}</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{g.items.map(card)}</div>
          </div>
        ))
      )}
      {endedContracts.length > 0 && (
        <div className="space-y-2">
          <button className="inline-flex items-center gap-1 text-sm font-medium text-stone-500" aria-expanded={showEnded} onClick={() => setShowEnded(!showEnded)}>
            <Icon name={showEnded ? "expand_less" : "expand_more"} className="size-4" />
            {k.showEnded(endedContracts.length)}
          </button>
          {showEnded && <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{endedContracts.map(card)}</div>}
        </div>
      )}
      {editing && (
        <Modal title={editing !== "new" && "id" in editing ? k.edit : k.add} onClose={() => setEditing(null)}>
          <ContractForm source={editing === "new" ? null : editing} onDone={() => setEditing(null)} onPrices={setPricing} />
        </Modal>
      )}
      {breakdown && (
        <Modal title={k.breakdown} onClose={() => setBreakdown(null)}>
          <FixedCosts
            contracts={running}
            unit={breakdown}
            onUnit={setBreakdown}
            groupBy={groupBy}
            onGroupBy={setGroupBy}
            onOpen={(id) => {
              setBreakdown(null);
              document.getElementById(`contract-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
        </Modal>
      )}
      {showing && !booking && (
        <Modal title={`${showing.name} · ${k.bookings(showing.bookings.length)}`} onClose={() => setShowing(null)}>
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {showing.bookings.map((b) => (
              <li key={b.splitId ?? b.id}>
                <button type="button" className="flex w-full items-start gap-2 rounded px-1 py-1.5 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/50" onClick={() => void openBooking(b)}>
                  <span className="w-20 shrink-0 text-stone-500">{dateText(locale, b.date)}</span>
                  {b.splitId && (
                    <span className="shrink-0" title={k.part} aria-label={k.part}>
                      <Icon name="call_split" className="size-4 text-stone-400" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-stone-500" title={`${b.counterparty} ${b.purpose}`.trim()}>
                    {b.purpose || b.counterparty}
                  </span>
                  <span className="tabular-nums">{money(locale, b.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {pricing && pricingContract && (
        <Modal title={`${pricingContract.name} · ${k.priceHistory}`} onClose={() => setPricing(null)}>
          <div className="space-y-2 text-sm">
            <ul className="divide-y divide-stone-100 dark:divide-stone-800">
              {pricingContract.prices.map((p) => (
                <li key={p.id} className="flex items-center gap-2 py-1.5">
                  <span className="flex-1 text-stone-500">
                    {k.priceFrom(dateText(locale, p.fromDate))}
                    <span className="ml-2 text-xs text-stone-400">{k.priceSources[p.source]}</span>
                  </span>
                  <span className="tabular-nums">{money(locale, p.amount)}</span>
                  {pricingContract.prices.length > 1 && (
                    <button className="text-stone-400 hover:text-red-600" aria-label={t.common.delete} title={t.common.delete} onClick={async () => (await confirm(k.confirmDeletePrice)) && removePrice.mutate({ id: pricingContract.id, priceId: p.id })}>
                      <Icon name="delete" className="size-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <PriceAdd contractId={pricingContract.id} />
            {pricingContract.bookingCount > 0 && pricingContract.interval > 0 && (
              <button className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 dark:text-brand-500" title={k.rebuildPricesHint} disabled={rebuildPrices.isPending} onClick={() => rebuildPrices.mutate(pricingContract)}>
                <Icon name="history" className="size-3.5" />
                {k.rebuildPrices}
              </button>
            )}
            {rebuilt?.id === pricingContract.id && (
              <p className="text-xs text-stone-500" role="status">
                {rebuilt.text}
              </p>
            )}
          </div>
        </Modal>
      )}
      {listing && !booking && (
        <Modal title={`${listing.name} · ${k.bookings(listing.bookingCount)}`} onClose={() => setListing(null)}>
          <ContractBookings contractId={listing.id} accounts={bookingAccounts} onOpen={setBooking} />
        </Modal>
      )}
      {booking && (
        <Modal title={t.budget.editBooking} onClose={() => setBooking(null)}>
          <BookingForm booking={booking} accounts={bookingAccounts} categories={categories} onDone={() => setBooking(null)} />
        </Modal>
      )}
    </Frame>
  );
}

const hasConditions = (c: ContractDto) => !!(c.mandateRef || c.creditorId || c.counterpartyIban || c.counterpartyText || c.purposeText);

/** Kinds guessed from the category of a suggestion's bookings: built-in ones by key, own ones (and their parent) by words in the name. */
const KIND_OF_PRESET: Record<string, ContractKind> = {
  "preset-insurance": "insurance",
  "preset-internet_phone": "telecom",
  "preset-utilities": "energy",
  "preset-subscriptions": "subscription",
  "preset-gifts": "donation",
  "preset-rent": "housing",
  "preset-housing": "housing",
  "preset-taxes": "tax",
};
const KIND_WORDS: [RegExp, ContractKind][] = [
  [/versicher|insurance/i, "insurance"],
  [/hosting|server|domain/i, "hosting"],
  [/abo|streaming|subscription/i, "subscription"],
  [/internet|telefon|handy|mobilfunk|phone/i, "telecom"],
  [/strom|energie|heizung|electricity|energy/i, "energy"],
  [/spende|donation|charity/i, "donation"],
  [/mitglied|verein|membership/i, "membership"],
  [/kredit|darlehen|loan/i, "loan"],
  [/miete|wohnen|rent|housing/i, "housing"],
  [/steuer|abgabe|rundfunk|tax|levy/i, "tax"],
];

/** All bookings of a contract, as in the booking list (a booking paid in part shows whole). */
/** Adds a price to a contract's history: an announced raise (also one after the next) or an old price. */
function PriceAdd({ contractId }: { contractId: string }) {
  const { t } = useI18n();
  const k = t.budget.contracts;
  const queryClient = useQueryClient();
  const [price, setPrice] = useState({ amount: "", date: "" });
  const amount = price.amount.trim() ? parseMoney(price.amount) : null;
  const add = useMutation({
    mutationFn: () => api.confirmContractPrice(contractId, { date: price.date, amount: Math.abs(amount!) }),
    onSuccess: () => {
      setPrice({ amount: "", date: "" });
      void queryClient.invalidateQueries({ queryKey: BUDGET });
    },
  });
  return (
    <form
      className="space-y-1 border-t border-stone-100 pt-2 dark:border-stone-800"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount !== null && price.date) add.mutate();
      }}
    >
      <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <div>
          <label className="label" htmlFor="price-add-date">{k.plannedFrom}</label>
          <input id="price-add-date" className="input" {...DATE} required value={price.date} onChange={(e) => setPrice({ ...price, date: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="price-add-amount">{k.addPriceAmount}</label>
          <input id="price-add-amount" className="input" inputMode="decimal" placeholder="0,00" required value={price.amount} onChange={(e) => setPrice({ ...price, amount: e.target.value })} />
        </div>
        <button className="btn-secondary col-span-2 sm:col-span-1" disabled={add.isPending || amount === null || !price.date}>
          {k.addPrice}
        </button>
      </div>
      <p className="text-xs text-stone-500">{k.addPriceHint}</p>
      {add.error && <p className="text-sm text-red-600">{errorText(t, add.error)}</p>}
    </form>
  );
}

function ContractBookings({ contractId, accounts, onOpen }: { contractId: string; accounts: { id: string; name: string }[]; onOpen: (b: BudgetBookingDto) => void }) {
  const { t } = useI18n();
  const categories = useCategories();
  const { data, isLoading } = useQuery({ queryKey: [...BUDGET, "bookings", { contractId }], queryFn: () => api.budgetBookings({ contractId, limit: "1000" }) });
  if (isLoading || !data) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  return <BookingList bookings={data} categories={categories} accountName={accounts.length > 1 ? new Map(accounts.map((a) => [a.id, a.name])) : null} onOpen={onOpen} />;
}

function guessKind(categoryId: string | null, categories: ReturnType<typeof useCategories>): ContractKind {
  for (const id of [categoryId, categories.topOf(categoryId)]) {
    const c = id ? categories.byId.get(id) : undefined;
    if (!c) continue;
    const kind = KIND_OF_PRESET[c.id] ?? (c.name ? KIND_WORDS.find(([re]) => re.test(c.name!))?.[1] : undefined);
    if (kind) return kind;
  }
  return "other";
}

/** The running contracts' fixed costs by kind or top category: ring, list with each group's contracts, share of income. */
function FixedCosts({
  contracts,
  unit,
  onUnit,
  groupBy,
  onGroupBy,
  onOpen,
}: {
  contracts: ContractDto[];
  unit: "month" | "year";
  onUnit: (u: "month" | "year") => void;
  groupBy: GroupBy;
  onGroupBy: (by: GroupBy) => void;
  onOpen: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const categories = useCategories();
  const [hover, setHover] = useState<string | null>(null);
  const value = (c: ContractDto) => (unit === "month" ? c.status.monthly : c.status.yearly);
  const kinds = groupContracts(
    contracts.filter((c) => value(c) > 0),
    groupBy,
    categories,
    k,
  )
    .map((g) => ({ ...g, items: g.items.sort((a, b) => value(b) - value(a)), total: g.items.reduce((s, c) => s + value(c), 0) }))
    .sort((a, b) => b.total - a.total);
  const total = kinds.reduce((s, g) => s + g.total, 0);
  const color = new Map(kinds.map((g, i) => [g.key, FLOW_PALETTE[i % FLOW_PALETTE.length]!]));
  const share = (v: number) => (total ? v / total : 0).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 });
  // Income of the last four whole quarters, for the share fixed costs take of it
  const quarters = Array.from({ length: 4 }, (_, i) => {
    const d = new Date(`${today().slice(0, 7)}-01T00:00:00`);
    d.setMonth(d.getMonth() - 3 * (i + 1));
    return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  });
  const { data: income } = useQuery({
    queryKey: [...BUDGET, "fixed-income", quarters[0]],
    queryFn: async () => (await Promise.all(quarters.map((quarter) => api.budgetPeriod({ quarter })))).reduce((s, p) => s + p.income, 0) / 12,
  });
  const monthlyTotal = contracts.reduce((s, c) => s + c.status.monthly, 0);
  const active = hover ? kinds.find((g) => g.key === hover) : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-center gap-1 text-sm">
        {(["month", "year"] as const).map((u) => (
          <button key={u} type="button" className={`rounded-full px-3 py-1 ${u === unit ? "bg-brand-700 text-white" : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"}`} onClick={() => onUnit(u)}>
            {u === "month" ? k.unitMonth : k.unitYear}
          </button>
        ))}
        <span className="mx-1 w-px self-stretch bg-stone-200 dark:bg-stone-700" />
        {(["kind", "category"] as const).map((by) => (
          <button key={by} type="button" className={`rounded-full px-3 py-1 ${by === groupBy ? "bg-brand-700 text-white" : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"}`} onClick={() => onGroupBy(by)}>
            {by === "kind" ? k.groupByKind : k.groupByCategory}
          </button>
        ))}
      </div>
      <Donut
        slices={kinds.map((g) => ({ key: g.key, value: g.total, color: color.get(g.key)! }))}
        center={money(locale, active ? active.total : total)}
        sub={active ? `${active.label} · ${share(active.total)}` : unit === "month" ? k.monthlyTotal : k.yearlyTotal}
        active={hover}
        onHover={setHover}
      />
      {unit === "year" && <p className="text-center text-xs text-stone-500">{k.yearHint}</p>}
      <p className="rounded bg-stone-100 px-3 py-2 text-sm dark:bg-stone-800">
        {income === undefined ? t.common.loading : income > 0 ? k.ofIncome((monthlyTotal / income).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 }), money(locale, Math.round(income))) : k.noIncome}
      </p>
      <ul className="space-y-3">
        {kinds.map((g) => (
          <li key={g.key} onMouseEnter={() => setHover(g.key)} onMouseLeave={() => setHover(null)}>
            <div className="flex items-center gap-2 text-sm">
              <span className="size-3 shrink-0 rounded-full" style={{ background: color.get(g.key) }} />
              {g.icon && <Icon name={g.icon} className="size-4 text-stone-500" />}
              <span className="flex-1 font-medium">{g.label}</span>
              <span className="text-xs text-stone-500 tabular-nums">{share(g.total)}</span>
              <span className="w-24 text-right font-semibold tabular-nums">{money(locale, g.total)}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-stone-800">
              <div className="h-1.5 rounded-full" style={{ width: `${total ? (g.total / total) * 100 : 0}%`, background: color.get(g.key) }} />
            </div>
            <ul className="mt-1">
              {g.items.map((c) => (
                <li key={c.id}>
                  <button type="button" className="flex w-full items-center gap-2 rounded py-0.5 pl-5 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800/50" onClick={() => onOpen(c.id)}>
                    <span className="min-w-0 flex-1 truncate text-stone-600 dark:text-stone-300">{c.name}</span>
                    <span className="w-24 text-right tabular-nums text-stone-500">{money(locale, value(c))}</span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ContractForm({ source, onDone, onPrices }: { source: ContractDto | ContractSuggestionDto | null; onDone: () => void; onPrices: (id: string) => void }) {
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const queryClient = useQueryClient();
  const categories = useCategories();
  const { data: accounts = [] } = useQuery({ queryKey: [...BUDGET, "accounts"], queryFn: api.budgetAccounts });
  const contract = source && "id" in source ? source : null;
  const suggestion = source && !("id" in source) ? source : null;
  const cents = (v: number | null | undefined) => (v === null || v === undefined ? "" : moneyInputValue(v, locale));
  const [form, setForm] = useState({
    name: source?.name ?? "",
    provider: source?.provider ?? "",
    kind: contract?.kind ?? guessKind(suggestion?.categoryId ?? null, categories),
    categoryId: source?.categoryId ?? null,
    accountId: source?.accountId ?? "",
    amount: cents(source?.amount),
    interval: (source?.interval ?? 1) as ContractInterval,
    startDate: contract?.startDate ?? "",
    endDate: contract?.endDate ?? "",
    retirementMonthly: cents(contract?.retirementMonthly),
    minTermUntil: contract?.minTermUntil ?? "",
    noticeMonths: contract?.noticeMonths?.toString() ?? "",
    noticeTo: (contract?.noticeTo ?? "term") as NoticeTo,
    autoRenewMonths: contract?.autoRenewMonths?.toString() ?? "",
    contractNumber: contract?.contractNumber ?? "",
    notes: contract?.notes ?? "",
    mandateRef: source?.mandateRef ?? "",
    creditorId: source?.creditorId ?? "",
    counterpartyIban: source?.counterpartyIban ?? "",
    counterpartyText: source?.counterpartyText ?? "",
    purposeText: source?.purposeText ?? "",
    amountMin: cents(source?.amountMin),
    amountMax: cents(source?.amountMax),
    archived: contract?.archived ?? false,
  });
  // A new contract may start with a price planned from a later day (a cheaper first year); a saved
  // contract keeps its prices in the price history dialog
  const [plan, setPlan] = useState({ amount: "", date: "" });
  const amount = parseMoney(form.amount);
  const optionalCents = (v: string) => (v.trim() ? parseMoney(v) : null);
  const optionalInt = (v: string) => (v.trim() ? Math.max(0, Math.round(Number(v))) : null);
  const save = useMutation({
    mutationFn: async () => {
      const input: ContractInput = {
        ...form,
        accountId: form.accountId || null,
        amount: Math.abs(amount ?? 0),
        startDate: form.startDate || null,
        endDate: form.endDate || null,
        retirementMonthly: form.retirementMonthly.trim() ? Math.abs(parseMoney(form.retirementMonthly) ?? 0) : null,
        minTermUntil: form.minTermUntil || null,
        noticeMonths: optionalInt(form.noticeMonths),
        autoRenewMonths: optionalInt(form.autoRenewMonths) || null,
        amountMin: optionalCents(form.amountMin),
        amountMax: optionalCents(form.amountMax),
        ...(suggestion ? { bookingIds: suggestion.bookingIds, suggestionKey: suggestion.key } : {}),
      };
      const saved = await api.saveContract(contract?.id ?? null, input);
      const planAmount = plan.amount.trim() ? parseMoney(plan.amount) : null;
      if (!contract && planAmount !== null && plan.date) await api.confirmContractPrice(saved.id, { date: plan.date, amount: Math.abs(planAmount) });
      return saved;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET });
      onDone();
    },
  });
  const field = (key: keyof typeof form, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`ct-${key}`}>{label}</label>
      <input id={`ct-${key}`} className="input" value={String(form[key])} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </div>
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.name.trim() && amount !== null) save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        {field("name", k.name, { required: true, maxLength: 100, autoFocus: !contract })}
        {field("provider", k.provider, { maxLength: 100 })}
        <div>
          <label className="label" htmlFor="ct-kind">{k.kind}</label>
          <select id="ct-kind" className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ContractKind })}>
            {CONTRACT_KINDS.map((x) => (
              <option key={x} value={x}>{k.kinds[x]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ct-category">{k.category}</label>
          <CategorySelect id="ct-category" value={form.categoryId} onChange={(categoryId) => setForm({ ...form, categoryId })} categories={categories} />
        </div>
        {field("amount", k.amount, { required: true, inputMode: "decimal", placeholder: "0,00" })}
        <div>
          <label className="label" htmlFor="ct-interval">{k.interval}</label>
          <select id="ct-interval" className="input" value={form.interval} onChange={(e) => setForm({ ...form, interval: Number(e.target.value) as ContractInterval })}>
            {CONTRACT_INTERVALS.map((x) => (
              <option key={x} value={x}>{k.intervals[x]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ct-account">{k.account}</label>
          <select id="ct-account" className="input" value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
            <option value="">{k.anyAccount}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        {field("contractNumber", k.contractNumber, { maxLength: 100 })}
        {field("startDate", k.startDate, DATE)}
        {field("endDate", k.endDate, DATE)}
      </div>
      {contract ? (
        <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-500" onClick={() => onPrices(contract.id)}>
          <Icon name="history" className="size-4" />
          {k.editPrices}
        </button>
      ) : (
        <div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="ct-plan-amount">{k.plannedAmount}</label>
              <input id="ct-plan-amount" className="input" inputMode="decimal" placeholder="0,00" value={plan.amount} onChange={(e) => setPlan({ ...plan, amount: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="ct-plan-date">{k.plannedFrom}</label>
              <input id="ct-plan-date" className="input" {...DATE} min={addDays(today(), 1)} required={!!plan.amount.trim()} value={plan.date} onChange={(e) => setPlan({ ...plan, date: e.target.value })} />
            </div>
          </div>
          <p className="mt-1 text-xs text-stone-500">{k.plannedHint}</p>
        </div>
      )}
      <fieldset className="space-y-3 rounded-lg border border-stone-200 p-3 dark:border-stone-800">
        <legend className="px-1 text-sm font-medium">{k.term}</legend>
        <div className="grid grid-cols-2 gap-3">
          {field("minTermUntil", k.minTermUntil, DATE)}
          {field("autoRenewMonths", k.autoRenewMonths, { type: "number", min: 1, max: 120 })}
          {field("noticeMonths", k.noticeMonths, { type: "number", min: 0, max: 120 })}
          <div>
            <label className="label" htmlFor="ct-noticeTo">{k.noticeTo}</label>
            <select id="ct-noticeTo" className="input" value={form.noticeTo} onChange={(e) => setForm({ ...form, noticeTo: e.target.value as NoticeTo })}>
              {NOTICE_TO.map((x) => (
                <option key={x} value={x}>{k.noticeToOptions[x]}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs text-stone-500">{k.autoRenewHint}</p>
      </fieldset>
      <div>
        <div className="grid grid-cols-2 gap-3">{field("retirementMonthly", k.retirementMonthly, { inputMode: "decimal", placeholder: k.retirementSame })}</div>
        <p className="mt-1 text-xs text-stone-500">{k.retirementHint}</p>
      </div>
      <details className="rounded-lg border border-stone-200 p-3 dark:border-stone-800" open={!contract && !suggestion}>
        <summary className="cursor-pointer text-sm font-medium">{k.matching}</summary>
        <p className="mt-2 text-xs text-stone-500">{k.matchingHint}</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {field("mandateRef", k.mandateRef, { maxLength: 100 })}
          {field("creditorId", k.creditorId, { maxLength: 50 })}
          {field("counterpartyText", k.counterpartyText, { maxLength: 100 })}
          {field("purposeText", k.purposeText, { maxLength: 100 })}
          {field("counterpartyIban", k.iban, { maxLength: 50 })}
          <div />
          {field("amountMin", k.amountMin, { inputMode: "decimal" })}
          {field("amountMax", k.amountMax, { inputMode: "decimal" })}
        </div>
      </details>
      <div>
        <label className="label" htmlFor="ct-notes">{k.notes}</label>
        <textarea id="ct-notes" className="input" rows={2} maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </div>
      {contract && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />
          {k.archived}
        </label>
      )}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending || !form.name.trim() || amount === null}>{t.common.save}</button>
    </form>
  );
}
