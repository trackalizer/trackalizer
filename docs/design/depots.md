# Depots

Reference for the depot area (Finances → Depots): what a full portfolio tracker offers, what
Trackalizer has, and what is planned or left out – so later work can pick up from here. The
feature list was taken from Finanzfluss Copilot (looked at in Nov 2026, free and Plus features) as
a reference for scope, not for its design. After the feature list: data model, data sources
and UI of the depots.

State: ✓ built · ◐ planned / next · ○ later / idea · ✗ left out (reason)

## Features and backlog

### Overview (dashboard)

- ✓ Value over time as a line, invested capital (cost basis) as an area below it, hover readout;
  ranges YTD, 1Y, 3Y, 5Y, all-time; switch € / % (time-weighted). ○ 1W/1M and custom ranges.
- ○ "Compare with" another series (an index, another depot) in the same chart.
- ✓ Key figures (all-time): value (+ settlement cash), invested capital, price gain € and %,
  realised gains, dividends (all, last 12 months), fees & taxes, total return, IRR (IZF), TWROR,
  volatility. ○ Per range, interest, inflation and real return.
- ✓ Allocation ring by position (top 7 + others), type (ETF & funds, stocks, cash), depot.
- ✓ Top / flop since buying (gain %). ○ Of a period (1 day …).
- ✓ Depots with their settlement / giro accounts and balances (Finances overview, net worth).
- ○ Share a read-only view.

### Positions

- ✓ Table merged over the depots: name with type, ISIN and depots; shares, price with its date,
  value, cost, gain € and %, weight bar, dividends; filter by type, sort by value / gain / name;
  positions sold folded. ○ WKN, price change, choose columns, export.
- ○ Sub-view by asset class.
- ○ Look-through ("reverse breakdown"): what single stocks the funds and ETFs hold (needs fund
  holdings data).
- ○ Detail page per position: chart with buys/sells marked, its transactions, dividends.

### Transactions ("Buchungen")

