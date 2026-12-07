import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, inShop, parseMoney, shoppingBookingText, type LedgerDto, type ShopDto, type ShoppingItemDto, type ShoppingListDto, type ShoppingSuggestionDto } from "@trackalizer/shared";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { ShoppingTabs } from "../components/ShoppingTabs.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { today } from "../lib/nutrition.ts";

export const SHOPPING_QUERY = ["shopping"] as const;
const FILTER_KEY = "trackalizer.shopping.shop";

function storedFilter(): string | null {
  try {
    return localStorage.getItem(FILTER_KEY);
  } catch {
    return null;
  }
}

function storeFilter(id: string | null) {
  try {
    if (id) localStorage.setItem(FILTER_KEY, id);
    else localStorage.removeItem(FILTER_KEY);
  } catch {
    // private window: the filter is just not remembered
  }
}

/** Shared shopping list: filter by shop, add with suggestions, tick off, edit. */
export function ShoppingPage() {
  const { t, locale } = useI18n();
  const k = t.shopping;
  const queryClient = useQueryClient();
  // Other accounts change the list too: reload it every few seconds while the page is open
  const { data, isLoading, error } = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping, refetchInterval: 15_000 });
  const [filter, setFilter] = useState<string | null>(storedFilter);
  const [editing, setEditing] = useState<ShoppingItemDto | null>(null);
  const [managing, setManaging] = useState(false);
  const [booking, setBooking] = useState<LedgerDto | null>(null);
  const [bookedNotice, setBookedNotice] = useState<{ ledger: LedgerDto; amount: number } | null>(null);
  const { data: allLedgers = [] } = useQuery({ queryKey: ["ledgers"], queryFn: api.ledgers });
  const ledgers = allLedgers.filter((l) => !l.archived);
  const shops = data?.shops ?? [];
  const shopId = filter && shops.some((s) => s.id === filter) ? filter : null;
  const items = (data?.items ?? []).filter((i) => inShop(i, shopId));
  const open = items.filter((i) => !i.checkedAt);
  const done = items.filter((i) => i.checkedAt);
  // Checked items for one of my people that are not booked yet: offer to book them
  const toBook = ledgers
    .map((l) => ({ ledger: l, items: (data?.items ?? []).filter((i) => i.checkedAt && i.ledgerId === l.id && i.ledgerMine && !i.booked) }))
    .filter((x) => x.items.length > 0);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: SHOPPING_QUERY });
    void queryClient.invalidateQueries({ queryKey: ["shopping-suggestions"] });
  };
  const check = useMutation({
    mutationFn: ({ id, checked }: { id: string; checked: boolean }) => api.checkShoppingItem(id, checked),
    // Tick at once; the answer and the next reload confirm it
    onMutate: ({ id, checked }) => {
      queryClient.setQueryData<ShoppingListDto>(SHOPPING_QUERY, (old) =>
        old && { ...old, items: old.items.map((i) => (i.id === id ? { ...i, checkedAt: checked ? new Date().toISOString() : null, checkedBy: null } : i)) },
      );
    },
    onSettled: refresh,
  });
  const clearDone = useMutation({ mutationFn: api.clearCheckedShoppingItems, onSuccess: refresh });
  const choose = (id: string | null) => {
    setFilter(id);
    storeFilter(id);
  };

  return (
    <div className="space-y-4">
      <ShoppingTabs />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        <button className="btn-secondary" onClick={() => setManaging(true)}>
          <Icon name="storefront" className="size-4" />
          {k.manageShops}
        </button>
      </div>
      <p className="text-sm text-stone-500">{k.intro}</p>

      {shops.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={k.shops}>
          {[null, ...shops].map((s) => {
            const on = (s?.id ?? null) === shopId;
            return (
              <button
                key={s?.id ?? ""}
                type="button"
                aria-pressed={on}
                onClick={() => choose(s?.id ?? null)}
                className={`rounded-full px-3 py-1 text-sm ${on ? "bg-brand-700 text-white" : "bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700"}`}
              >
                {s?.name ?? k.all}
                <span className="ml-1.5 opacity-70">{(data?.items ?? []).filter((i) => !i.checkedAt && inShop(i, s?.id ?? null)).length}</span>
              </button>
            );
          })}
        </div>
      )}

      <AddItem shops={shops} shopId={shopId} ledgers={ledgers} onAdded={refresh} />

      {toBook.map(({ ledger, items: forLedger }) => (
        <div key={ledger.id} className="card flex flex-wrap items-center gap-3 border-amber-300 dark:border-amber-800">
          <Icon name="account_balance_wallet" className="size-5 text-amber-700 dark:text-amber-400" />
          <p className="mr-auto text-sm">{k.bookBanner(ledger.name, forLedger.length)}</p>
          <button className="btn-primary" onClick={() => setBooking(ledger)}>{k.bookButton}</button>
        </div>
      ))}
      {bookedNotice && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
          {k.bookedNotice(bookedNotice.ledger.name, formatMoney(bookedNotice.amount, bookedNotice.ledger.currency, locale))}
          <Link to="/ledgers" search={{ id: bookedNotice.ledger.id }} className="underline">{k.openLedger}</Link>
        </p>
      )}

      {isLoading ? (
        <div className="card text-sm text-stone-500">{t.common.loading}</div>
      ) : error ? (
        <div className="card text-sm text-red-600">{errorText(t, error)}</div>
      ) : (
        <>
          <section className="card">
            {open.length === 0 ? (
              <p className="text-sm text-stone-500">{shopId ? k.emptyShop(shops.find((s) => s.id === shopId)!.name) : k.empty}</p>
            ) : (
              <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                {open.map((i) => (
                  <ItemRow key={i.id} item={i} shops={shops} onCheck={(checked) => check.mutate({ id: i.id, checked })} onEdit={() => setEditing(i)} />
                ))}
              </ul>
            )}
          </section>
          {done.length > 0 && (
            <section className="card space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-sm font-semibold text-stone-500">{k.done(done.length)}</h2>
                <button className="btn-secondary px-3 py-1" onClick={() => clearDone.mutate()} disabled={clearDone.isPending}>
                  <Icon name="remove_done" className="size-4" />
                  {k.clearDone}
                </button>
              </div>
              <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                {done.map((i) => (
                  <ItemRow key={i.id} item={i} shops={shops} onCheck={(checked) => check.mutate({ id: i.id, checked })} onEdit={() => setEditing(i)} />
                ))}
              </ul>
              <p className="text-xs text-stone-500">{k.doneHint}</p>
            </section>
          )}
        </>
      )}

      {editing && <ItemForm item={editing} shops={shops} ledgers={ledgers} onClose={() => setEditing(null)} onSaved={refresh} />}
      {booking && (
        <BookDialog
          ledger={booking}
          items={toBook.find((x) => x.ledger.id === booking.id)?.items ?? []}
          shopName={shops.find((s) => s.id === shopId)?.name ?? null}
          onClose={() => setBooking(null)}
          onBooked={(amount) => {
            setBookedNotice({ ledger: booking, amount });
            setBooking(null);
            refresh();
            void queryClient.invalidateQueries({ queryKey: ["ledgers"] });
          }}
        />
      )}
      {managing && <ShopsDialog shops={shops} onClose={() => setManaging(false)} onChanged={refresh} />}
    </div>
  );
}

