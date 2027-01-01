import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { vehicle } from "./vehicles.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** A money account of a user: giro, credit card, PayPal, cash … */
export const budgetAccount = sqliteTable(
  "budget_account",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** "giro" | "instant" | "savings" | "broker" | "credit" | "paypal" | "cash" | "other" */
    kind: text().notNull().default("giro"),
    /** Own IBAN (spaces removed, upper case): bookings to it from another own account are transfers. */
    iban: text(),
    /** Balance before the first booking, in cents. */
    openingBalance: integer().notNull().default(0),
    /** CSV import: preset id of the last import, or "custom" with `csvMapping`. */
    csvFormat: text(),
    csvMapping: text({ mode: "json" }).$type<Record<string, unknown>>(),
    position: integer().notNull().default(0),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [index("budget_account_user_idx").on(t.userId)],
);

/**
 * Categories are shared by the household (all accounts of the instance), so a budget can span
 * everyone's bookings. Two levels: a top category and its subcategories. Built-in ones carry a
 * `preset` key and no name until renamed (the UI shows the preset's translated name).
 */
export const budgetCategory = sqliteTable(
  "budget_category",
  {
    id: id(),
    parentId: text().references((): AnySQLiteColumn => budgetCategory.id, { onDelete: "cascade" }),
    name: text(),
    preset: text(),
    /** Not in the evaluation (e.g. loans): its bookings count neither as income nor as expense; inherited by subcategories. */
    neutral: integer({ mode: "boolean" }).notNull().default(false),
    position: integer().notNull().default(0),
    createdAt: timestamp(),
  },
  (t) => [index("budget_category_parent_idx").on(t.parentId)],
);

/** One import of a CSV file into an account (can be removed again as a whole). */
export const budgetImport = sqliteTable(
  "budget_import",
  {
    id: id(),
    accountId: text()
      .notNull()
      .references(() => budgetAccount.id, { onDelete: "cascade" }),
    fileName: text().notNull().default(""),
    format: text().notNull(),
    /** Bookings added (duplicates skipped). */
    added: integer().notNull().default(0),
    skipped: integer().notNull().default(0),
    /** A statement read from Paperless: its document (kept also when it added nothing, so it counts as done). */
    documentId: integer(),
    createdAt: timestamp(),
  },
  (t) => [index("budget_import_account_idx").on(t.accountId)],
);

/** A rule of a user: text in counterparty and/or purpose → category, or transfer. */
export const budgetRule = sqliteTable(
  "budget_rule",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /*
     * Conditions, all of which must hold (at least one is set). Texts are lower case and compared
     * as "contains"; "" = no condition.
     */
    /** In counterparty or purpose. */
    text: text().notNull().default(""),
    counterpartyText: text().notNull().default(""),
    purposeText: text().notNull().default(""),
    /** Amount range in cents, compared without sign; null = open. */
    amountMin: integer(),
    amountMax: integer(),
    /** "any" | "out" | "in" */
    direction: text().notNull().default("any"),
    /** Only bookings of this account; null = all. */
    accountId: text().references(() => budgetAccount.id, { onDelete: "cascade" }),
    categoryId: text().references(() => budgetCategory.id, { onDelete: "cascade" }),
    /** Marks matching bookings as transfers between own accounts instead of a category. */
    transfer: integer({ mode: "boolean" }).notNull().default(false),
    position: integer().notNull().default(0),
    createdAt: timestamp(),
  },
  (t) => [index("budget_rule_user_idx").on(t.userId)],
);

/**
 * A running contract of a user (insurance, phone, subscription …) – outgoing money only. Bookings
 * are linked by its matching conditions (all set ones must hold; none set = entered by hand, never
 * matched) or by hand.
 */
