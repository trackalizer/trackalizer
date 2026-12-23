import { z } from "zod";
import { isValidDay } from "./calendar.ts";

/*
 * Household budget: accounts and bookings per user, categories shared by the household, rules per
 * user. Amounts are integer cents, signed: negative = money out.
 */

/** Also the order of the groups in account lists. "instant" = Tagesgeld, "savings" = other savings (Festgeld …). */
export const BUDGET_ACCOUNT_KINDS = ["giro", "instant", "savings", "broker", "credit", "paypal", "cash", "other"] as const;
export type BudgetAccountKind = (typeof BUDGET_ACCOUNT_KINDS)[number];

/** Built-in categories (seeded by the migration with ids `preset-<key>`), top level → children. */
export const BUDGET_PRESETS = {
  housing: ["rent", "utilities", "internet_phone", "household", "household_help"],
  food: ["groceries", "restaurants"],
  mobility: ["fuel", "car", "public_transport"],
  health: ["pharmacy", "drugstore"],
  shopping: ["clothing", "electronics", "other_shopping"],
  leisure: ["hobbies", "travel", "subscriptions", "sports"],
  insurance: [],
  finance: ["fees", "taxes", "savings"],
  income: ["salary", "refunds", "other_income"],
  other: ["gifts", "misc"],
} as const satisfies Record<string, readonly string[]>;
export type BudgetPresetTop = keyof typeof BUDGET_PRESETS;
export type BudgetPreset = BudgetPresetTop | (typeof BUDGET_PRESETS)[BudgetPresetTop][number];

export const BUDGET_DIRECTIONS = ["any", "out", "in"] as const;
export type BudgetDirection = (typeof BUDGET_DIRECTIONS)[number];

const MAX_CENTS = 1_000_000_000;
const day = z.string().refine(isValidDay, { message: "invalid_date" });
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: "invalid_input" });
const cents = z.number().int().min(-MAX_CENTS).max(MAX_CENTS);

/** "DE12 3456 …" → "DE123456…"; empty → null. */
export const normalizeIban = (iban: string | null | undefined) => {
  const s = (iban ?? "").replace(/\s+/g, "").toUpperCase();
  return s ? s : null;
};

export const budgetAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(BUDGET_ACCOUNT_KINDS).default("giro"),
  iban: z.string().trim().max(40).nullable().default(null).transform(normalizeIban),
  openingBalance: cents.default(0),
  archived: z.boolean().default(false),
});
export type BudgetAccountInput = z.input<typeof budgetAccountInputSchema>;

/** `parentId` moves the category: a top category (or null = a top category of its own); left out = stays. */
export const budgetCategoryUpdateSchema = z.object({
  name: z.string().trim().max(60).nullable(),
  neutral: z.boolean().optional(),
  parentId: z.string().min(1).nullable().optional(),
});

/** Accounts grouped by kind in the order of `BUDGET_ACCOUNT_KINDS`, with the balance per group. */
export function accountsByKind<A extends { kind: BudgetAccountKind; balance: number }>(accounts: A[]): { kind: BudgetAccountKind; accounts: A[]; balance: number }[] {
  return BUDGET_ACCOUNT_KINDS.map((kind) => {
    const list = accounts.filter((a) => a.kind === kind);
    return { kind, accounts: list, balance: list.reduce((s, a) => s + a.balance, 0) };
  }).filter((g) => g.accounts.length > 0);
}

/** Account kinds whose transfers out count as invested (the others are where the money goes). */
export const EVERYDAY_ACCOUNT_KINDS: readonly BudgetAccountKind[] = ["giro", "credit", "paypal", "cash", "other"];

export const budgetCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  parentId: z.string().min(1).nullable().default(null),
});

export const budgetSplitSchema = z
  .object({
    categoryId: z.string().min(1).nullable(),
    /** The part is a transfer between own accounts (then without category). */
    transfer: z.boolean().default(false),
    amount: cents.refine((n) => n !== 0, { message: "required" }),
    note: z.string().trim().max(200).default(""),
  })
  .refine((p) => !(p.transfer && p.categoryId), { message: "invalid_input" });

const bookingFields = {
  date: day,
  amount: cents.refine((n) => n !== 0, { message: "required" }),
  counterparty: z.string().trim().max(200).default(""),
  purpose: z.string().trim().max(500).default(""),
  categoryId: z.string().min(1).nullable().default(null),
  transfer: z.boolean().default(false),
  note: z.string().trim().max(1000).default(""),
  /** Empty = not split; else at least two parts adding up to the amount. */
  splits: z.array(budgetSplitSchema).max(30).default([]),
};

const splitsAddUp = (b: { amount?: number; splits?: { amount: number }[] }, ctx: z.RefinementCtx) => {
  if (!b.splits?.length || b.amount === undefined) return;
  if (b.splits.length < 2) ctx.addIssue({ code: "custom", path: ["splits"], message: "invalid_input" });
  if (b.splits.reduce((a, s) => a + s.amount, 0) !== b.amount) ctx.addIssue({ code: "custom", path: ["splits"], message: "split_sum" });
};

export const budgetBookingInputSchema = z.object({ accountId: z.string().min(1), ...bookingFields }).superRefine(splitsAddUp);
export type BudgetBookingInput = z.input<typeof budgetBookingInputSchema>;

