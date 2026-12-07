import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  DEFAULT_LEGAL_WARRANTY_MONTHS,
  INVENTORY_DOCUMENT_ROLES,
  INVENTORY_STATUSES,
  addDays,
  addMonths,
  dayNumber,
  formatMoney,
  inventoryActive,
  inventoryIncomplete,
  moneyInputValue,
  parseMoney,
  type InventoryDetailDto,
  type InventoryDocumentRole,
  type InventoryItemDto,
  type InventoryItemInput,
  type InventoryStatus,
  type InventoryTaskDto,
  type InventoryTaskInput,
} from "@trackalizer/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { CategorySelect, useCategories } from "./BudgetPage.tsx";
import { dayDate } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";

export const INVENTORY_QUERY = ["inventory"] as const;
const itemQuery = (id: string) => [...INVENTORY_QUERY, id] as const;
const PAPERLESS_SETTINGS = ["paperless", "settings"] as const;

const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
const money = (locale: string, cents: number) => formatMoney(cents, "EUR", locale);
const intOrNull = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
/** Days from today to `day` (negative: past). */
const daysUntil = (day: string) => dayNumber(day) - dayNumber(today());

/** The input that saves an item unchanged except for `patch`. */
const itemInput = (item: InventoryItemDto, patch: Partial<InventoryItemInput> = {}): InventoryItemInput => ({
  name: item.name,
  category: item.category,
  manufacturer: item.manufacturer,
  model: item.model,
  serialNumber: item.serialNumber,
  location: item.location,
  purchaseDate: item.purchaseDate,
  price: item.price,
  shop: item.shop,
  legalWarrantyMonths: item.legalWarrantyMonths,
  guaranteeUntil: item.guaranteeUntil,
  status: item.status,
  statusDate: item.statusDate,
  notes: item.notes,
  budgetCategoryId: item.budgetCategoryId,
  noInvoiceNeeded: item.noInvoiceNeeded,
  noBookingNeeded: item.noBookingNeeded,
  ...patch,
});

/** Which cover lasts longest: the guarantee only when it ends after the legal warranty. */
const coverKind = (item: InventoryItemDto): "warranty" | "guarantee" | null =>
  !item.coveredUntil ? null : item.guaranteeUntil === item.coveredUntil && item.legalWarrantyEnd !== item.coveredUntil ? "guarantee" : "warranty";

/** In use (or defective) and missing the invoice or the bank booking. */
const incomplete = inventoryIncomplete;

function usePaperlessReady() {
  const { data } = useQuery({ queryKey: PAPERLESS_SETTINGS, queryFn: api.paperlessSettings });
  return { ready: !!data?.url && !!data.hasToken, url: data?.url ?? null };
}

// ---------------------------------------------------------------------------------------------
// List

/** Inventory: things one owns, grouped by category, with warranty and the next due task. */
export function InventoryPage() {
  const { t } = useI18n();
  const k = t.inventory;
  const navigate = useNavigate();
  const { data = [], isLoading, error } = useQuery({ queryKey: INVENTORY_QUERY, queryFn: api.inventory });
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const q = search.trim().toLowerCase();
  const missing = data.filter(incomplete).length;
  const filtered = onlyIncomplete ? data.filter(incomplete) : data;
  const shown = q ? filtered.filter((i) => [i.name, i.manufacturer, i.model, i.serialNumber].some((s) => s.toLowerCase().includes(q))) : filtered;
  const active = shown.filter((i) => inventoryActive(i.status));
  const inactive = shown.filter((i) => !inventoryActive(i.status));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}>
          <Icon name="add" className="size-4" />
          {k.add}
        </button>
      </div>
      {data.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-60 flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
            <input className="input pl-9" type="search" value={search} placeholder={k.searchPlaceholder} aria-label={k.searchPlaceholder} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {(missing > 0 || onlyIncomplete) && (
            <button type="button" className={onlyIncomplete ? "btn-primary" : "btn-secondary"} aria-pressed={onlyIncomplete} onClick={() => setOnlyIncomplete(!onlyIncomplete)}>
              <Icon name="rule" className="size-4" />
              {k.incompleteFilter(missing)}
            </button>
          )}
        </div>
      )}
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : data.length === 0 ? (
        <p className="card text-sm text-stone-500">{k.empty}</p>
      ) : shown.length === 0 ? (
        <p className="card text-sm text-stone-500">{k.noMatch}</p>
      ) : (
        <CategoryGroups items={active} />
      )}
      {inactive.length > 0 && (
        <button className="inline-flex items-center gap-1 text-sm font-medium text-stone-500" onClick={() => setShowInactive(!showInactive)}>
          <Icon name={showInactive ? "expand_less" : "expand_more"} className="size-4" />
          {k.inactive(inactive.length)}
        </button>
      )}
      {(showInactive || (q && active.length === 0)) && inactive.length > 0 && <CategoryGroups items={inactive} />}
      {creating && (
        <Modal title={k.add} onClose={() => setCreating(false)}>
          <ItemForm categories={categoriesOf(data)} onSaved={(d) => void navigate({ to: "/inventory/$id", params: { id: d.id } })} />
        </Modal>
      )}
    </div>
  );
}