export const contract = sqliteTable(
  "contract",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    provider: text().notNull().default(""),
    /** "housing" | "insurance" | "telecom" | "energy" | "subscription" | "hosting" | "membership" | "donation" | "loan" | "tax" | "other" */
    kind: text().notNull().default("other"),
    categoryId: text().references(() => budgetCategory.id, { onDelete: "set null" }),
    accountId: text().references(() => budgetAccount.id, { onDelete: "set null" }),
    /** Expected amount per interval, in cents (positive); changes only by hand or a confirmed price change. */
    amount: integer().notNull(),
    /** Months between payments: 1, 3, 6, 12; 0 = irregular. */
    interval: integer().notNull().default(1),
    startDate: text(),
    /** Ended on this day (null = running). */
    endDate: text(),
    /** Cents per month expected in retirement (null = as today, 0 = ends); for the pensions' cost comparison. */
    retirementMonthly: integer(),
    /** End of the minimum term. */
    minTermUntil: text(),
    /** Notice period in months (null = unknown) and what it runs to: "term" | "month" | "any". */
    noticeMonths: integer(),
    noticeTo: text().notNull().default("term"),
    /** Renewal after the minimum term in months; null = cancellable monthly after it. */
    autoRenewMonths: integer(),
    contractNumber: text().notNull().default(""),
    notes: text().notNull().default(""),
    /* Matching conditions; "" / null = none. */
    mandateRef: text().notNull().default(""),
    creditorId: text().notNull().default(""),
    counterpartyIban: text().notNull().default(""),
    /** Lower case, "contains". */
    counterpartyText: text().notNull().default(""),
    purposeText: text().notNull().default(""),
    /** Amount range in cents without sign. */
    amountMin: integer(),
    amountMax: integer(),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [index("contract_user_idx").on(t.userId)],
);

/** A confirmed price of a contract from a day on (the history; the current one is `contract.amount`). */
export const contractPrice = sqliteTable(
  "contract_price",
  {
    id: id(),
    contractId: text()
      .notNull()
      .references(() => contract.id, { onDelete: "cascade" }),
    fromDate: text().notNull(),
    amount: integer().notNull(),
    createdAt: timestamp(),
  },
  (t) => [index("contract_price_contract_idx").on(t.contractId)],
);

/** A contract suggestion the user dismissed (by its detection key), so it stays away. */
export const contractDismissed = sqliteTable(
  "contract_dismissed",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text().notNull(),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("contract_dismissed_user_key_idx").on(t.userId, t.key)],
);

/** A booking on an account; amount signed (negative = money out). */
export const budgetBooking = sqliteTable(
  "budget_booking",
  {
    id: id(),
    accountId: text()
      .notNull()
      .references(() => budgetAccount.id, { onDelete: "cascade" }),
    date: text().notNull(),
    amount: integer().notNull(),
    counterparty: text().notNull().default(""),
    counterpartyIban: text(),
    purpose: text().notNull().default(""),
    /** Null with splits, or not categorised yet. */
    categoryId: text().references(() => budgetCategory.id, { onDelete: "set null" }),
    /** "rule" | "manual" | null – rules never override a manual choice. */
    categorySource: text(),
    ruleId: text().references(() => budgetRule.id, { onDelete: "set null" }),
    /** Money moved between own accounts: neither income nor expense. */
    transfer: integer({ mode: "boolean" }).notNull().default(false),
    note: text().notNull().default(""),
    importId: text().references(() => budgetImport.id, { onDelete: "cascade" }),
    /** Recognises the same booking in a later, overlapping export. */
    importKey: text(),
    /** The contract it pays (null = none). */
    contractId: text().references((): AnySQLiteColumn => contract.id, { onDelete: "set null" }),
    /** "match" (by the contract's conditions) | "manual" (linked or unlinked by hand: never changed by matching) | null */
    contractSource: text(),
    createdAt: timestamp(),
  },
  (t) => [
    index("budget_booking_contract_idx").on(t.contractId),
    index("budget_booking_account_date_idx").on(t.accountId, t.date),
    index("budget_booking_category_idx").on(t.categoryId),
    uniqueIndex("budget_booking_import_key_idx").on(t.accountId, t.importKey),
  ],
);

/** Part of a booking split over several categories; the parts add up to the booking. */
export const budgetSplit = sqliteTable(
  "budget_split",
  {
    id: id(),
    bookingId: text()
      .notNull()
      .references(() => budgetBooking.id, { onDelete: "cascade" }),
    categoryId: text().references(() => budgetCategory.id, { onDelete: "set null" }),
    /** This part moved money between own accounts (e.g. into the depot, the rest being its fee). */
    transfer: integer({ mode: "boolean" }).notNull().default(false),
    amount: integer().notNull(),
    note: text().notNull().default(""),
    position: integer().notNull().default(0),
    /** The contract this part pays (a collective debit of several contracts), found by matching only. */
    contractId: text().references((): AnySQLiteColumn => contract.id, { onDelete: "set null" }),
  },
  (t) => [index("budget_split_booking_idx").on(t.bookingId), index("budget_split_category_idx").on(t.categoryId), index("budget_split_contract_idx").on(t.contractId)],
);