function ItemRow({ item, shops, onCheck, onEdit }: { item: ShoppingItemDto; shops: ShopDto[]; onCheck: (checked: boolean) => void; onEdit: () => void }) {
  const { t } = useI18n();
  const k = t.shopping;
  const checked = !!item.checkedAt;
  const shopNames = item.shopIds.map((id) => shops.find((s) => s.id === id)?.name).filter(Boolean);
  const by = checked ? item.checkedBy && k.checkedBy(item.checkedBy) : item.addedBy && k.addedBy(item.addedBy);
  const person = item.ledgerName && `${k.forName(item.ledgerName)}${item.booked ? ` · ${k.booked}` : ""}`;
  return (
    <li className="flex items-center gap-3 py-2">
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={checked ? k.uncheck : k.check}
        className={checked ? "text-brand-700 dark:text-brand-500" : "text-stone-400 hover:text-brand-700"}
        onClick={() => onCheck(!checked)}
      >
        <Icon name={checked ? "check_box" : "check_box_outline_blank"} className="size-6" />
      </button>
      <button type="button" className="min-w-0 flex-1 text-left" onClick={onEdit} aria-label={`${k.edit}: ${item.name}`}>
        <span className={`block truncate ${checked ? "text-stone-400 line-through" : ""}`}>
          {item.name}
          {item.quantity && <span className="ml-2 text-sm text-stone-500">{item.quantity}</span>}
        </span>
        {(item.note || by || person) && (
          <span className="block truncate text-xs text-stone-500">
            {person && <span className="font-medium text-amber-700 dark:text-amber-400">{person}</span>}
            {person && (item.note || by) && " · "}
            {[item.note, by].filter(Boolean).join(" · ")}
          </span>
        )}
      </button>
      {shopNames.length > 0 && (
        <span className="hidden shrink-0 gap-1 sm:flex">
          {shopNames.map((n) => (
            <span key={n} className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">{n}</span>
          ))}
        </span>
      )}
    </li>
  );
}