/** Distinct categories (ignoring case), the first spelling kept, sorted. */
function categoriesOf(items: InventoryItemDto[]): string[] {
  const seen = new Map<string, string>();
  for (const i of items) if (i.category.trim() && !seen.has(i.category.trim().toLowerCase())) seen.set(i.category.trim().toLowerCase(), i.category.trim());
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function CategoryGroups({ items }: { items: InventoryItemDto[] }) {
  const { t } = useI18n();
  const groups = new Map<string, { label: string; items: InventoryItemDto[] }>();
  for (const i of items) {
    const key = i.category.trim().toLowerCase();
    const g = groups.get(key) ?? { label: i.category.trim(), items: [] };
    g.items.push(i);
    groups.set(key, g);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  return (
    <div className="space-y-4">
      {ordered.map(([key, g]) => (
        <section key={key} className="space-y-2">
          <h2 className="text-sm font-semibold text-stone-500">
            {g.label || t.inventory.noCategory} <span className="font-normal">· {g.items.length}</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.items.map((i) => (
              <ItemCard key={i.id} item={i} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function ItemCard({ item: i }: { item: InventoryItemDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const active = inventoryActive(i.status);
  const kind = coverKind(i);
  return (
    <Link to="/inventory/$id" params={{ id: i.id }} className={`card block space-y-1 hover:border-brand-500 ${i.coverEndsSoon ? "border-amber-300 dark:border-amber-700" : ""}`}>
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-semibold">{i.name}</h3>
        {i.status !== "in_use" && <StatusBadge status={i.status} />}
      </div>
      {(i.manufacturer || i.model) && <p className="truncate text-sm text-stone-500">{[i.manufacturer, i.model].filter(Boolean).join(" · ")}</p>}
      {i.location && (
        <p className="flex items-center gap-1 text-sm text-stone-500">
          <Icon name="location_on" className="size-4 shrink-0" />
          <span className="truncate">{i.location}</span>
        </p>
      )}
      {active && kind && i.coveredUntil! >= today() && (
        <p className={`text-sm ${i.coverEndsSoon ? "font-medium text-amber-700 dark:text-amber-400" : "text-stone-600 dark:text-stone-300"}`}>
          {kind === "guarantee" ? k.guaranteeUntilShort(dateText(locale, i.coveredUntil!)) : k.warrantyUntilShort(dateText(locale, i.coveredUntil!))}
          {i.coverEndsSoon && ` · ${k.daysLeft(daysUntil(i.coveredUntil!))}`}
        </p>
      )}
      {active && i.nextTask && <TaskLine task={i.nextTask} />}
      {incomplete(i) && (
        <p className="flex flex-wrap gap-1.5 pt-1">
          {!i.hasInvoice && !i.noInvoiceNeeded && <MissingChip icon="description" label={k.noInvoice} />}
          {!i.bookingId && !i.noBookingNeeded && <MissingChip icon="account_balance" label={k.noBooking} />}
        </p>
      )}
    </Link>
  );
}

function MissingChip({ icon, label }: { icon: IconName; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
      <Icon name={icon} className="size-3.5" />
      {label}
    </span>
  );
}

function StatusBadge({ status }: { status: InventoryStatus }) {
  const { t } = useI18n();
  const tone = status === "defective" ? "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300" : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300";
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${tone}`}>{t.inventory.statuses[status]}</span>;
}

function TaskLine({ task }: { task: InventoryTaskDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  if (!task.dueDate) return null;
  return <p className={`text-sm ${task.overdue ? "font-medium text-red-600" : "text-stone-600 dark:text-stone-300"}`}>{task.overdue ? k.overdue(task.title, dateText(locale, task.dueDate)) : k.dueOn(task.title, dateText(locale, task.dueDate))}</p>;
}

// ---------------------------------------------------------------------------------------------
// Item form

/** All facts of an item; creates one or saves one. Status is changed on the item page. */
function ItemForm({ item, categories, onSaved }: { item?: InventoryDetailDto; categories: string[]; onSaved?: (d: InventoryDetailDto) => void }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: item?.name ?? "",
    category: item?.category ?? "",
    manufacturer: item?.manufacturer ?? "",
    model: item?.model ?? "",
    serialNumber: item?.serialNumber ?? "",
    location: item?.location ?? "",
    purchaseDate: item?.purchaseDate ?? "",
    price: item?.price != null ? moneyInputValue(item.price, locale) : "",
    shop: item?.shop ?? "",
    legalMonths: item ? (item.legalWarrantyMonths?.toString() ?? "") : String(DEFAULT_LEGAL_WARRANTY_MONTHS),
    noLegal: item ? item.legalWarrantyMonths === null : false,
    guaranteeUntil: item?.guaranteeUntil ?? "",
    notes: item?.notes ?? "",
  });
  const [budgetCategoryId, setBudgetCategoryId] = useState(item?.budgetCategoryId ?? null);
  const budgetCategories = useCategories();
  const [guaranteeMonths, setGuaranteeMonths] = useState("");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: InventoryItemInput) => (item ? api.updateInventoryItem(item.id, input) : api.createInventoryItem(input)),
    onSuccess: (d) => {
      void queryClient.invalidateQueries({ queryKey: INVENTORY_QUERY, exact: true });
      void queryClient.invalidateQueries({ queryKey: ["calendar"] });
      queryClient.setQueryData(itemQuery(d.id), d);
      onSaved?.(d);
    },
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const price = form.price.trim() ? parseMoney(form.price) : null;
    const months = form.noLegal ? null : intOrNull(form.legalMonths);
    const ok = !!form.name.trim() && (!form.price.trim() || (price !== null && price >= 0)) && (form.noLegal || (months !== null && months >= 1 && months <= 240));
    setInvalid(!ok);
    if (!ok) return;
    const base: InventoryItemInput = {
      name: form.name,
      category: form.category,
      manufacturer: form.manufacturer,
      model: form.model,
      serialNumber: form.serialNumber,
      location: form.location,
      purchaseDate: form.purchaseDate || null,
      price,
      shop: form.shop,
      legalWarrantyMonths: months,
      guaranteeUntil: form.guaranteeUntil || null,
      notes: form.notes,
      budgetCategoryId,
    };
    save.mutate(item ? itemInput(item, base) : base);
  }

  const fillGuarantee = () => {
    const n = intOrNull(guaranteeMonths);
    if (n && n <= 600 && form.purchaseDate) setForm({ ...form, guaranteeUntil: addDays(addMonths(form.purchaseDate, n), -1) });
  };

  return (
    <form className="space-y-3" onSubmit={onSubmit}>
      <div>
        <label className="label" htmlFor="i-name">{k.name}</label>
        <input id="i-name" className="input" required maxLength={100} value={form.name} placeholder={k.namePlaceholder} onChange={set("name")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="i-category">{k.category}</label>
          <input id="i-category" className="input" list="i-categories" maxLength={60} value={form.category} placeholder={k.categoryPlaceholder} onChange={set("category")} />
          <datalist id="i-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="label" htmlFor="i-location">{k.location}</label>
          <input id="i-location" className="input" maxLength={100} value={form.location} placeholder={k.locationPlaceholder} onChange={set("location")} />
        </div>
        <div>
          <label className="label" htmlFor="i-manufacturer">{k.manufacturer}</label>
          <input id="i-manufacturer" className="input" maxLength={100} value={form.manufacturer} onChange={set("manufacturer")} />
        </div>
        <div>
          <label className="label" htmlFor="i-model">{k.model}</label>
          <input id="i-model" className="input" maxLength={100} value={form.model} onChange={set("model")} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="i-serial">{k.serialNumber}</label>
        <input id="i-serial" className="input font-mono" maxLength={100} value={form.serialNumber} onChange={set("serialNumber")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="i-date">{k.purchaseDate}</label>
          <input id="i-date" className="input" type="date" value={form.purchaseDate} max={today()} onChange={set("purchaseDate")} />
        </div>
        <div>
          <label className="label" htmlFor="i-price">{k.price}</label>
          <input id="i-price" className="input" inputMode="decimal" value={form.price} onChange={set("price")} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="i-shop">{k.shop}</label>
        <input id="i-shop" className="input" maxLength={100} value={form.shop} placeholder={k.shopPlaceholder} onChange={set("shop")} />
      </div>
      <div>
        <label className="label" htmlFor="i-budget-category">{k.budgetCategory}</label>
        <CategorySelect id="i-budget-category" value={budgetCategoryId} onChange={setBudgetCategoryId} categories={budgetCategories} />
        <p className="mt-1 text-xs text-stone-500">{k.budgetCategoryHint}</p>
      </div>
      <fieldset className="space-y-3 rounded-lg border border-stone-200 p-3 dark:border-stone-800">
        <legend className="px-1 text-sm font-medium">{k.coverTitle}</legend>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="i-legal">{k.legalWarrantyMonths}</label>
            <input id="i-legal" className="input" inputMode="numeric" disabled={form.noLegal} value={form.noLegal ? "" : form.legalMonths} onChange={set("legalMonths")} />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={form.noLegal} onChange={(e) => setForm({ ...form, noLegal: e.target.checked, legalMonths: form.legalMonths || String(DEFAULT_LEGAL_WARRANTY_MONTHS) })} />
            {k.noLegalWarranty}
          </label>
        </div>
        <p className="text-xs text-stone-500">{k.legalWarrantyHint}</p>
        <div>
          <label className="label" htmlFor="i-guarantee">{k.guaranteeUntil}</label>
          <input id="i-guarantee" className="input" type="date" value={form.guaranteeUntil} onChange={set("guaranteeUntil")} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input className="input w-20" inputMode="numeric" value={guaranteeMonths} aria-label={k.guaranteeMonths} placeholder="36" onChange={(e) => setGuaranteeMonths(e.target.value)} />
          <span className="text-stone-500">{k.guaranteeMonths}</span>
          <button type="button" className="btn-secondary px-2.5 py-1" disabled={!form.purchaseDate || !intOrNull(guaranteeMonths)} onClick={fillGuarantee}>
            {k.guaranteeFill}
          </button>
        </div>
        <p className="text-xs text-stone-500">{k.guaranteeHint}</p>
      </fieldset>
      <div>
        <label className="label" htmlFor="i-notes">{k.notes}</label>
        <textarea id="i-notes" className="input" rows={3} maxLength={4000} value={form.notes} onChange={set("notes")} />
      </div>
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Item page

/** One item: facts, purchase, warranty and guarantee, documents, purchase proof, net worth, tasks and history. */
export function InventoryItemPage() {
  const { id } = useParams({ from: "/app/inventory/$id" });
  const { t } = useI18n();
  const k = t.inventory;
  const { data: item, error } = useQuery({ queryKey: itemQuery(id), queryFn: () => api.inventoryItem(id) });
  const { data: all = [] } = useQuery({ queryKey: INVENTORY_QUERY, queryFn: api.inventory });
  const [editing, setEditing] = useState(false);
  const updated = useItemUpdate(id);
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  if (!item) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  return (
    <div className="space-y-4">
      <Link to="/inventory" className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
        <Icon name="arrow_back" className="size-4" />
        {k.title}
      </Link>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold">{item.name}</h1>
        {item.status !== "in_use" && <StatusBadge status={item.status} />}
        {item.category && <span className="text-stone-500">{item.category}</span>}
        <button className="btn-secondary ml-auto" onClick={() => setEditing(true)}>
          <Icon name="edit" className="size-4" />
          {k.edit}
        </button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Facts item={item} />
          <Cover item={item} />
          <Status item={item} />
        </div>
        <div className="space-y-4">
          <Tasks item={item} />
          <History item={item} />
          <Documents item={item} />
          <Proof item={item} />
          <NetWorth item={item} />
        </div>
      </div>
      <DeleteItem item={item} />
      {editing && (
        <Modal title={k.edit} onClose={() => setEditing(false)}>
          <ItemForm
            item={item}
            categories={categoriesOf(all)}
            onSaved={(d) => {
              updated(d);
              setEditing(false);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

/** Keeps the item's cached detail and the list in step with a mutation's answer. */
function useItemUpdate(id: string) {
  const queryClient = useQueryClient();
  return (d: InventoryDetailDto) => {
    queryClient.setQueryData(itemQuery(id), d);
    void queryClient.invalidateQueries({ queryKey: INVENTORY_QUERY, exact: true });
    void queryClient.invalidateQueries({ queryKey: ["calendar"] });
  };
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function IconButton({ icon, label, onClick, disabled }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-40 dark:hover:bg-stone-800 dark:hover:text-stone-100"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon name={icon} className="size-4" />
    </button>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-stone-500">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

function Facts({ item }: { item: InventoryDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(item.serialNumber).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  const hasPurchase = item.purchaseDate || item.price !== null || item.shop;
  return (
    <Section title={k.facts}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {item.manufacturer && <Fact label={k.manufacturer}>{item.manufacturer}</Fact>}
        {item.model && <Fact label={k.model}>{item.model}</Fact>}
        {item.serialNumber && (
          <Fact label={k.serialNumber}>
            <span className="inline-flex items-center gap-1">
              <span className="font-mono">{item.serialNumber}</span>
              <IconButton icon={copied ? "check" : "content_copy"} label={copied ? k.copied : k.copy} onClick={copy} />
            </span>
          </Fact>
        )}
        {item.location && <Fact label={k.location}>{item.location}</Fact>}
        {item.purchaseDate && <Fact label={k.purchaseDate}>{dateText(locale, item.purchaseDate)}</Fact>}
        {item.price !== null && <Fact label={k.priceLabel}>{money(locale, item.price)}</Fact>}
        {item.shop && <Fact label={k.shop}>{item.shop}</Fact>}
      </dl>
      {!item.manufacturer && !item.model && !item.serialNumber && !item.location && !hasPurchase && <p className="text-sm text-stone-500">{k.noFacts}</p>}
      {item.notes && <p className="whitespace-pre-wrap text-sm text-stone-600 dark:text-stone-400">{item.notes}</p>}
    </Section>
  );
}

function CoverLine({ title, end, none }: { title: string; end: string | null; none: string }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const left = end ? daysUntil(end) : null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <span className="w-40 shrink-0 text-stone-500">{title}</span>
      {end === null ? (
        <span className="text-stone-500">{none}</span>
      ) : (
        <>
          <span>{k.until(dateText(locale, end))}</span>
          <span className={left! < 0 ? "text-stone-500" : left! <= 60 ? "font-medium text-amber-700 dark:text-amber-400" : "text-stone-500"}>
            {left! < 0 ? k.ended : left === 0 ? k.endsToday : k.daysLeft(left!)}
          </span>
        </>
      )}
    </div>
  );
}

function Cover({ item }: { item: InventoryDetailDto }) {
  const { t } = useI18n();
  const k = t.inventory;
  const legalNone = item.legalWarrantyMonths === null ? k.noLegal : k.needsPurchaseDate;
  return (
    <Section title={k.coverTitle}>
      <CoverLine title={k.legalWarranty} end={item.legalWarrantyEnd} none={legalNone} />
      <CoverLine title={k.guarantee} end={item.guaranteeUntil} none={k.noGuarantee} />
      <p className="text-xs text-stone-500">{k.coverHint}</p>
    </Section>
  );
}

function Status({ item }: { item: InventoryDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const updated = useItemUpdate(item.id);
  const [status, setStatus] = useState<InventoryStatus>(item.status);
  const [date, setDate] = useState(item.statusDate ?? today());
  const save = useMutation({ mutationFn: () => api.updateInventoryItem(item.id, itemInput(item, { status, statusDate: status === "in_use" ? null : date })), onSuccess: updated });
  const changed = status !== item.status || (status !== "in_use" && date !== (item.statusDate ?? ""));
  return (
    <Section title={k.status}>
      <p className="text-sm">
        {k.statuses[item.status]}
        {item.statusDate && item.status !== "in_use" && <span className="text-stone-500"> · {k.since(dateText(locale, item.statusDate))}</span>}
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) save.mutate();
        }}
      >
        <div>
          <label className="label" htmlFor="s-status">{k.changeStatus}</label>
          <select id="s-status" className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as InventoryStatus)}>
            {INVENTORY_STATUSES.map((s) => (
              <option key={s} value={s}>{k.statuses[s]}</option>
            ))}
          </select>
        </div>
        {status !== "in_use" && (
          <div>
            <label className="label" htmlFor="s-date">{k.statusDate}</label>
            <input id="s-date" className="input w-auto" type="date" required value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
          </div>
        )}
        <button className="btn-secondary" disabled={!changed || save.isPending}>{t.common.save}</button>
      </form>
      {(status === "sold" || status === "disposed") && <p className="text-xs text-stone-500">{k.statusHint}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
    </Section>
  );
}

function DeleteItem({ item }: { item: InventoryDetailDto }) {
  const { t } = useI18n();
  const k = t.inventory;
  const { confirm } = useDialogs();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.deleteInventoryItem(item.id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: itemQuery(item.id) });
      void queryClient.invalidateQueries({ queryKey: INVENTORY_QUERY });
      void queryClient.invalidateQueries({ queryKey: ["calendar"] });
      void navigate({ to: "/inventory" });
    },
  });
  return (
    <div className="space-y-1">
      <button className="btn-secondary text-red-700 dark:text-red-400" disabled={remove.isPending} onClick={async () => (await confirm(k.confirmDelete(item.name, !!item.assetId))) && remove.mutate()}>
        <Icon name="delete" className="size-4" />
        {k.delete}
      </button>
      {remove.error && <p className="text-sm text-red-600">{errorText(t, remove.error)}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Documents

function Documents({ item }: { item: InventoryDetailDto }) {
  const { t } = useI18n();
  const k = t.inventory;
  const { confirm } = useDialogs();
  const updated = useItemUpdate(item.id);
  const { ready, url } = usePaperlessReady();
  const [linking, setLinking] = useState(false);
  const role = useMutation({ mutationFn: ({ did, r }: { did: string; r: InventoryDocumentRole }) => api.setInventoryDocumentRole(item.id, did, r), onSuccess: updated });
  const unlink = useMutation({ mutationFn: (did: string) => api.unlinkInventoryDocument(item.id, did), onSuccess: updated });
  // Without Paperless the section is hidden (documents already linked stay stored)
  if (!ready) return null;
  return (
    <Section
      title={k.documents}
      action={
        <button className="btn-secondary px-2.5 py-1 text-sm" onClick={() => setLinking(true)}>
          <Icon name="link" className="size-4" />
          {k.linkDocument}
        </button>
      }
    >
      {item.documentList.length === 0 ? (
        <p className="text-sm text-stone-500">{item.noInvoiceNeeded ? k.invoiceNotNeededNote : k.noDocuments}</p>
      ) : (
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {item.documentList.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-1.5">
              <Icon name="description" className="size-4 shrink-0 text-stone-400" />
              {url ? (
                <a href={`${url}/documents/${d.paperlessId}/details`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline" title={k.openInPaperless}>
                  {d.title || `#${d.paperlessId}`}
                </a>
              ) : (
                <span className="min-w-0 flex-1 truncate">{d.title || `#${d.paperlessId}`}</span>
              )}
              <select className="input w-auto py-1 text-xs" value={d.role} aria-label={k.role} onChange={(e) => role.mutate({ did: d.id, r: e.target.value as InventoryDocumentRole })}>
                {INVENTORY_DOCUMENT_ROLES.map((r) => (
                  <option key={r} value={r}>{k.roles[r]}</option>
                ))}
              </select>
              <IconButton icon="link_off" label={k.unlink} onClick={async () => (await confirm(k.confirmUnlink(d.title || `#${d.paperlessId}`), { confirmLabel: k.unlink })) && unlink.mutate(d.id)} />
            </li>
          ))}
        </ul>
      )}
      {(role.error ?? unlink.error) && <p className="text-sm text-red-600">{errorText(t, role.error ?? unlink.error)}</p>}
      {linking && (
        <Modal title={k.linkDocument} onClose={() => setLinking(false)}>
          <LinkDocument item={item} onDone={() => setLinking(false)} />
        </Modal>
      )}
    </Section>
  );
}

/** Searches Paperless (prefilled with manufacturer and model, else the name) and links a document with a role. */
function LinkDocument({ item, onDone }: { item: InventoryDetailDto; onDone: () => void }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const updated = useItemUpdate(item.id);
  const initial = [item.manufacturer, item.model].filter(Boolean).join(" ") || item.name;
  const [text, setText] = useState(initial);
  const [query, setQuery] = useState(initial);
  const [role, setRole] = useState<InventoryDocumentRole>(item.documentList.some((d) => d.role === "invoice") ? "manual" : "invoice");
  const linked = new Set(item.documentList.map((d) => d.paperlessId));
  const docs = useQuery({ queryKey: ["paperless", "documents", query], queryFn: () => api.paperlessDocuments({ q: query || undefined, limit: 20, contentChars: 0 }) });
  const link = useMutation({
    mutationFn: (doc: { id: number; title: string }) => api.linkInventoryDocument(item.id, { paperlessId: doc.id, role, title: doc.title.slice(0, 300) }),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(text.trim());
        }}
      >
        <input className="input flex-1" type="search" value={text} aria-label={k.searchPaperless} placeholder={k.searchPaperless} onChange={(e) => setText(e.target.value)} />
        <button className="btn-secondary">
          <Icon name="search" className="size-4" />
          {k.search}
        </button>
      </form>
      <div>
        <label className="label" htmlFor="d-role">{k.role}</label>
        <select id="d-role" className="input w-auto" value={role} onChange={(e) => setRole(e.target.value as InventoryDocumentRole)}>
          {INVENTORY_DOCUMENT_ROLES.map((r) => (
            <option key={r} value={r}>{k.roles[r]}</option>
          ))}
        </select>
      </div>
      {docs.isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : docs.error ? (
        <p className="text-sm text-red-600">{errorText(t, docs.error)}</p>
      ) : !docs.data?.documents.length ? (
        <p className="text-sm text-stone-500">{k.noResults}</p>
      ) : (
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {docs.data.documents.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{d.title}</span>
                <span className="block truncate text-xs text-stone-500">{[dateText(locale, d.created.slice(0, 10)), d.correspondent, d.documentType].filter(Boolean).join(" · ")}</span>
              </span>
              {linked.has(d.id) ? (
                <span className="text-xs text-stone-500">{k.alreadyLinked}</span>
              ) : (
                <button type="button" className="btn-secondary px-2 py-1" disabled={link.isPending} onClick={() => link.mutate(d)}>
                  {k.link}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {docs.data && docs.data.count > docs.data.documents.length && <p className="text-xs text-stone-500">{k.moreResults(docs.data.count)}</p>}
      {link.error && <p className="text-sm text-red-600">{errorText(t, link.error)}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Purchase proof and net worth

function Proof({ item }: { item: InventoryDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const queryClient = useQueryClient();
  const updated = useItemUpdate(item.id);
  const [pickReceipt, setPickReceipt] = useState(false);
  const [pickBooking, setPickBooking] = useState(false);
  const receipts = useQuery({ queryKey: [...itemQuery(item.id), "receipts"], queryFn: () => api.inventoryReceiptCandidates(item.id), enabled: pickReceipt });
  const bookings = useQuery({ queryKey: [...itemQuery(item.id), "bookings"], queryFn: () => api.inventoryBookingCandidates(item.id), enabled: pickBooking });
  const done = (d: InventoryDetailDto) => {
    updated(d);
    setPickReceipt(false);
    setPickBooking(false);
    void queryClient.invalidateQueries({ queryKey: ["budget"] });
  };
  const linkReceipt = useMutation({ mutationFn: (rid: string | null) => api.linkInventoryReceipt(item.id, rid), onSuccess: done });
  const linkBooking = useMutation({ mutationFn: (bid: string | null) => api.linkInventoryBooking(item.id, bid), onSuccess: done });
  const flags = useMutation({
    mutationFn: (patch: Pick<InventoryItemInput, "noInvoiceNeeded" | "noBookingNeeded">) => api.updateInventoryItem(item.id, itemInput(item, patch)),
    onSuccess: (d) => {
      updated(d);
      void queryClient.invalidateQueries({ queryKey: INVENTORY_QUERY, exact: true });
    },
  });
  const error = linkReceipt.error ?? linkBooking.error ?? flags.error;
  const flag = (checked: boolean, label: string, patch: (v: boolean) => Pick<InventoryItemInput, "noInvoiceNeeded" | "noBookingNeeded">) => (
    <label className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
      <input type="checkbox" checked={checked} disabled={flags.isPending} onChange={(e) => flags.mutate(patch(e.target.checked))} />
      {label}
    </label>
  );
  return (
    <Section title={k.proofTitle}>
      {!item.hasInvoice && flag(item.noInvoiceNeeded, k.noInvoiceNeeded, (v) => ({ noInvoiceNeeded: v }))}
      <div className="space-y-2 text-sm">
        <p className="font-medium">{k.receipt}</p>
        {item.receipt ? (
          <div className="flex items-center gap-2">
            <Icon name="receipt_long" className="size-4 shrink-0 text-brand-600" />
            <Link to="/shopping/receipts/$id" params={{ id: item.receipt.id }} className="min-w-0 flex-1 truncate hover:underline">
              {item.receipt.shopName} · {dateText(locale, item.receipt.date)} · {money(locale, item.receipt.total)}
            </Link>
            <button type="button" className="btn-secondary px-2 py-1" disabled={linkReceipt.isPending} onClick={() => linkReceipt.mutate(null)}>
              {k.unlink}
            </button>
          </div>
        ) : !pickReceipt ? (
          <button type="button" className="btn-secondary px-2.5 py-1" onClick={() => setPickReceipt(true)}>
            <Icon name="link" className="size-4" />
            {k.chooseReceipt}
          </button>
        ) : receipts.isLoading ? (
          <p className="text-stone-500">{t.common.loading}</p>
        ) : !receipts.data?.length ? (
          <p className="text-xs text-stone-500">{item.purchaseDate ? k.noReceiptCandidates : k.needsDateForProof}</p>
        ) : (
          <ul className="space-y-1">
            {receipts.data.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {r.shopName} · {dateText(locale, r.date)} · {money(locale, r.total)}
                </span>
                <button type="button" className="btn-secondary px-2 py-1" disabled={linkReceipt.isPending} onClick={() => linkReceipt.mutate(r.id)}>
                  {k.link}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2 text-sm">
        <p className="font-medium">{k.booking}</p>
        {!item.payment && flag(item.noBookingNeeded, k.noBookingNeeded, (v) => ({ noBookingNeeded: v }))}
        {item.payment ? (
          <div className="flex items-center gap-2">
            <Icon name="account_balance" className="size-4 shrink-0 text-brand-600" />
            <Link to="/finance/bookings" search={{ month: item.payment.date.slice(0, 7) }} className="min-w-0 flex-1 truncate hover:underline">
              {item.payment.accountName} · {dateText(locale, item.payment.date)} · {money(locale, Math.abs(item.payment.amount))}
              {item.payment.counterparty && <span className="text-stone-500"> · {item.payment.counterparty}</span>}
            </Link>
            <button type="button" className="btn-secondary px-2 py-1" disabled={linkBooking.isPending} onClick={() => linkBooking.mutate(null)}>
              {k.unlink}
            </button>
          </div>
        ) : !pickBooking ? (
          <button type="button" className="btn-secondary px-2.5 py-1" onClick={() => setPickBooking(true)}>
            <Icon name="link" className="size-4" />
            {k.chooseBooking}
          </button>
        ) : bookings.isLoading ? (
          <p className="text-stone-500">{t.common.loading}</p>
        ) : !bookings.data?.length ? (
          <p className="text-xs text-stone-500">{item.purchaseDate && item.price !== null ? k.noBookingCandidates : k.needsPriceForProof}</p>
        ) : (
          <ul className="space-y-1">
            {bookings.data.some((b) => b.match !== "exact") && <li className="text-xs text-stone-500">{k.collectiveHint}</li>}
            {bookings.data.map((b) => (
              <li key={b.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate" title={b.purpose}>
                  {b.match !== "exact" && (
                    <span className={`mr-1.5 rounded-full px-1.5 py-0.5 text-xs ${b.match === "order" ? "bg-brand-50 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500" : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"}`}>
                      {b.match === "order" ? k.matchOrder : k.matchLarger}
                    </span>
                  )}
                  {b.counterparty || b.purpose} · {b.accountName} · {dateText(locale, b.date)} · {money(locale, Math.abs(b.amount))}
                </span>
                <button type="button" className="btn-secondary px-2 py-1" disabled={linkBooking.isPending} onClick={() => linkBooking.mutate(b.id)}>
                  {k.link}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}
    </Section>
  );
}

function NetWorth({ item }: { item: InventoryDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const queryClient = useQueryClient();
  const updated = useItemUpdate(item.id);
  const toggle = useMutation({
    mutationFn: (counted: boolean) => api.setInventoryAsset(item.id, counted),
    onSuccess: (d) => {
      updated(d);
      void queryClient.invalidateQueries({ queryKey: ["budget"] });
    },
  });
  return (
    <Section title={k.netWorth}>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!item.assetId} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
        {k.countInNetWorth}
      </label>
      {item.assetId && item.value && (
        <Link to="/finance/assets" className="block text-sm text-stone-500 hover:underline">
          {k.valueOn(money(locale, item.value.amount), dateText(locale, item.value.date))}
        </Link>
      )}
      <p className="text-xs text-stone-500">{k.netWorthHint}</p>
      {toggle.error && <p className="text-sm text-red-600">{errorText(t, toggle.error)}</p>}
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Tasks and history

function Tasks({ item }: { item: InventoryDetailDto }) {
  const { t } = useI18n();
  const k = t.inventory;
  const { confirm } = useDialogs();
  const updated = useItemUpdate(item.id);
  const [editing, setEditing] = useState<InventoryTaskDto | "new" | null>(null);
  const [done, setDone] = useState<InventoryTaskDto | null>(null);
  const remove = useMutation({ mutationFn: (tid: string) => api.inventoryTask(item.id, tid, null), onSuccess: updated });
  return (
    <Section
      title={k.tasks}
      action={
        <button className="btn-secondary px-2.5 py-1 text-sm" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {k.addTask}
        </button>
      }
    >
      {item.tasks.length === 0 ? (
        <p className="text-sm text-stone-500">{k.noTasks}</p>
      ) : (
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {item.tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <TaskLine task={task} />
                {(task.intervalMonths !== null || task.note) && (
                  <p className="text-xs text-stone-500">{[task.intervalMonths !== null ? k.everyMonths(task.intervalMonths) : "", task.note].filter(Boolean).join(" · ")}</p>
                )}
              </div>
              <button className="btn-secondary px-2.5 py-1 text-sm" onClick={() => setDone(task)}>
                <Icon name="check" className="size-4" />
                {k.done}
              </button>
              <IconButton icon="edit" label={k.edit} onClick={() => setEditing(task)} />
              <IconButton icon="delete" label={t.common.delete} onClick={async () => (await confirm(k.confirmDeleteTask(task.title))) && remove.mutate(task.id)} />
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-stone-500">{k.tasksHint}</p>
      {remove.error && <p className="text-sm text-red-600">{errorText(t, remove.error)}</p>}
      {editing && (
        <Modal title={editing === "new" ? k.addTask : k.editTask} onClose={() => setEditing(null)}>
          <TaskForm item={item} task={editing === "new" ? null : editing} mode="task" onDone={() => setEditing(null)} />
        </Modal>
      )}
      {done && (
        <Modal title={k.doneDialog(done.title)} onClose={() => setDone(null)}>
          <DoneForm item={item} task={done} onDone={() => setDone(null)} />
        </Modal>
      )}
    </Section>
  );
}

/** An open task (due date, repeat) or a history entry (done day, cost). */
function TaskForm({ item, task, mode, onDone }: { item: InventoryDetailDto; task: InventoryTaskDto | null; mode: "task" | "history"; onDone: () => void }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const updated = useItemUpdate(item.id);
  const [title, setTitle] = useState(task?.title ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [months, setMonths] = useState(task?.intervalMonths?.toString() ?? "");
  const [doneAt, setDoneAt] = useState(task?.doneAt ?? (mode === "history" ? today() : ""));
  const [cost, setCost] = useState(task?.cost != null ? moneyInputValue(task.cost, locale) : "");
  const [note, setNote] = useState(task?.note ?? "");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: InventoryTaskInput) => api.inventoryTask(item.id, task?.id ?? null, input),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const m = months.trim() ? intOrNull(months) : null;
    const c = cost.trim() ? parseMoney(cost) : null;
    const ok =
      !!title.trim() &&
      (mode === "task" ? !!dueDate && (!months.trim() || (m !== null && m >= 1 && m <= 120)) : !!doneAt) &&
      (!cost.trim() || (c !== null && c >= 0));
    setInvalid(!ok);
    if (!ok) return;
    save.mutate(
      mode === "task"
        ? { title, dueDate, intervalMonths: m, doneAt: null, cost: null, note }
        : { title, dueDate: task?.dueDate ?? null, intervalMonths: task?.intervalMonths ?? null, doneAt, cost: c, note },
    );
  }
  return (
    <form className="space-y-3" onSubmit={onSubmit}>
      <div>
        <label className="label" htmlFor="t-title">{mode === "task" ? k.taskTitle : k.entryTitle}</label>
        <input id="t-title" className="input" required maxLength={100} value={title} placeholder={mode === "task" ? k.taskTitlePlaceholder : k.entryTitlePlaceholder} onChange={(e) => setTitle(e.target.value)} />
      </div>
      {mode === "task" ? (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="t-due">{k.dueDate}</label>
            <input id="t-due" className="input" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="t-months">{k.intervalMonths}</label>
            <input id="t-months" className="input" inputMode="numeric" value={months} placeholder={k.noRepeat} onChange={(e) => setMonths(e.target.value)} />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="t-done">{k.doneOn}</label>
            <input id="t-done" className="input" type="date" required max={today()} value={doneAt} onChange={(e) => setDoneAt(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="t-cost">{k.cost}</label>
            <input id="t-cost" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
        </div>
      )}
      <div>
        <label className="label" htmlFor="t-note">{k.note}</label>
        <input id="t-note" className="input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {mode === "task" && <p className="text-xs text-stone-500">{k.taskHint}</p>}
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

function DoneForm({ item, task, onDone }: { item: InventoryDetailDto; task: InventoryTaskDto; onDone: () => void }) {
  const { t } = useI18n();
  const k = t.inventory;
  const updated = useItemUpdate(item.id);
  const [date, setDate] = useState(today());
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (c: number | null) => api.inventoryTaskDone(item.id, task.id, { date, cost: c, note }),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const c = cost.trim() ? parseMoney(cost) : null;
        const ok = !cost.trim() || (c !== null && c >= 0);
        setInvalid(!ok);
        if (ok) save.mutate(c);
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="dn-date">{k.doneOn}</label>
          <input id="dn-date" className="input" type="date" required max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="dn-cost">{k.cost}</label>
          <input id="dn-cost" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="dn-note">{k.note}</label>
        <input id="dn-note" className="input" maxLength={1000} value={note} placeholder={task.note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {task.intervalMonths !== null && <p className="text-xs text-stone-500">{k.doneNext(task.intervalMonths)}</p>}
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{k.done}</button>
    </form>
  );
}

function History({ item }: { item: InventoryDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const { confirm } = useDialogs();
  const updated = useItemUpdate(item.id);
  const [editing, setEditing] = useState<InventoryTaskDto | "new" | null>(null);
  const remove = useMutation({ mutationFn: (tid: string) => api.inventoryTask(item.id, tid, null), onSuccess: updated });
  return (
    <Section
      title={k.history}
      action={
        <button className="btn-secondary px-2.5 py-1 text-sm" onClick={() => setEditing("new")}>
          <Icon name="add" className="size-4" />
          {k.addEntry}
        </button>
      }
    >
      {item.history.length === 0 ? (
        <p className="text-sm text-stone-500">{k.noHistory}</p>
      ) : (
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {item.history.map((h) => (
            <li key={h.id} className="flex items-center gap-3 py-1.5">
              <span className="w-24 shrink-0 text-stone-500">{dateText(locale, h.doneAt!)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{h.title}</span>
                {h.note && <span className="block truncate text-xs text-stone-500">{h.note}</span>}
              </span>
              <span className="shrink-0 tabular-nums">{h.cost !== null ? money(locale, h.cost) : ""}</span>
              <IconButton icon="edit" label={k.edit} onClick={() => setEditing(h)} />
              <IconButton icon="delete" label={t.common.delete} onClick={async () => (await confirm(k.confirmDeleteEntry(h.title))) && remove.mutate(h.id)} />
            </li>
          ))}
        </ul>
      )}
      {item.historyCost > 0 && (
        <p className="flex justify-between border-t border-stone-200 pt-2 text-sm font-medium dark:border-stone-800">
          <span>{k.historyTotal}</span>
          <span className="tabular-nums">{money(locale, item.historyCost)}</span>
        </p>
      )}
      {remove.error && <p className="text-sm text-red-600">{errorText(t, remove.error)}</p>}
      {editing && (
        <Modal title={editing === "new" ? k.addEntry : k.editEntry} onClose={() => setEditing(null)}>
          <TaskForm item={item} task={editing === "new" ? null : editing} mode="history" onDone={() => setEditing(null)} />
        </Modal>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Dashboard tile

/** Count of items in use, cover ending soon and the next due tasks. */
export function InventoryTile() {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const { data = [] } = useQuery({ queryKey: INVENTORY_QUERY, queryFn: api.inventory });
  const active = data.filter((i) => inventoryActive(i.status));
  if (active.length === 0) return <p className="text-sm text-stone-500">{k.empty}</p>;
  const soon = active.filter((i) => i.coverEndsSoon).sort((a, b) => a.coveredUntil!.localeCompare(b.coveredUntil!));
  const due = active
    .filter((i) => i.nextTask?.dueDate)
    .sort((a, b) => a.nextTask!.dueDate!.localeCompare(b.nextTask!.dueDate!))
    .slice(0, 3);
  return (
    <div className="space-y-2 text-sm">
      <p className="text-stone-500">{k.count(active.length)}</p>
      {due.length > 0 && (
        <ul className="space-y-1">
          {due.map((i) => (
            <li key={i.id}>
              <Link to="/inventory/$id" params={{ id: i.id }} className="block hover:underline">
                <span className={i.nextTask!.overdue ? "font-medium text-red-600" : ""}>
                  {i.nextTask!.overdue ? k.overdue(i.nextTask!.title, dateText(locale, i.nextTask!.dueDate!)) : k.dueOn(i.nextTask!.title, dateText(locale, i.nextTask!.dueDate!))}
                </span>
                <span className="text-stone-500"> · {i.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {soon.slice(0, 3).map((i) => (
        <Link key={i.id} to="/inventory/$id" params={{ id: i.id }} className="block text-amber-700 hover:underline dark:text-amber-400">
          {coverKind(i) === "guarantee" ? k.guaranteeEndsOn(i.name, dateText(locale, i.coveredUntil!)) : k.warrantyEndsOn(i.name, dateText(locale, i.coveredUntil!))}
        </Link>
      ))}
    </div>
  );
}
