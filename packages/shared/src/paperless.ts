import { z } from "zod";

/**
 * Paperless-ngx (self-hosted document archive): read access per user with the user's API token
 * (optionally only documents with a release tag), to find documents (e.g. bank statements) and read their OCR text.
 */
export const paperlessSettingsInputSchema = z.object({
  /** Base address of the instance, e.g. https://paperless.example.org (no /api): origin and an optional path, no query, fragment or user info. */
  url: z
    .string()
    .trim()
    .max(300)
    .regex(/^https?:\/\/[^\s/?#@\\]+(\/[^\s?#\\]*)?$/i, { message: "invalid_input" })
    .transform((u) => u.replace(/\/+$/, "").replace(/\/api$/i, ""))
    .nullable(),
  /** New token; undefined keeps the stored one, null removes it. */
  token: z.string().trim().min(10).max(200).nullable().optional(),
  /** Release tag: only documents with this Paperless tag are read (null/empty: all the token sees; undefined keeps it). */
  tag: z.string().trim().max(100).nullable().optional(),
});
export type PaperlessSettingsInput = z.input<typeof paperlessSettingsInputSchema>;

export interface PaperlessSettingsDto {
  url: string | null;
  hasToken: boolean;
  /** Last 4 characters of the token. */
  tokenHint: string | null;
  /** Release tag (null: all documents the token sees). */
  tag: string | null;
}

export interface PaperlessTestDto {
  /** Documents Trackalizer may read (with the release tag, only those). */
  documents: number;
}

export const paperlessQuerySchema = z.object({
  /** Full-text search (Paperless' index: title, content, tags …). */
  q: z.string().trim().max(200).optional(),
  /** Part of the correspondent's name. */
  correspondent: z.string().trim().max(100).optional(),
  /** Part of the document type's name. */
  documentType: z.string().trim().max(100).optional(),
  /** Created on or after / before (YYYY-MM-DD). */
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  /** Characters of OCR text per document (0 = none). */
  contentChars: z.coerce.number().int().min(0).max(5000).default(500),
});
export type PaperlessQuery = z.input<typeof paperlessQuerySchema>;

export interface PaperlessDocumentDto {
  id: number;
  title: string;
  /** Day the document was created (as Paperless states it). */
  created: string;
  added: string | null;
  correspondent: string | null;
  documentType: string | null;
  tags: string[];
  originalFileName: string | null;
  /** OCR text (shortened in lists). */
  content: string;
  /** Whether `content` was cut. */
  truncated: boolean;
}

export interface PaperlessDocumentsDto {
  count: number;
  page: number;
  documents: PaperlessDocumentDto[];
}

// ---------- bank statements ----------

/** A bank statement in Paperless that may fill in an account's time before its first imported booking. */
export interface BankStatementDocumentDto {
  documentId: number;
  title: string;
  created: string;
  /** Bookings from it are already in the account. */
  imported: boolean;
}

export interface BankStatementsDto {
  /** Bookings before this day are missing (the first booking not read from a statement); null: none yet. */
  before: string | null;
  /** The account number searched for (from the IBAN); null when the account has no German IBAN. */
  accountNumber: string | null;
  documents: BankStatementDocumentDto[];
}

/** A statement as read by the AI, with the balance check and which bookings would be added. */
export interface BankStatementReadDto {
  documentId: number;
  openingBalance: number;
  closingBalance: number;
  /** Sum of the bookings read. */
  sum: number;
  /** Opening balance + bookings = closing balance. */
  balanced: boolean;
  bookings: { date: string; amount: number; counterparty: string; counterpartyIban: string | null; purpose: string; fresh: boolean }[];
}

export const bankStatementImportSchema = z.object({
  documentId: z.number().int().positive(),
  openingBalance: z.number().int(),
  closingBalance: z.number().int(),
  bookings: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        amount: z.number().int(),
        counterparty: z.string().max(200),
        counterpartyIban: z.string().max(40).nullable().default(null),
        purpose: z.string().max(1000),
      }),
    )
    .max(2000),
});
export type BankStatementImportInput = z.input<typeof bankStatementImportSchema>;

export interface BankStatementImportDto {
  added: number;
  importId: string | null;
  /** The account's opening balance after it (moved back by the bookings added). */
  openingBalance: number;
}

/** The account number of a German IBAN (without leading zeros), else null. */
export const ibanAccountNumber = (iban: string | null) => (iban && /^DE\d{20}$/.test(iban) ? iban.slice(12).replace(/^0+/, "") : null);