/**
 * A monthly budget for a category (its subcategories included): the user's own (`userId`, over
 * their accounts) or the household's (`userId` null, over everyone's accounts). The amount holds
 * from `fromMonth` until the next row of the same budget; `amount` null ends it from that month.
 */
export const budgetLimit = sqliteTable(
  "budget_limit",
  {
    id: id(),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    categoryId: text()
      .notNull()
      .references(() => budgetCategory.id, { onDelete: "cascade" }),
    /** YYYY-MM */
    fromMonth: text().notNull(),
    /** Cents per month (> 0); null = no budget from this month on. */
    amount: integer(),
    createdAt: timestamp(),
  },
  (t) => [index("budget_limit_category_idx").on(t.categoryId, t.fromMonth), index("budget_limit_user_idx").on(t.userId)],
);

/**
 * Something the user owns or owes besides the money accounts, valued by hand: a vehicle (linked
 * to one from the vehicles area), a property, something else – or a loan (`kind` "loan", a
 * liability: its values are the debt still open). Sold or paid off = a value of 0 from that day.
 */
export const budgetAsset = sqliteTable(
  "budget_asset",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "vehicle" | "property" | "other" | "loan" */
    kind: text().notNull(),
    name: text().notNull(),
    vehicleId: text().references(() => vehicle.id, { onDelete: "set null" }),
    notes: text().notNull().default(""),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [index("budget_asset_user_idx").on(t.userId)],
);

/** A value of an asset (or the open debt of a loan) from `date` on, in cents. */
export const budgetAssetValue = sqliteTable(
  "budget_asset_value",
  {
    id: id(),
    assetId: text()
      .notNull()
      .references(() => budgetAsset.id, { onDelete: "cascade" }),
    date: text().notNull(),
    value: integer().notNull(),
    note: text().notNull().default(""),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("budget_asset_value_day_idx").on(t.assetId, t.date)],
);

/**
 * A securities depot of a user. Its holdings are computed from its transactions; the money side
 * lives on `cashAccountId` (the broker's settlement account), which an import fills with the cash
 * movements – a depot without one (savings plans paid from the giro account) has none.
 */
export const portfolio = sqliteTable(
  "portfolio",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** "scalable" | "dkb" | "other" */
    broker: text().notNull().default("other"),
    /** "standard" | "retirement" (Altersvorsorgedepot: income untaxed while saving, no exemption order) */
    kind: text().notNull().default("standard"),
    /** The broker's depot number: finds the depot's bookings on a giro account (DKB: "Depot 0506…"). */
    accountNumber: text(),
    cashAccountId: text().references(() => budgetAccount.id, { onDelete: "set null" }),
    /** Retirement depot: what the user pays in per month, cents (for the forecast of the year). */
    monthlyContribution: integer(),
    position: integer().notNull().default(0),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [index("portfolio_user_idx").on(t.userId)],
);

/** One import of a broker export into a depot (removable as a whole, with its cash bookings). */
export const portfolioImport = sqliteTable(
  "portfolio_import",
  {
    id: id(),
    portfolioId: text()
      .notNull()
      .references(() => portfolio.id, { onDelete: "cascade" }),
    fileName: text().notNull().default(""),
    format: text().notNull(),
    added: integer().notNull().default(0),
    skipped: integer().notNull().default(0),
    createdAt: timestamp(),
  },
  (t) => [index("portfolio_import_portfolio_idx").on(t.portfolioId)],
);

/**
 * A transaction of a depot. `shares` in millionths (signed: + into the depot), `price` in
 * millionths of the currency unit, money in cents: `amount` as the broker states it (signed, before
 * fee and tax), `fee` and `tax` positive when paid.
 */