/** Changing a booking: imported ones keep date, amount and texts (only category, transfer, note, splits). */
export const budgetBookingUpdateSchema = z
  .object({
    date: bookingFields.date.optional(),
    amount: bookingFields.amount.optional(),
    counterparty: z.string().trim().max(200).optional(),
    purpose: z.string().trim().max(500).optional(),
    categoryId: z.string().min(1).nullable().optional(),
    transfer: z.boolean().optional(),
    note: z.string().trim().max(1000).optional(),
    splits: z.array(budgetSplitSchema).max(30).optional(),
  })
  .superRefine((b, ctx) => {
    if (b.splits?.length === 1) ctx.addIssue({ code: "custom", path: ["splits"], message: "invalid_input" });
  });
export type BudgetBookingUpdate = z.input<typeof budgetBookingUpdateSchema>;

const ruleText = z
  .string()
  .trim()
  .max(100)
  .refine((t) => t === "" || t.length >= 2, { message: "too_short" })
  .default("");
const ruleAmount = z.number().int().min(0).max(MAX_CENTS).nullable().default(null);

/** A rule: all its conditions must hold; at least one text or amount condition. */
export const budgetRuleInputSchema = z
  .object({
    /** In counterparty or purpose. */
    text: ruleText,
    counterpartyText: ruleText,
    purposeText: ruleText,
    /** Amount range in cents without sign. */
    amountMin: ruleAmount,
    amountMax: ruleAmount,
    direction: z.enum(BUDGET_DIRECTIONS).default("any"),
    accountId: z.string().min(1).nullable().default(null),
    categoryId: z.string().min(1).nullable().default(null),
    transfer: z.boolean().default(false),
  })
  .refine((r) => r.transfer !== !!r.categoryId, { message: "invalid_input" })
  .refine((r) => !!(r.text || r.counterpartyText || r.purposeText) || r.amountMin !== null || r.amountMax !== null, { message: "rule_empty" })
  .refine((r) => r.amountMin === null || r.amountMax === null || r.amountMin <= r.amountMax, { message: "invalid_input" });
export type BudgetRuleInput = z.input<typeof budgetRuleInputSchema>;

const quarterSchema = z.string().regex(/^\d{4}-Q[1-4]$/, { message: "invalid_input" });
const yearSchema = z.string().regex(/^\d{4}$/, { message: "invalid_input" });

export const budgetBookingQuerySchema = z.object({
  /** One of month, quarter ("2026-Q4") or year; none = all bookings. */
  month: monthSchema.optional(),
  quarter: quarterSchema.optional(),
  year: yearSchema.optional(),
  accountId: z.string().min(1).optional(),
  /** A category: bookings (or split parts) in it or its subcategories; "none" = not categorised, "invested" = what `BudgetPeriodDto.invested` sums. */
  categoryId: z.string().min(1).optional(),
  q: z.string().trim().max(100).optional(),
  /** A contract: bookings linked to it, also through a split part. */
  contractId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
});

export const budgetMonthQuerySchema = z.object({ month: monthSchema, /** Length of `history`, this month included. */ months: z.coerce.number().int().min(1).max(24).default(6) });

/** A period for sums: one month, quarter ("2026-Q4") or calendar year. */
export const budgetPeriodQuerySchema = z.union([
  z.object({ month: monthSchema }),
  z.object({ quarter: quarterSchema }),
  z.object({ year: yearSchema }),
]);
export type BudgetPeriod = { month: string } | { quarter: string } | { year: string };
export type BudgetSpan = "month" | "quarter" | "year";

/** The period of a span around a month: the month itself, its quarter or its year. */
export function budgetPeriod(span: BudgetSpan, month: string): BudgetPeriod {
  if (span === "year") return { year: month.slice(0, 4) };
  if (span === "quarter") return { quarter: `${month.slice(0, 4)}-Q${Math.ceil(Number(month.slice(5, 7)) / 3)}` };
  return { month };
}

/** First and last day of a period. */
export function periodDays(p: BudgetPeriod): [string, string] {
  if ("year" in p) return [`${p.year}-01-01`, `${p.year}-12-31`];
  if ("quarter" in p) {
    const first = `${p.quarter.slice(0, 4)}-${String((Number(p.quarter.slice(6)) - 1) * 3 + 1).padStart(2, "0")}`;
    return [`${first}-01`, monthEnd(shiftMonth(first, 2))];
  }
  return [`${p.month}-01`, monthEnd(p.month)];
}

/** The period as a query string for `GET /budget/period`. */
export const periodQuery = (p: BudgetPeriod) => ("year" in p ? `year=${p.year}` : "quarter" in p ? `quarter=${p.quarter}` : `month=${p.month}`);

/** Income, expenses and sums per category of a period (without transfers and neutral categories). */
export interface BudgetPeriodDto {
  from: string;
  to: string;
  income: number;
  expenses: number;
  /**
   * Money moved out of the everyday accounts by transfers (into a depot, savings, …; positive), net:
   * transfers between two everyday accounts cancel out, money taken back reduces it. Cash-back at a till is no investment (left out without a cash account).
   */
  invested: number;
  categories: { categoryId: string | null; amount: number; count: number }[];
}

// ---------- DTOs ----------

export interface BudgetAccountDto {
  id: string;
  name: string;
  kind: BudgetAccountKind;
  iban: string | null;
  openingBalance: number;
  /** Opening balance plus all bookings. */
  balance: number;
  bookings: number;
  lastDate: string | null;
  csvFormat: string | null;
  archived: boolean;
}

export interface BudgetCategoryDto {
  id: string;
  parentId: string | null;
  /** Own name; null = the preset's translated name. */
  name: string | null;
  preset: BudgetPreset | null;
  /** Not in the evaluation (neither income nor expense), e.g. loans; subcategories inherit it. */
  neutral: boolean;
  position: number;
}

