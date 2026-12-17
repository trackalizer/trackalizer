import { matchContracts } from "./contracts.ts";
import { budgetAccount, budgetBooking, budgetImport, type Db } from "@trackalizer/db";
import { ibanAccountNumber, type BankStatementImportDto, type BankStatementReadDto, type BankStatementsDto, type bankStatementImportSchema } from "@trackalizer/shared";
import { and, asc, between, eq, inArray, isNull, like, not, or } from "drizzle-orm";
import type { z } from "zod";
import type { AiService } from "./ai.ts";
import type { PaperlessService } from "./paperless.ts";
import { matchBookings } from "./bookingMatch.ts";
import { applyRules } from "./routes/budget.ts";

/**
 * Older bookings of an account from its bank statements in Paperless-ngx (read by the AI): only
 * the time before the account's first booking that was not read from a statement, only
 * statements that name the account in their head and whose balances add up, a booking the account
 * already has (same day and amount) not again. Key "paperless:<document>:<day>:<amount>:<n>".
 */

const KEY_PREFIX = "paperless:";
/** Statements are created a few weeks after their last booking. */
const LATE_DAYS = 45;
/** A booking that many days off with the same amount counts as already there (another reading of the same booking). */
const NEAR_DAYS = 3;

export class StatementError extends Error {
  code: "not_found" | "statement_unbalanced" | "statement_other_account";
  constructor(code: StatementError["code"]) {
    super(code);
    this.code = code;
  }
}

const ownAccount = (db: Db, me: string, id: string) => db.select().from(budgetAccount).where(and(eq(budgetAccount.id, id), eq(budgetAccount.userId, me))).get();

/** The first booking of the account not read from a statement: bookings before it are missing. */
function cutoff(db: Db, accountId: string): string | null {
  return (
    db
      .select({ date: budgetBooking.date })
      .from(budgetBooking)
      .where(and(eq(budgetBooking.accountId, accountId), or(isNull(budgetBooking.importKey), not(like(budgetBooking.importKey, `${KEY_PREFIX}%`)))))
      .orderBy(asc(budgetBooking.date))
      .limit(1)
      .get()?.date ?? null
  );
}

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Keys of the bookings (same day and amount numbered in order). */
function keys(documentId: number, bookings: { date: string; amount: number }[]): string[] {
  const seen = new Map<string, number>();
  return bookings.map((b) => {
    const base = `${KEY_PREFIX}${documentId}:${b.date}:${b.amount}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}:${n}`;
  });
}

/**
 * Which of a statement's bookings are new: before the cutoff, and not matched by a booking the
 * account already has with the same amount on the same day – or, when the statement is a copy of
 * one taken over (at least half of its bookings there already), up to three days off (read with
 * another day). Statements filed twice or overlapping add nothing twice.
 */
function freshFlags(db: Db, accountId: string, bookings: { date: string; amount: number }[], before: string | null): boolean[] {
  if (!bookings.length) return [];
  const dates = bookings.map((b) => b.date).sort();
  // The account's bookings around the statement's days, each usable once
  const existing = db
    .select({ date: budgetBooking.date, amount: budgetBooking.amount })
    .from(budgetBooking)
    .where(and(eq(budgetBooking.accountId, accountId), between(budgetBooking.date, addDays(dates[0]!, -NEAR_DAYS), addDays(dates[dates.length - 1]!, NEAR_DAYS))))
    .all()
    .map((b) => ({ ...b, used: false }));
  const fresh = bookings.map((b) => !(before && b.date >= before));
  const candidates = fresh.filter(Boolean).length;
  const match = (near: number) => {
    let found = 0;
    bookings.forEach((b, i) => {
      if (!fresh[i]) return;
      const e = existing.find((x) => !x.used && x.amount === b.amount && Math.abs(Date.parse(x.date) - Date.parse(b.date)) <= near * 86_400_000);
      if (e) {
        e.used = true;
        fresh[i] = false;
        found++;
      }
    });
    return found;
  };
  // The same day and amount; then, for a copy of a statement taken over (at least half of it
  // there already), the same amount a few days off – the copy read with another day (value day,
  // the day in the purpose). A following statement sharing a few bookings at its edge does not
  // qualify, so a monthly debit two days after last month's stays.
  const exact = match(0);
  if (candidates && exact * 2 >= candidates) match(NEAR_DAYS);
  return fresh;
}

