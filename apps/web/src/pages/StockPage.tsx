import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  dailyUseInUnit,
  dailyUseToPacks,
  formatMoney,
  parseMoney,
  stockLow,
  stockReorderDue,
  stockTakeText,
  type FoodDto,
  type LedgerDto,
  type ProductDto,
  type StockItemDto,
} from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { FoodSearch } from "../components/FoodPicker.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { ShoppingTabs } from "../components/ShoppingTabs.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal, today } from "../lib/nutrition.ts";
import { ProductChooser } from "./ReceiptPage.tsx";

export const STOCK_QUERY = ["stock"] as const;

/** Stock at home: initial count, filled by receipts, taken out for a person or used up. */
export function StockPage() {
  const { t, locale } = useI18n();
  const k = t.stock;
  const stock = useQuery({ queryKey: STOCK_QUERY, queryFn: api.stock });
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<StockItemDto | null>(null);
  const [q, setQ] = useState("");
  const queryClient = useQueryClient();
  // One click when a pack is opened: used up, no booking
  const useOne = useMutation({
    mutationFn: (id: string) => api.takeStock(id, { count: 1, date: today() }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: STOCK_QUERY }),
  });
  const needle = q.trim().toLocaleLowerCase();
  const shown = (stock.data ?? []).filter((s) => `${s.name} ${s.brand ?? ""}`.toLocaleLowerCase().includes(needle));
  const value = (stock.data ?? []).reduce((a, s) => a + (s.packPrice !== null && s.quantity > 0 ? s.packPrice * s.quantity : 0), 0);

  return (
    <div className="space-y-4">
      <ShoppingTabs />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        <button className="btn-primary" onClick={() => setAdding(true)}>
          <Icon name="add" className="size-4" />
          {k.add}
        </button>
      </div>
      <p className="text-sm text-stone-500">{k.intro}</p>
      {(stock.data?.length ?? 0) > 5 && <input className="input max-w-sm" type="search" value={q} placeholder={t.receipts.searchPrices} onChange={(e) => setQ(e.target.value)} />}
      {useOne.error && <p className="text-sm text-red-600">{errorText(t, useOne.error)}</p>}
      <section className="card">
        {stock.isLoading ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : stock.error ? (
          <p className="text-sm text-red-600">{errorText(t, stock.error)}</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-stone-500">{k.empty}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {shown.map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                <button className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left hover:text-brand-700" onClick={() => setOpen(s)}>
                  <Icon name={s.kind === "food" ? "restaurant" : "inventory_2"} className="size-5 text-stone-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {s.name}
                      {s.brand && <span className="ml-2 text-sm text-stone-500">{s.brand}</span>}
                    </span>
                    <span className="block text-xs text-stone-500">
                      {s.packPrice !== null ? t.receipts.perPack(formatMoney(s.packPrice, "EUR", locale)) : k.noPrice}
                      {s.minQuantity !== null && (
                        <span className={stockLow(s) ? "font-medium text-amber-700 dark:text-amber-400" : ""}> · {k.minimumShort(formatAmount(locale, s.minQuantity))}</span>
                      )}
                      {s.daysLeft !== null && <span className={stockReorderDue(s) ? "font-medium text-amber-700 dark:text-amber-400" : ""}> · {k.daysLeft(s.daysLeft)}</span>}
                    </span>
                  </span>
                  <span className={`shrink-0 text-lg tabular-nums ${s.quantity <= 0 ? "text-red-600" : ""}`}>{k.packs(formatAmount(locale, s.quantity))}</span>
                </button>
                <button className="btn-secondary px-2.5 py-1 tabular-nums" disabled={useOne.isPending} aria-label={k.useOne(s.name)} title={k.useOne(s.name)} onClick={() => useOne.mutate(s.id)}>
                  −1
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {value > 0 && <p className="text-sm text-stone-500">{k.value(formatMoney(Math.round(value), "EUR", locale))}</p>}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {open && <ItemDialog item={(stock.data ?? []).find((s) => s.id === open.id) ?? open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Keep a food or product in stock, with the packs there are now. */
function AddDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const k = t.stock;
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<{ kind: "food"; food: FoodDto } | { kind: "product"; product: ProductDto } | null>(null);
  const [step, setStep] = useState<"choose" | "food" | "product">("choose");
  const [query, setQuery] = useState("");
  const [count, setCount] = useState("");
  const add = useMutation({
    mutationFn: () =>
      api.createStock({
        foodId: target?.kind === "food" ? target.food.id : null,
        productId: target?.kind === "product" ? target.product.id : null,
        quantity: parseDecimal(count) ?? 0,
        date: today(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: STOCK_QUERY });
      onClose();
    },
  });
  const name = target?.kind === "food" ? target.food.name : target?.product.name;

  return (
    <Modal title={k.add} onClose={onClose}>
      {step === "food" ? (
        <div className="space-y-4">
          <FoodSearch
            query={query}
            setQuery={setQuery}
            noRecipes
            onPick={(food) => {
              setTarget({ kind: "food", food });
              setStep("choose");
            }}
          />
        </div>
      ) : step === "product" ? (
        <ProductChooser
          initialName={query}
          onBack={() => setStep("choose")}
          onPick={(product) => {
            setTarget({ kind: "product", product });
            setStep("choose");
          }}
        />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (target) add.mutate();
          }}
        >
          <div className="space-y-2">
            {target ? (
              <p className="flex items-center gap-2 font-medium">
                <Icon name={target.kind === "food" ? "restaurant" : "inventory_2"} className="size-4 text-brand-700 dark:text-brand-500" />
                {name}
              </p>
            ) : (
              <p className="text-sm text-stone-500">{k.chooseHint}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary px-3 py-1" onClick={() => setStep("food")}>
                <Icon name="restaurant" className="size-4" />
                {t.receipts.food}
              </button>
              <button type="button" className="btn-secondary px-3 py-1" onClick={() => setStep("product")}>
                <Icon name="inventory_2" className="size-4" />
                {t.receipts.product}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="stock-count">{k.countNow}</label>
            <input id="stock-count" className="input" inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} />
            <p className="mt-1 text-xs text-stone-500">{k.countHint}</p>
          </div>
          {add.error && <p className="text-sm text-red-600">{errorText(t, add.error)}</p>}
          <button className="btn-primary" disabled={!target || add.isPending}>{t.common.save}</button>
        </form>
      )}
    </Modal>
  );
}

/** One stock item: take out (for a person or used up), count again, history, stop keeping it. */
function ItemDialog({ item, onClose }: { item: StockItemDto; onClose: () => void }) {
  const { t, locale } = useI18n();
  const k = t.stock;
  const queryClient = useQueryClient();
  const { confirm } = useDialogs();
  const detail = useQuery({ queryKey: [...STOCK_QUERY, item.id], queryFn: () => api.stockItem(item.id) });
  const [count, setCount] = useState("");
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: STOCK_QUERY });
    setCount("");
  };
  const recount = useMutation({ mutationFn: (quantity: number) => api.countStock(item.id, { quantity, date: today() }), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api.deleteStock(item.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: STOCK_QUERY });
      onClose();
    },
  });

  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="space-y-5">
        <div>
          <p className="text-2xl font-semibold tabular-nums">{k.packs(formatAmount(locale, item.quantity))}</p>
          <Outlook item={item} />
        </div>
        <TakeForm item={item} onTaken={refresh} />
        <SettingsForm item={item} />
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = parseDecimal(count);
            if (v !== null && v >= 0) recount.mutate(v);
          }}
        >
          <div className="flex-1">
            <label className="label" htmlFor="stock-recount">{k.recount}</label>
            <input id="stock-recount" className="input" inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} />
          </div>
          <button className="btn-secondary" disabled={recount.isPending || !count.trim()}>{t.common.save}</button>
        </form>
        {detail.data && detail.data.moves.length > 0 && (
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-stone-500">{k.history}</h3>
            <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
              {detail.data.moves.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-1.5">
                  <span className="w-24 shrink-0 text-stone-500">{new Date(`${m.date}T12:00:00`).toLocaleDateString(locale)}</span>
                  <span className="flex-1">
                    {m.receiptId ? (
                      <Link to="/shopping/receipts/$id" params={{ id: m.receiptId }} className="hover:underline">{k.kinds[m.kind]}</Link>
                    ) : (
                      k.kinds[m.kind]
                    )}
                  </span>
                  <span className={`tabular-nums ${m.change < 0 ? "text-red-600" : "text-brand-700 dark:text-brand-500"}`}>
                    {m.change > 0 ? "+" : ""}
                    {formatAmount(locale, m.change)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {(recount.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, recount.error ?? remove.error)}</p>}
        <button className="btn-secondary text-red-700 dark:text-red-400" onClick={async () => (await confirm(k.confirmRemove(item.name))) && remove.mutate()}>
          <Icon name="delete" className="size-4" />
          {k.remove}
        </button>
      </div>
    </Modal>
  );
}

const fine = (locale: string, value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(value);

/** Unit the daily use is entered in: the package's unit when its size is known, else packs. */
export function dailyUnit(t: ReturnType<typeof useI18n>["t"], item: StockItemDto) {
  return item.packageAmount ? t.receipts.units[item.unit] : t.stock.packsUnit;
}

/** Use per day (fixed or measured) and how long the stock lasts. */
function Outlook({ item }: { item: StockItemDto }) {
  const { t, locale } = useI18n();
  const k = t.stock;
  if (item.usePerDay === null || item.daysLeft === null || item.runsOut === null) return null;
  const amount = `${fine(locale, dailyUseInUnit(item, item.usePerDay))} ${dailyUnit(t, item)}`;
  return (
    <p className="text-sm text-stone-500">
      <span className={stockReorderDue(item) ? "font-medium text-amber-700 dark:text-amber-400" : ""}>
        {k.lasts(item.daysLeft, new Date(`${item.runsOut}T12:00:00`).toLocaleDateString(locale))}
      </span>
      {" · "}
      {item.useSource === "fixed" ? k.useFixed(amount) : k.useMeasured(amount)}
    </p>
  );
}

/** Minimum stock, the name it gets on the shopping list, fixed daily use and reorder days. */
function SettingsForm({ item }: { item: StockItemDto }) {
  const { t, locale } = useI18n();
  const k = t.stock;
  const queryClient = useQueryClient();
  const [min, setMin] = useState(item.minQuantity !== null ? formatAmount(locale, item.minQuantity) : "");
  const [listName, setListName] = useState(item.listName ?? "");
  const [daily, setDaily] = useState(item.dailyUse !== null ? fine(locale, dailyUseInUnit(item, item.dailyUse)) : "");
  const [reorder, setReorder] = useState(item.reorderDays !== null ? String(item.reorderDays) : "");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: { dailyUse: number | null; reorderDays: number | null }) =>
      api.stockSettings(item.id, { minQuantity: min.trim() ? parseDecimal(min) : null, listName, ...input }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: STOCK_QUERY }),
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const d = daily.trim() ? parseDecimal(daily) : null;
    const r = reorder.trim() ? Number(reorder.trim()) : null;
    const ok = (!daily.trim() || (d !== null && d > 0)) && (r === null || (Number.isInteger(r) && r >= 1 && r <= 365));
    setInvalid(!ok);
    if (ok) save.mutate({ dailyUse: d !== null ? dailyUseToPacks(item, d) : null, reorderDays: r });
  }
  return (
    <form className="space-y-3 rounded-lg border border-stone-200 p-3 dark:border-stone-700" onSubmit={onSubmit}>
      <h3 className="text-sm font-semibold">{k.minimum}</h3>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="stock-min">{k.minimumPacks}</label>
          <input id="stock-min" className="input" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="stock-list-name">{k.listName}</label>
          <input id="stock-list-name" className="input" maxLength={100} value={listName} placeholder={item.name} onChange={(e) => setListName(e.target.value)} />
        </div>
      </div>
      <p className="text-xs text-stone-500">{k.minimumHint}</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="stock-daily">{k.dailyUse(dailyUnit(t, item))}</label>
          <input id="stock-daily" className="input" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="stock-reorder">{k.reorderDays}</label>
          <input id="stock-reorder" className="input" inputMode="numeric" value={reorder} onChange={(e) => setReorder(e.target.value)} />
        </div>
      </div>
      <p className="text-xs text-stone-500">
        {k.dailyUseHint} {k.reorderHint}
      </p>
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      {save.isSuccess && !save.isPending && <p className="text-sm text-brand-700 dark:text-brand-500">{t.common.saved}</p>}
      <button className="btn-secondary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

/**
 * Take packs out: for one of the user's people (booked as a purchase at the average price, or an
 * amount entered when there is none) or used up oneself. `ledger` fixes the person (from a ledger).
 */
export function TakeForm({ item, ledger, onTaken }: { item: StockItemDto; ledger?: LedgerDto; onTaken: (amount: number | null) => void }) {
  const { t, locale } = useI18n();
  const k = t.stock;
  const queryClient = useQueryClient();
  const { data: allLedgers = [] } = useQuery({ queryKey: ["ledgers"], queryFn: api.ledgers, enabled: !ledger });
  const ledgers = ledger ? [ledger] : allLedgers.filter((l) => !l.archived);
  const [count, setCount] = useState("1");
  const [ledgerId, setLedgerId] = useState(ledger?.id ?? "");
  const [amount, setAmount] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [listed, setListed] = useState(false);
  const n = parseDecimal(count);
  const estimate = item.packPrice !== null && n ? Math.round(item.packPrice * n) : null;
  const person = ledgers.find((l) => l.id === ledgerId);
  const take = useMutation({
    mutationFn: (input: { count: number; amount: number | null }) =>
      api.takeStock(item.id, { count: input.count, date: today(), ledgerId: ledgerId || null, amount: input.amount, description: stockTakeText(input.count, item.name, k.bookingPrefix) }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: STOCK_QUERY });
      void queryClient.invalidateQueries({ queryKey: ["ledgers"] });
      setAmount("");
      setListed(res.listed);
      onTaken(res.amount);
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = amount.trim() ? parseMoney(amount) : null;
    const ok = !!n && n > 0 && (!amount.trim() || (cents !== null && cents > 0)) && (!ledgerId || estimate !== null || cents !== null);
    setInvalid(!ok);
    if (ok) take.mutate({ count: n!, amount: cents });
  }

  return (
    <form className="space-y-3 rounded-lg border border-stone-200 p-3 dark:border-stone-700" onSubmit={onSubmit}>
      <h3 className="text-sm font-semibold">{k.take}</h3>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="take-count">{k.count}</label>
          <input id="take-count" className="input" inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
        {!ledger && (
          <div>
            <label className="label" htmlFor="take-for">{t.shopping.forPerson}</label>
            <select id="take-for" className="input" value={ledgerId} onChange={(e) => setLedgerId(e.target.value)}>
              <option value="">{k.myself}</option>
              {ledgers.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>
        )}
        {person && (
          <div className="col-span-2">
            <label className="label" htmlFor="take-amount">{k.amount}</label>
            <input
              id="take-amount"
              className="input"
              inputMode="decimal"
              value={amount}
              placeholder={estimate !== null ? formatMoney(estimate, "EUR", locale) : ""}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p className="mt-1 text-xs text-stone-500">{estimate !== null ? k.amountHint(person.name) : k.amountNeeded}</p>
          </div>
        )}
      </div>
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {take.error && <p className="text-sm text-red-600">{errorText(t, take.error)}</p>}
      {listed && <p className="text-sm text-amber-700 dark:text-amber-400">{k.listed}</p>}
      <button className="btn-primary" disabled={take.isPending}>{person ? k.takeFor(person.name) : k.useUp}</button>
    </form>
  );
}

/** From a ledger: pick a stock item and take packs for that person. */
export function TakeFromStockDialog({ ledger, onClose }: { ledger: LedgerDto; onClose: () => void }) {
  const { t, locale } = useI18n();
  const k = t.stock;
  const stock = useQuery({ queryKey: STOCK_QUERY, queryFn: api.stock });
  const [item, setItem] = useState<StockItemDto | null>(null);
  const [booked, setBooked] = useState<string | null>(null);
  return (
    <Modal title={k.fromStockTitle(ledger.name)} onClose={onClose}>
      <div className="space-y-4">
        {booked && <p className="text-sm text-brand-700 dark:text-brand-500">{booked}</p>}
        {item ? (
          <>
            <button className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={() => setItem(null)}>
              <Icon name="arrow_back" className="size-4" />
              {t.nutrition.back}
            </button>
            <p className="font-medium">
              {item.name} · {k.packs(formatAmount(locale, item.quantity))}
            </p>
            <TakeForm
              item={item}
              ledger={ledger}
              onTaken={(amount) => {
                setBooked(amount !== null ? t.shopping.bookedNotice(ledger.name, formatMoney(amount, ledger.currency, locale)) : null);
                setItem(null);
              }}
            />
          </>
        ) : stock.data?.length ? (
          <ul className="max-h-96 divide-y divide-stone-200 overflow-y-auto dark:divide-stone-800">
            {stock.data.map((s) => (
              <li key={s.id}>
                <button className="flex w-full items-center gap-2 py-2 text-left hover:text-brand-700" onClick={() => setItem(s)}>
                  <span className="flex-1">{s.name}</span>
                  <span className="text-sm tabular-nums text-stone-500">{k.packs(formatAmount(locale, s.quantity))}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">
            {k.empty} <Link to="/shopping/stock" className="underline">{k.title}</Link>
          </p>
        )}
      </div>
    </Modal>
  );
}