export const portfolioTx = sqliteTable(
  "portfolio_tx",
  {
    id: id(),
    portfolioId: text()
      .notNull()
      .references(() => portfolio.id, { onDelete: "cascade" }),
    date: text().notNull(),
    /**
     * "buy" | "sell" | "dividend" | "fee" | "deposit" | "withdrawal" | "corporate" | "transfer" |
     * "snapshot" (holdings statement: the position is `shares` at cost `amount` from that day; the
     * statement's other positions are gone)
     */
    type: text().notNull(),
    isin: text(),
    name: text().notNull().default(""),
    shares: integer().notNull().default(0),
    price: integer(),
    amount: integer().notNull().default(0),
    fee: integer().notNull().default(0),
    tax: integer().notNull().default(0),
    currency: text().notNull().default("EUR"),
    /** The booking this put on the cash account. */
    bookingId: text().references(() => budgetBooking.id, { onDelete: "set null" }),
    importId: text().references(() => portfolioImport.id, { onDelete: "cascade" }),
    /** Recognises the same transaction in a later, overlapping export. */
    importKey: text(),
    createdAt: timestamp(),
  },
  (t) => [index("portfolio_tx_portfolio_date_idx").on(t.portfolioId, t.date), uniqueIndex("portfolio_tx_import_key_idx").on(t.portfolioId, t.importKey)],
);

/**
 * A price of a security on a day, in millionths of EUR, one per source: "manual" (by hand), "dkb"
 * (DKB export), "mcp" (Claude from the Scalable connector), "lstc" (fetched from Lang & Schwarz),
 * "tradegate" (fetched, fallback). The depots use the best source of a day. Fetched prices are
 * shared (`userId` null); the others belong to the account that wrote them and value only its depots.
 */
export const securityPrice = sqliteTable(
  "security_price",
  {
    isin: text().notNull(),
    date: text().notNull(),
    price: integer().notNull(),
    source: text().notNull().default("manual"),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp(),
  },
  // SQLite counts NULLs as distinct in a unique index: one index for the shared rows, one per account
  (t) => [
    uniqueIndex("security_price_source_day_idx").on(t.isin, t.date, t.source).where(sql`${t.userId} is null`),
    uniqueIndex("security_price_user_source_day_idx").on(t.isin, t.date, t.source, t.userId).where(sql`${t.userId} is not null`),
  ],
);

/**
 * Dividends of a security as an outside source lists them (DivvyDiary: announced and paid, ex and
 * pay day, per share in the paying currency and in EUR at the ECB rate of the fetch), instance-wide.
 * Each fetch replaces a security's rows from a year back on.
 */
export const securityDividend = sqliteTable(
  "security_dividend",
  {
    id: id(),
    isin: text().notNull(),
    exDate: text().notNull(),
    payDate: text().notNull(),
    /** Per share in `currency`, millionths. */
    amount: integer().notNull(),
    currency: text().notNull(),
    /** Per share in EUR, millionths; null when no exchange rate was known. */
    amountEur: integer(),
    special: integer({ mode: "boolean" }).notNull().default(false),
    source: text().notNull().default("divvydiary"),
    createdAt: timestamp(),
  },
  (t) => [index("security_dividend_isin_idx").on(t.isin, t.payDate)],
);

/** A user's own category of a security (e.g. "World", "Emerging markets"), for the allocation by own categories. */
export const securityCategory = sqliteTable(
  "security_category",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    isin: text().notNull(),
    category: text().notNull(),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("security_category_user_isin_idx").on(t.userId, t.isin)],
);

/**
 * A user's tax settings of a year: the saver's allowance (Sparer-Pauschbetrag, cents; 2,000 € for
 * couples) and the base rate (Basiszins) for the advance lump sum in hundredths of a percent
 * (255 = 2.55 %) – null takes the built-in one where it is known.
 */
export const portfolioTaxYear = sqliteTable(
  "portfolio_tax_year",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    year: integer().notNull(),
    allowance: integer(),
    baseRate: integer(),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("portfolio_tax_year_user_year_idx").on(t.userId, t.year)],
);

/**
 * The exemption order (Freistellungsauftrag) of a depot in a year, in cents; `used` as the bank
 * states it (null: estimated from the transactions).
 */
