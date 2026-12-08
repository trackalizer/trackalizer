import { z } from "zod";
import { addDays, isValidDay } from "./calendar.ts";
import type { ReceiptBookingDto } from "./receipts.ts";
import { addMonths } from "./vehicles.ts";

/**
 * Inventory: things the user owns with purchase, serial number, warranty, Paperless documents and
 * maintenance. Two kinds of cover are kept apart (German law): the legal warranty
 * ("Gewährleistung", against the seller, months from the purchase date) and the manufacturer's
 * voluntary guarantee ("Garantie", until a day). Amounts are integer cents.
 */
export const INVENTORY_STATUSES = ["in_use", "defective", "sold", "disposed"] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export const INVENTORY_DOCUMENT_ROLES = ["invoice", "warranty", "manual", "other"] as const;
export type InventoryDocumentRole = (typeof INVENTORY_DOCUMENT_ROLES)[number];

/** Default legal warranty for new goods in Germany. */
export const DEFAULT_LEGAL_WARRANTY_MONTHS = 24;
/** Cover ending within this many days is marked. */
export const INVENTORY_SOON_DAYS = 60;

const day = z.string().refine(isValidDay, { message: "invalid_date" });
const text = (max: number) => z.string().trim().max(max).default("");
const cents = z.number().int().min(0).max(1_000_000_000);

export const inventoryItemInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: text(60),
  manufacturer: text(100),
  model: text(100),
  serialNumber: text(100),
  location: text(100),
  purchaseDate: day.nullable().default(null),
  price: cents.nullable().default(null),
  shop: text(100),
  /** null = no legal warranty (bought used from a private person). */
  legalWarrantyMonths: z.number().int().min(1).max(240).nullable().default(DEFAULT_LEGAL_WARRANTY_MONTHS),
  guaranteeUntil: day.nullable().default(null),
  status: z.enum(INVENTORY_STATUSES).default("in_use"),
  statusDate: day.nullable().default(null),
  notes: z.string().max(4000).default(""),
  /** Budget category a linked bank booking takes; left out = unchanged (older clients). */
  budgetCategoryId: z.string().min(1).nullable().optional(),
  /** No invoice / no bank booking wanted, so neither counts as missing; left out = unchanged. */
  noInvoiceNeeded: z.boolean().optional(),
  noBookingNeeded: z.boolean().optional(),
});
export type InventoryItemInput = z.input<typeof inventoryItemInputSchema>;

export const inventoryDocumentInputSchema = z.object({
  paperlessId: z.number().int().min(1),
  role: z.enum(INVENTORY_DOCUMENT_ROLES).default("invoice"),
  title: text(300),
});
export type InventoryDocumentInput = z.input<typeof inventoryDocumentInputSchema>;

export const inventoryDocumentRoleSchema = z.object({ role: z.enum(INVENTORY_DOCUMENT_ROLES) });

/** A task due by date (repeating every n months), or a history entry already done. */
export const inventoryTaskInputSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    dueDate: day.nullable().default(null),
    intervalMonths: z.number().int().min(1).max(120).nullable().default(null),
    doneAt: day.nullable().default(null),
    cost: cents.nullable().default(null),
    note: z.string().max(1000).default(""),
  })
  .refine((t) => t.dueDate !== null || t.doneAt !== null, { path: ["dueDate"], message: "required" });
export type InventoryTaskInput = z.input<typeof inventoryTaskInputSchema>;

export const inventoryTaskDoneSchema = z.object({ date: day, cost: cents.nullable().default(null), note: z.string().max(1000).default("") });
export type InventoryTaskDoneInput = z.input<typeof inventoryTaskDoneSchema>;

export const inventoryReceiptLinkSchema = z.object({ receiptId: z.string().min(1).nullable() });
export const inventoryBookingLinkSchema = z.object({ bookingId: z.string().min(1).nullable() });
export const inventoryAssetSchema = z.object({ counted: z.boolean() });

// ---------------------------------------------------------------------------------------------
// DTOs

export interface InventoryTaskDto {
  id: string;
  title: string;
  dueDate: string | null;
  intervalMonths: number | null;
  doneAt: string | null;
  cost: number | null;
  note: string;
  overdue: boolean;
}

export interface InventoryDocumentDto {
  id: string;
  paperlessId: number;
  role: InventoryDocumentRole;
  title: string;
}