/**
 * Money between the user's own accounts: the counterparty's IBAN is one of them, or – old
 * statements print none – the counterparty is a name that bookings to or from the user's own
 * IBANs carry (the account holder, e.g. "Max Mustermann").
 */
function ownTransfers(db: Db, me: string, accountId: string): (b: { counterparty: string; counterpartyIban: string | null }) => boolean {
  const own = db.select({ id: budgetAccount.id, iban: budgetAccount.iban }).from(budgetAccount).where(eq(budgetAccount.userId, me)).all();
  const ibans = new Set(own.filter((a) => a.id !== accountId && a.iban).map((a) => a.iban!));
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const names = new Set(
    ibans.size
      ? db
          .select({ counterparty: budgetBooking.counterparty })
          .from(budgetBooking)
          .where(and(inArray(budgetBooking.accountId, own.map((a) => a.id)), inArray(budgetBooking.counterpartyIban, [...ibans, ...own.flatMap((a) => (a.iban ? [a.iban] : []))])))
          .all()
          .map((b) => norm(b.counterparty))
          .filter(Boolean)
      : [],
  );
  return (b) => (b.counterpartyIban ? ibans.has(b.counterpartyIban) : names.has(norm(b.counterparty)));
}

/**
 * Whether a statement is the account's: its number or IBAN in the head, before the bookings – a
 * transfer to the account on another account's statement names it further down.
 */
const HEAD_CHARS = 600;
function namesAccount(text: string, iban: string | null): boolean {
  const number = ibanAccountNumber(iban);
  const head = text.slice(0, HEAD_CHARS).replace(/\s/g, "");
  return (!!number && head.includes(number)) || (!!iban && head.toUpperCase().includes(iban));
}

/** The account's statements in Paperless (by its account number) that may cover the missing time. */
export async function listBankStatements(db: Db, paperless: PaperlessService, me: string, accountId: string): Promise<BankStatementsDto> {
  const account = ownAccount(db, me, accountId);
  if (!account) throw new StatementError("not_found");
  const before = cutoff(db, account.id);
  const accountNumber = ibanAccountNumber(account.iban);
  if (!accountNumber) return { before, accountNumber, documents: [] };
  const docs = await paperless.allDocuments(me, { content__icontains: accountNumber });
  // Taken over: an import names the document (also one that added nothing), or – older imports –
  // a booking's key does
  const imported = new Set([
    ...db
      .select({ key: budgetBooking.importKey })
      .from(budgetBooking)
      .where(and(eq(budgetBooking.accountId, account.id), like(budgetBooking.importKey, `${KEY_PREFIX}%`)))
      .all()
      .map((b) => Number(b.key!.split(":")[1])),
    ...db
      .select({ id: budgetImport.documentId })
      .from(budgetImport)
      .where(and(eq(budgetImport.accountId, account.id), eq(budgetImport.format, "paperless")))
      .all()
      .flatMap((i) => (i.id === null ? [] : [i.id])),
  ]);
  const documents = docs
    .filter((d) => /kontoauszug/i.test(`${d.title}\n${d.content.slice(0, 3000)}`) && !/depotauszug|ertragsabrechnung|wertpapier abrechnung/i.test(`${d.title}\n${d.content.slice(0, 600)}`))
    .filter((d) => namesAccount(d.content, account.iban))
    .filter((d) => !before || d.created <= addDays(before, LATE_DAYS))
    .sort((a, b) => b.created.localeCompare(a.created) || b.id - a.id)
    .map((d) => ({ documentId: d.id, title: d.title, created: d.created, imported: imported.has(d.id) }));
  return { before, accountNumber, documents };
}

