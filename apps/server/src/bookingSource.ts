import { budgetAccount, budgetBooking, user, userSetting, type Db } from "@trackalizer/db";
import {
  bookingSourceBanksSchema,
  bookingSourceJobSchema,
  bookingSourceStartedSchema,
  importKeys,
  type BookingSourceBankDto,
  type BookingSourceFetchDto,
  type BookingSourceImportDto,
  type BookingSourceSettingsDto,
  type bookingSourceSettingsInputSchema,
  SOURCE_FORMAT,
} from "@trackalizer/shared";
import { and, eq, inArray, lte, max, sql } from "drizzle-orm";
import type { z } from "zod";
import { OutboundError, safeFetch } from "./network.ts";
import { addBookings, freshBookings } from "./routes/budget.ts";
import { serverToday } from "./routes/goals.ts";
import type { SecretBox } from "./secrets.ts";

const KEY = "bookingSource";
const TIMEOUT_MS = 15_000;
const MAX_JSON_BYTES = 20 * 1024 * 1024;
/** Every fetch reaches back that far before the last booking, so late entries are caught. */
const OVERLAP_DAYS = 30;
/** The first fetch of an account without bookings. */
const FIRST_DAYS = 89;

type Stored = { url: string | null; token?: string };
type Job = z.output<typeof bookingSourceJobSchema>;

/** Errors of a fetch and of the request for it that the UI has a text for. */
const SOURCE_ERRORS = new Set([
  "pin_rejected", "approval_timeout", "cancelled", "timeout", "bank_error", "bank_unreachable", "unexpected_question", "unreadable_answer",
  "invalid_secret", "secret_backslash", "busy", "bank_locked",
]);
const errorCode = (code: unknown) => `booking_source_${typeof code === "string" && SOURCE_ERRORS.has(code) ? code : "failed"}`;

export class BookingSourceError extends Error {
  code: string;
  status: 400 | 404 | 409 | 422 | 502;
  constructor(code: string, status: BookingSourceError["status"] = 502) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const plainIban = (iban: string | null) => iban?.replace(/\s/g, "").toUpperCase() || null;

/**
 * The user's external booking source: address and token (encrypted), its banks with the accounts
 * they belong to (same IBAN), fetches and taking over their bookings. The PIN of a fetch is passed
 * on in the request body and kept nowhere.
 */
export class BookingSourceService {
  #db: Db;
  #secrets: SecretBox;
  #fetch: typeof fetch | undefined;
  #afterImport: ((me: string) => Promise<void>) | undefined;

  /** `afterImport` runs once new bookings are in. */
  constructor(db: Db, secrets: SecretBox, fetchImpl?: typeof fetch, afterImport?: (me: string) => Promise<void>) {
    this.#afterImport = afterImport;
    this.#db = db;
    this.#secrets = secrets;
    this.#fetch = fetchImpl;
  }

  #load(me: string): Stored {
    const raw = this.#db.select().from(userSetting).where(and(eq(userSetting.userId, me), eq(userSetting.key, KEY))).get()?.value as { url?: unknown; token?: unknown } | undefined;
    return { url: typeof raw?.url === "string" ? raw.url : null, token: typeof raw?.token === "string" ? raw.token : undefined };
  }

  settings(me: string): BookingSourceSettingsDto {
    const stored = this.#load(me);
    const token = stored.token ? this.#secrets.decrypt(stored.token) : null;
    return { url: stored.url, hasToken: token !== null, tokenHint: token ? `…${token.slice(-4)}` : null };
  }

