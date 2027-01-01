# Changelog

All notable changes to Trackalizer are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/). While the version starts with `0.`, any release may
change behaviour or need manual steps; such steps are listed under **Upgrade notes**.

The server (Docker image, web UI) and the Android app have their own version numbers: the app's
version only changes with native changes, see [RELEASING.md](RELEASING.md).

## [Unreleased]

### Added

- **Depots:** a retirement depot (Altersvorsorgedepot) shows its contribution year: what you paid in, the basic
  allowance to expect for it and what is left up to the subsidised €1,800; earlier years are folded below. With
  the savings rate per month entered, it also says whether you will reach the full allowance this year.

### Changed

- **Depots:** the Scalable import names transaction types it does not know, with number of rows and sum, instead
  of only counting them as skipped. The note stays after the import.

## [0.4.1] - 2026-12-31

### Fixed

- **Depots:** a booking text or bank statement with thousands of spaces in a row no longer blocks the
  server for seconds or longer while it is read. What is read from them stays the same.

## [0.4.0] - 2026-12-31

### Added

- **AI:** Claude Opus 5.6 and Sonnet 5.6 can be chosen, in general and per function. Opus 5.6 only
  works with Anthropic accounts that allow 30-day data retention.
- **Finances:** bookings and balance can be fetched at the push of a button from a service of your own
  (Profile → Connections → Booking source). The bank PIN is entered for every fetch and never stored,
  nothing is added twice next to CSV imports, and the balance is compared with the bank's.
- **Depots:** securities orders fetched that way lack price and shares. They wait in the depot overview, count
  in the net worth with the amount booked, and are completed from DKB's purchase statements in Paperless or from
  the current account's CSV export.
- **Depots:** a depot can be marked as a retirement depot (Altersvorsorgedepot, from 2027). It is untaxed while
  saving: left out of the saver's allowance, exemption orders, interest and advance lump sum, and no German tax
  comes off its expected dividends. State allowances are not recognised yet.
- **Contracts:** the finance overview lists contracts that end within the next 60 days ("Ending soon"); the app
  shows them in the contracts card of the finance tab.
- **Contracts:** hidden suggestions are listed under the suggestions and can be shown again.

### Changed

- **Contracts:** ended and archived contracts open below their button at the bottom of the page, the latest end
  first (web and app). Before, they were mixed into the groups of the running ones further up.
- **AI:** the default model is now Claude Sonnet 5.6 (before: Opus 5.5 in general, Sonnet 5.5 for
  dates, receipts and statements). Settings you have already saved stay as they are.
- **Profile:** after a password change the page says what stays valid (API tokens, connected AI
  apps, passkeys, the calendar address) and where to remove it.
- **Connected AI apps:** the approval page says that the app chose its name itself. For an app on the
  device it names the app's address scheme as the place you go back to; for websites it keeps showing
  the host.
- **MCP:** open items (`get_ledgers`) are marked as containing text from third parties, like receipts
  and the shopping list.

### Fixed

- **Contracts:** a cancelled contract shows when it ends (web and app). Before, nothing on its card said so until
  the day had passed, and it could still ask to be cancelled or name a payment after its end. The costs per year
  count it only up to its end. On phones the contract cards no longer run off the screen.
- **Depots:** on phones the holdings table of a depot shows the security's name again; before, the shares were
  drawn over it.
- **Finances:** in the money flow, subcategories stand beside their category; before, a small one could
  end up next to "Invested". "Invested" shows the same amount as the tile above it (what exceeds the
  surplus comes from savings), and a click opens the transfers behind it,
  without those between your own current accounts.
- **Finances:** a click in a quarter's or year's money flow or categories opens the bookings of that
  period, not only of one month.
- **Finances:** cash paid out at the till with a purchase no longer counts as invested.
- **Finances:** a space the bank puts into the middle of a value (mandate, creditor id, time or
  cash-back in a booking text) no longer keeps a booking from its contract or receipt. Bookings
  already there are matched again by themselves.
- **Contracts:** a credit linked to a contract by hand no longer moves the next payment or shows up as a
  price change to a negative amount.
- **Contracts:** a contract that starts later and can be cancelled at any time no longer shows an end
  before its start.
- **Users:** when an admin sets a new password with the box ticked, passkeys, the calendar address,
  devices trusted for two-factor sign-in and sessions opened in the meantime are removed as well,
  not only API tokens and connected AI apps.
