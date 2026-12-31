# Finances

Accounts and bookings, CSV import, categories and rules, monthly budgets, receipts and fuel stops linked to bookings, older statements from Paperless, assets and net worth, contracts, pension entitlements. Depots: `depots.md`.

## Data model

- **Budget** (`routes/budget.ts`, `packages/shared/src/budget.ts`): `budget_account` (per user:
  name, kind giro/instant (Tagesgeld)/savings/credit/paypal/cash/other (also the order of the groups in account lists), own IBAN, opening balance, CSV format of the
  last import or `custom` with the saved `csvMapping`), `budget_booking` (signed cents, date,
  counterparty with IBAN, purpose, `categoryId`, `categorySource` rule/manual/null, `ruleId`,
  `transfer`, note, `importId` + `importKey`), `budget_split` (parts adding up to the booking,
  each with a category or marked `transfer`), `budget_import` (one CSV import, removable with its bookings),
  `budget_rule` (per user: conditions that must all hold – lower-case "contains" texts for
  counterparty, purpose and either (`text`), "" = none; amount range in cents without sign;
  direction; optional account – at least one text or amount; category or transfer; position, new
  rules first) and `budget_category`
  (**shared by the household**, two levels; built-in ones are seeded by migration 0028 with ids
  `preset-<key>` and `preset` set, `name` null until renamed – the UI translates the preset;
  every account adds categories, only admins change or delete them – PUT/DELETE answer 403
  `forbidden` otherwise, also through the MCP tools, and the web hides those actions).
  The balance is opening balance + all bookings. **CSV import** (`POST
  /api/budget/accounts/:id/import`, base64, ≤ 5 MB, dry run first): UTF-8, else Windows-1252;
  `parseCsv` guesses the delimiter; `CSV_PRESETS` (Sparkasse CSV-CAMT, Volksbank/Atruvia, DKB
  new/old/Visa, ING, comdirect, PayPal) are found by their header row anywhere in the file
  (preambles are skipped); each preset is a `CsvMapping` (date column and format, one signed
  amount or debit/credit columns, decimal comma/dot, counterparty columns – a separate one for
  incoming money –, purpose columns, IBAN, invert, keep/skip rows such as pending ones or other
  currencies, transfer markers; `CsvPresetMapping` adds regexes to pull counterparty and purpose
  out of one text – fixed in code, a mapping in a request carries none, one equal to a preset's
  is read as that preset, and they only run on cells of up to 2,000 characters). No preset → the answer `unknown` with the first rows; the user maps the
  columns once (saved on the account). The `importKey` (date, amount, normalised counterparty and purpose, plus a running
  number for identical rows of one file) makes overlapping exports add only new bookings (unique
  per account). A balance column (Volksbank "Saldo nach Buchung", ING "Saldo", or mapped) gives
  the balance before the oldest booking – newest-first or oldest-first, whichever order the
  balances follow; DKB instead gives the closing balance in its preamble ("Kontostand vom …",
  `closingBalanceLabel`), minus all bookings – only without pending rows. The first import of an
  account without bookings and with opening balance 0 takes it over (shown in the dry run as
  `openingBalance`). Rows over 0,00 (DKB quarterly statements) are skipped. Bookings to another own account's IBAN and the file's transfer markers become
  transfers; an IBAN given later (new account or edited) marks the other accounts' bookings to it
  that were not categorised by hand. Imported bookings keep date, amount and texts (409 `booking_imported`). **Rules**
  run on import, on new bookings and after every rule change over bookings with
  `categorySource` null or rule: the first matching rule sets category or transfer;
  a rule-categorised booking no rule matches any more falls back to none. A transfer rule on a
  securities order with price and shares in the purpose (DKB savings plans: "Preis … EUR Stück …",
  `securitiesFee`) splits the fee off into `preset-fees` and keeps the rest as a transfer part;
  splits of non-manual bookings belong to the rules, a category or transfer for the whole booking
  set by hand replaces them. A manual choice is never overridden. `GET /api/budget/month` sums
  income/expenses without transfers (also transfer parts), per category (split parts in theirs), uncategorised count, the months before (`months`, default 6 in all, at most 24) and the accounts.
  `GET /api/budget/period?month=|quarter=|year=` sums income/expenses and per category over a
  month, quarter or calendar year, plus `invested` (transfer parts on everyday accounts – giro,
  credit, PayPal, cash, other; not instant, savings or broker – negated: money moved into depots and savings, net; transfers between
  two everyday accounts cancel out; cash-back at a till, `cardPayment`, is left out unless there is a cash account) (money flow; MCP `get_budget_period`). Categories marked
  `neutral` (and their subcategories) count neither as income nor expense in all sums (e.g. loans). `GET /api/budget/bookings` filters by month, quarter or year, account, category (with subcategories; `none`; `invested` = the bookings behind that sum, without pairs between two everyday accounts: opposite amounts at most 5 days apart)
  and text. `GET /api/budget/rules/suggestions` groups the uncategorised bookings by
  `suggestRuleText` (the first telling word of the counterparty, more words when it is generic
  such as "Deutsche" or "Apotheke") with count, sum, direction, up to three counterparties and a
  cash-machine flag. Open-items payments are not matched to bank bookings (they are paid in cash).
