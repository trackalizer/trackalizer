import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatMoney, priceBase, type PriceItemDto, type ProductDto } from "@trackalizer/shared";
import { useState } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon } from "../components/Icon.tsx";
import { ManualPriceForm } from "../components/ManualPriceForm.tsx";
import { Modal } from "../components/Modal.tsx";
import { ShoppingTabs } from "../components/ShoppingTabs.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal } from "../lib/nutrition.ts";
import { ProductForm, unitLabel } from "./ReceiptPage.tsx";

/** Average prices of everything bought (from receipts), and the products that are not food. */
export function PricesPage() {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const queryClient = useQueryClient();
  const { confirm } = useDialogs();
  const prices = useQuery({ queryKey: ["prices"], queryFn: api.prices });
  const products = useQuery({ queryKey: ["products"], queryFn: api.products });
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<PriceItemDto | null>(null);
  const [editing, setEditing] = useState<ProductDto | "new" | null>(null);
  const [adding, setAdding] = useState(false);
  const removeProduct = useMutation({
    mutationFn: api.deleteProduct,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
    },
  });
  const needle = q.trim().toLocaleLowerCase();
  const shown = (prices.data ?? []).filter((p) => `${p.name} ${p.brand ?? ""}`.toLocaleLowerCase().includes(needle));

  return (
    <div className="space-y-4">
      <ShoppingTabs />
      <h1 className="text-2xl font-semibold">{k.pricesTitle}</h1>
      <p className="text-sm text-stone-500">{k.pricesIntro}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input max-w-sm flex-1" type="search" value={q} placeholder={k.searchPrices} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-secondary" onClick={() => setAdding(true)}>
          <Icon name="add" className="size-4" />
          {k.addPrice}
        </button>
      </div>
      <section className="card">
        {prices.isLoading ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : prices.error ? (
          <p className="text-sm text-red-600">{errorText(t, prices.error)}</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noPrices}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {shown.map((p) => (
              <li key={`${p.kind}:${p.id}`}>
                <button className="flex w-full items-center gap-3 py-2 text-left hover:text-brand-700" onClick={() => setOpen(p)}>
                  <Icon name={p.kind === "food" ? "restaurant" : "inventory_2"} className="size-5 text-stone-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {p.name}
                      {p.brand && <span className="ml-2 text-sm text-stone-500">{p.brand}</span>}
                    </span>
                    <span className="block text-xs text-stone-500">
                      {k.lastBought(new Date(`${p.stats.lastDate}T12:00:00`).toLocaleDateString(locale), p.stats.lastShop)} · {k.purchases(p.stats.count)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {p.stats.perUnit !== null && <span className="block">{k.perUnit(formatMoney(p.stats.perUnit, "EUR", locale), unitBase(p.unit, k))}</span>}
                    {p.stats.perPack !== null && <span className="block text-xs text-stone-500">{k.perPack(formatMoney(p.stats.perPack, "EUR", locale))}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">{k.productsTitle}</h2>
          <button className="btn-secondary" onClick={() => setEditing("new")}>
            <Icon name="add" className="size-4" />
            {k.newProduct}
          </button>
        </div>
        <p className="text-sm text-stone-500">{k.productIntro}</p>
        <div className="card">
          {products.data?.length ? (
            <ul className="divide-y divide-stone-200 dark:divide-stone-800">
              {products.data.map((p) => (
                <li key={p.id} className="flex items-center gap-2 py-2">
                  <button className="min-w-0 flex-1 truncate text-left hover:text-brand-700" onClick={() => setEditing(p)}>
                    {p.name}
                    {p.brand && <span className="ml-2 text-sm text-stone-500">{p.brand}</span>}
                    {p.packageAmount && <span className="ml-2 text-sm text-stone-500">{k.packageOf(formatAmount(locale, p.packageAmount), unitLabel(p.unit, k))}</span>}
                  </button>
                  <button
                    className="rounded p-1.5 text-stone-500 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                    aria-label={t.common.delete}
                    onClick={async () => (await confirm(k.confirmDeleteProduct(p.name))) && removeProduct.mutate(p.id)}
                  >
                    <Icon name="delete" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-500">{k.noProducts}</p>
          )}
        </div>
      </section>

      {open && <HistoryDialog item={open} onClose={() => setOpen(null)} />}
      {adding && (
        <Modal title={k.addPrice} onClose={() => setAdding(false)}>
          <ManualPriceForm onSaved={() => setAdding(false)} />
        </Modal>
      )}
      {editing && (
        <Modal title={editing === "new" ? k.newProduct : k.editProduct} onClose={() => setEditing(null)}>
          <ProductForm
            product={editing === "new" ? undefined : editing}
            onSaved={() => {
              setEditing(null);
              void queryClient.invalidateQueries({ queryKey: ["products"] });
              void queryClient.invalidateQueries({ queryKey: ["prices"] });
            }}
          />
        </Modal>
      )}
    </div>
  );
}

const unitBase = (unit: string, k: { units: Record<string, string> }) => (priceBase(unit) === 1 ? k.units[unit]! : `100 ${unit}`);

function HistoryDialog({ item, onClose }: { item: PriceItemDto; onClose: () => void }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const queryClient = useQueryClient();
  const { confirm } = useDialogs();
  const { data, error } = useQuery({ queryKey: ["prices", item.kind, item.id], queryFn: () => api.priceHistory(item.kind, item.id) });
  const [adding, setAdding] = useState(false);
  const removePrice = useMutation({
    mutationFn: api.deletePrice,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
    },
  });
  const [pkg, setPkg] = useState("");
  const setPackage = useMutation({
    mutationFn: async () => {
      const amount = parseDecimal(pkg);
      if (!amount || amount <= 0) return;
      if (item.kind === "food") await api.setFoodPackage(item.id, amount);
      else await api.updateProduct(item.id, { name: item.name, brand: item.brand, unit: item.unit as ProductDto["unit"], packageAmount: amount });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
  const current = data ?? item;
  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">
          {[
            current.stats.perUnit !== null ? k.perUnit(formatMoney(current.stats.perUnit, "EUR", locale), unitBase(current.unit, k)) : null,
            current.stats.perPack !== null ? k.perPack(formatMoney(current.stats.perPack, "EUR", locale)) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-xs text-stone-500">{k.averageHint}</p>
        {!current.packageAmount && (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPackage.mutate();
            }}
          >
            <div className="flex-1">
              <label className="label text-xs" htmlFor="h-package">{k.askPackage(item.name, unitLabel(item.unit, k))}</label>
              <input id="h-package" className="input" inputMode="decimal" value={pkg} onChange={(e) => setPkg(e.target.value)} />
            </div>
            <button className="btn-secondary" disabled={setPackage.isPending}>{t.common.save}</button>
          </form>
        )}
        {error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}
        {adding ? (
          <div className="rounded-lg border border-stone-200 p-3 dark:border-stone-800">
            <ManualPriceForm target={current} onSaved={() => setAdding(false)} />
          </div>
        ) : (
          <button className="btn-secondary" onClick={() => setAdding(true)}>
            <Icon name="add" className="size-4" />
            {k.addPrice}
          </button>
        )}
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {data?.purchases.map((p, i) => {
            const date = new Date(`${p.date}T12:00:00`).toLocaleDateString(locale);
            if (p.manualId) {
              const manualId = p.manualId;
              return (
                <li key={manualId} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block">
                      {date}
                      {p.shopName && ` · ${p.shopName}`}
                    </span>
                    <span className="block truncate text-xs text-stone-500">
                      {k.manualPrice} ·{" "}
                      {p.weighed ? `${formatAmount(locale, p.quantity)} ${current.unit === "pcs" ? k.units.pcs : current.unit}` : `${formatAmount(locale, p.quantity)} ×`}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatMoney(p.price, "EUR", locale)}</span>
                  <button
                    className="rounded p-1.5 text-stone-500 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"
                    aria-label={k.deletePrice}
                    title={k.deletePrice}
                    onClick={async () => (await confirm(k.confirmDeletePrice)) && removePrice.mutate(manualId)}
                  >
                    <Icon name="delete" className="size-4" />
                  </button>
                </li>
              );
            }
            return (
              <li key={`${p.receiptId}-${i}`} className="flex items-center gap-3 py-2">
                <Link to="/shopping/receipts/$id" params={{ id: p.receiptId! }} className="min-w-0 flex-1 hover:text-brand-700">
                  <span className="block">{date} · {p.shopName}</span>
                  <span className="block truncate text-xs text-stone-500">
                    {p.text} · {p.weighed ? `${formatAmount(locale, p.quantity)} kg` : `${formatAmount(locale, p.quantity)} ×`}
                  </span>
                </Link>
                <span className="shrink-0 tabular-nums">{formatMoney(p.price, "EUR", locale)}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