/** Reads one statement with the AI: its bookings, balances, the check, and which bookings would be new. */
export async function readBankStatement(db: Db, paperless: PaperlessService, ai: AiService, me: string, accountId: string, documentId: number): Promise<BankStatementReadDto> {
  const account = ownAccount(db, me, accountId);
  if (!account) throw new StatementError("not_found");
  // The account is checked on the statement's own head (Paperless' text), not on what the AI read
  const doc = await paperless.document(me, documentId);
  if (!namesAccount(doc.content, account.iban)) throw new StatementError("statement_other_account");
  const pdf = await paperless.pdf(me, documentId);
  const read = await ai.readBankStatement(me, pdf ? { pdf } : { text: doc.content });
  const sum = read.bookings.reduce((s, b) => s + b.amount, 0);
  const fresh = freshFlags(db, account.id, read.bookings, cutoff(db, account.id));
  return {
    documentId,
    openingBalance: read.openingBalance,
    closingBalance: read.closingBalance,
    sum,
    balanced: read.openingBalance + sum === read.closingBalance,
    bookings: read.bookings.map((b, i) => ({ ...b, fresh: fresh[i]! })),
  };
}

/**
 * Adds a statement's bookings (as read, checked again) before the account's first other booking
 * and moves the opening balance back by them; the import can be removed like a CSV import.
 */
export function importBankStatement(db: Db, me: string, accountId: string, input: z.output<typeof bankStatementImportSchema>, title: string): BankStatementImportDto {
  const account = ownAccount(db, me, accountId);
  if (!account) throw new StatementError("not_found");
  const sum = input.bookings.reduce((s, b) => s + b.amount, 0);
  if (input.openingBalance + sum !== input.closingBalance) throw new StatementError("statement_unbalanced");
  const flags = freshFlags(db, account.id, input.bookings, cutoff(db, account.id));
  const k = keys(input.documentId, input.bookings);
  const fresh = input.bookings.map((b, i) => ({ ...b, key: k[i]! })).filter((_, i) => flags[i]);
  const values = { accountId: account.id, fileName: title.slice(0, 200), format: "paperless", added: fresh.length, skipped: input.bookings.length - fresh.length, documentId: input.documentId };
  if (!fresh.length) {
    // Nothing new (a copy of a statement taken over): still noted, so it counts as done
    const imp = db.insert(budgetImport).values(values).returning({ id: budgetImport.id }).get();
    return { added: 0, importId: imp.id, openingBalance: account.openingBalance };
  }
  const added = fresh.reduce((s, b) => s + b.amount, 0);
  const isOwnTransfer = ownTransfers(db, me, account.id);
  const importId = db.transaction((tx) => {
    const imp = tx
      .insert(budgetImport)
      .values(values)
      .returning({ id: budgetImport.id })
      .get();
    tx.insert(budgetBooking)
      .values(
        fresh.map((b) => {
          const transfer = isOwnTransfer(b);
          // Money between own accounts is a fact, not a rule's guess
          return { accountId: account.id, date: b.date, amount: b.amount, counterparty: b.counterparty, counterpartyIban: b.counterpartyIban, purpose: b.purpose, transfer, categorySource: transfer ? "manual" : null, importId: imp.id, importKey: b.key };
        }),
      )
      .run();
    tx.update(budgetAccount).set({ openingBalance: account.openingBalance - added }).where(eq(budgetAccount.id, account.id)).run();
    return imp.id;
  });
  applyRules(db, me, db.select({ id: budgetBooking.id }).from(budgetBooking).where(eq(budgetBooking.importId, importId)).all().map((b) => b.id));
  matchContracts(db, me);
  matchBookings(db, me);
  return { added: fresh.length, importId, openingBalance: account.openingBalance - added };
}