- **Receipts and fuel stops ↔ bookings (3c)** (`apps/server/src/bookingMatch.ts`, `packages/shared/src/bookingMatch.ts`):
  `receipt.bookingId` (set null when the booking goes; several receipts may share one). A card
  purpose gives the payment's own day and time ("07.11.2026 um 09:05:38 Uhr", booked days later)
  and a cash-back at the till ("Zahlung 34,03 EUR Auszahlung 60,00 EUR", `cardPayment`).
  `receiptMatch`: the amount must be the total (with a cash-back its purchase part); with a payment
  day it must be the receipt's – sure when the times are within 30 minutes or the shop's first
  telling word is in counterparty/purpose (`shopNamed`), else likely; without one the booking
  must come 0–5 days later, sure when the shop is named. `matchReceipts` links finished receipts
  without a booking to a free booking of the user's own accounts when it is sure and the only
  candidate both ways – after CSV and Paperless imports, new bookings and a receipt marked done
  (`POST /api/budget/match` runs it by hand). A linked booking is split by the lines
  (`splitByReceipts` / `receiptSplit`): food → `preset-groceries`, a product → its
  `product.budgetCategoryId` (else `preset-other_shopping`), a line for a person → that ledger's
  `budgetCategoryId` (else `preset-household_help`) with the ledger's name as note, ignored lines
  and a rest up to 1 € with the largest part (more stays without a category), a cash-back as a
  transfer part; one part only → the booking's category. `categorySource` "receipt": rules leave
  it alone, a choice by hand replaces it and is kept – `POST /api/budget/bookings/:id/receipt-split`
  splits anyway; clearing the category by hand, unlinking or deleting the receipt hands it back
  to the remaining receipts or the rules. Routes: `GET /api/receipts/:id/bookings` and
  `GET /api/budget/bookings/:id/receipts` (candidates with strength), `PUT /api/receipts/:id/booking`
  (link or `null`; finished receipts only, 409 `receipt_not_done`); MCP `get_booking_matches`,
  `booking` in receipts and `receipts` in bookings.
  **Fuel stops:** `vehicle_cost.bookingId` (kinds fuel and charging). `fuelMatch`: the amount
  exact, the card payment day the stop's or – without one – booked 0–5 days later; sure when a
  station is named (`stationNamed`: brands such as Aral, Shell, Esso, Jet, Ionity, EnBW, or
  "Tankstelle"). `matchFuel` links like the receipts (sure and unique both ways; a booking pays
  either receipts or a fuel stop); `matchBookings` runs both, also after a cost is saved. A linked
  booking gets `preset-fuel` with `categorySource` "fuel" (receipts come first;
  `categoriseByLinks` handles both, also handing a booking back when its links are gone – a cost
  changed to another kind loses its booking; an inventory item's budget category –
  `categorySource` "inventory", see `household.md` – comes after receipts and before fuel). Plate bookings that pay a fuel stop are not counted
  again as vehicle costs. Routes: `GET /api/vehicles/:id/costs/:cid/bookings`, `PUT
  /api/vehicles/:id/costs/:cid/booking`, `GET /api/budget/bookings/:id/fuel` (candidates) and
  `POST /api/budget/bookings/:id/fuel` (vehicle, kind, km, litres, full tank → a fuel stop with
  the card day, else the booking's, and the amount paid, linked); `VehicleCostDto.payment`,
  `BudgetBookingDto.fuelStops`.
- **Monthly budgets per category** (`budget_limit`, routes `/api/budget/limits`, `budgetLimits` in
  `routes/budget.ts`): a budget is the user's own (`userId`, over their accounts) or the
  household's (`userId` null, over every user's accounts; everyone reads it, only admins set,
  change or delete it – 403 `forbidden` otherwise, the web hides the choice), on a top or
  subcategory (a top one counts its subcategories). Rows hold an amount from `fromMonth` until the
  next row of the same budget (`limitAt`); `amount` null ends it from that month. `PUT` sets the
  amount from a month (replacing that month's row; a row repeating what holds anyway is left out),
  `DELETE ?categoryId&household` removes all months. `GET ?month&months` lists the budgets
  holding in the month with spent = the negated sum of the counted parts (as in the month
  overview: without transfers and neutral categories, refunds deducted), `mine` (own accounts'
  part of a household budget), status `warn` from 80 % (`LIMIT_WARN_SHARE`) and `over` beyond
  it, `elapsed` (share of the month gone by) and a history per budget (MCP `get_budget_limits`).
- **Assets and loans** (`apps/server/src/assets.ts`, routes under `/api/budget/assets`):
  `budget_asset` (per user: kind vehicle/property/other/loan – `loan` is the liability –, name,
  optional `vehicleId` for kind vehicle, notes, archived) and `budget_asset_value` (date, cents ≥ 0,
  note; one per day, the same day replaces) – valued by hand, the latest value up to a day is in
  force (`valueAt`). `GET /api/budget/networth?month&months` gives today and each month's end:
  balances of all accounts (opening + bookings up to then) + depot securities + assets − loans.
  Vehicles carry the value of their linked asset. MCP `get_assets`.

## Data sources

- **Bank CSV exports** (phase 3, built): presets for Sparkasse (CSV-CAMT V2), Volksbank/
  Raiffeisenbank (Atruvia), DKB (current and old format, old Visa), ING, comdirect and PayPal
  ("Aktivitäten" export, German headers; completed EUR rows, bank funding as transfer). Built
  from the known formats; checked with real exports of Volksbank (536 bookings) and DKB (319;
  card payments and the depot's savings plans appear as "DKB AG" with the details in the purpose),
  balances match; the others not yet; any other CSV
  (credit cards such as Amex or Barclays) through a column mapping saved per account.

- **External booking source** (`apps/server/src/bookingSource.ts`, routes under `/api/booking-source`): fetches
  bookings and balance at the push of a button from a small HTTP service the user runs themselves
  (per user: address, encrypted token in `user_setting`; local addresses for admins only, no redirects).
  Trackalizer talks to no bank itself and brings no such service.
  - **The PIN is never stored:** entered for every fetch, passed on in one request body, not logged; so there
    is no unattended fetch. In the web it lives in the dialog's state, not in a mutation (its cache would keep it).
  - API of the source (`Authorization: Bearer`): `GET /v1/accounts` → banks `{id, name, prompt, locked, lastFetch,
    accounts: [{id, name, iban}]}`; `POST /v1/fetches {bank, from, secret}` → `{id}`; `GET /v1/fetches/:id` →
    `{bank, state: running|waiting_approval|done|failed, error, accounts: [{id, balance: {amount, date}|null,
    bookings: [{date, amount, counterparty, counterpartyIban, purpose}]}]}` (cents); `DELETE /v1/fetches/:id`;
    errors `{error}`. Answers are checked (`bookingSourceJobSchema`), unknown error codes become `…_failed`.
  - Accounts are matched by IBAN. A fetch starts 30 days before the last booking (89 days back for an empty account).
  - **No duplicates** (`freshBookings`): first by import key, then by day and amount, counted, as the texts may
    differ from the bank's CSV. A CSV import into an account with bookings from a source counts the same way.
  - The import (format `source`) can be removed like any other. The bank's balance is compared with the
    account's on that day and a difference is shown.
- **Not built in:** a bank connection of Trackalizer's own (needs a product registration and a sidecar) and PSD2
  aggregators (a third party in between).
- **Older bank statements from Paperless** (`apps/server/src/bankStatements.ts`, Finances → Accounts → "Older
  statements"): fill in an account's time before its first booking not read from a statement.
  Found by the account number of its German IBAN in the released documents' text ("Kontoauszug",
  created up to 45 days after that day); the archived PDF goes to the AI (feature "statement",
  default Sonnet, medium) – the OCR text only when there is no PDF, because older statements
  (e.g. DKB until 2023) have their columns torn apart. Taken over only when old balance + bookings
  = new balance (checked again on import) and the statement's head (the first 600 characters of
  Paperless' text, before the bookings – another account's statement names this one further
  down in a transfer; not what the AI read) names the account's number or IBAN, for the list too; only bookings before that day, and a booking the
  account already has (same amount on the same day; for a copy of a statement taken over – at
  least half of its bookings there already – also up to three days off, as a copy may be read with
  the value day or the day in the purpose; each existing booking matched once) not again –
  statements filed twice or overlapping (DKB's change of format in Dec 2023) add nothing twice;
  key `paperless:<document>:<day>:<amount>:<n>`. Every import keeps its document id, also one
  that added nothing, so the statement counts as taken over and is not read again. The AI keeps a booking's text across page breaks,
  separates words the PDF runs together and reads the counterparty's IBAN when printed. Money
  between own accounts becomes a transfer: by that IBAN, or – old statements print none – by a
  counterparty name that bookings to or from the user's own IBANs carry (the account holder). The opening balance
  moves back by them (and forward again when the import is removed). Rules apply; DKB depot
  bookings among them extend the depot's history.

## UI (web `/finance`, `/finance/bookings`, `/finance/accounts`, `/finance/assets`, `/finance/categories`, `/finance/rules`; old `/budget…` links redirect; API and area key stay `budget`)

- **Net worth** (`/finance/assets`): tiles accounts · assets · liabilities · net worth, the net
  worth at each month's end as bars (12/24 months), then cards for assets (vehicle, property,
  other) and liabilities (loans): current value with its date, "enter value" (from a day; 0 = sold
  or paid off), value history, edit (kind, name, linked vehicle, notes, archived), delete. The
  overview's accounts card adds assets, liabilities and net worth when there are any; a linked
  vehicle shows its value on its page. App: a card "Vermögen" in the finance tab opens the same list
  (tiles, assets and loans; tap one to enter a value, pencil to edit, add new); deleting stays web-only.
- Tabs Overview · Bookings · Budgets · Accounts · Net worth · Contracts · Pensions · Depots · Categories · Rules; the tabs keep where the user was while
  the app runs (the month shared by overview, bookings and budgets, the span, the bookings' filters).
  Overview and bookings: the period's name between the arrows opens a picker to jump to any month
  (year arrows or list + 12 months), quarter or year.
  Overview (`?month=&span=quarter|year`): arrows and a Month/Quarter/Year switch (the arrows step
  by it; tiles, money flow and categories follow it), tiles income/expenses/balance/invested (with
  investment rate = invested ÷ income)/savings rate (balance ÷ income), stacked on the phone;
  "n without a category" (always the month; opens those). **Money flow** (Sankey, own SVG from
  `budgetFlow` + `sankeyLayout` in shared): income by subcategory → budget → expenses by top
  category → their subcategories (a top split only when all parts go its way; the part booked on
  the top itself is "(general)"), plus invested (in full, equal to the tile) and the surplus, or "from
  savings" for what income does not cover of expenses and investments; each top category its own colour (`flowColors`, shared with the app) down to its
  subcategories; subcategories beside their top category (`tree` in `sankeyLayout`: at least
  24 px per row, nothing beside a node without parts), ~46 px per row, columns with room spread their nodes (gap
  8–30 px); labels with amount and share of the budget, first column left of its nodes, the others
  right, moved apart (`spreadLabels`) with a leader line; 820–1000 px wide and centred, at least 42 % of its width high – the app's proportions, wide
  screens no longer flatten the bands (narrower: scrolls sideways);
  hovering a node or band lights up its path (`pathLinks`, not on through the budget node) and
  fades the rest; click opens the category's bookings of the period (invested: its transfers; budget,
  surplus and savings open nothing). **Categories**: expenses or income, € or %,
  top categories with colour dot, count and sum (click: subcategories with links), ring chart in
  the flow's colours; hovering a category (list or ring) shows it in the ring's centre. From lg the
  categories sit beside the accounts (70/30; accounts grouped by kind with subtotals and a total);
  below them, full width, the monthly history as bars – 12 or 24 months (switch), the year at the
  first bar and each January, transfers noted. The app's budget tab shows the
  same (span switch, tiles, money flow scrolling sideways with tap instead of hover, categories
  with ring).
- Budgets (`/finance/limits?month=`): month arrows, "Budget" (category, for me or the household,
  amount per month – applies from the shown month, earlier months keep theirs); cards Household and
  My budgets, each budget with spent of planned and percent, "… left" or "… over" (amber from 80 %,
  red over), a bar with a line for how much of the month has gone by, the own accounts' part of a
  household budget, "since …" and small bars of the months before (coloured by their budget);
  the name opens its bookings, the pencil changes the amount, ends it from this month or deletes
  it with all months. The overview (span month) shows a warning card with the budgets over or
  nearly used up, the dashboard tile one line; the app's budget tab lists the month's budgets
  with bars (read only).
- Categories tab: per category a "not evaluated" switch (block icon, e.g. loans; inherited by
  subcategories, marked in the list).
- Bookings (`?month=&account=&category=&q=`, text search over all months): filters, list by day
  with category chip (rule icon when set by a rule, receipt icon when it paid scanned receipts,
  fuel pump when it paid a fuel stop, amber "No category", transfer, split), click
  opens the dialog: imported bookings read-only with the bank's data, own ones editable; transfer,
  category select (top categories as groups), split button → parts with category or transfer, amount and note
  and the rest still to assign; "Remember as a rule" with a suggested text (counterparty without
  legal forms) for bookings that had no manual category; "Receipts paid" (links to them, the split
  explained, or "Split by receipt" after a category by hand) or "Matching receipts" with "Link";
  likewise "Fuel stop paid" (vehicle, day, litres; opens its costs) or "Matching fuel stops", and
  for a payment at a station (fuel category or a station named) "Enter fuel stop": vehicle, km,
  litres, full tank – day and amount from the booking;
  note; delete (imported ones warn that a
  new import brings them back). "Add booking" for cash and other manual bookings.
- Accounts: cards with kind, IBAN, balance, count and last date; import CSV (not for cash),
  bookings, edit (name, kind, IBAN, opening balance, archived), delete; "Imports" lists the
  imports, each removable. Import dialog: file → dry run (format, period, new/duplicates/skipped/
  unreadable, a preview with the rule's category) → import → link to the uncategorised ones. An
  unknown format shows its first rows and a column mapping (date and format, one amount or
  debit/credit, decimal, counterparty, purpose, invert), checked by another dry run.
- Categories: one card per top category with its subcategories; add, rename (presets can go back
  to their translated name), move (admins; a dialog picks another top category or a top level of
  its own; `PUT /api/budget/categories/:id` with `parentId`; a top category with subcategories
  stays, two levels only; bookings, rules, contracts and budgets keep the category id), delete
  (confirm: everyone's bookings lose it). Hint that they are shared by the household.
- Rules: suggestions on top (frequent uncategorised bookings: counterparties, count and sum
  linking to them, an editable rule text, category or transfer – cash machines preselected as
  transfer when there is a cash account – and "create rule"); then the rules as "Counterparty
  „paypal“ and purpose „steam“ and up to 60,00 € → Leisure › Hobbies" with direction, account and
  number of bookings; up/down (first match wins), edit (counterparty, purpose, either, amount
  from/to, direction, account, target), delete; "apply rules again". The uncategorised bookings
  link to the suggestions.
- **Older statements** (Finances → Accounts, button on an account with a German IBAN while
  Paperless is set up): the account's statements in Paperless before its first imported booking,
  newest first; per statement "Read" (AI) shows the balance check and the bookings (new ones
  highlighted) and "Take over n"; "Read and take over all" goes through them in a row, taking
  over those that add up.

## Contracts

Running contracts with outgoing money (housing, insurance, phone and internet, energy,
subscriptions, hosting and domains, memberships, donations, loans, taxes and levies; income such as salary or rent received stays out), found from the
bookings and kept as records of their own. Code: `packages/shared/src/contracts.ts` (matching,
detection, derived values), `apps/server/src/contracts.ts`, routes `apps/server/src/routes/contracts.ts`
under `/api/budget/contracts`, web `/finance/contracts`.

### What the bookings carry

- SEPA direct debits (Volksbank/Atruvia CSV, and other banks that keep the SEPA fields in the
  purpose) end in `EREF:`, `MREF:` (mandate reference) and `CRED:` (creditor id), read by
  `sepaRefs` without spaces, as the bank's line breaks may tear a value. A mandate usually stands for one contract (an insurer debits each contract under its
  own); payment services and shops (PayPal, Amazon) reuse one mandate for every purchase.
- PayPal debits name the merchant in the purpose ("Ihr Einkauf bei …", `payee`).
- Card payments carry the merchant as counterparty and the issuer's IBAN, the same for every card
  payment. Standing orders have neither mandate nor creditor id.

### Data model

- `contract` (per user): name, provider, kind (`CONTRACT_KINDS`), `categoryId` and `accountId`
  (optional; the account also limits matching), `amount` (positive cents per interval; changes
  only by hand or a confirmed price change), `interval` (months 1/3/6/12, 0 = irregular),
  `startDate` (taken from the first linked booking when empty), `endDate`, `minTermUntil`,
  `noticeMonths` + `noticeTo` (term/month/any), `autoRenewMonths` (null = monthly after the
  minimum term), contract number, notes, `archived`; and the **matching conditions**: mandate
  reference, creditor id, counterparty IBAN, lower-case "contains" texts for counterparty and
  purpose, amount range – all set ones must hold, none set = kept by hand, never matched.
- `contract_price` (from date, amount): the history; on creation it is read from the linked
  bookings (`priceSteps`: runs of one amount, from two bookings – half-yearly and yearly from one –
  so a single correction starts no price; the latest booking starts the contract's amount even
  alone, and the contract's amount closes it from today if the bookings end on another), else one row; then a row on a confirmed price change and when the
  amount is edited by hand. `POST …/:id/prices/rebuild` reads it from the bookings again and keeps
  planned prices (from a later day); the page then says whether anything changed.
- Dates are checked for a plausible year (`CONTRACT_YEARS`, 1950–2150), so "0227" is refused.
- `contract_dismissed` (user, suggestion key).
- `budget_booking.contractId` + `contractSource` (`match` / `manual` / null). `matchContracts`
  links bookings with source null or match to the oldest contract whose conditions hold (outgoing,
  not transfers): on CSV and Paperless imports, new and edited bookings, every contract change and
  every `GET`. A choice by hand (another contract or none) is kept; "auto" hands it back. Deleting
  a contract hands its bookings back to matching. Contracts do not touch categories.
- `budget_split.contractId` (matching only): a collective debit (one mandate, several contracts,
  split by hand with a note per part, e.g. "12-345 Hausrat") pays a contract per part.
  `matchBooking`: a part matches a contract with a purpose text found in the part's note, the
  other conditions checked on the booking and the amount range on the part; when any part
  matches, the parts carry the contracts and the booking none, else the whole booking is matched as
  above. Linking a booking by hand clears its parts. A contract's bookings, status and price
  history count a part with its own amount.

### Detection (suggestions)

`detectContracts` over the outgoing non-transfer bookings of the last 24 months (a booking with a
transfer part, e.g. a savings plan order with its fee split off, is left out): grouped by
`contractGroup` – PayPal merchant, else mandate + creditor id, else the normalised counterparty,
and without a counterparty (a bank's own fee, "Abschluss per 30.11.2026") the leading words of the
purpose up to the first one with a digit (purpose text condition; at least one word of four letters).
A split booking counts by its noted parts instead: each part goes to `<group>|note:<note>` (purpose
text = the note), and a whole booking of the group whose purpose contains such a note joins it
(the longest note wins) – so the monthly debits of one contract and its parts in the quarterly
collective debit form one series. Its suggestion is named after the note; `bookingIds` holds only
whole bookings, the parts are linked by the conditions.
Within a group, the bookings within 20 % (at least 1 €) of one of the five latest amounts are tried,
and in a mandate group finally all its debits (one mandate is one contract; a premium may rise by
more than 20 % a year); a suggestion needs ≥ 3 of them (yearly ≥ 2) whose gaps fit an interval for at least 75 % (monthly
25–35 days, quarterly 80–100, half-yearly 170–195, yearly 350–380), and the latest not later than
1.5 × the interval's longest gap; the first subset with a rhythm decides the group's contract.
Besides it, every amount that comes at least twice to the cent and is not in that contract's subset
is tried on its own (key `<group>|amount:<cents>|<interval>`, amount range exactly that amount): a
yearly fee among many other payments of the group (a shop's subscription on its shopping mandate, a
card fee next to other debits of the bank). Of those debits only the longest run whose steps each
fit the interval counts (`rhythmRun`), so a purchase of the same amount does not break the rhythm.
Groups with a booking linked to a contract (or unlinked by hand)
are left out; suggestions with a dismissed key (`<group>|<interval>`) come apart as `dismissed`. A group with other amounts as well (a
subscription among purchases at the same merchant), and every group without a mandate (a
counterparty or merchant text alone would also catch older payments outside the 24 months), gets an
amount range of −20 %/+20 %. The
suggestion proposes name, kind (from the category: built-in ones by key, own ones and their parent
by words in the name, e.g. "Abo", "Versicherung"), category and account, and lists its bookings
(newest first, purpose shortened); taking it over creates the contract with its bookings and
dismisses the key.

### Derived values (`contractStatus`)

- Cost per month from amount and interval; per year the next twelve months, a planned price from
  its day on, and only up to the contract's end (by days); irregular: the bookings of the last 12 months. Totals over running contracts (not
  archived, not ended).
- **Planned price** (`upcomingPrice`): a `contract_price` row after today with another amount (a
  cheaper first year, an announced raise). A new contract takes one in its form ("new price from");
  a saved contract keeps all its prices in the price history dialog (add, delete), which its form
  links to. `soon` within 60 days. A price for a day that has one replaces it. The amount is always
  the latest price from today or before (`applyDuePrices` on every
  `GET`), so a planned price takes over on its day; adding a price widens an amount range to take
  it (`widenRange`). A debit at the planned price shows no price change; `applyDuePrices` first
  moves a price no debit has confirmed on its own day to a linked debit of its amount within half
  an interval (`settledPrices`), so a raise debited two days after the announced day becomes that
  debit's price.
- **Price source** (`source` per price, derived, no column): `planned` (after today), `booking` (a
  linked debit of that day and amount), `manual` (all else, e.g. an old price added by hand).
- **Credits** (a refund) are never matched, only linked by hand. Next payment, missing, price change
  and price history look at debits alone; a credit only lowers the cost of an irregular contract.
- Next payment: last debit + interval; for contracts kept by hand, the end of the minimum term
  stepped forward by the renewal (paid ahead until the term ends, e.g. a domain after a transfer),
  without a term the start stepped forward.
  **Missing** when overdue by more than a third of the interval (only with conditions).
- **Price change**: the latest debit differs from `amount` – for monthly and quarterly ones only
  when the two latest agree; shown until confirmed (`POST …/:id/price` with `fromBooking`), which
  also deletes the prices within half an interval that no debit has confirmed (the price planned
  for this payment, which came at another amount; `replacedByDebit`).
- **Cancellation** (`cancellation`): to the term's end – the first end (minimum term, then steps of
  the renewal, month ends kept) whose deadline (end − notice) is today or later; to a month's end or
  any day – "now", ending after the notice, not before the start or the minimum term. `soon` within 60 days of a
  real deadline. None when the contract ends by then anyway (`endDate` in the future = cancelled or
  fixed term): the card then shows the end instead, and no next payment from that day on.
- **Ending soon** (`endingSoon`): running contracts whose end is within 60 days – a card in the overview
  under the accounts (`/finance/contracts?contract=<id>` scrolls to the contract), in the app lines in
  the finance tab's contracts card.

### UI and MCP

- Tab "Contracts": tiles fixed costs per month and year, running contracts, next cancellation
  deadline; the fixed cost tiles open a breakdown dialog (`Donut` by the page's grouping, list with the contracts,
  month/year, share of the average monthly income of the last four whole quarters, via
  `/budget/period`); suggestions with "take over" (opens the form filled in) and "hide" (hidden ones folded below, "show again" =
  `POST …/restore`); contracts grouped
  by kind or by top category (switch "By kind / By category", kept in `localStorage`; contracts
  without a category last) with amount, interval, last/next payment, warnings (missing, price change with "take
  over", planned price, cancellation deadline, amber within 60 days), bookings and price history
  behind two buttons, each a dialog (the booking list, `GET /budget/bookings?contractId=`, a booking
  opens the booking dialog; the prices with delete and rebuild), edit, delete; a suggestion's
  bookings in a dialog too;
  ended and archived ones behind a toggle at the bottom, listed below it without groups, latest end first
  (web and app). Bookings show a contract chip; the booking dialog has a
  "Contract" select (automatic, none, or one by hand) and, for a booking without a contract,
  "new contract from this booking": `/finance/contracts?fromBooking=&month=&account=` opens the form
  filled by `suggestionFromBooking` (its group's conditions, amount monthly, range without mandate).
- MCP `get_contracts` (contracts with derived values, suggestions, totals); `save_contract` for
  write tokens creates a contract or changes the fields given (prices by day and suggestions stay
  on the web).
- Android app: read only (list, detail, fixed costs breakdown), see `web-ui.md`.
- Not built yet: linking a single split part by hand, Paperless documents, calendar
  entries for deadlines.

## Pension entitlements

What the statutory, occupational and private pensions will pay later, next to what the contracts
cost today. Code: `packages/shared/src/pensions.ts` (CSV parser, pillar, totals),
`apps/server/src/pensions.ts`, routes `apps/server/src/routes/pensions.ts` under
`/api/budget/pensions`, web `/finance/pensions` (tab "Pensions"). Source: the export of the German "Digitale Rentenübersicht" (rentenuebersicht.de),
which gathers the yearly statements of all providers. It has no interface for third parties and
keeps no history, so Trackalizer keeps one value set per claim and reference date. Pension values
are forecasts of the providers and never count towards net worth.

### Source: the portal's exports

- **CSV** ("Vorsorgeansprüche"): UTF-8 without BOM, `;`, CRLF, one header row, one row per claim,
  44 named columns; amounts in German format without currency (euro), dates `DD.MM.YYYY`, an
  empty cell = no value. Columns: provider and contact (name, street, house number, town,
  postcode, PO box, country, URL, e-mail, phone, brand), `Aktenzeichen / Ordnungsbegriff` (the
  provider's reference), product type and name, start of the pension and of a lump sum, end,
  interval, kind of benefit (`Anspruch`, `Leistungsart`, `Ratenzahlung`), `Stichtag Wertangaben`
  (reference date, its own per claim), twelve values – pension, lump sum and capital value, each
  guaranteed/projected × reached (today) / reachable (at the start, with further contributions) –,
  `Stand Kapital` (current capital, not payable), and yes/no flags (pension adjusted while paid,
  no claim yet, no contributions, invalidity, survivors, social contributions, tax, `Anrechnung`).
- **PDF** "Detaillierte Gesamtübersicht": the same values printed from the browser; not needed
  when the CSV is there.
- **ZIP**: the providers' own yearly statements as PDFs (named `<date>_<provider>_<reference>_<id>.pdf`),
  each in its own layout – more detail (contributions per tariff, fund holdings, disability
  pension), but not read by Trackalizer. They belong in Paperless; each card lists them from there
  (below).

### Data model

- `pension_claim` (per user): provider, product, product type (text from the export),
  `pillar` statutory/occupational/private (`pillarOf` from the product type: statutory pension
  insurance, civil service, professional schemes, farmers → statutory; direct insurance,
  Pensionskasse, Pensionsfonds, support fund, direct promise, "betrieblich", supplementary
  pensions → occupational; the rest private; changeable by hand, an import keeps it), reference,
  start of pension and lump sum, end, kind of benefit (`Anspruch` · `Leistungsart`), `flags`
  (JSON, from the newest import), optional `contractId`, notes, `paperlessQuery` (own Paperless
  search, "" = from the reference), archived.
- `pension_value` (claim, `asOf`, twelve value columns `<pension|lumpSum|capital><Guaranteed|Projected><Reached|Reachable>`
  and `currentCapital`, cents or null; a yearly pension in the export is stored per month).
  Unique per claim and `asOf`.

### Import and linking

- `POST /api/budget/pensions/import` (`{ csv, dryRun }`, text up to 1 MB; dry run first):
  `parsePensionCsv` finds the header row by the names of provider, reference and reference date
  (a preamble is skipped), reads columns by name; rows without a valid reference date are counted
  as skipped; another file → 400 `pension_csv_unknown`. Each row is `new` (no claim yet),
  `update` (a reference date not stored) or `known`; only new and update are written. A claim is
  found again by its reference compared on letters and digits (`referenceKey`), without one by
  provider and product. The newest reference date also refreshes the claim's facts.
- A contract whose number has the same `referenceKey` and is not linked to another claim is
  offered as `suggestedContract` ("link contract"); a linked one shows its cost per month
  (amount / interval). Linking is by hand in the card or the form.
- By hand: `POST /` and `PUT /:id` (the claim), `DELETE /:id`; `POST /:id/values` (a value set,
  the same date replaces it), `DELETE /:id/values/:valueId`.

### UI and MCP

- Web tab "Pensions": tiles with the sums of the newest monthly pensions per level over the claims
  not archived (`pensionTotals`), with the portal's note that they do not simply add up and the
  lump sums as a sentence below; "Read CSV" (dialog: pick file → dry run list with status chips →
  "Take over n") and "Add entitlement". One grid of cards, ordered by pillar, the pillar as a chip
  beside the start of the pension (usually one card per pillar): the four monthly values, lump
  sum and capital value as lines when given, current capital, reference date (amber with a
  warning when older than 15 months, `isPensionStale`), linked or suggested contract, notes
  (two lines), the facts behind "Facts"; at the bottom (so the cards of a row line up) the links
  "n statements" and "Documents", each opening a dialog because both lists grow long, then add
  statement, edit, delete. The statements dialog: bars of the reachable pension from two on (a
  statement with the capital only shows that with a pale bar on its own scale; at most about
  eight year labels, always the newest), below them the list with edit and delete per statement.
  Archived ones behind a toggle. The statement form starts from the stored statement of the
  chosen date (saving replaces it, said in amber) or, for a new date, from the newest one (said
  below the date); the fields refill when the date moves to another source.
- **Pension and costs** (`coverage` in `GET /api/budget/pensions`, `pensionCoverage`):
  `fixedCosts` – the running contracts per month (`contractTotals`) without those linked to a
  claim not archived (`contributions`: paying into a pension ends with it); `expenses` – the
  average of the last 12 whole months that have expenses (`periodSummary`, transfers and neutral
  categories left out, as the overview), null without any; `projectedToday` – the newest
  projected reachable pensions, each discounted by `PENSION_INFLATION` (2 %) a year from today to
  its start (`inTodaysMoney`). `retirement` holds the yardsticks the card draws, in today's money:
  `from` – the first pension start of the claims not archived; `changes` – the running unlinked
  contracts whose amount differs in retirement: 0 when their `endDate` is before `from`, else
  their `retirementMonthly` (contract field, null = as today, 0 = ends; set in the contract form,
  by MCP `save_contract`, shown in the app's contract detail); `fixedCosts` – today's less what the
  changes save; `expenses` – the average expenses less the contributions and the same savings.
  The card labels a mark "in retirement" when it differs and shows today's value beside it; the
  help lists the changes (`pensionYardstickLines`, shared by web and app). Web card below the tiles: guaranteed reachable, the projection in
  today's money and the projection at the start as bars on one scale with marks for the fixed
  costs (amber) and the expenses (red) and their shares; below them one short line (gross or net,
  the inflation rate). The "?" beside the title (and a link in that line) opens "How the card
  reckons" with the user's own numbers: what is compared, the yardsticks (the contributions left
  out, the months of expenses, how to read bars and shares), today's money with an example (the
  biggest projected pension still to start, `todaysMoneyExample`), gross or net with the rates and
  a link to set them, and what the card cannot know. The app folds the same sections out under the
  card. Trackalizer computes no tax or insurance itself: the user enters the
  deductions they expect in retirement (`pensionDeductions` user setting, `PUT
  /api/budget/pensions/deductions`, dialog from the card's "Set deductions" link): one rate in
  percent and, behind "An own rate per pillar", one per pillar (statutory, occupational and private
  pensions bear tax and insurance very differently); a pillar without its own rate takes the
  general one. A choice of health insurance in retirement (statutory or private, `healthInsurance`)
  only switches the dialog's help text (what comes off which pillar, the private insurance's
  subsidy and falling premium); no rate is derived from it. With any rate set, `coverage.net` holds the three sums after them claim by claim
  (`netPensionSums`), the card's bars and shares use them with the gross amount beside each, and
  the note says so; without one it compares gross and says that tax and insurance still come
  off. The app shows the same, read only.
- **Paperless documents** (web and app, shown when Paperless is set up): "Documents" on each
  card (a dialog on the web, a toggle in the app) searches when opened (`GET /api/paperless/documents`, the 20 best hits by date, no stored links,
  so new letters show up by themselves; the release tag applies as everywhere). The search
  (`pensionPaperlessQuery`): the claim's `paperlessQuery`, else the reference as a phrase of its
  parts or written together (`"77 123456 1" OR 771234561`); a German pension insurance number gets
  its printed spacing (`"12 150385 D 123"`). Each hit opens in Paperless.
- MCP `get_pensions` (claims with value sets, totals and `coverage`; provider and product texts
  marked as third-party data); no write tool.
- Android app: read only, see `web-ui.md`.
- Tests use invented rows; the shared test carries the export's header row.
