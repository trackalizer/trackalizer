import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  formatMoney,
  parseMoney,
  PRODUCT_UNITS,
  receiptLinesTotal,
  type FoodDto,
  type ProductDto,
  type ProductUnit,
  type ReceiptDoneDto,
  type ReceiptDto,
  type ReceiptLineDto,
  type ReceiptLineInput,
} from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { FoodForm } from "../components/FoodForm.tsx";
import { FoodSearch } from "../components/FoodPicker.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { ShoppingTabs } from "../components/ShoppingTabs.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal } from "../lib/nutrition.ts";
import { SHOPPING_QUERY } from "./ShoppingPage.tsx";
import { RECEIPTS_QUERY } from "./ReceiptsPage.tsx";
import { CategorySelect, useCategories } from "./BudgetPage.tsx";

const STATE_ICONS: Record<ReceiptLineDto["state"], IconName> = {
  open: "check_box_outline_blank",
  food: "restaurant",
  product: "inventory_2",
  ignored: "block",
};

const money = (cents: number, locale: string) => formatMoney(cents, "EUR", locale);
/** Cents as an input value ("2,18"). */
const moneyInput = (cents: number, locale: string) => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, useGrouping: false }).format(cents / 100);

/** Line as sent back to the server (keeps everything the dialog does not change). */
const lineInput = (l: ReceiptLineDto): ReceiptLineInput => ({
  text: l.text,
  name: l.name,
  quantity: l.quantity,
  weighed: l.weighed,
  price: l.price,
  deposit: l.deposit,
  state: l.state,
  foodId: l.foodId,
  productId: l.productId,
  ledgerId: l.ledgerId,
});