export const portfolioExemption = sqliteTable(
  "portfolio_exemption",
  {
    portfolioId: text()
      .notNull()
      .references(() => portfolio.id, { onDelete: "cascade" }),
    year: integer().notNull(),
    amount: integer().notNull().default(0),
    used: integer(),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("portfolio_exemption_portfolio_year_idx").on(t.portfolioId, t.year)],
);

/**
 * A broker's income statement of a depot (DKB "Ertragsabrechnung": distribution or advance lump
 * sum), read from a document in the user's Paperless-ngx. Money in cents (EUR), shares in
 * millionths; `number` matches the giro booking's purpose, which only has the net amount.
 */
export const portfolioStatement = sqliteTable(
  "portfolio_statement",
  {
    id: id(),
    portfolioId: text()
      .notNull()
      .references(() => portfolio.id, { onDelete: "cascade" }),
    /** The Paperless document. */
    documentId: integer().notNull(),
    /** "distribution" | "advance" | "merger" (isin/shares out, newIsin/newShares in, gross = tax value) */
    kind: text().notNull(),
    number: text().notNull(),
    date: text().notNull(),
    isin: text().notNull(),
    shares: integer().notNull().default(0),
    gross: integer().notNull(),
    taxable: integer().notNull().default(0),
    allowanceUsed: integer().notNull().default(0),
    taxBase: integer().notNull().default(0),
    tax: integer().notNull().default(0),
    net: integer().notNull().default(0),
    potYear: integer(),
    allowanceLeft: integer(),
    taxedYtd: integer(),
    newIsin: text(),
    newShares: integer().notNull().default(0),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("portfolio_statement_document_idx").on(t.portfolioId, t.documentId), index("portfolio_statement_portfolio_date_idx").on(t.portfolioId, t.date)],
);

/**
 * A pension entitlement of a user (statutory, occupational or private), as the providers state it –
 * usually imported from the CSV export of the "Digitale Rentenübersicht", found again by provider
 * and reference. Forecasts of the providers: never part of the net worth.
 */
export const pensionClaim = sqliteTable(
  "pension_claim",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text().notNull(),
    product: text().notNull().default(""),
    /** The product type as the provider names it ("Direktversicherung" …). */
    productType: text().notNull().default(""),
    /** "statutory" | "occupational" | "private" */
    pillar: text().notNull().default("private"),
    /** The provider's reference ("Aktenzeichen / Ordnungsbegriff"); "" for one entered by hand without. */
    reference: text().notNull().default(""),
    pensionStart: text(),
    lumpSumStart: text(),
    pensionEnd: text(),
    /** Kind of benefit as given ("Wahlrecht Vorauswahl Rente" …). */
    benefit: text().notNull().default(""),
    /** Yes/no facts of the newest import (`PensionFlags`). */
    flags: text({ mode: "json" }).$type<Record<string, boolean | null>>(),
    contractId: text().references(() => contract.id, { onDelete: "set null" }),
    notes: text().notNull().default(""),
    /** Paperless full-text search for the claim's letters; "" = built from the reference. */
    paperlessQuery: text().notNull().default(""),
    archived: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: timestamp(),
  },
  (t) => [index("pension_claim_user_idx").on(t.userId)],
);

/**
 * The values of a claim on a reference date, in cents (null = not given): monthly pension, lump sum
 * and capital value, each guaranteed or projected, reached today or reachable at the start with
 * further contributions; and the current capital (not payable).
 */
export const pensionValue = sqliteTable(
  "pension_value",
  {
    id: id(),
    claimId: text()
      .notNull()
      .references(() => pensionClaim.id, { onDelete: "cascade" }),
    asOf: text().notNull(),
    pensionGuaranteedReached: integer(),
    pensionProjectedReached: integer(),
    pensionGuaranteedReachable: integer(),
    pensionProjectedReachable: integer(),
    lumpSumGuaranteedReached: integer(),
    lumpSumProjectedReached: integer(),
    lumpSumGuaranteedReachable: integer(),
    lumpSumProjectedReachable: integer(),
    capitalGuaranteedReached: integer(),
    capitalProjectedReached: integer(),
    capitalGuaranteedReachable: integer(),
    capitalProjectedReachable: integer(),
    currentCapital: integer(),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("pension_value_day_idx").on(t.claimId, t.asOf)],
);