export interface InventoryItemDto {
  id: string;
  name: string;
  category: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  location: string;
  purchaseDate: string | null;
  price: number | null;
  shop: string;
  legalWarrantyMonths: number | null;
  guaranteeUntil: string | null;
  status: InventoryStatus;
  statusDate: string | null;
  notes: string;
  /** Last day of the legal warranty (purchase date + months − 1 day); null without both. */
  legalWarrantyEnd: string | null;
  /** The later of legal warranty and guarantee end. */
  coveredUntil: string | null;
  /** In use or defective and the cover ends within `INVENTORY_SOON_DAYS` (not yet ended). */
  coverEndsSoon: boolean;
  /** The next open task by due day. */
  nextTask: InventoryTaskDto | null;
  documents: number;
  /** A Paperless document with the role "invoice" or a scanned receipt is linked. */
  hasInvoice: boolean;
  receiptId: string | null;
  bookingId: string | null;
  assetId: string | null;
  budgetCategoryId: string | null;
  noInvoiceNeeded: boolean;
  noBookingNeeded: boolean;
}

export interface InventoryReceiptDto {
  id: string;
  shopName: string;
  date: string;
  total: number;
}

export interface InventoryDetailDto extends InventoryItemDto {
  documentList: InventoryDocumentDto[];
  /** Open tasks by due day. */
  tasks: InventoryTaskDto[];
  /** Done tasks and history entries, newest first. */
  history: InventoryTaskDto[];
  /** Sum of the history's costs. */
  historyCost: number;
  receipt: InventoryReceiptDto | null;
  payment: ReceiptBookingDto | null;
  /** The linked asset's value in force today. */
  value: { amount: number; date: string } | null;
}

/**
 * A bank booking that may have paid an item: `order` – its purpose names an order number from the
 * item's invoice; `exact` – the item's price; `larger` – more than the price around the purchase
 * (a collective booking, split when linked).
 */
export interface InventoryBookingCandidateDto {
  match: "order" | "exact" | "larger";
  id: string;
  accountId: string;
  accountName: string;
  date: string;
  amount: number;
  counterparty: string;
  purpose: string;
}

// ---------------------------------------------------------------------------------------------
// Helpers

const AMAZON_ORDER = /\b\d{3}-\d{7}-\d{7}\b/g;
/** "Auftrags-Nr: ASL28839", "Bestellnummer 4711-42", "Order No. A-12345" … – the value after the label. */
const LABELLED_ORDER = /\b(?:auftrags|bestell|order)[\s.:#-]*(?:(?:nr\.?|nummer|no\.?|number|id)[\s:#.]*)?([A-Z0-9][A-Z0-9-]{3,}[A-Z0-9])\b/gi;

/**
 * Order numbers in a text such as an invoice's OCR: Amazon style "303-1234567-1234567" and values
 * after a label such as "Auftrags-Nr.", "Bestell-Nr.", "Bestellnummer" or "Order No." (with at
 * least one digit, so words after the label are not taken).
 */
export function orderNumbers(text: string): string[] {
  const out = new Set(text.match(AMAZON_ORDER) ?? []);
  for (const m of text.matchAll(LABELLED_ORDER)) if (/\d/.test(m[1]!)) out.add(m[1]!);
  return [...out];
}

/** Last day of the legal warranty: purchase date + months, minus one day. */
export function legalWarrantyEnd(item: { purchaseDate: string | null; legalWarrantyMonths: number | null }): string | null {
  if (!item.purchaseDate || item.legalWarrantyMonths === null) return null;
  return addDays(addMonths(item.purchaseDate, item.legalWarrantyMonths), -1);
}

export function coveredUntil(item: { purchaseDate: string | null; legalWarrantyMonths: number | null; guaranteeUntil: string | null }): string | null {
  const ends = [legalWarrantyEnd(item), item.guaranteeUntil].filter((d): d is string => d !== null).sort();
  return ends.at(-1) ?? null;
}

/** In use (or defective) and missing an invoice or a booking that is wanted. */
export const inventoryIncomplete = (i: { status: string; hasInvoice: boolean; noInvoiceNeeded: boolean; bookingId: string | null; noBookingNeeded: boolean }) =>
  inventoryActive(i.status) && ((!i.hasInvoice && !i.noInvoiceNeeded) || (!i.bookingId && !i.noBookingNeeded));

/** Whether the item is still in use (or waiting for repair), so its cover and tasks matter. */
export const inventoryActive = (status: string) => status === "in_use" || status === "defective";

export function coverEndsSoon(item: { status: string; purchaseDate: string | null; legalWarrantyMonths: number | null; guaranteeUntil: string | null }, today: string): boolean {
  const end = coveredUntil(item);
  return inventoryActive(item.status) && end !== null && end >= today && end <= addDays(today, INVENTORY_SOON_DAYS);
}

/** The next due day of a repeating task done on `doneAt`, or null. */
export function nextInventoryTask(task: { intervalMonths: number | null }, doneAt: string): string | null {
  return task.intervalMonths !== null ? addMonths(doneAt, task.intervalMonths) : null;
}