export interface BudgetSplitDto {
  categoryId: string | null;
  transfer: boolean;
  amount: number;
  note: string;
  /** The contract this part pays (found by matching; only in answers, and only when set). */
  contract?: { id: string; name: string } | null;
}

export interface BudgetBookingDto {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  counterparty: string;
  counterpartyIban: string | null;
  purpose: string;
  categoryId: string | null;
  /**
   * "receipt": split by the linked receipts' lines; "fuel": from a linked fuel stop; "inventory":
   * the budget category of the inventory item it paid for – neither rules
   * nor links override "manual".
   */
  categorySource: "rule" | "manual" | "receipt" | "fuel" | "inventory" | null;
  transfer: boolean;
  note: string;
  splits: BudgetSplitDto[];
  /** Set for imported bookings (date, amount and texts are then fixed). */
  importId: string | null;
  /** Receipts paid by it. */
  receipts: { id: string; shopName: string; date: string; total: number }[];
  /** Fuel stops or charging paid by it. */
  fuelStops: { id: string; vehicleId: string; vehicleName: string; date: string; kind: "fuel" | "charging"; quantity: number | null }[];
  /** Inventory items it paid for. */
  inventory: { id: string; name: string }[];
  /** The contract it pays; `contractSource` "manual" = linked or unlinked by hand (matching leaves it alone). */
  contract: { id: string; name: string } | null;
  contractSource: "match" | "manual" | null;
}

export interface BudgetRuleDto {
  id: string;
  /** Conditions (lower case texts, "" = none; amounts in cents without sign, null = open). */
  text: string;
  counterpartyText: string;
  purposeText: string;
  amountMin: number | null;
  amountMax: number | null;
  direction: BudgetDirection;
  accountId: string | null;
  categoryId: string | null;
  transfer: boolean;
  position: number;
  /** Bookings it currently categorises. */
  matches: number;
}

/** Uncategorised bookings grouped by the rule text that would catch them. */
export interface BudgetRuleSuggestionDto {
  /** Suggested rule text (see `suggestRuleText`). */
  text: string;
  count: number;
  /** Sum in cents. */
  amount: number;
  /** "out"/"in" when all bookings go one way, else "any". */
  direction: BudgetDirection;
  /** Up to three different counterparties in the group. */
  counterparties: string[];
  /** Purpose of the newest booking. */
  example: string;
  /** Looks like cash from a machine (GAA, Geldautomat): a transfer to a cash account. */
  cash: boolean;
}

/** The fee category: a securities order's fee is split off into it. */
export const FEE_CATEGORY_ID = "preset-fees";

const decimal = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

/**
 * The fee in a securities order booked on the giro account (DKB and others: "… Preis 128,34 EUR
 * Stück 0,7792"): the amount minus price × shares, in cents (> 0), or null when the purpose has no
 * price or the difference is no plausible fee. Savings plans invest round sums, so a value within
 * two cents of a whole euro is taken as that sum (the shares are rounded to four places).
 */
export function securitiesFee(b: { amount: number; purpose: string }): number | null {
  const m = /Preis\s+([\d.,]+)\s+EUR\s+St(?:ü|ue|u)ck\s+([\d.,]+)/i.exec(b.purpose);
  if (!m) return null;
  let value = Math.round(decimal(m[1]!) * decimal(m[2]!) * 100);
  if (!Number.isFinite(value) || value <= 0) return null;
  const euros = Math.round(value / 100) * 100;
  if (Math.abs(value - euros) <= 2) value = euros;
  // Buying costs value + fee, selling brings value − fee
  const fee = b.amount < 0 ? -b.amount - value : value - b.amount;
  return fee > 0 && fee <= Math.max(2500, value * 0.05) ? fee : null;
}

/** The parts of a booking for sums: its splits, or the whole booking as one part. */
export const bookingParts = (b: { amount: number; categoryId: string | null; transfer: boolean; splits: BudgetSplitDto[] }) =>
  b.splits.length ? b.splits : [{ categoryId: b.categoryId, transfer: b.transfer, amount: b.amount, note: "" }];

/** Groups uncategorised bookings for rule suggestions, the most frequent first. */
export function ruleSuggestions(bookings: { amount: number; counterparty: string; purpose: string }[], limit = 30): BudgetRuleSuggestionDto[] {
  const groups = new Map<string, BudgetRuleSuggestionDto>();
  for (const b of bookings) {
    // Cash machine withdrawals form their own group, caught by the machine's marker in the purpose
    const cash = /\b(gaa|geldautomat|bargeldauszahlung|atm)\b/i.exec(b.purpose)?.[1];
    const text = cash ?? suggestRuleText(b);
    if (text.length < 2) continue;
    const key = text.toLocaleLowerCase("de");
    const g = groups.get(key) ?? { text, count: 0, amount: 0, direction: b.amount < 0 ? "out" : "in", counterparties: [], example: b.purpose, cash: false };
    g.count++;
    g.amount += b.amount;
    if (g.direction !== (b.amount < 0 ? "out" : "in")) g.direction = "any";
    const who = payee(b) === b.counterparty ? b.counterparty : `${payee(b)} (${b.counterparty.split(/\s+/)[0]})`;
    if (who && g.counterparties.length < 3 && !g.counterparties.includes(who)) g.counterparties.push(who);
    if (cash) g.cash = true;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || Math.abs(b.amount) - Math.abs(a.amount)).slice(0, limit);
}