- **Users:** on a phone the buttons no longer cover the account's name and address.
- **Android app:** the settings behind the gear, the finance sub-pages and other pages leave room for
  Android's navigation bar, which covered their lower edge.
- **Foods:** an own food can no longer be deleted while another account has stock or prices for it;
  before, their stock and prices went with it. The delete dialog now says what of your own goes.
- **Depots:** the price-fetch status (MCP `get_price_fetch`) covers only your own depots' days and
  holdings, no longer those of other accounts.
- **Users:** accounts can no longer be deleted through the sign-in API (the web UI never offered
  it): other accounts' stock and prices for the deleted account's foods would have gone too.
  Disable the account instead.

## [0.3.0] - 2026-12-22

### Added

- **Pensions:** a new tab under finances for pension entitlements (statutory, occupational,
  private). It reads the CSV export of the German Digitale Rentenübersicht (with a dry run first;
  each yearly download adds a new statement per entitlement), shows the monthly pension guaranteed
  and projected, reached and reachable, lump sums, capital and the reference date, sums them up and
  links an entitlement to the contract with the same number. Entitlements and statements can also
  be entered by hand and edited (the form says which statement filled it in). The Android app
  shows them read only (a tile in the finances accounts tab). A card sets the expected pension
  against today's fixed costs (without the contributions to the pension contracts) and the average
  expenses, the projection also in today's money; with Paperless connected, each entitlement lists
  its letters from there (found by the reference or a search of its own). On the web the
  statements and the letters open in a dialog, and the bars of the statements fit at any count.
  The deductions you expect in retirement (tax, health and care insurance) can be set in percent,
  in general and per pillar, with help on what comes off for statutory or private health
  insurance; the card then compares the pensions net. A "?" on the card explains how it reckons,
  with your own numbers. The card measures against the costs in retirement: contracts ending
  before the first pension drop out, and each contract can take an amount for retirement in
  today's money (0 = it ends), also by MCP `save_contract`. MCP read tool
  `get_pensions`.
- **Android app:** the contracts, read only, from a tile in the finances area: fixed costs per
  month and year with the next cancellation deadline, the breakdown by kind or top category with
  the share of income, the contracts with their warnings, and each contract's term, notice, price
  history and bookings (a booking opens the booking screen). No new app build needed.
- **Android app:** the finances area has a switch at the top, Overview · Bookings · Accounts
  (accounts with net worth and contracts), instead of one long page.
- **Android app:** more areas have such a switch at the top: shopping (List · Receipts · Stock ·
  Prices, replacing the links at the bottom), a vehicle (Overview · Logbook or Readings · Costs), an
  inventory item (Details · Care), insights (Health · Money), body (History · Weighings) and
  activity (History · Trainings). No new app build needed.
- **MCP:** write tokens can create and change contracts (`save_contract`; on change only the
  fields given), for example to add a subscription found in the bookings and invoices.
- **Contracts:** a long note shows two lines on the contract card; the whole note on hover and in
  the form.
- **Contracts:** a switch groups the contracts and the fixed costs breakdown by kind or by top
  category; the choice is remembered in the browser.
- **Contracts:** a kind "Hosting & domains" for servers, web space and domains, with its own group
  on the contracts page; suggestions from a category named like hosting, server or domain get it.
- **Finances:** categories can be moved: a subcategory goes under another top category or becomes
  one of its own (admins, also through the MCP tool `save_budget_category`). Bookings, rules,
  contracts and budgets keep it.
- **Contracts:** the price history dialog takes new prices, so several announced raises (or an
  older price) can be entered. Editing a contract links to it instead of showing a field for the
  next planned price; a new contract still takes one.
- **Contracts:** the price history says where each price comes from (planned, from a debit, by
  hand). A planned price that is debited a few days later moves to that debit; confirming a debit
  at another amount replaces the planned price instead of keeping both.

### Changed

- **Docker image:** about a fifth smaller (323 instead of 397 MB unpacked): type definitions,
  source maps and sources of the packages, which the server never loads, are left out.
- **Dependencies:** new major versions of the web framework (Hono 5) and the HTTP client
  (undici 8), and newer base images. Running the server without Docker now needs Node 22.19 or
  later (the image brings Node 24).

### Fixed

- **Contracts:** a contract kept by hand with a minimum term and a renewal (e.g. a domain paid
  ahead for two years) is next due when its term ends, no longer a year after its start.
