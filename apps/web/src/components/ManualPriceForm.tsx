import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FoodDto } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { formatAmount, parseDecimal, today } from "../lib/nutrition.ts";
import { FoodSearch } from "./FoodPicker.tsx";

/** What a price is entered for. */
export interface PriceTarget {
  kind: "food" | "product";
  id: string;
  name: string;
  unit: string;
  packageAmount: number | null;
}

const foodTarget = (f: FoodDto): PriceTarget => ({ kind: "food", id: f.id, name: f.name, unit: f.unit, packageAmount: f.packageAmount ?? null });

/**
 * Enters a price by hand (bought without a receipt): paid amount for packs or for g/ml/pieces,
 * day and an optional note. Without `target` a food (search) or product is picked first.
 */
export function ManualPriceForm({ target: given, onSaved }: { target?: PriceTarget; onSaved: () => void }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<PriceTarget | null>(given ?? null);
  const [kind, setKind] = useState<"food" | "product">("food");
  const [query, setQuery] = useState("");
  const products = useQuery({ queryKey: ["products"], queryFn: api.products, enabled: !given && kind === "product" });

  if (!target) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2" role="group">
          {(["food", "product"] as const).map((x) => (
            <button key={x} type="button" className={kind === x ? "btn-primary" : "btn-secondary"} aria-pressed={kind === x} onClick={() => setKind(x)}>
              {k.priceKinds[x]}
            </button>
          ))}
        </div>
        {kind === "food" ? (
          <FoodSearch query={query} setQuery={setQuery} onPick={(f) => setTarget(foodTarget(f))} noRecipes />
        ) : products.data?.length ? (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {products.data.map((p) => (
              <li key={p.id}>
                <button className="w-full py-2 text-left hover:text-brand-700" onClick={() => setTarget({ kind: "product", ...p })}>
                  {p.name}
                  {p.brand && <span className="ml-2 text-sm text-stone-500">{p.brand}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">{products.isLoading ? t.common.loading : k.noProducts}</p>
        )}
      </div>
    );
  }
  return (
    <PriceFields
      target={target}
      onBack={given ? undefined : () => setTarget(null)}
      onSaved={() => {
        void queryClient.invalidateQueries({ queryKey: ["prices"] });
        void queryClient.invalidateQueries({ queryKey: ["diary"] });
        void queryClient.invalidateQueries({ queryKey: ["summary"] });
        onSaved();
      }}
      locale={locale}
    />
  );
}

function PriceFields({ target, onBack, onSaved, locale }: { target: PriceTarget; onBack?: () => void; onSaved: () => void; locale: string }) {
  const { t } = useI18n();
  const k = t.receipts;
  // With a known package "1 pack" is the quickest; without one the amount gives a price per 100 g.
  const [per, setPer] = useState<"packs" | "amount">(target.packageAmount ? "packs" : "amount");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState(target.packageAmount ? "1" : "");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const cents = Math.round((parseDecimal(price) ?? 0) * 100);
      const n = parseDecimal(qty) ?? 0;
      return api.addPrice({
        foodId: target.kind === "food" ? target.id : null,
        productId: target.kind === "product" ? target.id : null,
        date,
        price: cents,
        packs: per === "packs" ? n : null,
        amount: per === "amount" ? n : null,
        note: note.trim() || null,
      });
    },
    onSuccess: onSaved,
  });
  const unitText = target.unit === "pcs" ? k.units.pcs : target.unit;
  const valid = (parseDecimal(price) ?? 0) > 0 && (parseDecimal(qty) ?? 0) > 0 && !!date;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) save.mutate();
  };
  return (
    <form className="space-y-3" onSubmit={submit}>
      <p className="font-medium">
        {target.name}
        {target.packageAmount && <span className="ml-2 text-sm text-stone-500">{k.packageOf(formatAmount(locale, target.packageAmount), unitText)}</span>}
      </p>
      <div className="grid grid-cols-[1fr_auto_1fr_auto] items-end gap-2">
        <div>
          <label className="label" htmlFor="mp-price">{k.pricePaid}</label>
          <input id="mp-price" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} autoFocus />
        </div>
        <span className="pb-2 text-sm text-stone-500">{k.priceFor}</span>
        <div>
          <label className="sr-only" htmlFor="mp-qty">{t.nutrition.amount}</label>
          <input id="mp-qty" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <select className="input w-auto" aria-label={t.nutrition.amount} value={per} onChange={(e) => setPer(e.target.value as "packs" | "amount")}>
          <option value="amount">{unitText}</option>
          <option value="packs">{k.pricePacks}</option>
        </select>
      </div>
      {per === "packs" && !target.packageAmount && <p className="text-xs text-amber-700 dark:text-amber-500">{k.priceNeedsPackage}</p>}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor="mp-date">{k.priceDate}</label>
          <input id="mp-date" className="input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="mp-note">{k.priceNote}</label>
          <input id="mp-note" className="input" maxLength={60} value={note} placeholder={k.priceNotePlaceholder} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <div className="flex justify-end gap-2">
        {onBack && (
          <button type="button" className="btn-secondary mr-auto" onClick={onBack}>
            {t.nutrition.back}
          </button>
        )}
        <button className="btn-primary" disabled={!valid || save.isPending}>
          {t.common.save}
        </button>
      </div>
    </form>
  );
}