export interface BudgetImportDto {
  id: string;
  accountId: string;
  fileName: string;
  format: string;
  added: number;
  skipped: number;
  createdAt: string;
  /** First and last day of its bookings (null when none are left). */
  from: string | null;
  to: string | null;
}

export interface BudgetMonthDto {
  month: string;
  /** Without transfers. */
  income: number;
  expenses: number;
  /** Sums per category (split parts counted in theirs); categoryId null = not categorised. */
  categories: { categoryId: string | null; amount: number; count: number }[];
  /** Bookings of the month without a category (and not transfers). */
  uncategorised: number;
  transfers: number;
  /** The month and the five before it, oldest first. */
  history: { month: string; income: number; expenses: number }[];
  accounts: BudgetAccountDto[];
}

// ---------- Monthly budgets per category ----------

export const budgetLimitQuerySchema = z.object({ month: monthSchema, /** Length of each budget's `history`, this month included. */ months: z.coerce.number().int().min(1).max(24).default(6) });

/** Sets a budget from a month on; `amount` null ends it from that month. */
export const budgetLimitInputSchema = z.object({
  categoryId: z.string().min(1),
  /** The household's budget (everyone's accounts) instead of the user's own. */
  household: z.boolean().default(false),
  fromMonth: monthSchema,
  amount: z.number().int().min(1).max(100_000_000).nullable(),
});
export type BudgetLimitInput = z.input<typeof budgetLimitInputSchema>;

/** Removes a budget with all its months. */
export const budgetLimitDeleteSchema = z.object({ categoryId: z.string().min(1), household: z.enum(["true", "false"]).transform((v) => v === "true") });

/** From this share of the budget spent on, it is shown as nearly used up. */
export const LIMIT_WARN_SHARE = 0.8;
export type BudgetLimitStatus = "ok" | "warn" | "over";
export const limitStatus = (spent: number, amount: number): BudgetLimitStatus => (spent > amount ? "over" : spent >= amount * LIMIT_WARN_SHARE ? "warn" : "ok");

/** The amount of a budget in a month: its row with the latest `fromMonth` up to it (null = none). */
export function limitAt(rows: { fromMonth: string; amount: number | null }[], month: string): number | null {
  let best: { fromMonth: string; amount: number | null } | null = null;
  for (const r of rows) if (r.fromMonth <= month && (!best || r.fromMonth > best.fromMonth)) best = r;
  return best?.amount ?? null;
}

export interface BudgetLimitDto {
  categoryId: string;
  household: boolean;
  /** Cents per month in the month asked for. */
  amount: number;
  /** The month this amount holds from. */
  fromMonth: string;
  /** Expenses in the category and its subcategories (refunds deducted; without transfers), positive cents. */
  spent: number;
  /** Household budgets: the part of `spent` booked on the user's own accounts. */
  mine: number | null;
  status: BudgetLimitStatus;
  /** The months up to this one, oldest first; amount null = no budget then. */
  history: { month: string; amount: number | null; spent: number }[];
}

export interface BudgetLimitsDto {
  month: string;
  /** Share of the month gone by: 1 for past months, 0 for future ones. */
  elapsed: number;
  /** Fullest first. */
  limits: BudgetLimitDto[];
}

/** Answer of an import (dry run or done), or the first rows when no format fits. */
export type BudgetImportResultDto =
  | {
      status: "ok";
      format: string;
      from: string | null;
      to: string | null;
      total: number;
      /** New bookings (added, or to be added in a dry run). */
      added: number;
      duplicates: number;
      skipped: number;
      unreadable: number;
      preview: { date: string; amount: number; counterparty: string; purpose: string; transfer: boolean; categoryId: string | null }[];
      /** Opening balance taken from the file (first import of an account without one); else null. */
      openingBalance: number | null;
      /** Set once imported. */
      importId: string | null;
    }
  | { status: "unknown"; rows: string[][]; headerRow: number };

export interface BudgetImportInput {
  fileName: string;
  /** Base64. */
  data: string;
  mapping?: CsvMapping;
  dryRun: boolean;
}

// ---------- CSV import ----------