- **Contracts:** a SEPA debit whose premium rises by more than 20 % from one payment to the next
  (e.g. a yearly pet insurance) is suggested as a contract again.
- **Contracts:** a price change confirmed before the day of a planned price no longer falls back
  to the planned price on that day.
- **Contracts:** suggestions also find a yearly fee among many other payments to the same payee
  (a shop subscription on the shopping mandate, a bank's card fee) and the bank's own fees
  without a payee (grouped by the start of the purpose). Savings plan orders with a transfer part
  are no longer taken for contracts.

### Upgrade notes

- The release line moves to 0.3: with `TRACKALIZER_VERSION=0.2` (the old default) you stay on
  0.2.x. Set `TRACKALIZER_VERSION=0.3.0` in your `.env`, or take over the new default `0.3` from
  `deploy/docker-compose.image.yml`.
- The database is updated on the first start (new tables for pensions, one new column for
  contracts). Make a backup before the update if you want to be able to go back to 0.2.0.
- Android app: no new APK needed, the app version stays 0.7.0; installed apps load the new
  screens from your server.

## [0.2.0] - 2026-12-17

### Added

- **Contracts:** a new tab in Finances lists running contracts (insurance, phone, energy,
  subscriptions …) with costs per month and year. Suggestions come from recurring debits (SEPA
  mandate, PayPal merchant or payee); new bookings are linked by the contract's conditions. Shows
  missing debits, price changes to confirm and the cancellation deadline from the minimum term,
  renewal and notice period. Suggestions list the bookings they were found from; taking one over
  reads the price history from its bookings (a raise years ago included), and a button reads it
  again later (keeping a planned price and saying what it found). Collective debits split by hand
  count per part: a part whose note names a contract belongs to it with its own amount. A planned
  price (a cheaper first year, an announced raise) shows on the card, counts into the yearly cost
  and takes over on its day. A contract's bookings and prices open in dialogs from its card. The
  fixed cost tiles open a breakdown by kind (ring and list, per month or year) with the share of
  income that goes into fixed costs. Kinds "Housing" and "Taxes & levies" (guessed from the rent and
  taxes categories). Suggestions without a SEPA mandate always get an amount range, so older
  payments to the same counterparty stay out. A booking can start a new contract ("New contract from
  this booking", the form filled from it). MCP tool `get_contracts`.

- **Image provenance:** every published Docker image carries a signed build provenance
  attestation; check it with
  `gh attestation verify oci://ghcr.io/trackalizer/trackalizer:<version> -R trackalizer/trackalizer`.

### Changed

- **Dialogs** stand out from the page: a darker, blurred backdrop and a thin frame.
- **MCP:** the server tells AI clients that booking texts, calendar entries, documents, product
  names, receipt lines, security names, error texts of outside services and the client names in
  the MCP and sign-in logs come from third parties and are data, not instructions; the tools that
  return them are marked as such.
- **Request log and calendar feed:** the request log no longer shows query strings or the calendar
  feed's secret address; the feed of a disabled account stops answering.
- **Content Security Policy:** the server now sends a Content-Security-Policy with the web app
  (own origin only, no framing). A reverse proxy that frames the app or injects scripts needs
  adjusting.
- **Sign-in:** after signing in, the web app only follows a `next` address that stays on the own
  site; anything else leads to the start page.
- **Bank CSV import:** a column mapping sent with an import no longer carries text patterns; only
  the built-in bank presets pull counterparty and purpose out of one text column, and only from
  cells of up to 2,000 characters, so an oversized cell cannot stall the import.
- **Instance settings:** only admins see the MCP address allowlist and the Polar client ID; a
  price fetch on demand runs at most once in five minutes; the package size of another account's
  own food can no longer be changed (cached Open Food Facts products stay open to everyone).
- **Security prices:** prices entered by hand, read from a DKB export or written through MCP now
  belong to the account that entered them and value only its own depots; the automatically fetched
  prices stay shared. Existing prices go to every account holding the security on update. Your own
  prices of a day can be removed with `DELETE /api/budget/portfolios/prices?isin=…&date=…`.
- **Docker:** the base images of the Dockerfile are pinned by digest and updated by pull request,
  so a build always uses a known base image.
- **Docker:** the Compose files set `no-new-privileges` and drop all capabilities except the few
  the start needs; Trackalizer itself runs without any. The new `TRACKALIZER_BIND` chooses the host
  address of the port (default `0.0.0.0` as before; `127.0.0.1` is recommended when the reverse
  proxy runs on the same host). `USER_UID=0` or `USER_GID=0` now stops the start with a message.
- **File permissions:** the database, its WAL files and the backups are now readable for their
  owner only, and the container makes `/data` and an existing database private on start (it
  changes the owner of the database files themselves only, never through a link or into a
  folder). A run
  also removes snapshot files left next to the database by an interrupted backup.
- **Android app signing:** a release build of the app now requires your own signing key and stops
  with an error without it. Uploading an APK under System → App only accepts the Trackalizer
  package (`app.trackalizer`) and refuses an APK signed with the public debug key of the Expo
  template; such a key is never linked to the domain for passkeys or app links.
- **Android app and code updates:** the app asks for confirmation before signing in to another
  server than the one it loads code updates from, and System → App warns when an uploaded APK was
  built for another server address. The user guide and `SECURITY.md` describe whom the app trusts
  for its code.
- **Android app hardening:** links can no longer open the share screen with an address of their
  own; signing in to another server discards the stored sign-in of the previous one; sign-out
  also clears cached data and scheduled reminders; while the app lock is available, screenshots
  are blocked and the recent-apps preview stays blank; the app is excluded from Android backups
  and no longer requests permissions it does not use.
- **Request size limits:** the server now refuses request bodies above 15 MB (1 MB for sign-in,
  OAuth and the MCP endpoint) with 413 before reading them. The APK upload (200 MB) and the
  MyFitnessPal import (30 MB) keep their limits. The MCP log shows only the HTTP method for
  refused requests.
- **MCP log:** requests refused before the token check (MCP off, not from the local network,
  no token, blocked address) are logged once a minute per address (requests without one count as one address), and JSON-RPC method and tool
  names are cut to 100 characters.
- **MyFitnessPal import:** an export may unpack to at most 100 MB of CSV files (50 MB per
  file) and hold at most 300,000 rows and 6 million cells in all its CSV files together; larger
  exports are refused as unrecognised.
- **Paperless:** only admins may connect to a Paperless instance in the local network; other
  accounts can use public addresses only. The address is stored as origin and optional path
  (no query, fragment or user info), and link-local addresses are refused for everyone. Moving
  the connection to another host needs the API token to be entered again, and when Paperless
  redirects to another host, the token is not sent there.
- **Calendar subscriptions:** the check that keeps accounts without admin rights out of the local
  network now covers every spelling of a local address and holds for the connection itself;
  redirects are followed (at most 3) and checked again. Link-local addresses are refused for
  everyone.
- **Budget categories:** every account still adds categories, but only admins rename, leave out
  of the evaluation or delete them (in the web app and through MCP), since they are shared.
- **Household budgets:** only admins create, change and delete them; everyone still sees them.
- **MCP sign-in for apps (OAuth):** new apps such as claude.ai or ChatGPT can only register
  while MCP access is set to "from outside too"; when many unused registrations wait, the oldest
  one makes room instead of new ones being refused. Using a refresh token that was already
  replaced ends the app's access, so it has to sign in again.
- **Accounts:** accounts created by an admin need a password of at least 12 characters too,
  and the last active admin can no longer be demoted, disabled or deleted, however the request
  spells it.
- **Passwords:** a password set by an admin signs the account out on every device, and the
  admin can delete its API tokens and connected AI apps in the same step (ticked by default).
  Changing your own password always signs out your other devices.
- **Changes from other sites:** requests that change data with the session cookie are only
  accepted from Trackalizer's own address (`PUBLIC_URL`, `TRUSTED_ORIGINS`) or the Android app,
  for all routes, not just sign-in. The app sends its origin with every request.
- **First account:** creating the first account of a new instance needs a setup code. The server
  prints it to its log on start while no account exists; `SETUP_TOKEN` sets your own.
- **Sign-in:** sign-in limits, sessions and the sign-in history use the client address the
  server determines itself: `X-Forwarded-For` only counts from a reverse proxy on a local address
  or, once the new optional `TRUSTED_PROXIES` setting (IPs or CIDR networks) is set, only from
  the proxies listed there. A forwarded address that is not a plain IP leaves the client
  unknown, so MCP access "local network only" refuses it.
- **Outside data:** answers from calendar subscriptions, Paperless, waste platforms, price
  sources and Open Food Facts are size-limited while they are read. A calendar subscription keeps
  at most 20,000 events, and calendars with many changed occurrences or excluded dates are read
  much faster. Time zone names are remembered once per zone, whatever their spelling, so the
  memory they take stays small.
- **Stock, inventory, vehicles and open items:** the day a client sends along (`?today=`) is only
  used when it is within one day of the server's date; otherwise the server's date applies. The
  shared stock refresh behind the shopping list can no longer be moved to another day.

### Fixed

- **Docker image:** a small init process (tini) now runs as PID 1. It passes `docker stop` on to
  Trackalizer and cleans up the helper processes of the start script, which used to stay behind
  as three zombie processes per container start.
- **Backups on a network share:** an unreachable share (e.g. a NAS reboot with an NFS `hard`
  mount) no longer freezes the server or keeps it from starting. The backup run fails with a
  clear message instead, and the backup list shows that the storage does not answer.
- **Docker build:** a locally built image no longer picks up development databases, `.env` files,
  Android keystores or APKs from anywhere in the source tree.

### Upgrade notes

- The release line moves to 0.2: with `TRACKALIZER_VERSION=0.1` (the old default) you stay on
  0.1.0. Set `TRACKALIZER_VERSION=0.2.0` in your `.env`, or take over the new default `0.2` from
  `deploy/docker-compose.image.yml`.
- If you copied a Compose file, take over the new `security_opt`, `cap_drop`, `cap_add` and
  `ports` lines from `deploy/docker-compose.image.yml`. `USER_UID`/`USER_GID` must not be `0`.
- If your Compose file drops capabilities (`cap_drop: ALL`), add `KILL` to `cap_add` as in
  `deploy/docker-compose.image.yml`. Without it, `docker stop` cannot reach Trackalizer and the
  container ends without a clean shutdown.
- Backups written by earlier versions keep their permissions. Make the backup folder private
  (e.g. `chmod 700` on it, or `chmod 600` on the existing `trackalizer-*.db.gz` files).
- Android app: this release has app version 0.7.0 (native changes). Build a new APK and upload it
  under System → App; installed apps then offer the update.
- Android app: building a release APK now needs the four `TRACKALIZER_*` signing properties
  (see `deploy/README.md`, section "Android app"). If the uploaded APK was signed with the debug
  key, build it with your own key and upload it again; passkeys in the app work only after that.
- Backups are now first written next to the database before they are copied to `/backups`, so
  `/data` needs free space of about the database size.

## [0.1.0] - 2026-12-08

First public alpha. Trackalizer has been in daily use by its author; this is the first version
for others to try.

### Added

- **Foundation:** one container with one SQLite database; sign-in with password, passkeys and
  two-factor; automatic daily backups; German and English; light and dark theme.
- **Nutrition:** foods and barcodes from Open Food Facts, diary, daily goals with a weekend
  extra and a week budget, recipes and dishes, AI estimates from a photo or text, nutrition
  labels, MyFitnessPal import; corrections, new products and photos can be reported back to
  Open Food Facts.
- **Body and activity:** weighings (also from a photo of the scale), steps and active calories
  from Health Connect, Polar AccessLink, energy balance and an adaptive TDEE.
- **Contacts and calendar:** contacts, events with repetitions, birthdays, public holidays (DE
  by state, AT), ICS subscriptions, waste collection dates for about 175 districts, reminders.
- **Open items:** running accounts per person, recurring charges, payments and purchases.
- **Shopping and supplies:** shopping list, scanned receipts, products and prices, stock and
  reorder.
- **Inventory:** things owned with serial number, warranty and guarantee, documents from
  Paperless-ngx, maintenance tasks and reminders.
- **Vehicles:** readings, fuel and costs, reminders, tax logbook.
- **Household budget:** accounts, CSV import with categories and rules, money flow, monthly
  budgets, receipts and fuel stops linked to bookings.
- **Portfolios:** depots with dashboard, taxes and exemption orders, automatic prices, net worth.
- **Insights and AI:** insights page across the areas; MCP server with read tools for every
  area, for AI clients such as Claude or ChatGPT (API tokens or OAuth sign-in).
- **Android app 0.6.0:** built per instance and offered for download by the own server; code
  updates come from the own server.

[Unreleased]: https://github.com/trackalizer/trackalizer/compare/v0.4.1...dev
[0.4.1]: https://github.com/trackalizer/trackalizer/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/trackalizer/trackalizer/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/trackalizer/trackalizer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/trackalizer/trackalizer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/trackalizer/trackalizer/releases/tag/v0.1.0