/** One receipt: header, lines to assign (food, product, ignore), then done. */
export function ReceiptPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { t, locale } = useI18n();
  const k = t.receipts;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { confirm } = useDialogs();
  const { data: receipt, isLoading, error } = useQuery({ queryKey: [...RECEIPTS_QUERY, id], queryFn: () => api.receipt(id) });
  const [editing, setEditing] = useState<ReceiptLineDto | "new" | null>(null);
  const [header, setHeader] = useState(false);
  const [done, setDone] = useState<ReceiptDoneDto | null>(null);
  const set = (r: ReceiptDto) => {
    queryClient.setQueryData([...RECEIPTS_QUERY, id], r);
    void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY, predicate: (q) => q.queryKey[1] === "open" || q.queryKey[1] === "done" });
  };
  const finish = useMutation({
    mutationFn: () => api.finishReceipt(id),
    onSuccess: (res) => {
      setDone(res);
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY });
      void queryClient.invalidateQueries({ queryKey: ["ledgers"] });
      void queryClient.invalidateQueries({ queryKey: SHOPPING_QUERY });
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteReceipt(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY });
      void navigate({ to: "/shopping/receipts" });
    },
  });

  if (isLoading) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  if (error || !receipt) return <div className="card text-sm text-red-600">{errorText(t, error)}</div>;

  const open = receipt.lines.filter((l) => l.state === "open").length;
  const sum = receiptLinesTotal(receipt.lines);
  return (
    <div className="space-y-4">
      <ShoppingTabs />
      <Link to="/shopping/receipts" className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
        <Icon name="arrow_back" className="size-4" />
        {k.title}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{receipt.shopName || k.unknownShop}</h1>
        {!receipt.done && (
          <button className="btn-secondary" onClick={() => setHeader(true)}>
            <Icon name="edit" className="size-4" />
            {t.receipts.editReceipt}
          </button>
        )}
        <button className="btn-secondary text-red-700 dark:text-red-400" onClick={async () => (await confirm(k.confirmDelete)) && remove.mutate()}>
          <Icon name="delete" className="size-4" />
          {t.common.delete}
        </button>
      </div>
      <p className="text-sm text-stone-500">
        {new Date(`${receipt.date}T12:00:00`).toLocaleDateString(locale)}
        {receipt.time && ` ${receipt.time}`} · {k.total} {money(receipt.total, locale)}
      </p>
      {sum !== receipt.total && <p className="text-sm text-amber-700 dark:text-amber-400">{k.sumMismatch(money(sum, locale), money(receipt.total, locale))}</p>}
      {receipt.done && <p className="text-sm text-brand-700 dark:text-brand-500">{k.isDone}</p>}
      {receipt.done && <ReceiptPayment receipt={receipt} onChange={set} />}

      <section className="card">
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {receipt.lines.map((l) => (
            <li key={l.id}>
              <button type="button" className="flex w-full items-center gap-3 py-2 text-left disabled:cursor-default" disabled={receipt.done} onClick={() => setEditing(l)}>
                <Icon name={STATE_ICONS[l.state]} className={`size-5 ${l.state === "open" ? "text-amber-600" : "text-stone-400"}`} />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate ${l.state === "ignored" ? "text-stone-400" : ""}`}>
                    {l.target ? `${l.target.name}${l.target.brand ? ` · ${l.target.brand}` : ""}` : l.name || l.text}
                  </span>
                  <span className="block truncate text-xs text-stone-500">
                    {l.text} · {l.weighed ? `${formatAmount(locale, l.quantity)} kg` : `${formatAmount(locale, l.quantity)} ×`}
                    {l.ledgerName && <span className="font-medium text-amber-700 dark:text-amber-400"> · {t.shopping.forName(l.ledgerName)}</span>}
                    {l.state === "open" && <span className="text-amber-700 dark:text-amber-400"> · {k.states.open}</span>}
                    {l.state === "open" && l.suggestions.length > 1 && <span> · {k.several(l.suggestions.length)}</span>}
                    {(l.state === "food" || l.state === "product") && !l.weighed && !l.target?.packageAmount && <span> · {k.noPackage}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  {money(l.price, locale)}
                  {l.deposit !== 0 && <span className="block text-xs text-stone-500">{k.depositShort(money(l.deposit, locale))}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!receipt.done && (
          <button className="btn-secondary mt-3" onClick={() => setEditing("new")}>
            <Icon name="add" className="size-4" />
            {k.addLine}
          </button>
        )}
      </section>

      {done ? (
        <div className="card space-y-2">
          <p className="flex items-center gap-1.5 font-medium text-brand-700 dark:text-brand-500">
            <Icon name="task_alt" className="size-5" />
            {k.finished}
          </p>
          {done.bookings.map((b) => (
            <p key={b.entryId} className="text-sm">
              {t.shopping.bookedNotice(b.ledgerName, money(b.amount, locale))}{" "}
              <Link to="/ledgers" search={{ id: b.ledgerId }} className="underline">{t.shopping.openLedger}</Link>
            </p>
          ))}
          <Link to="/shopping/receipts" className="btn-secondary w-fit">{k.backToList}</Link>
        </div>
      ) : (
        !receipt.done && (
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={open > 0 || finish.isPending} onClick={() => finish.mutate()}>
              <Icon name="task_alt" className="size-4" />
              {k.finish}
            </button>
            <p className="text-sm text-stone-500">{open > 0 ? k.openCount(open) : k.finishHint}</p>
            {finish.error && <p className="text-sm text-red-600">{errorText(t, finish.error)}</p>}
          </div>
        )
      )}

      {editing && <LineDialog receipt={receipt} line={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={set} />}
      {header && <HeaderDialog receipt={receipt} onClose={() => setHeader(false)} onSaved={set} />}
    </div>
  );
}

function HeaderDialog({ receipt, onClose, onSaved }: { receipt: ReceiptDto; onClose: () => void; onSaved: (r: ReceiptDto) => void }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const { data: list } = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping });
  const [shopName, setShopName] = useState(receipt.shopName);
  const [shopId, setShopId] = useState(receipt.shopId ?? "");
  const [date, setDate] = useState(receipt.date);
  const [time, setTime] = useState(receipt.time ?? "");
  const [total, setTotal] = useState(moneyInput(receipt.total, locale));
  const save = useMutation({
    mutationFn: () => api.updateReceipt(receipt.id, { shopName, shopId: shopId || null, date, time: time || null, total: parseMoney(total) ?? Number.NaN }),
    onSuccess: (r) => {
      onSaved(r);
      onClose();
    },
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <Modal title={k.editReceipt} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="r-shop-name">{k.shopRead}</label>
            <input id="r-shop-name" className="input" value={shopName} maxLength={100} onChange={(e) => setShopName(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="r-shop">{k.shop}</label>
            <select id="r-shop" className="input" value={shopId} onChange={(e) => setShopId(e.target.value)}>
              <option value="">–</option>
              {(list?.shops ?? []).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="r-date">{t.ledgers.date}</label>
            <input id="r-date" type="date" className="input" value={date} required onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="r-time">{k.time}</label>
            <input id="r-time" type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="r-total">{k.total}</label>
            <input id="r-total" className="input" inputMode="decimal" value={total} required onChange={(e) => setTotal(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-stone-500">{k.shopHint}</p>
        {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
        <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
      </form>
    </Modal>
  );
}

type Assign = { state: "open" | "ignored" } | { state: "food"; food: { id: string; name: string; brand: string | null; unit: string; packageAmount: number | null } } | { state: "product"; product: Omit<ProductDto, "budgetCategoryId"> };

/** Edit a line and assign it: search a food (or create one), pick or create a product, or ignore it. */
function LineDialog({ receipt, line, onClose, onSaved }: { receipt: ReceiptDto; line: ReceiptLineDto | null; onClose: () => void; onSaved: (r: ReceiptDto) => void }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const { confirm } = useDialogs();
  const { data: allLedgers = [] } = useQuery({ queryKey: ["ledgers"], queryFn: api.ledgers });
  const ledgers = allLedgers.filter((l) => !l.archived || l.id === line?.ledgerId);
  const [text, setText] = useState(line?.text ?? "");
  const [name, setName] = useState(line?.name ?? "");
  const [quantity, setQuantity] = useState(formatAmount(locale, line?.quantity ?? 1));
  const [weighed, setWeighed] = useState(line?.weighed ?? false);
  const [price, setPrice] = useState(line ? moneyInput(line.price, locale) : "");
  const [deposit, setDeposit] = useState(line?.deposit ? moneyInput(line.deposit, locale) : "");
  const [ledgerId, setLedgerId] = useState(line?.ledgerId ?? "");
  const [assign, setAssign] = useState<Assign>(() => {
    if (line?.state === "food" && line.target) return { state: "food", food: { id: line.foodId!, ...line.target } };
    if (line?.state === "product" && line.target) return { state: "product", product: { id: line.productId!, ...line.target, unit: line.target.unit as ProductUnit } };
    return { state: line?.state === "ignored" ? "ignored" : "open" };
  });
  const [step, setStep] = useState<"edit" | "food" | "createFood" | "product">("edit");
  const [query, setQuery] = useState(line?.name || line?.text || "");
  const [packageAmount, setPackageAmount] = useState("");
  const [invalid, setInvalid] = useState(false);

  const target = assign.state === "food" ? assign.food : assign.state === "product" ? assign.product : null;
  const needsPackage = !!target && !weighed && !target.packageAmount;

  const save = useMutation({
    mutationFn: async (input: ReceiptLineInput) => {
      const pkg = parseDecimal(packageAmount);
      if (needsPackage && pkg && pkg > 0) {
        if (assign.state === "food") await api.setFoodPackage(assign.food.id, pkg);
        else if (assign.state === "product") await api.updateProduct(assign.product.id, { ...assign.product, packageAmount: pkg });
      }
      return line ? api.updateReceiptLine(receipt.id, line.id, input) : api.addReceiptLine(receipt.id, input);
    },
    onSuccess: (r) => {
      onSaved(r);
      onClose();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteReceiptLine(receipt.id, line!.id),
    onSuccess: (r) => {
      onSaved(r);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(price);
    const dep = deposit.trim() ? parseMoney(deposit) : 0;
    const qty = parseDecimal(quantity);
    const ok = cents !== null && dep !== null && !!qty && qty > 0 && text.trim().length > 0;
    setInvalid(!ok);
    if (!ok) return;
    save.mutate({
      text,
      name,
      quantity: qty,
      weighed,
      price: cents,
      deposit: dep,
      state: assign.state,
      foodId: assign.state === "food" ? assign.food.id : null,
      productId: assign.state === "product" ? assign.product.id : null,
      ledgerId: ledgerId || null,
    });
  }

  const pickFood = (f: FoodDto) => {
    setAssign({ state: "food", food: f });
    setStep("edit");
  };

  if (step === "food" || step === "createFood") {
    return (
      <Modal title={k.chooseFood} onClose={onClose}>
        <div className="space-y-4">
          <button className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={() => setStep(step === "createFood" ? "food" : "edit")}>
            <Icon name="arrow_back" className="size-4" />
            {t.nutrition.back}
          </button>
          {step === "food" ? (
            <>
              <p className="text-xs text-stone-500">{k.printed(text)}</p>
              <FoodSearch query={query} setQuery={setQuery} onPick={pickFood} noRecipes />
              <button className="btn-secondary w-full" onClick={() => setStep("createFood")}>
                <Icon name="add" className="size-4" />
                {t.nutrition.createFood}
              </button>
            </>
          ) : (
            <FoodForm initial={/^\d{8,14}$/.test(query.trim()) ? { barcode: query.trim(), name } : { name: query.trim() || name }} onSaved={pickFood} />
          )}
        </div>
      </Modal>
    );
  }

  if (step === "product") {
    return (
      <Modal title={k.chooseProduct} onClose={onClose}>
        <ProductChooser
          initialName={name || text}
          onBack={() => setStep("edit")}
          onPick={(p) => {
            setAssign({ state: "product", product: p });
            setStep("edit");
          }}
        />
      </Modal>
    );
  }

  return (
    <Modal title={line ? k.editLine : k.addLine} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="space-y-2">
          <span className="label">{k.assignment}</span>
          <div className="rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700">
            {target ? (
              <p className="flex items-center gap-2">
                <Icon name={assign.state === "food" ? "restaurant" : "inventory_2"} className="size-4 text-brand-700 dark:text-brand-500" />
                <span className="font-medium">{target.name}</span>
                {target.brand && <span className="text-stone-500">{target.brand}</span>}
                {target.packageAmount && <span className="text-stone-500">· {k.packageOf(formatAmount(locale, target.packageAmount), unitLabel(target.unit, k))}</span>}
              </p>
            ) : (
              <p className="text-stone-500">{assign.state === "ignored" ? k.ignoredHint : k.openHint}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3 py-1" onClick={() => setStep("food")}>
              <Icon name="restaurant" className="size-4" />
              {k.food}
            </button>
            <button type="button" className="btn-secondary px-3 py-1" onClick={() => setStep("product")}>
              <Icon name="inventory_2" className="size-4" />
              {k.product}
            </button>
            <button type="button" className="btn-secondary px-3 py-1" aria-pressed={assign.state === "ignored"} onClick={() => setAssign({ state: assign.state === "ignored" ? "open" : "ignored" })}>
              <Icon name="block" className="size-4" />
              {assign.state === "ignored" ? k.unignore : k.ignore}
            </button>
          </div>
          {!!line?.suggestions.length && (
            <div className="space-y-1">
              <p className="text-xs text-stone-500">{k.earlier}</p>
              <div className="flex flex-wrap gap-2">
                {line.suggestions
                  .filter((s) => s.id !== target?.id)
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="btn-secondary px-3 py-1"
                      onClick={() => setAssign(s.state === "food" ? { state: "food", food: s } : { state: "product", product: { ...s, unit: s.unit as ProductUnit } })}
                    >
                      <Icon name={s.state === "food" ? "restaurant" : "inventory_2"} className="size-4" />
                      {s.name}
                      {s.brand && <span className="text-stone-500">{s.brand}</span>}
                    </button>
                  ))}
              </div>
            </div>
          )}
          {needsPackage && (
            <div>
              <label className="label text-xs" htmlFor="l-package">{k.askPackage(target.name, unitLabel(target.unit, k))}</label>
              <input id="l-package" className="input" inputMode="decimal" value={packageAmount} onChange={(e) => setPackageAmount(e.target.value)} />
              <p className="mt-1 text-xs text-stone-500">{k.packageHint}</p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label" htmlFor="l-text">{k.text}</label>
            <input id="l-text" className="input" value={text} maxLength={200} required onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="col-span-2">
            <label className="label" htmlFor="l-name">{k.name}</label>
            <input id="l-name" className="input" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="l-qty">{weighed ? k.weight : k.quantity}</label>
            <input id="l-qty" className="input" inputMode="decimal" value={quantity} required onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={weighed} onChange={(e) => setWeighed(e.target.checked)} />
            {k.weighed}
          </label>
          <div>
            <label className="label" htmlFor="l-price">{k.price}</label>
            <input id="l-price" className="input" inputMode="decimal" value={price} required onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="l-deposit">{k.deposit}</label>
            <input id="l-deposit" className="input" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
          </div>
          {ledgers.length > 0 && (
            <div className="col-span-2">
              <label className="label" htmlFor="l-ledger">{t.shopping.forPerson}</label>
              <select id="l-ledger" className="input" value={ledgerId} onChange={(e) => setLedgerId(e.target.value)}>
                <option value="">{t.shopping.nobody}</option>
                {ledgers.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-stone-500">{k.personHint}</p>
            </div>
          )}
        </div>
        {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          {line && (
            <button type="button" className="btn-secondary text-red-700 dark:text-red-400" disabled={remove.isPending} onClick={async () => (await confirm(k.confirmDeleteLine)) && remove.mutate()}>
              <Icon name="delete" className="size-4" />
              {t.common.delete}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

export const unitLabel = (unit: string, k: { units: Record<ProductUnit, string> }) => k.units[unit as ProductUnit] ?? unit;

/** Pick one of the user's products (filtered by name) or create a new one. */
export function ProductChooser({ initialName, onBack, onPick }: { initialName: string; onBack: () => void; onPick: (p: ProductDto) => void }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const queryClient = useQueryClient();
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: api.products });
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(products.length === 0);
  const shown = products.filter((p) => `${p.name} ${p.brand ?? ""}`.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
  return (
    <div className="space-y-4">
      <button className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100" onClick={creating && products.length ? () => setCreating(false) : onBack}>
        <Icon name="arrow_back" className="size-4" />
        {t.nutrition.back}
      </button>
      {creating ? (
        <ProductForm
          initial={{ name: initialName }}
          onSaved={(p) => {
            void queryClient.invalidateQueries({ queryKey: ["products"] });
            onPick(p);
          }}
        />
      ) : (
        <>
          <input className="input" type="search" value={q} placeholder={k.searchProducts} onChange={(e) => setQ(e.target.value)} autoFocus />
          <ul className="max-h-72 divide-y divide-stone-200 overflow-y-auto dark:divide-stone-800">
            {shown.map((p) => (
              <li key={p.id}>
                <button className="flex w-full items-center gap-2 py-2 text-left hover:text-brand-700" onClick={() => onPick(p)}>
                  <span className="flex-1">
                    {p.name}
                    {p.brand && <span className="ml-2 text-sm text-stone-500">{p.brand}</span>}
                  </span>
                  {p.packageAmount && <span className="text-sm text-stone-500">{k.packageOf(formatAmount(locale, p.packageAmount), unitLabel(p.unit, k))}</span>}
                </button>
              </li>
            ))}
          </ul>
          <button className="btn-secondary w-full" onClick={() => setCreating(true)}>
            <Icon name="add" className="size-4" />
            {k.newProduct}
          </button>
        </>
      )}
    </div>
  );
}

/** Create or edit a product: name, brand, unit and package size. */
export function ProductForm({ initial, product, onSaved }: { initial?: { name?: string }; product?: ProductDto; onSaved: (p: ProductDto) => void }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const [name, setName] = useState(product?.name ?? initial?.name ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [unit, setUnit] = useState<ProductUnit>(product?.unit ?? "pcs");
  const [pkg, setPkg] = useState(product?.packageAmount ? formatAmount(locale, product.packageAmount) : "");
  const [budgetCategoryId, setBudgetCategoryId] = useState(product?.budgetCategoryId ?? null);
  const categories = useCategories();
  const save = useMutation({
    mutationFn: () => {
      const input = { name, brand: brand.trim() || null, unit, packageAmount: parseDecimal(pkg) || null, budgetCategoryId };
      return product ? api.updateProduct(product.id, input) : api.createProduct(input);
    },
    onSuccess: onSaved,
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p className="text-xs text-stone-500">{k.productIntro}</p>
      <div>
        <label className="label" htmlFor="p-name">{k.productName}</label>
        <input id="p-name" className="input" value={name} maxLength={200} required autoFocus onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="p-brand">{t.nutrition.foodForm.brand}</label>
        <input id="p-brand" className="input" value={brand} maxLength={200} onChange={(e) => setBrand(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="p-unit">{k.unit}</label>
          <select id="p-unit" className="input" value={unit} onChange={(e) => setUnit(e.target.value as ProductUnit)}>
            {PRODUCT_UNITS.map((u) => (
              <option key={u} value={u}>{k.units[u]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="p-package">{k.packageSize(k.units[unit])}</label>
          <input id="p-package" className="input" inputMode="decimal" value={pkg} onChange={(e) => setPkg(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="p-category">{k.budgetCategory}</label>
        <CategorySelect id="p-category" value={budgetCategoryId} onChange={setBudgetCategoryId} categories={categories} />
        <p className="mt-1 text-xs text-stone-500">{k.budgetCategoryHint}</p>
      </div>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary w-full" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

/** The bank booking that paid a finished receipt, or the bookings that may have. */
function ReceiptPayment({ receipt, onChange }: { receipt: ReceiptDto; onChange: (r: ReceiptDto) => void }) {
  const { t, locale } = useI18n();
  const p = t.receipts.payment;
  const queryClient = useQueryClient();
  const candidates = useQuery({ queryKey: [...RECEIPTS_QUERY, receipt.id, "bookings"], queryFn: () => api.receiptBookingCandidates(receipt.id), enabled: !receipt.booking });
  const link = useMutation({
    mutationFn: (bookingId: string | null) => api.linkReceiptBooking(receipt.id, bookingId),
    onSuccess: (r) => {
      onChange(r);
      void queryClient.invalidateQueries({ queryKey: ["budget"] });
      void queryClient.invalidateQueries({ queryKey: [...RECEIPTS_QUERY, receipt.id, "bookings"] });
    },
  });
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale);
  const b = receipt.booking;
  return (
    <section className="card space-y-2 text-sm">
      <h2 className="font-semibold">{p.title}</h2>
      {b ? (
        <div className="flex flex-wrap items-center gap-2">
          <Icon name="account_balance" className="size-5 text-brand-600" />
          <span className="min-w-0 flex-1">
            {p.paidWith(b.accountName, day(b.date), money(b.amount, locale))}
            {b.counterparty && <span className="block truncate text-xs text-stone-500">{b.counterparty}</span>}
          </span>
          <Link to="/finance/bookings" search={{ month: b.date.slice(0, 7), account: b.accountId }} className="btn-secondary">
            {p.openBooking}
          </Link>
          <button className="btn-secondary" disabled={link.isPending} onClick={() => link.mutate(null)}>
            {p.unlink}
          </button>
        </div>
      ) : (
        <>
          <p className="text-stone-500">{p.none}</p>
          {!!candidates.data?.length && (
            <>
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{p.candidates}</p>
              <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                {candidates.data.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{c.counterparty || c.purpose}</span>
                      <span className="block truncate text-xs text-stone-500">
                        {c.accountName} · {day(c.date)} · {money(c.amount, locale)} ·{" "}
                        <span className={c.strength === "sure" ? "text-brand-700 dark:text-brand-500" : ""}>{c.strength === "sure" ? p.sure : p.likely}</span>
                        {c.receipts > 0 && ` · ${p.alsoOther(c.receipts)}`}
                      </span>
                    </span>
                    <button className="btn-secondary" disabled={link.isPending} onClick={() => link.mutate(c.id)}>
                      {p.link}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {link.error && <p className="text-red-600">{errorText(t, link.error)}</p>}
    </section>
  );
}