export const DATE_FORMATS = ["dmy", "ymd", "mdy"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

/** How the columns of a CSV map to a booking (headers as written in the file). */
export interface CsvMapping {
  date: string;
  dateFormat: DateFormat;
  /** One signed amount column … */
  amount: string | null;
  /** … or separate columns for money out and in (both positive). */
  debit?: string | null;
  credit?: string | null;
  decimal: "comma" | "dot";
  /** First non-empty column wins. */
  counterparty: string[];
  /** Used instead of `counterparty` for incoming money (banks with a payer and a payee column). */
  counterpartyIn?: string[];
  purpose: string[];
  iban?: string | null;
  /** Balance after each booking: gives the account's opening balance on its first import. */
  balance?: string | null;
  /** A cell before the header that starts with this text holds the closing balance in the next cell. */
  closingBalanceLabel?: string | null;
  /** Card statements list charges as positive amounts. */
  invert?: boolean;
  /** Only rows whose column holds one of the values (lower case, exact). */
  keep?: { column: string; values: string[] }[];
  /** Rows whose column contains one of the texts (lower case) are left out. */
  skip?: { column: string; contains: string[] }[];
  /** Rows whose column contains one of the texts are transfers between own accounts. */
  transfer?: { column: string; contains: string[] };
}

/** A built-in preset's mapping: may also pull fields out of one text column (fixed patterns in code). */
export interface CsvPresetMapping extends CsvMapping {
  /** Regular expressions (first group) to pull counterparty and purpose out of one text column. */
  extract?: { column: string; counterparty?: string; purpose?: string };
}

export const csvMappingSchema: z.ZodType<CsvMapping> = z.object({
  date: z.string().min(1).max(100),
  dateFormat: z.enum(DATE_FORMATS),
  amount: z.string().max(100).nullable(),
  debit: z.string().max(100).nullable().optional(),
  credit: z.string().max(100).nullable().optional(),
  decimal: z.enum(["comma", "dot"]),
  counterparty: z.array(z.string().max(100)).max(5),
  counterpartyIn: z.array(z.string().max(100)).max(5).optional(),
  purpose: z.array(z.string().max(100)).max(5),
  iban: z.string().max(100).nullable().optional(),
  balance: z.string().max(100).nullable().optional(),
  closingBalanceLabel: z.string().max(100).nullable().optional(),
  invert: z.boolean().optional(),
  keep: z.array(z.object({ column: z.string().max(100), values: z.array(z.string().max(100)).max(20) })).max(5).optional(),
  skip: z.array(z.object({ column: z.string().max(100), contains: z.array(z.string().max(100)).max(20) })).max(5).optional(),
  transfer: z.object({ column: z.string().max(100), contains: z.array(z.string().max(100)).max(20) }).optional(),
  // No `extract`: text patterns exist only in the built-in presets; an `extract` sent along is dropped
});

export interface CsvPreset {
  id: string;
  /** Headers (lower case) that identify the format. */
  detect: string[];
  mapping: CsvPresetMapping;
}

/**
 * Known exports of German banks. The first preset whose `detect` headers all appear in one row
 * wins, so more specific ones come first. Formats change now and then – a custom mapping is the
 * fallback.
 */
export const CSV_PRESETS: CsvPreset[] = [
  {
    id: "sparkasse",
    detect: ["auftragskonto", "buchungstag", "beguenstigter/zahlungspflichtiger", "betrag"],
    mapping: {
      date: "Buchungstag",
      dateFormat: "dmy",
      amount: "Betrag",
      decimal: "comma",
      counterparty: ["Beguenstigter/Zahlungspflichtiger"],
      purpose: ["Verwendungszweck", "Buchungstext"],
      iban: "Kontonummer/IBAN",
      skip: [{ column: "Info", contains: ["vorgemerkt"] }],
    },
  },
  {
    id: "volksbank",
    detect: ["buchungstag", "name zahlungsbeteiligter", "betrag"],
    mapping: {
      date: "Buchungstag",
      dateFormat: "dmy",
      amount: "Betrag",
      decimal: "comma",
      counterparty: ["Name Zahlungsbeteiligter"],
      purpose: ["Verwendungszweck", "Buchungstext"],
      iban: "IBAN Zahlungsbeteiligter",
      balance: "Saldo nach Buchung",
    },
  },
  {
    id: "dkb",
    detect: ["buchungsdatum", "zahlungsempfänger*in", "zahlungspflichtige*r"],
    mapping: {
      date: "Buchungsdatum",
      dateFormat: "dmy",
      amount: "Betrag (€)",
      decimal: "comma",
      counterparty: ["Zahlungsempfänger*in"],
      counterpartyIn: ["Zahlungspflichtige*r"],
      purpose: ["Verwendungszweck", "Umsatztyp"],
      iban: "IBAN",
      skip: [{ column: "Status", contains: ["vorgemerkt"] }],
      closingBalanceLabel: "Kontostand vom",
    },
  },
  {
    id: "dkb_legacy",
    detect: ["buchungstag", "auftraggeber / begünstigter", "betrag (eur)"],
    mapping: {
      date: "Buchungstag",
      dateFormat: "dmy",
      amount: "Betrag (EUR)",
      decimal: "comma",
      counterparty: ["Auftraggeber / Begünstigter"],
      purpose: ["Verwendungszweck", "Buchungstext"],
      iban: "Kontonummer",
    },
  },
  {
    id: "dkb_visa",
    detect: ["belegdatum", "beschreibung", "betrag (eur)"],
    mapping: { date: "Belegdatum", dateFormat: "dmy", amount: "Betrag (EUR)", decimal: "comma", counterparty: ["Beschreibung"], purpose: [] },
  },
  {
    id: "ing",
    detect: ["buchung", "auftraggeber/empfänger", "betrag"],
    mapping: {
      date: "Buchung",
      dateFormat: "dmy",
      amount: "Betrag",
      decimal: "comma",
      counterparty: ["Auftraggeber/Empfänger"],
      purpose: ["Verwendungszweck", "Buchungstext"],
      balance: "Saldo",
    },
  },
  {
    id: "comdirect",
    detect: ["buchungstag", "vorgang", "buchungstext", "umsatz in eur"],
    mapping: {
      date: "Buchungstag",
      dateFormat: "dmy",
      amount: "Umsatz in EUR",
      decimal: "comma",
      counterparty: ["Buchungstext"],
      purpose: ["Vorgang"],
      extract: {
        column: "Buchungstext",
        counterparty: "(?:Empfänger|Auftraggeber):\\s*(.+?)\\s+(?:Kto/IBAN|Buchungstext):",
        purpose: "Buchungstext:\\s*(.+?)(?:\\s+Ref\\.|$)",
      },
    },
  },
  {
    id: "paypal",
    detect: ["datum", "name", "typ", "status", "netto"],
    mapping: {
      date: "Datum",
      dateFormat: "dmy",
      amount: "Netto",
      decimal: "comma",
      counterparty: ["Name", "Absender E-Mail-Adresse", "Empfänger E-Mail-Adresse"],
      purpose: ["Artikelbezeichnung", "Betreff", "Hinweis", "Typ"],
      keep: [
        { column: "Status", values: ["abgeschlossen"] },
        { column: "Währung", values: ["eur"] },
      ],
      skip: [{ column: "Typ", contains: ["währungsumrechnung", "autorisierung", "kontostand"] }],
      transfer: { column: "Typ", contains: ["bank"] },
    },
  },
];

/** Bytes are decoded by the caller; this splits CSV text into rows (quotes, CRLF, BOM). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const sample = src.split(/\r?\n/).slice(0, 40).join("\n");
  const count = (ch: string) => sample.split(ch).length - 1;
  const delimiter = [";", ",", "\t"].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ";");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const norm = (s: string) => s.trim().toLocaleLowerCase("de");

/** Index of the first row that holds all the headers (lower case), or -1. */
export function findHeaderRow(rows: string[][], headers: string[]): number {
  const want = headers.map(norm).filter(Boolean);
  return rows.findIndex((r) => {
    const have = new Set(r.map(norm));
    return want.every((h) => have.has(h));
  });
}

/** The preset matching the file, with the row its headers are in. */
export function detectPreset(rows: string[][]): { preset: CsvPreset; headerRow: number } | null {
  for (const preset of CSV_PRESETS) {
    const headerRow = findHeaderRow(rows, preset.detect);
    if (headerRow >= 0) return { preset, headerRow };
  }
  return null;
}

/**
 * The built-in preset a mapping came from (the client got it with a detected file and may send it
 * back, without its text patterns): the same mapping apart from `extract`.
 */
export function presetOfMapping(m: CsvMapping): CsvPreset | null {
  const key = (x: CsvMapping) => JSON.stringify(Object.entries(x).filter(([k, v]) => k !== "extract" && v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  const want = key(m);
  return CSV_PRESETS.find((p) => key(p.mapping) === want) ?? null;
}

/** Headers a mapping needs to find its header row. */
export const mappingHeaders = (m: CsvMapping) => [m.date, m.amount ?? m.debit ?? "", ...(m.amount ? [] : [m.credit ?? ""])].filter(Boolean);

/** "1.234,56", "-12,30 €", "12.30" → cents; null when unreadable. */
export function parseAmount(raw: string, decimal: "comma" | "dot"): number | null {
  let s = raw.replace(/[\s €]|EUR/gi, "");
  if (!s) return null;
  let negative = false;
  if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = decimal === "comma" ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  const value = Math.round(Number(s) * 100);
  return negative ? -value : value;
}

/** "31.12.25", "31.12.2025", "2025-12-31", "12/31/2025" → "2025-12-31"; null when unreadable. */
export function parseDate(raw: string, format: DateFormat): string | null {
  const parts = raw.trim().split(/[.\-/ ]/).filter(Boolean).slice(0, 3);
  if (parts.length < 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  let [y, m, d] = format === "ymd" ? parts : format === "dmy" ? [parts[2], parts[1], parts[0]] : [parts[2], parts[0], parts[1]];
  if (y!.length === 2) y = `20${y}`;
  const date = `${y!.padStart(4, "0")}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
  return isValidDay(date) ? date : null;
}

export interface ParsedBooking {
  date: string;
  amount: number;
  counterparty: string;
  counterpartyIban: string | null;
  purpose: string;
  transfer: boolean;
  /** Recognises the booking in a later export (see `importKeys`). */
  key: string;
}

export interface CsvParseResult {
  headers: string[];
  bookings: ParsedBooking[];
  /** Rows left out on purpose (pending, other currency …). */
  skipped: number;
  /** Rows whose date or amount could not be read. */
  unreadable: number;
  /** Balance before the oldest booking, when the file has a balance column on every row. */
  openingBalance: number | null;
}

/** Longest cell the preset patterns run on; a longer one keeps the plain column values. */
const MAX_EXTRACT_TEXT = 2_000;

/** Applies a mapping to the rows below `headerRow`. */
export function mapRows(rows: string[][], headerRow: number, m: CsvPresetMapping): CsvParseResult {
  const headers = rows[headerRow] ?? [];
  const index = new Map<string, number>();
  headers.forEach((h, i) => {
    if (!index.has(norm(h))) index.set(norm(h), i);
  });
  const get = (r: string[], col: string | null | undefined) => {
    const i = col ? index.get(norm(col)) : undefined;
    return i === undefined ? "" : (r[i] ?? "").replace(/\s+/g, " ").trim();
  };
  const first = (r: string[], cols: string[] | undefined) => (cols ?? []).map((c) => get(r, c)).find((v) => v !== "") ?? "";
  const regex = (p: string | undefined) => (p ? new RegExp(p, "i") : null);
  const counterpartyRe = regex(m.extract?.counterparty);
  const purposeRe = regex(m.extract?.purpose);

  const out: Omit<ParsedBooking, "key">[] = [];
  const balances: (number | null)[] = [];
  let skipped = 0;
  let zeros = 0;
  let unreadable = 0;
  for (const r of rows.slice(headerRow + 1)) {
    if (m.keep?.some((k) => index.has(norm(k.column)) && !k.values.includes(norm(get(r, k.column))))) {
      skipped++;
      continue;
    }
    if (m.skip?.some((s) => s.contains.some((t) => norm(get(r, s.column)).includes(t)))) {
      skipped++;
      continue;
    }
    const date = parseDate(get(r, m.date), m.dateFormat);
    let amount: number | null;
    if (m.amount) amount = parseAmount(get(r, m.amount), m.decimal);
    else {
      const debit = parseAmount(get(r, m.debit), m.decimal);
      const credit = parseAmount(get(r, m.credit), m.decimal);
      amount = debit || credit ? (credit ?? 0) - Math.abs(debit ?? 0) : null;
    }
    if (amount === 0) {
      // Statements over 0,00 (quarterly closing without fees); they do not move the balance
      skipped++;
      zeros++;
      continue;
    }
    if (!date || amount === null) {
      unreadable++;
      continue;
    }
    if (m.invert) amount = -amount;
    let counterparty = (amount > 0 && m.counterpartyIn?.length ? first(r, m.counterpartyIn) : "") || first(r, m.counterparty);
    let purpose = first(r, m.purpose);
    const text = m.extract ? get(r, m.extract.column) : "";
    // The patterns rescan a text from every start; real booking texts have a few hundred characters
    if (text.length <= MAX_EXTRACT_TEXT) {
      const c = counterpartyRe?.exec(text)?.[1];
      if (c) {
        counterparty = c.trim();
        purpose = purposeRe?.exec(text)?.[1]?.trim() ?? purpose;
      }
    }
    balances.push(m.balance ? parseAmount(get(r, m.balance), m.decimal) : null);
    out.push({
      date,
      amount,
      counterparty,
      counterpartyIban: normalizeIban(get(r, m.iban)),
      purpose: purpose === counterparty ? "" : purpose,
      transfer: !!m.transfer?.contains.some((t) => norm(get(r, m.transfer!.column)).includes(t)),
    });
  }
  let openingBalance = skipped === zeros && !unreadable ? openingFromBalances(out, balances) : null;
  if (openingBalance === null && m.closingBalanceLabel && !unreadable) {
    // Closing balance in the preamble (DKB): minus all bookings gives the balance before the oldest
    const label = norm(m.closingBalanceLabel);
    const row = rows.slice(0, headerRow).find((r) => norm(r[0] ?? "").startsWith(label));
    const closing = row?.[1] ? parseAmount(row[1], m.decimal) : null;
    const pending = m.skip?.length ? skippedPending(rows, headerRow, m) : 0;
    if (closing !== null && pending === 0) openingBalance = closing - out.reduce((a, b) => a + b.amount, 0);
  }
  return { headers, bookings: importKeys(out), skipped, unreadable, openingBalance };
}

/**
 * Balance before the oldest booking from the balance after each one. Files list newest or oldest
 * first; the order is the one where each balance follows from its neighbour and the amount.
 */
export function openingFromBalances(bookings: { amount: number }[], balances: (number | null)[]): number | null {
  if (!bookings.length || balances.some((b) => b === null)) return null;
  const bal = balances as number[];
  const newestFirst = bookings.every((b, i) => i === bookings.length - 1 || bal[i]! - b.amount === bal[i + 1]);
  const oldestFirst = bookings.every((b, i) => i === 0 || bal[i - 1]! + b.amount === bal[i]);
  if (newestFirst) return bal.at(-1)! - bookings.at(-1)!.amount;
  if (oldestFirst) return bal[0]! - bookings[0]!.amount;
  return null;
}

/** Rows left out by the mapping's `skip` rules (pending ones would not be in the balance yet). */
function skippedPending(rows: string[][], headerRow: number, m: CsvMapping): number {
  const headers = rows[headerRow] ?? [];
  return rows.slice(headerRow + 1).filter((r) =>
    m.skip!.some((s) => {
      const i = headers.findIndex((h) => norm(h) === norm(s.column));
      return i >= 0 && s.contains.some((t) => norm(r[i] ?? "").includes(t));
    }),
  ).length;
}

const keyText = (s: string) => norm(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 80);

/**
 * Keys that recognise bookings in a later, overlapping export: date, amount, counterparty and
 * purpose, plus a running number for identical bookings in the same file (two coffees a day).
 */
export function importKeys<T extends { date: string; amount: number; counterparty: string; purpose: string }>(bookings: T[]): (T & { key: string })[] {
  const seen = new Map<string, number>();
  return bookings.map((b) => {
    const base = `${b.date}|${b.amount}|${keyText(b.counterparty)}|${keyText(b.purpose)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...b, key: `${base}|${n}` };
  });
}

// ---------- Rules ----------

export interface RuleLike {
  text: string;
  counterpartyText: string;
  purposeText: string;
  amountMin: number | null;
  amountMax: number | null;
  direction: string;
  accountId: string | null;
}

/** First rule (in order) whose conditions all hold for a booking. */
export function matchRule<R extends RuleLike>(rules: R[], b: { accountId: string; amount: number; counterparty: string; purpose: string }): R | undefined {
  const counterparty = norm(b.counterparty);
  const purpose = norm(b.purpose);
  const size = Math.abs(b.amount);
  return rules.find((r) => {
    if (r.accountId && r.accountId !== b.accountId) return false;
    if (r.direction === "out" && b.amount > 0) return false;
    if (r.direction === "in" && b.amount < 0) return false;
    if (r.amountMin !== null && size < r.amountMin) return false;
    if (r.amountMax !== null && size > r.amountMax) return false;
    if (r.counterpartyText && !counterparty.includes(norm(r.counterpartyText))) return false;
    if (r.purposeText && !purpose.includes(norm(r.purposeText))) return false;
    if (r.text && !counterparty.includes(norm(r.text)) && !purpose.includes(norm(r.text))) return false;
    return !!(r.text || r.counterpartyText || r.purposeText) || r.amountMin !== null || r.amountMax !== null;
  });
}

/**
 * Who was really paid: payment services (PayPal) name the shop in the purpose – "Ihr Einkauf bei
 * Microsoft Payments" or "PP.2507.PP/. Snocks GmbH, Ihr Einkauf …" –, else the counterparty.
 */
export function payee(b: { counterparty: string; purpose: string }): string {
  if (!/paypal/i.test(b.counterparty)) return b.counterparty;
  const m = /Ihr Einkauf bei (.+?)(?:\s+(?:EREF|MREF|CRED|IBAN|BIC):|,|$)/i.exec(b.purpose) ?? /PP\.\d+\.PP\/\.\s*([^,]+)/.exec(b.purpose) ?? /^\d+\/\.\s*([^,]+)/.exec(b.purpose);
  return m?.[1]?.trim() || b.counterparty;
}

const LEGAL_FORMS = new Set(["gmbh", "ag", "kg", "ohg", "ug", "ek", "ev", "co", "se", "mbh", "sagt", "danke", "und", "www", "com", "de", "net", "org", "eu"]);
/** First words that say little on their own ("Deutsche Bahn", "Apotheke am Markt"). */
const GENERIC_WORDS = new Set(
  "deutsche deutscher deutsches die der das the dr prof stadt stadtwerke gemeinde bank sparkasse volksbank raiffeisenbank autohaus apotheke praxis zahnarztpraxis hotel restaurant cafe café bistro pizzeria bäckerei baeckerei metzgerei tankstelle lastschrift kartenzahlung gutschrift überweisung ueberweisung sepa pp visa mastercard girocard ec firma fa herr frau familie haus".split(" "),
);

/**
 * A rule text suggested from a booking: the first telling word of its counterparty (else purpose)
 * – "REWE Markt Muster oHG" → "REWE", so the rule also catches the chain's other shops –, two
 * or three words when the first one is generic or very short.
 */
/** Strips leading and trailing dashes; an index scan instead of a regex that backtracks on long runs. */
function trimDashes(w: string): string {
  let a = 0;
  let b = w.length;
  while (a < b && w[a] === "-") a++;
  while (b > a && w[b - 1] === "-") b--;
  return w.slice(a, b);
}

export function suggestRuleText(b: { counterparty: string; purpose: string }): string {
  const words = (payee(b) || b.purpose)
    .split(/[^\p{L}\p{N}-]+/u)
    .map(trimDashes)
    .filter((w) => /\p{L}/u.test(w) && !LEGAL_FORMS.has(w.toLowerCase()));
  let n = 1;
  while (n < Math.min(3, words.length) && (GENERIC_WORDS.has(words[n - 1]!.toLowerCase()) || words[n - 1]!.length < 3)) n++;
  return words.slice(0, n).join(" ").slice(0, 100);
}

/** "2026-11" and an offset in months → "2026-09" etc. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Last day of a month "YYYY-MM". */
export const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

// ---------- Assets and liabilities ----------

/** Owned things valued by hand; "loan" is the liability (its values are the open debt). */
export const BUDGET_ASSET_KINDS = ["vehicle", "property", "other", "loan"] as const;
export type BudgetAssetKind = (typeof BUDGET_ASSET_KINDS)[number];
export const isLiability = (kind: BudgetAssetKind) => kind === "loan";

export const budgetAssetInputSchema = z.object({
  kind: z.enum(BUDGET_ASSET_KINDS),
  name: z.string().trim().min(1).max(100),
  vehicleId: z.string().min(1).nullable().default(null),
  notes: z.string().trim().max(1000).default(""),
  archived: z.boolean().default(false),
});
export type BudgetAssetInput = z.input<typeof budgetAssetInputSchema>;

/** A value from `date` on (the open debt for a loan; 0 = sold or paid off). */
export const budgetAssetValueInputSchema = z.object({
  date: day,
  value: cents.min(0),
  note: z.string().trim().max(200).default(""),
});
export type BudgetAssetValueInput = z.input<typeof budgetAssetValueInputSchema>;

export const budgetNetWorthQuerySchema = z.object({ month: monthSchema, months: z.coerce.number().int().min(1).max(60).default(12) });

export interface BudgetAssetValueDto {
  id: string;
  date: string;
  value: number;
  note: string;
}

export interface BudgetAssetDto {
  id: string;
  kind: BudgetAssetKind;
  name: string;
  vehicleId: string | null;
  vehicleName: string | null;
  notes: string;
  archived: boolean;
  /** The latest value up to today (null before the first one). */
  value: number | null;
  valueDate: string | null;
  /** Newest first. */
  values: BudgetAssetValueDto[];
}

/** Net worth at a month's end: account balances + assets − liabilities, in cents. */
export interface BudgetNetWorthPoint {
  month: string;
  accounts: number;
  /** Securities in the depots (their cash is in `accounts`). */
  portfolios: number;
  assets: number;
  liabilities: number;
  net: number;
}

export interface BudgetNetWorthDto {
  /** Today: the same sums with the current balances and values. */
  current: Omit<BudgetNetWorthPoint, "month">;
  history: BudgetNetWorthPoint[];
}

/** The value in force on `date`: the latest one on or before it (values newest first or any order). */
export function valueAt(values: { date: string; value: number }[], date: string): number | null {
  let best: { date: string; value: number } | null = null;
  for (const v of values) if (v.date <= date && (!best || v.date > best.date)) best = v;
  return best?.value ?? null;
}