- ✓ List over all depots (or one): type badge, date, security with ISIN (and "from a giro
  booking"), depot, shares × price, fee, tax, amount; filter by type, search; 100 at a time.
- ○ Edit a transaction, add one by hand, export.
- ○ Warning when an import was incomplete and corrections were booked (Trackalizer has the
  settlement account's correcting booking, but no warning).

### Analysis

- ✓ Allocation by investment (overview), asset class, own categories (assigned per security).
- ○ Regions, sectors (needs fund composition data; single stocks only roughly via ISIN country).
- ✗ Currencies (all positions quote in EUR; the underlying currency is not in our data).
- ✓ Volatility per position and depot (from monthly prices).
- ✓ Return as heatmap (months × years) and bars per year; as a line in the overview (%). ○ With/without cash.
- ✓ Development per year: start, end, money in, dividends, gain, TWR and IRR per year. ○ Inflation / real return (needs inflation data).
- ✓ Depot comparison (time-weighted from a common start; since start, p. a., volatility).
- ○ Benchmark comparison against an index.

### Dividends

- ✓ Key figures: dividends this year, last 12 months, average per month, yield, yield on cost,
  growth p. a. over 5 years.
- ✓ Bars per year, months of a year against the year before (the current year's expected ones
  stacked on top), list per year and security with change to the year before, share and total.
  ○ Yield per security.
- ✓ Forecast of the next 12 months from the depots' own history and a dividend calendar
  (estimated payment day, shares, per share, gross, net); tiles "expected 12 months" and "year
  expected"; announced dividends (exact pay and ex-day, amount) from DivvyDiary replace the
  estimates. ○ Breakdown by region and sector.

### Taxes

- ✓ Allowance (Sparer-Pauschbetrag) per year with the exemption orders (Freistellungsaufträge)
  per depot: allocated, used, available; used estimated from the year's dividends, realised
  gains, interest on the accounts at the same bank (e.g. the DKB Tagesgeld) and the year before's
  advance lump sum, or entered as the bank states it.
- ✓ Advance lump sum (Vorabpauschale) per year, depot and fund, estimated (base rate × 0.7 ×
  value at the start of the year, capped at the year's gain plus distributions, partial
  exemption 30 % for equity funds); base rates built in where published, else entered. ○ Mixed
  and bond funds (other partial exemptions), loss pots (stock losses only against stock gains),
  church tax.
- ✓ Retirement depot (Altersvorsorgedepot, from 2027; `portfolio.kind` = `retirement`): untaxed while
  saving, so left out of the taxes. ✓ Contribution years on its card (`retirementYears`, in
  `PortfolioDto.retirement`): own contribution = deposits less withdrawals (not purchases, which also
  reinvest distributions; nothing is shown when purchases but no deposits are known), the basic
  allowance to expect (`basicAllowance`, § 84 sentence 1 and § 86 EStG, checked 2027-01-01: 50 % up
  to 360 €, 25 % up to 1,800 €, from 120 €) and what is left; an estimate, in no other figure, without child
  allowance, the bonus under 25 and the rules for spouses. With a savings rate (`monthlyContribution`,
  entered by hand: deriving it from deposits fails before the first import and with one-off payments)
  also where the year ends up (`retirementForecast`: paid in + what this month still lacks of the rate +
  the rate per later month) and, if short, the rate needed from now on. ○ State allowances (Zulagen) paid out as
  their own transaction type, so they do not count as money paid in – once a real export shows how
  they are booked (2028 at the earliest); booked as a deposit they count as own contribution until
  then. ○ Net worth after the tax on the payouts.
- ○ Tax report per year (capital gains, withheld taxes, foreign withholding tax).
- ✓ DKB income statements ("Ertragsabrechnung": distributions and advance lump sums) read from
  Paperless-ngx: gross, taxable, allowance used, capital gains tax + soli + church tax, credit,
  allowance left. They give the giro credits their tax (matched by the statement number in the
  purpose), the advance lump sum as booked and the allowance used per the bank. Tax-effective
  fund mergers from the same source: old fund sold, new one bought at the stated value (gain and
  tax as with a sale). When the transactions before the first holdings statement add up to its
  positions (within 1 %), the history before it is worked out forwards (real cost basis), else
  backwards from the statement. ✗ Scalable's statements: since the move to Scalable Capital Bank
  (2026) there are no per-event statements, the monthly ones show net and US withholding only;
  the allowance used is only on the website (entered by hand) and the yearly advance lump sum
  statement – not worth a parser.
- ✓ Help icons on key figures, chart titles and columns: what a figure means and how it is made up.

### Other

- ○ Watchlist, asset search.
- ✓ Budgets per category (Trackalizer: phase 3b – own and household, per month).
- ✓ Income & expenses per month, savings rate (Finances overview).
- ✓ Prices: by hand, from the DKB export, or written by Claude from the Scalable connector
  (MCP `save_security_prices`), incl. monthly history; fetched automatically on weekday evenings
  (Lang & Schwarz, Tradegate as fallback – see Data sources below), kept per source, the best source
  of a day counts (by hand > DKB > Scalable > L&S > Tradegate); fetched prices are compared with
  the broker's of the same day, more than 1.5 % off is flagged at the position (MCP `get_price_fetch`);
  histories adjusted for rights issues are aligned to the broker's prices on reading.

## Data model

- **Depots** (`apps/server/src/portfolios.ts`, routes under `/api/budget/portfolios`; shared
  `portfolio.ts`): `portfolio` (per user: name, broker scalable/dkb/other, `kind` standard/retirement, `monthlyContribution` (retirement: savings rate), optional depot number
  `accountNumber`, optional `cashAccountId` = the settlement account, account kind `broker`),
  `portfolio_tx` (date, type buy/sell/dividend/fee/deposit/withdrawal/corporate/transfer/snapshot, ISIN, name, shares and price in
  millionths, amount as the broker states it, fee, tax, `importKey` unique per depot, `bookingId`),
  `portfolio_import` (removable with its transactions and bookings) and `security_price` (ISIN ×
  day × source, millionths of EUR; the fetched sources lstc and tradegate are shared with `userId`
  null, the sources manual, dkb and mcp – by hand, from the DKB export, or through MCP
  `save_security_prices`, e.g. read by Claude from the user's Scalable connector – belong to the
  account that wrote them (`userId`, a partial unique index each) and value only its depots;
  `DELETE /api/budget/portfolios/prices?isin&date` removes the caller's own prices of that day).
  Migration 0058 gave the existing own prices to every account holding the ISIN, the rest to the
  oldest admin. Holdings are always computed
  (`positions`/`holdings`): average cost; security transfers that cancel out per ISIN (a move
  between custodians) are ignored; a day's corporate actions form one event – ISINs going out pass
  their cost on to those coming in (weighted by stated value), one ISIN out and in (split) keeps
  it, ISINs coming in alone (rights) start at no cost, rights going out for shares of a higher stated
  value (a rights exercise) add the difference as the subscription price paid (`subscriptionPaid`;
  Scalable's export has no cash line for it, its own FIFO price includes it); a holdings statement (`snapshot`, end of its
  day) sets its positions and drops the others, and before the first statement positions are
  worked out backwards from it. A depot with a depot number also gets the transactions read from
  its owner's bookings that name it (`giroDepotTransactions`, DKB "Depot … Wertp.Abrechn. … Gesch.Art
  KV|VK … ISIN … Preis … Stück …" and "Wertpapierertrag"; read on each call, not copied; ids
  `giro:<bookingId>`). Price = the latest from the price table or the transactions
  (buy/sell/transfer/snapshot); without one, net worth counts the cost basis. The import
  (Scalable CSV, dry run first) also books the cash movements on the settlement account
  (`cashEffect`: orders net of fee and tax, dividends as credited, a subscription price on the
  incoming share leg as a transfer – also booked on a later import of the same file when the
  transaction is there without its booking; deposits, withdrawals and orders
  as transfers with fee and tax split off into fees/taxes, fees as fees, dividends through the
  rules); its first fill moves the opening balance so the balance entered by hand stays (the
  export lacks some cash movements). The DKB depot export becomes a statement on its day (cost =
  shares × entry price, its valuation prices go to `security_price` with source `dkb`), sets the
  depot number when none is set and is refused for another depot's number. MCP `get_portfolios`.
  `GET /api/budget/portfolios/dashboard?portfolio=all|<id>` (`portfolioDashboard`, MCP
  `get_portfolio_dashboard`): a depot counts from its first transaction (its holdings before then
  as paid in that day); value and invested capital at each month end; monthly returns by Modified
  Dietz (flows = buys − net sales, dividends paid out), chained to the time-weighted return; IRR
  from the dated flows; volatility from the last 36 monthly returns; positions merged by ISIN
  (`securityKind`: IE/LU ISINs and fund names = ETF) with their volatility (month-end prices of
  the last 3 years, months with a corporate action left out) and the user's own category
  (`security_category`, per user and ISIN, `PUT …/categories`); per depot its monthly returns
  (depot comparison); per calendar year start/end value, money in, dividends, gain, TWR and IRR
  over the year's span; dividends per month and security; the dividend forecast
  (`dividendForecast`, shared): every payment of a security still held from the last 365 + 45
  days recurs a year later at its gross per share (credited + tax ÷ the shares held 14 days
  before, around the ex-day) for today's shares; payments within 10 days are one; a projected day
  that has passed is received when the security paid since 45 days before it, else `late`; net per
  depot: taxable part (equity funds 70 %) covered first by what is left of its exemption order in
  that year (this year: order − use as the bank states it, its latest statement or estimated; next
  year: the order entered for it, else this year's), the rest at 26.375 %, US stocks at least 15 %
  withholding. Announced dividends (`security_dividend`, below) replace the projections within 40
  days of their pay day and add securities without history: EUR amount × the shares held the day
  before the ex-day (today's while it is ahead); received when the depot booked a payment between
  the ex-day and 45 days after the pay day (and from 10 days before it), else `late` once the pay
  day has passed. `GET …/transactions?portfolio=` lists
  the transactions of all depots, giro-derived ones included.
  `GET …/taxes?portfolio=&year=` (`portfolioTaxes`, MCP `get_portfolio_taxes`): German taxes,
  estimated – saver's allowance (`portfolio_tax_year` per user and year: allowance, base rate in
  hundredths of a percent; null = default 1,000 € (801 € before 2023) / built-in `BASE_RATES`),
  per depot the exemption order (`portfolio_exemption`, `PUT …/:id/exemptions/:year`: amount and
  the use stated by the bank, null = estimated). Estimated use = taxable dividends (gross =
  credited + tax) + realised gains of the year's sales (proceeds − average cost) + the year
  before's advance lump sum, equity funds at 70 % (all funds count as equity funds), + credit
  interest on the user's accounts at the same bank (`bankCode`: the IBAN's bank code equal to the
  settlement account's; each account for one depot; `accountInterest` reads the gross interest,
  the taxes withheld and the settlement day – the year it counts for – from the settlement's
  purpose, "Zinsen für Guthaben 75,87+ … Kapitalertragsteuer 18,97-"), at most the order; the
  interest's tax counts as withheld. Retirement depots are only named (`untaxed`); their own
  settlement account's interest counts for no depot (unless a taxed depot settles there, too), and
  the dividend forecast takes only the US withholding off them. Advance lump sum (`advanceLumpSum`, § 18 InvStG) per fund: value at the start × base
  rate × 0.7 (shares bought in the year 1/12 less per month before), at most the year's gain plus
  distributions, less distributions; the running year with today's prices.

## Data sources

- **Scalable Capital CSV** (broker → transactions → export): columns
  `date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency`,
  German numbers; only `Executed` rows. Executed rows of an unknown type are not imported but named
  in the result (`unknown`: type, rows, sum), so a new kind of credit is not missed. Types: Deposit, Withdrawal, Buy (also Savings plan), Sell
  (shares positive or negative), Distribution (amount = credited, tax for information), Fee,
  Corporate action (pairs out/in with the stated value: splits, mergers, rights), Security
  transfer (the move from Baader to Scalable bank in Dec 2025: every position out and in again).
  The export is the full history since the depot opened, but lacks some cash movements (the old
  settlement account does not add up), so the settlement balance is kept as entered.
- **DKB depot**: the banking offers only a holdings export ("depot-export-<date>.csv": date,
  depot number, name, WKN, ISIN, entry price, valuation price, shares, gain, asset class) – no
  transactions. Those are on the giro account: savings plans and orders as "DKB AG / Depot <nr>
  Wertp.Abrechn. <trade date> … Gesch.Art KV … ISIN … Preis … EUR Stück …" (one-off orders: "Stück"
  without price), dividends as "Depot <nr> Wertpapierertrag <date> … ISIN …", fund mergers as
  "Kap.Massnahmen". Trackalizer takes the export as the holdings on its day and continues (and
  works back) with the giro bookings. Older purposes (until mid-2022, mostly from statements read
  from Paperless) are upper case with words run together and no "ISIN" ("WERTP. ABRECHN.
  24.05.21<order nr> … GESCH.ART KV<name><ISIN>IHR FONDSSPARPLANPREIS … STÜCK …", dividends
  "WERTPAPIERZAHLUNG FÜR KENN-NR. <WKN> …"): the ISIN is found by its check digit and each WKN
  takes the ISIN most of its bookings name; one-off orders without shares get them from the
  nearest priced order of the security (estimate, fee unknown).
- **Orders waiting for their statement** (`apps/server/src/depotOrders.ts`): bookings from a booking source
  (`finances.md`) end after 140 characters, before price and shares. Such an order (`orderPending`; only bookings of
  a source import, a text ending right at the limit counts as cut off) is no transaction: `PortfolioDto.pending` lists it,
  the net worth counts the amount booked, value, shares and return leave it out. It is completed by putting
  "Preis … EUR Stück …" at the end of the booking's purpose, as in the bank's CSV, so fee split and depot follow
  from the existing code. Sources, matched by order number and amount: DKB's purchase statements in Paperless
  ("Wertpapier Abrechnung Kauf", `parseDkbPurchase`, refused when shares × price is not the value) – after each fetch,
  daily, and `POST /api/paperless/orders/sync` – and the giro account's CSV import. Sales have no statement parser yet:
  they wait for the CSV.
- **Security prices from exchanges** (built, `apps/server/src/prices.ts`): on weekday evenings
  after 23:15 Berlin time (L&S trades until 23:00; a missed evening is caught up after a restart;
  a run on demand, `POST /api/budget/portfolios/price-fetch`, at most once in 5 minutes per instance,
  else 429 `price_fetch_too_soon`; the status, `GET` on the same path, is worked out from the
  caller's own depots only, while a run covers those of all accounts; accepted: fetched prices are
  stored once for all accounts, so a price already there can hint that another account has or had
  the security, but not who or how much)
  the server fetches, for every ISIN a depot holds or held, the daily mid prices from **Lang &
  Schwarz** (`ls-tc.de/_rpc/json/.lstc/instrument/search/main?q=<ISIN>` → instrument id, then
  `instrument/chart/dataForInstrument?instrumentId=…&marketId=1&quotetype=mid&series=history`; EUR,
  back to 2008, split-adjusted) for the days held, weekdays only (L&S quotes on weekends too, off
  the exchanges' close); later runs refresh the last 10 days. Prices before a split the depot
  went through (a corporate action swapping old for new shares of the same ISIN) are multiplied
  back. L&S also adjusts its history for rights issues (Lufthansa 2021 ≈ −28 %, TUI 2023 ≈ −50 %),
  which the depot never booked as such: on reading, fetched prices are aligned to the broker's
  (by hand, DKB, Scalable) – more than 5 % off on both neighbouring broker days by the same ratio
  → scaled by it; off on one side only or by different ratios (the measure took effect in
  between) → those days are left out and the broker's month-end prices carry the depot. ISINs L&S does not list fall back to **Tradegate**'s last price
  (`tradegatebsx.com/refresh.php?isin=…`, JSON, some numbers as German text; `close` is the day
  before's). A network error, 429 or 5xx is tried once more after a second; the log keeps the
  network reason ("fetch failed (ECONNRESET)"). Both are unofficial site endpoints – no key, may change; the exchanges see the ISINs
  (switched off in System → Connections → Prices & dividends, app setting `security_data`). Tried with the real depots: all 13 ISINs at both, L&S within
  0.55 % of Scalable's mid price, Tradegate's last trade up to 1 %.
- **Dividends from DivvyDiary** (built, `prices.ts`, with the evening price run; switched off in
  System → Connections → Prices & dividends – app setting `security_data`, then the forecast ignores the stored
  rows too): for every ISIN held, `api.divvydiary.com/symbols/<ISIN>` (unofficial, the web app's
  backend, no key; JSON `dividends[]` with `exDate`, `payDate`, `amount` per share, `currency`,
  `forecast`, `special`) – paid and announced ones, its own estimates (`forecast: true`) left out.
  Converted to EUR at the ECB's daily reference rates (`eurofxref-daily.xml`) of the fetch and kept
  in `security_dividend` (instance-wide; each run replaces a security's rows from 400 days back);
  not listed (404, e.g. some accumulating funds) is no failure. Tried: Coca-Cola, HSBC MSCI EM, Euro
  Stoxx 50 and Amundi Prime Global listed with pay days. The personal DivvyDiary API key (read and
  write access to the user's DivvyDiary depot, as Portfolio Performance uses it) is not needed.
  Looked at and left: the Scalable connector (no dividend data), Eulerpool (key, upcoming dividends
  not per ISIN, funds unclear).
- **Brokers with an MCP server** (Scalable Capital: `mcp.scalable.capital/mcp`, OAuth with dynamic
  client registration, PKCE and refresh tokens; holdings, cash, transactions, quotes and price
  history by ISIN; access level "read only" is enough). Trackalizer cannot connect itself: the
  client registration accepts only redirect URIs of approved SaaS apps (`invalid_redirect_uri`,
  "approved SaaS allowlist"; a built-in client was tried and removed again). So the user has
  Scalable as a connector in Claude, and Claude writes the prices into Trackalizer (MCP
  `save_security_prices`; Scalable's `get_portfolio_holdings` gives each position's mid price,
  `get_security_chart` with `max` monthly closes since listing – split-adjusted, so months
  before a split are multiplied back (NVIDIA 10:1 on 2024-06-10; TUI's old line = the new one ÷ 10);
  funds merged away (Amundi LU1931974692 → IE000QIF5N15, LU1861134382 → IE000Y77LGG9) are
  priced with their successor before it existed).
  The CSV import stays the base for transactions. The Scalable CLI (device code, sessions of at
  most 7 days, glibc ≥ 2.38 – the runtime image is Alpine) would be the way to an automatic sync. The Scalable CLI (`sc`) gives the same data but
  needs a browser login at least weekly and an extra binary – not used.
- Credentials are stored encrypted (key derived from the auth secret).
- **DKB income statements from Paperless** (`POST /api/paperless/statements/sync`, `parseDkbStatement`): the
  documents titled "Ertragsabrechnung" ("Ausschüttung Investmentfonds" / "Vorabpauschale
  Investmentfonds"; depot number, "Abrechnungsnr.", payment day, shares and ISIN, gross in EUR –
  foreign currency via "Umrechnung in EUR" –, taxable after partial exemption, allowance used,
  tax base, capital gains tax, soli, church tax, "Ausmachender Betrag", and the tax pots'
  "Nachher" row: allowance left and tax base so far) go to `portfolio_statement` of the depot
  with that number. The giro booking's purpose carries the same number ("Wertpapierertrag
  <date> 0000<number>"), so each credit gets its tax. Also the documents whose text names a
  "Steuerwirksame Fondsverschmelzung" (kind `merger`: "Ausbuchung"/"Einbuchung" shares, the old
  and new ISIN, value day, "Kurswert", tax; the text may come in columns): the depot sells the
  old fund and buys the new one at that value on the value day.

## UI (web `/finance/portfolios`)

- **Depots** (`/finance/portfolios?view=overview|positions|analysis|dividends|taxes|transactions|depots&portfolio=<id>`):
  sub-tabs (scroll sideways on phones) and a depot selector (all depots or one). Overview: key
  figure tiles, performance chart (value line over invested area, € or time-weighted %,
  YTD/1Y/3Y/5Y/max, hover readout), allocation ring (position/type/depot) with a list, top & flop
  since buying. Positions: table merged over the depots. Analysis: monthly returns as a heatmap
  (months × years, diverging gain/loss colours `--div-pos/--div-neg` around `--div-mid`) or yearly
  bars, performance per year (table), depot comparison (time-weighted from a common start, lines
  with hover), asset classes or own categories (ring, categories assigned inline), volatility
  per position. Dividends: tiles (this year, 12 months, per month, yield, yield on cost, 5-year
  growth, year expected, expected 12 months), bars per year (click selects), months of the year
  against the year before with the expected ones stacked lighter, per security with change, and
  the dividend calendar of the next 12 months (by month; "due" when the estimated day has passed). Taxes: year selector, saver's allowance with its split into exemption
  orders (bar per depot), table per depot (order and bank's value editable on blur), advance
  lump sum of the year before and the running year with the base rate (editable, built-in where
  published) and per-fund details. Transactions: list with type filter and search. Figures,
  chart titles and columns that need it carry a help icon (`components/Help.tsx`: hover, focus or
  tap shows the explanation – meaning and how it is made up; one open at a time). Charts use the
  validated categorical slots `--s1…--s8` of `.viz` (index.css, light and dark steps). The depots
  view: a card per depot – value, cost, gain, distributions,
  realised, fees, settlement balance; holdings table (security, shares, cost, price with its date –
  click to enter a price –, value, gain; narrow screens drop cost and gain, phones show the shares under the name), sold positions and
  imports (removable) folded; "import export" (Scalable transactions or DKB depot export; dry run,
  then import), edit (name, broker, depot number, settlement account, archived), delete. Net worth tiles and the overview's accounts card show the
  depots' securities; the app's net worth screen too.