/** Input with suggestions from earlier purchases; "often bought" as chips while it is empty. */
function AddItem({ shops, shopId, ledgers, onAdded }: { shops: ShopDto[]; shopId: string | null; ledgers: LedgerDto[]; onAdded: () => void }) {
  const { t } = useI18n();
  const k = t.shopping;
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [ledgerId, setLedgerId] = useState("");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setQuery(name.trim()), 150);
    return () => clearTimeout(id);
  }, [name]);
  const { data: suggestions = [] } = useQuery({ queryKey: ["shopping-suggestions", query], queryFn: () => api.shoppingSuggestions(query) });
  const add = useMutation({
    mutationFn: api.addShoppingItem,
    onSuccess: (res) => {
      setNotice(res.existing ? k.alreadyOnList(res.item.name) : null);
      setName("");
      setQuantity("");
      onAdded();
    },
  });
  const forget = useMutation({
    mutationFn: (id: string) => api.forgetShoppingSuggestion(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["shopping-suggestions"] }),
  });
  // A new item belongs to the shop being filtered by; a suggestion keeps its shops of last time
  const fromSuggestion = (s: ShoppingSuggestionDto) =>
    add.mutate({ name: s.name, quantity: s.quantity, shopIds: s.shopIds.length || !shopId ? s.shopIds : [shopId], ledgerId: ledgerId || s.ledgerId });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    add.mutate({ name, quantity, shopIds: shopId ? [shopId] : [], ledgerId: ledgerId || null });
  }

  const typed = query.length > 0;
  const list = suggestions.slice(0, typed ? 6 : 12);
  return (
    <div className="space-y-2">
      <form className="relative flex gap-2" onSubmit={onSubmit}>
        <input
          className="input flex-1"
          value={name}
          maxLength={100}
          placeholder={k.itemPlaceholder}
          aria-label={k.name}
          onChange={(e) => setName(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          autoComplete="off"
        />
        <input className="input w-24" value={quantity} maxLength={50} placeholder={k.quantityPlaceholder} aria-label={k.quantity} onChange={(e) => setQuantity(e.target.value)} />
        {ledgers.length > 0 && (
          <select className="input w-auto" value={ledgerId} onChange={(e) => setLedgerId(e.target.value)} aria-label={k.forPerson} title={k.forPerson}>
            <option value="">{k.forPerson} –</option>
            {ledgers.map((l) => (
              <option key={l.id} value={l.id}>{k.forName(l.name)}</option>
            ))}
          </select>
        )}
        <button className="btn-primary" disabled={add.isPending || !name.trim()}>
          <Icon name="add" className="size-4" />
          <span className="hidden sm:inline">{k.add}</span>
        </button>
        {typed && focused && list.length > 0 && (
          <ul className="absolute top-full left-0 z-10 mt-1 w-full max-w-md overflow-hidden rounded-lg border border-stone-200 bg-white shadow-lg dark:border-stone-700 dark:bg-stone-900">
            {list.map((s) => (
              <li key={s.id}>
                <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800" onMouseDown={(e) => e.preventDefault()} onClick={() => fromSuggestion(s)}>
                  <span className="flex-1">{s.name}</span>
                  {s.quantity && <span className="text-stone-500">{s.quantity}</span>}
                  <ShopTags ids={s.shopIds} shops={shops} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>
      {notice && <p className="text-sm text-amber-700 dark:text-amber-400">{notice}</p>}
      {add.error && <p className="text-sm text-red-600">{errorText(t, add.error)}</p>}
      {!typed && list.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-stone-500">{k.often}</p>
          <div className="flex flex-wrap gap-2">
            {list.map((s) => (
              <span key={s.id} className="inline-flex items-center rounded-full bg-stone-100 text-sm dark:bg-stone-800">
                <button type="button" className="rounded-l-full py-1 pr-1 pl-3 hover:text-brand-700" onClick={() => fromSuggestion(s)}>
                  + {s.name}
                </button>
                <button type="button" className="rounded-r-full py-1 pr-2 pl-1 text-stone-400 hover:text-red-600" aria-label={k.forgetSuggestion(s.name)} title={k.forgetSuggestion(s.name)} onClick={() => forget.mutate(s.id)}>
                  <Icon name="close" className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ShopTags({ ids, shops }: { ids: string[]; shops: ShopDto[] }) {
  return (
    <>
      {ids.map((id) => {
        const s = shops.find((x) => x.id === id);
        return s ? <span key={id} className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">{s.name}</span> : null;
      })}
    </>
  );
}

function ShopToggles({ shops, value, onChange }: { shops: ShopDto[]; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {shops.map((s) => {
        const on = value.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== s.id) : [...value, s.id])}
            className={`rounded-full px-3 py-1 text-sm ${on ? "bg-brand-700 text-white" : "bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700"}`}
          >
            {s.name}
          </button>
        );
      })}
    </div>
  );
}

function ItemForm({ item, shops, ledgers, onClose, onSaved }: { item: ShoppingItemDto; shops: ShopDto[]; ledgers: LedgerDto[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const k = t.shopping;
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity);
  const [note, setNote] = useState(item.note);
  const [shopIds, setShopIds] = useState(item.shopIds);
  const [ledgerId, setLedgerId] = useState(item.ledgerId ?? "");
  const done = () => {
    onSaved();
    onClose();
  };
  const save = useMutation({ mutationFn: () => api.updateShoppingItem(item.id, { name, quantity, note, shopIds, ledgerId: ledgerId || null }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.deleteShoppingItem(item.id), onSuccess: done });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={k.edit} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div>
            <label className="label" htmlFor="item-name">{k.name}</label>
            <input id="item-name" className="input" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="item-quantity">{k.quantity}</label>
            <input id="item-quantity" className="input" value={quantity} maxLength={50} onChange={(e) => setQuantity(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="item-note">{k.note}</label>
          <input id="item-note" className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </div>
        {shops.length > 0 && (
          <div className="space-y-1">
            <span className="label">{k.shops}</span>
            <ShopToggles shops={shops} value={shopIds} onChange={setShopIds} />
            <p className="text-xs text-stone-500">{k.shopsHint}</p>
          </div>
        )}
        {(ledgers.length > 0 || item.ledgerId) && (
          <div>
            <label className="label" htmlFor="item-ledger">{k.forPerson}</label>
            <select id="item-ledger" className="input" value={ledgerId} disabled={item.booked} onChange={(e) => setLedgerId(e.target.value)}>
              <option value="">{k.nobody}</option>
              {item.ledgerId && !item.ledgerMine && <option value={item.ledgerId}>{item.ledgerName}</option>}
              {ledgers.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>
        )}
        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          <button type="button" className="btn-secondary text-red-700 dark:text-red-400" disabled={remove.isPending} onClick={() => remove.mutate()}>
            <Icon name="delete" className="size-4" />
            {t.common.delete}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Add, rename, sort and delete shops. */
function ShopsDialog({ shops, onClose, onChanged }: { shops: ShopDto[]; onClose: () => void; onChanged: () => void }) {
  const { t } = useI18n();
  const k = t.shopping;
  const { confirm } = useDialogs();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => api.createShop({ name }),
    onSuccess: () => {
      setName("");
      onChanged();
    },
  });
  const rename = useMutation({ mutationFn: ({ id, value }: { id: string; value: string }) => api.updateShop(id, { name: value }), onSuccess: onChanged });
  const order = useMutation({ mutationFn: api.orderShops, onSuccess: onChanged });
  const remove = useMutation({ mutationFn: api.deleteShop, onSuccess: onChanged });
  const move = (i: number, by: number) => {
    const ids = shops.map((s) => s.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    order.mutate(ids);
  };
  const error = create.error ?? rename.error ?? order.error ?? remove.error;

  return (
    <Modal title={k.manageShops} onClose={onClose}>
      <div className="space-y-4">
        {shops.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noShops}</p>
        ) : (
          <ul className="space-y-2">
            {shops.map((s, i) => (
              <li key={s.id} className="flex items-center gap-1">
                <input
                  className="input flex-1"
                  defaultValue={s.name}
                  maxLength={50}
                  aria-label={k.shopName}
                  onBlur={(e) => {
                    const value = e.target.value.trim();
                    if (value && value !== s.name) rename.mutate({ id: s.id, value });
                  }}
                />
                <button type="button" className="rounded p-1.5 text-stone-500 hover:bg-stone-100 disabled:opacity-30 dark:hover:bg-stone-800" disabled={i === 0} aria-label={k.up} onClick={() => move(i, -1)}>
                  <Icon name="expand_less" />
                </button>
                <button type="button" className="rounded p-1.5 text-stone-500 hover:bg-stone-100 disabled:opacity-30 dark:hover:bg-stone-800" disabled={i === shops.length - 1} aria-label={k.down} onClick={() => move(i, 1)}>
                  <Icon name="expand_more" />
                </button>
                <button
                  type="button"
                  className="rounded p-1.5 text-stone-500 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                  aria-label={t.common.delete}
                  onClick={async () => (await confirm(k.confirmDeleteShop(s.name))) && remove.mutate(s.id)}
                >
                  <Icon name="delete" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <input className="input flex-1" value={name} maxLength={50} placeholder={k.shopName} aria-label={k.shopName} onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary" disabled={create.isPending || !name.trim()}>
            <Icon name="add" className="size-4" />
            {k.addShop}
          </button>
        </form>
        {error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}
      </div>
    </Modal>
  );
}

/** Checked items for one person → one purchase on their ledger, with the amount from the receipt. */
function BookDialog({
  ledger,
  items,
  shopName,
  onClose,
  onBooked,
}: {
  ledger: LedgerDto;
  items: ShoppingItemDto[];
  shopName: string | null;
  onClose: () => void;
  onBooked: (amount: number) => void;
}) {
  const { t } = useI18n();
  const k = t.shopping;
  const [chosen, setChosen] = useState(() => items.map((i) => i.id));
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const names = items.filter((i) => chosen.includes(i.id)).map((i) => i.name);
  const [description, setDescription] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const book = useMutation({
    mutationFn: (cents: number) =>
      api.bookShopping({ ledgerId: ledger.id, itemIds: chosen, amount: cents, date, description: description ?? shoppingBookingText(names, shopName) }),
    onSuccess: (_res, cents) => onBooked(cents),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(amount);
    const ok = !!cents && cents > 0;
    setInvalid(!ok);
    if (ok && chosen.length) book.mutate(cents);
  }

  return (
    <Modal title={k.bookTitle(ledger.name)} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="space-y-1">
          <span className="label">{k.bookItems}</span>
          {items.map((i) => (
            <label key={i.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={chosen.includes(i.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, i.id] : chosen.filter((x) => x !== i.id))} />
              {i.name}
              {i.quantity && <span className="text-stone-500">{i.quantity}</span>}
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="book-amount">{k.bookAmount(ledger.name)}</label>
            <input id="book-amount" className="input" inputMode="decimal" value={amount} required autoFocus onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="book-date">{t.ledgers.date}</label>
            <input id="book-date" type="date" className="input" value={date} required onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {invalid && <p className="text-sm text-red-600">{t.ledgers.invalidAmount}</p>}
        <div>
          <label className="label" htmlFor="book-description">{t.ledgers.description}</label>
          <input id="book-description" className="input" maxLength={300} value={description ?? shoppingBookingText(names, shopName)} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <p className="text-xs text-stone-500">{k.bookHint(ledger.name)}</p>
        {book.error && <p className="text-sm text-red-600">{errorText(t, book.error)}</p>}
        <button className="btn-primary" disabled={book.isPending || chosen.length === 0}>{k.bookButton}</button>
      </form>
    </Modal>
  );
}
