import { z } from "zod";
import { isValidDay } from "./calendar.ts";
import { paperlessSettingsInputSchema } from "./paperless.ts";

/**
 * External booking source: a small HTTP service of the user's own that fetches balances and
 * bookings from their banks (API in docs/design/finances.md). Trackalizer passes the PIN of a fetch
 * on and never stores it.
 */
export const bookingSourceSettingsInputSchema = z.object({
  /** Base address, e.g. http://booking-source:8080. */
  url: paperlessSettingsInputSchema.shape.url,
  /** New token; undefined keeps the stored one, null removes it. */
  token: z.string().trim().min(10).max(200).regex(/^[\x21-\x7e]+$/, { message: "invalid_input" }).nullable().optional(),
});
export type BookingSourceSettingsInput = z.input<typeof bookingSourceSettingsInputSchema>;

export interface BookingSourceSettingsDto {
  url: string | null;
  hasToken: boolean;
  /** Last 4 characters of the token. */
  tokenHint: string | null;
}

export const bookingSourceFetchInputSchema = z.object({
  bank: z.string().regex(/^[\w-]{1,50}$/),
  /** The bank's PIN: only passed on. */
  secret: z.string().min(1).max(200),
});
export type BookingSourceFetchInput = z.input<typeof bookingSourceFetchInputSchema>;

export interface BookingSourceBankDto {
  id: string;
  name: string;
  /** Label of the PIN field. */
  prompt: string;
  /** Blocked by the source after rejected PINs. */
  locked: boolean;
  lastFetch: string | null;
  /** `accountId`: the user's account with the same IBAN (null = none, its bookings are left out). */
  accounts: { id: string; name: string; iban: string | null; accountId: string | null }[];
}

export type BookingSourceState = "running" | "waiting_approval" | "done" | "failed";

export interface BookingSourceFetchDto {
  state: BookingSourceState;
  /** Error code ("booking_source_…") of a failed fetch. */
  error: string | null;
}

export interface BookingSourceImportDto {
  accounts: {
    accountId: string;
    name: string;
    added: number;
    duplicates: number;
    /** The bank's balance, in cents. */
    balance: { amount: number; date: string } | null;
    /** Bank's balance minus the account's balance on that day (0 = they agree); null without a balance. */
    difference: number | null;
    importId: string | null;
  }[];
}

const day = z.string().refine(isValidDay);
const cents = z.number().int().min(-1e13).max(1e13);
const text = z.string().transform((s) => s.trim().slice(0, 2000));

/** What the source answers (checked, as it is another program). */
export const bookingSourceBanksSchema = z
  .array(
    z.object({
      id: z.string().regex(/^[\w-]{1,50}$/),
      name: z.string().max(200),
      prompt: z.string().max(100).default("PIN"),
      locked: z.boolean().default(false),
      lastFetch: z.string().max(40).nullable().default(null),
      accounts: z.array(z.object({ id: z.string().max(100), name: z.string().max(200), iban: z.string().max(50).nullable().default(null) })).max(100),
    }),
  )
  .max(50);
export const bookingSourceStartedSchema = z.object({ id: z.string().regex(/^[\w-]{1,100}$/) });
export const bookingSourceJobSchema = z.object({
  bank: z.string().max(50),
  state: z.enum(["running", "waiting_approval", "done", "failed"]),
  error: z.string().max(100).nullable().default(null),
  accounts: z
    .array(
      z.object({
        id: z.string().max(100),
        balance: z.object({ amount: cents, date: day }).nullable(),
        bookings: z.array(z.object({ date: day, amount: cents, counterparty: text, counterpartyIban: z.string().max(50).nullable().default(null), purpose: text })).max(20_000),
      }),
    )
    .max(100)
    .nullable()
    .default(null),
});

/** `format` of the imports made from a booking source. */
export const SOURCE_FORMAT = "source";