  /** Saves the settings; a new origin needs a new token – the stored one is only sent where it was entered for. */
  save(me: string, input: z.output<typeof bookingSourceSettingsInputSchema>): BookingSourceSettingsDto {
    const previous = this.#load(me);
    const origin = (url: string | null) => (url ? new URL(url).origin : null);
    if (input.token === undefined && previous.token && input.url && origin(input.url) !== origin(previous.url)) throw new BookingSourceError("booking_source_token_required", 400);
    const value: Stored = { url: input.url, token: input.token === undefined ? previous.token : input.token === null ? undefined : this.#secrets.encrypt(input.token) };
    this.#db.insert(userSetting).values({ userId: me, key: KEY, value }).onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } }).run();
    return this.settings(me);
  }

  /** A call to the source; admins may use an address in the local network, others public ones only. */
  async #call(me: string, method: string, path: string, body?: unknown): Promise<unknown> {
    const stored = this.#load(me);
    const token = stored.token ? this.#secrets.decrypt(stored.token) : null;
    if (!stored.url || !token) throw new BookingSourceError("booking_source_not_configured", 409);
    const admin = this.#db.select({ role: user.role }).from(user).where(eq(user.id, me)).get()?.role === "admin";
    let res: Response;
    let data: unknown;
    try {
      res = await safeFetch(
        `${stored.url}/v1${path}`,
        {
          method,
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
        // No redirects: the body may hold a PIN
        { allow: admin ? "local" : "public", maxBytes: MAX_JSON_BYTES, maxRedirects: 0, fetch: this.#fetch },
      );
      const answer = await res.text();
      data = answer ? JSON.parse(answer) : null;
    } catch (err) {
      // Never pass on the error itself: it could quote the request
      if (err instanceof OutboundError && err.code === "address_not_allowed") throw new BookingSourceError("booking_source_address_not_allowed", 422);
      throw new BookingSourceError("booking_source_unreachable");
    }
    if (res.ok) return data;
    if (res.status === 401 || res.status === 403) throw new BookingSourceError("booking_source_invalid_token");
    if (res.status === 404) throw new BookingSourceError("booking_source_fetch_gone", 404);
    const code = errorCode((data as { error?: unknown } | null)?.error);
    throw new BookingSourceError(code, code === "booking_source_failed" ? 502 : res.status === 400 ? 400 : 409);
  }

  #read<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new BookingSourceError("booking_source_unreadable_answer");
    return parsed.data;
  }

  /** The source's banks and which of the user's accounts they feed. */
  async banks(me: string): Promise<BookingSourceBankDto[]> {
    const banks = this.#read(bookingSourceBanksSchema, await this.#call(me, "GET", "/accounts"));
    const own = new Map(
      this.#db.select({ id: budgetAccount.id, iban: budgetAccount.iban }).from(budgetAccount).where(eq(budgetAccount.userId, me)).all().flatMap((a) => (a.iban ? [[plainIban(a.iban), a.id] as const] : [])),
    );
    return banks.map((b) => ({ ...b, accounts: b.accounts.map((a) => ({ ...a, accountId: (a.iban && own.get(plainIban(a.iban))) || null })) }));
  }

  /** Starts a fetch at a bank, from 30 days before the accounts' last bookings. */
  async start(me: string, bankId: string, secret: string): Promise<{ id: string }> {
    const bank = (await this.banks(me)).find((b) => b.id === bankId);
    const ids = bank?.accounts.flatMap((a) => a.accountId ?? []) ?? [];
    if (!ids.length) throw new BookingSourceError("booking_source_no_account", 409);
    const today = serverToday();
    const last = new Map(
      this.#db.select({ id: budgetBooking.accountId, day: max(budgetBooking.date) }).from(budgetBooking).where(and(inArray(budgetBooking.accountId, ids), lte(budgetBooking.date, today))).groupBy(budgetBooking.accountId).all().map((r) => [r.id, r.day]),
    );
    const from = ids.map((id) => (last.get(id) ? addDays(last.get(id)!, -OVERLAP_DAYS) : addDays(today, -FIRST_DAYS))).sort()[0]!;
    return this.#read(bookingSourceStartedSchema, await this.#call(me, "POST", "/fetches", { bank: bankId, from, secret }));
  }

  async #job(me: string, id: string): Promise<Job> {
    return this.#read(bookingSourceJobSchema, await this.#call(me, "GET", `/fetches/${encodeURIComponent(id)}`));
  }

  async state(me: string, id: string): Promise<BookingSourceFetchDto> {
    const job = await this.#job(me, id);
    return { state: job.state, error: job.state === "failed" ? errorCode(job.error) : null };
  }

  /** Cancels a running fetch or drops a finished one. */
  async cancel(me: string, id: string): Promise<void> {
    await this.#call(me, "DELETE", `/fetches/${encodeURIComponent(id)}`);
  }

  /** Adds a finished fetch's new bookings to the accounts and compares the balances. Safe to repeat. */
  async take(me: string, id: string): Promise<BookingSourceImportDto> {
    const job = await this.#job(me, id);
    if (job.state !== "done" || !job.accounts) throw new BookingSourceError("booking_source_not_done", 409);
    const bank = (await this.banks(me)).find((b) => b.id === job.bank);
    const accounts: BookingSourceImportDto["accounts"] = [];
    for (const fetched of job.accounts) {
      const accountId = bank?.accounts.find((a) => a.id === fetched.id)?.accountId;
      const account = accountId ? this.#db.select().from(budgetAccount).where(and(eq(budgetAccount.id, accountId), eq(budgetAccount.userId, me))).get() : undefined;
      if (!account) continue;
      // Entries over 0.00 are left out, as in the CSV import
      const bookings = importKeys(fetched.bookings.filter((b) => b.amount !== 0).map((b) => ({ ...b, counterpartyIban: plainIban(b.counterpartyIban), transfer: false })));
      const fresh = freshBookings(this.#db, account.id, bookings, true);
      const empty = !this.#db.select({ id: budgetBooking.id }).from(budgetBooking).where(eq(budgetBooking.accountId, account.id)).limit(1).get();
      // First bookings of an account without an opening balance: it follows from the bank's balance
      const opening = empty && account.openingBalance === 0 && fetched.balance ? fetched.balance.amount - bookings.filter((b) => b.date <= fetched.balance!.date).reduce((s, b) => s + b.amount, 0) : null;
      const importId = fresh.length
        ? addBookings(this.#db, me, account.id, fresh, { fileName: bank!.name, format: SOURCE_FORMAT, skipped: bookings.length - fresh.length, account: opening === null ? undefined : { openingBalance: opening } })
        : null;
      accounts.push({
        accountId: account.id,
        name: account.name,
        added: fresh.length,
        duplicates: bookings.length - fresh.length,
        balance: fetched.balance,
        difference: fetched.balance ? fetched.balance.amount - this.#balanceOn(account.id, fetched.balance.date) : null,
        importId,
      });
    }
    // The source forgets it by itself soon; this only speeds that up
    await this.cancel(me, id).catch(() => undefined);
    if (accounts.some((a) => a.added)) await this.#afterImport?.(me);
    return { accounts };
  }

  #balanceOn(accountId: string, day: string): number {
    const opening = this.#db.select({ o: budgetAccount.openingBalance }).from(budgetAccount).where(eq(budgetAccount.id, accountId)).get()!.o;
    const sum = this.#db.select({ s: sql<number>`coalesce(sum(${budgetBooking.amount}), 0)` }).from(budgetBooking).where(and(eq(budgetBooking.accountId, accountId), lte(budgetBooking.date, day))).get()!.s;
    return opening + sum;
  }
}
