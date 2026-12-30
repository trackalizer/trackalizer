# Web UI

## Design

- Modern and calm: cards (`card`), plenty of white space, teal accent (`brand-*` in
  `apps/web/src/index.css`), system font, numbers with `tabular-nums`.
- **Light / dark / system:** toggle in the profile menu (and on the login page), default system,
  stored in the browser. Implemented with the `dark` class on `<html>` (`@custom-variant dark`);
  `public/theme.js`, loaded by `index.html`, sets it before the first paint. The server sends a
  Content-Security-Policy (`app.ts`): scripts, styles, fetches only from the own origin, images
  also `data:` and `blob:`, no framing (`frame-ancestors 'none'`), forms only to itself – so the
  app has no inline script or style in markup (React's `style` props are fine); the logbook print
  view links `public/logbook-print.css` and is printed from the opening window.
- Recurring building blocks as Tailwind utilities: `card`, `input`, `label`, `btn-primary`,
  `btn-secondary`, `btn-danger`. Tailwind v4 only allows `@apply` on utilities, not on custom classes.
- **Icons:** Material Symbols (outlined, weight 400) from the npm package
  `@material-symbols/svg-400`, bundled as inline SVG via `components/Icon.tsx` – no icon font,
  no request to Google, only imported icons land in the build. New icon: import it there and add
  it to `ICONS`. Icons are decorative (`aria-hidden`); buttons with only an icon get an
  `aria-label`.
- Has to work on the phone (narrow width).
- **Width:** the frame (`AppLayout`) is at most 1600 px wide, for lists, tables and charts on
  wide screens; card grids (`Columns`) get two columns from md and three from xl. Forms and
  settings stay narrow on their own (`SectionLayout`, `max-w-2xl` pages).
- **Confirmations and short questions** go through `useDialogs()` (`components/Confirm.tsx`):
  `confirm(message)` and `prompt(title, …)` open a small modal (red confirm button for
  destructive actions, Escape cancels) – never `window.confirm`/`prompt`/`alert`. Every delete
  asks first, single diary entries included.

## Languages

- German and English, switchable in the profile menu (and on the login page). Default: the
  browser language (German if it starts with `de`, otherwise English); the choice is stored in
  the browser.
- Own small i18n module in `apps/web/src/i18n/`: `de.ts` defines the texts, `en.ts` must have the
  same shape (TypeScript reports missing keys). Texts with values are functions. No library.
- Numbers and dates follow the language (`de-DE`, `en-GB`).
- The server sends no UI texts: errors are codes (`unauthorized`, `not_found`,
  `invalid_input`; validation issues carry their own code such as `out_of_range` with params;
  backup runs `errorCode` + `errorParams`; Better Auth codes like `INVALID_EMAIL_OR_PASSWORD`).
  `i18n/errors.ts` translates them. Metric labels are UI texts too (`metrics` in the translations),
  the shared catalog only holds keys, units and ranges.
- New UI text: add it to both files; new error code: add it to `errors.ts`.

## Login

- Password (at least 12 characters) or **passkey** – fingerprint/face on the phone. Passkeys are
  added under Profile once the instance runs on HTTPS.
- First account via "Create the first account" with the setup code from the server log (it
  becomes admin); afterwards sign-up is closed
  and the link hidden – further accounts come from System → Users.
- Opened under another address than `PUBLIC_URL`, the login page warns (the browser would drop
  the session cookie silently) and links to the configured address.
- With two-factor sign-in on, the password step is followed by a code step (authenticator code,
  "use a backup code instead", "trust this device for 30 days", back to sign-in).
- The Android app signs in with server address and email/password (plus the code step) or a
  passkey of the server's domain (no sign-up) and locks itself with fingerprint/face on opening
  and after 2 minutes in the background.

## Android app

- Same look as the web app (stone/teal, light/dark by system), Material icons, German/English by
  device language.
- **Navigation by areas** (nutrition, body, activity, calendar, contacts, open items, shopping list, vehicles, inventory, finance, insights – catalog `AREAS` in
  `packages/shared/src/areas.ts`): tab bar = Overview (start) · up to 3 pinned areas · More. Areas
  can be switched off and pinned/ordered under **Settings** – the gear at the top right of every tab
  (saved per user on the server); areas that are not pinned keep their route without a tab button
  and open from the overview and More.
  Dialogs (add, edit entry, copy, food form, goals, values from image) open above it from the root stack.
- Overview: one tile per enabled area in the user's order – nutrition (today's calories and macros,
  "Log food" for the meal of the time of day), body (latest weight with change, body fat, date),
  activity (today's steps and active calories, the latest training session), calendar (the next
  week's dates), contacts (the favourites – starred contacts – with call and mail buttons, then the
  next birthday or anniversary within 30 days; without favourites a hint to star some).
- Calendar area: List (next 60 days by day) · Month (grid with coloured dots, the chosen day
  below); "+" and tapping an own event open the event screen (all-day, start/end with the system
  date and time dialogs, repetition, reminders as chips or the calendar's default, location,
  notes; changing or deleting an occurrence of a series asks "only this / all"). Birthdays,
  subscriptions and waste dates open read-only. Managing calendars stays on the web.
- Shopping area: a switch at the top (full width) List · Receipts · Stock · Prices, kept in the route
  (`/shopping?tab=list|receipts|stock|prices`; Receipts shows the number of open ones); the same
  screens stay reachable on their own (`/receipts`, `/stock?ledgerId=` for "From stock", `/prices`).
  The list, then "Receipts" (photograph or share a receipt, open and finished
  ones; a line opens a screen to assign it – food search, **barcode of the pack**, new food,
  product, ignore – and asks a missing package size), "Stock" (add by search or barcode with the
  packs there now, take out for a person or used up – "−1" in the list when a pack is opened –, count again;
  the list shows the days left, the item "lasts … until …" with the use per day; the daily use is
  entered per unit of the package when its size is known – "300 g a day" –, else in packs) and "Prices"; the ledger screen
  has "From stock". On the web the area has the tabs List · Receipts · Stock · Prices; products
  are managed under Prices (with their budget category for split bank bookings; the ledger form
  has one for purchases for the person). "Enter price" (Prices page, an item's history, and the
  day view's "n foods without a price") enters a price by hand: food or product, paid for packs
  or g/ml/pieces, day, where bought; in an item's history such prices show "by hand" with a bin. A finished receipt shows "Paid" with account, day and
  amount of its bank booking (open the booking's month, unlink) or the matching bookings with
  "sure"/"possible" and "Link".
- Vehicles area (list with odometer, next due and logbook gaps): a vehicle shows its odometer and
  the quick entries, below them a switch Overview · Logbook (tax) or Readings (private) · Costs, kept
  in the route (`tab=overview|log|costs`); overview: what
  is due ("done" with today and the current km), the latest trips (tax logbook) or readings
  (private) and costs, the current year's statistics; quick entries as modal screens – trip (kind
  as a segment, start km from the chain, end km or km driven; a change asks for the reason,
  "cancel trip" too), fuel/costs (kind chips, litres/kWh, full tank), odometer reading. "Read from
  the dashboard" (reading, trip end, fuel stop) and "Photograph the fuel pump" (fuel stop) take a
  photo (camera or gallery) and fill the fields; a km value that does not fit the vehicle shows a
  hint. "Send to" → "Odometer" or "Fuel stop": the read values, the vehicle as chips (the fitting
  one preselected) and on to a reading (private), a trip up to here (tax) or a fuel stop. Creating
  vehicles, reminders, export and settings stay on the web.
- Inventory area (list by category with search, warranty and next task; sold/disposed folded): an
  item shows facts, legal warranty and guarantee with days left, status, its Paperless documents
  (open in the browser), receipt/booking read-only, open tasks ("done" with optional cost and note)
  and the history; create/edit item and task/history entry as modal screens. Linking documents,
  receipts, bookings and the net-worth toggle stay on the web. A switch below the
  header: Details (facts, purchase, documents) · Care (tasks with their count, history), `?tab=`.
- Budget area: a switch at the top (full width) Overview · Bookings · Accounts, kept in the route
  (`/budget?tab=overview|bookings|accounts`). Overview: period with arrows, income/expenses/balance,
  money flow, categories, the month's budgets; Bookings: month with arrows, the month's bookings (all
  or without a category), "Add booking"; Accounts: the accounts with balances and the net worth and
  contracts tiles. Tapping a booking opens it as a modal screen: transfer,
  category as chips (top categories, then their subcategories), "remember as a rule" with a
  suggested text, note, delete; imported bookings show the bank's data read-only, split ones
  their parts (splitting on the web). "Add booking" books by hand (cash account preselected).
  Accounts, CSV import, categories and rules stay on the web.
- Contracts (read only; tile in the budget area with fixed costs per month and the next deadline):
  `contracts` – tiles (per month and year open `contract-costs`, count, next deadline), a hint to
  take over suggestions in the browser, the contracts grouped by kind or top category (switch kept
  while the app runs) with amount, interval, last/next payment and warnings, ended and archived
  ones behind a toggle; `contract` – amount, warnings, facts, term and notice, notes, price history
  and the linked bookings (each opens `budget-booking`); `contract-costs` – month/year and grouping,
  ring, share of the average monthly income of the last four whole quarters, groups with their
  contracts. Adding, editing, prices and suggestions stay on the web.
- Pensions (read only; tile in the budget area's accounts tab with the count and the guaranteed and
  projected reachable monthly sums): `pensions` – the four monthly sums, then one card per
  entitlement not archived (ordered statutory, occupational, private; the pillar as a chip, start
  of the pension) with the newest statement (monthly values, lump sum and capital value, current
  capital, reference date in amber when older than 15 months), the linked contract with its monthly
  contribution, notes, and behind toggles the facts and the statements (bars, capital-only ones
  pale), and – with Paperless set up – the documents (searched when opened, each opens in the
  browser). Below the sums the card "pension and today's costs" as on the web. CSV import, entry
  and editing stay on the web.
- **Reminders as local notifications** (`expo-notifications`, `lib/reminders.tsx`): the app asks
  `GET /api/calendar/reminders` for the next 30 days and schedules them on the phone (channel
  "Calendar reminders", up to 100) – no push service. Rescheduled on start, on coming to the
  foreground and after every calendar change; so the app has to be opened at least once a month.
  Notification permission is asked when the first reminder is due; if refused, the calendar
  shows a hint with "open settings". Tapping a reminder opens the calendar.
- Contacts area: search, group chips as filter, favourites first, call button per row; the contact screen shows phones
  (call, text), emails, addresses (maps via `geo:`), birthday and further dates, notes, with
  "edit" (same fields as the web, birthday with "year unknown").
- Nutrition area: switch at the top (full width) Diary · History · Foods; the choice and the day
  are route parameters (`/nutrition?tab=diary&date=…`), so the overview and the history open a day.
- Body area: "Body values from image", a switch at the top History · Weighings (`?tab=`): history
  chart and latest value per metric, or the last weighings
  (values of one moment, with their source) with delete – weighing values only (`?daily=false`).
- Activity area: a switch at the top History · Trainings (`?tab=`). History: today's steps and
  active calories, history chart and latest daily values (`?daily=true`); Trainings: training
  sessions, the Polar card and the Health Connect card (shown on History too while there are no
  values yet): allow access, which values it
  reads (after a sync: which app delivered each value, or "no data"), last sync with the number
  of daily values, "Sync now", Health Connect settings.
- Day view: date with arrows (tap = today), calories against the target as a bar, macros
  smaller, the cost of the day (when receipts give prices), then the meals with their entries
  (meal and entry cost next to kcal and amount); pull to refresh, long press deletes an entry.
- Tapping an entry edits it: meal (2×2 choice), amount in g/ml or servings (food) or name and
  nutrients (quick entry, estimate), delete; a star marks the food as favourite (also in the
  amount step). "Copy" per meal: pick day (arrows) and meal, all entries preselected.
- History: week (bars with the target line) or month
  (calendar), coloured by rating as on the web, with the same statistics; tapping a day opens it.
- Tapping the calorie summary opens the goals: daily target and macros, direction and pace, the
  calculation for automatic goals; "Change in the browser" opens the goals page on the web.
- More tab: name and server, areas that are not pinned, goals, "Settings in the browser"
  (opens `/profile` on the server) and sign out (with confirmation); below, the APK version and
  build and the running code update (date and short ID, or "built in") for bug reports.
- "Body values from image" (`/measure`): pick the result image the scale app shared (Huawei Health can only
  share a picture) from the gallery → AI reads date, time and values → review (date/time and one
  field per value shown; empty fields are skipped, implausible ones block saving) → saved as one
  weighing. The same weighing again (same date and time) asks "already saved – replace?".
- **"Send to" → Trackalizer** (Android share target for images, `expo-share-intent`): "Image
  received" asks what the image shows – body values (scale), estimate dish, nutrition label;
  odometer and fuel pump (vehicles) – offering only targets of enabled areas, the choice of last
  time first and marked. The image is prepared once and handed to that screen, which starts right
  away (values from image, AI estimate for today and the meal of the time of day, own food from the
  label). Android does not tell the sending app, and asking is quicker, free and never wrong
  compared with letting the AI guess; an optional "detect automatically" could come later.
- Foods: own foods, list with filter, "Create own food", tap to edit (same form incl. label photo; the
  app edits the first serving and keeps further ones), delete (refused while a recipe uses it).
  Changes only affect future entries.
- "Add" opens a dialog per meal: Barcode (camera), Quick, AI estimate (camera or gallery plus
  description, review as on the web) and the search (recent/favourites/recipes, Open Food Facts
  on Enter or button), then the amount in g/ml or servings. It stays open for several foods.
- Own food (button below the search, or "Create as own food" for an unknown barcode): form with
  "Photograph label" (AI, camera or gallery) that fills the values; after saving, the amount step.
- Open Food Facts values differ from the pack: "Values wrong? Create your own version" in the
  amount step opens the form with name, brand and barcode; own foods win on the next scan of the
  same barcode, entries already logged keep their values.
- Recipes are edited on the web; rarely used settings (AI models,
  backups, APK, passkeys) stay in the web app.
- Update banner on the day view: "A new version has been downloaded – Restart" (code update) or
  "App version x is available – Install" (newer APK on the server).


## Overview (web `/`)

- Like the app's overview: one tile per enabled area in the user's order (area settings are made
  in the app). Nutrition: today's calories and macros against the targets, "Add to <meal of the
  time of day>" opens the add dialog. Body: latest weight with change, body fat and date, weight
  chart of the last 3 months, quick weight entry. Activity: today's steps and active calories,
  the latest training session. Contacts: the favourites with call and mail links (the name opens
  the contact), below the next birthday or anniversary within 30 days – birthdays of the week
  also show in the calendar tile. Each tile header links to its area.


## Header and profile menu

- Header: logo, main navigation – overview · the pinned areas (up to 3, always shown) · the other
  enabled areas as far as the width allows · "More" menu with the rest, only when something does
  not fit; all in the user's order (area settings shared with the app; `AREA_LINKS` in
  `apps/web/src/lib/areas.ts`; widths measured from an invisible copy of the buttons, refitted on
  resize, in `pages/AppLayout.tsx`); while an area from "More" is open, the button
  shows its name, and "Customise areas" links to **Profile → Areas** (on/off, pin up to 3, order;
  the same setting as the gear (Settings) in the app, saved at once). Labels from `sm` on (overview from
  `md`), icons only below. Avatar at the right. Everything else sits
  in the **profile menu** behind the avatar: name and email, Profile, System settings (admins), language,
  colour scheme, sign out – keeps the header to one line on the phone.
- Avatar: profile photo or the initials of the name.

## Profile and system settings – sections with sub-pages

Both use `SectionLayout`: sub-page navigation on the left (tabs on the phone), every sub-page has
its own URL, the bare path redirects to the first one. New sub-page: route in `router.tsx` plus
an entry in the layout's item list. Outside services are grouped under **Connections**
(`…/connections`: an overview with a line per service, `components/ConnectionsOverview.tsx`;
the services as its sub-pages `…/connections/<service>`); the old addresses (`/profile/polar`,
`/profile/paperless`, `/profile/openfoodfacts`, `/profile/import`, `/system/polar`, `/system/mcp`)
redirect, the query kept.

### Profile (`/profile/…`) – personal

- Account (`/profile/account`): photo (resized in the browser to a 256 px square, WebP or JPEG; stored in the database
  table `user_photo` so it is part of every backup, served by `/api/profile/photo?v=…`, which
  `user.image` points to), name, email (read only).
- Body data (`/profile/body`): sex, birth date, height, activity, BMR formula – used by
  automatic goals.
- Security (`/profile/security`): password change (other sessions are signed out; names what
  stays valid – API tokens, AI apps, passkeys, calendar address – and where to remove it), two-factor
  sign-in (password → QR code and key → first code → backup codes shown once with download/copy;
  when on: new backup codes, switch off), passkeys
  (named after browser and system, e.g. "Chrome unter Windows"; rename, remove with confirmation).
- Devices & sign-ins (`/profile/sessions`): signed-in devices (browser/system or "Trackalizer
  app", date, IP; sign out one or all others) and the sign-in history of 180 days including
  failed attempts.
- AI (`/profile/ai`): enable, provider, model, API key (write-only field, "stored (…1234)",
  remove), thoroughness (effort), prompt caching, fallback model on refusal, test connection.
  Below it one sub-page per AI function (`/profile/ai/estimate`, `…/label`, `…/body`, `…/dates`, `…/receipt`, `…/vehicle`,
  `…/statement`): model and thoroughness, each "same as general" or its own. Sub-pages show in the navigation while the
  AI area is open (indented on wide screens, extra tabs on the phone).
- API tokens (`/profile/tokens`): create (name, "read only" or "read and write measurements"),
  the token is shown once with a copy button and a ready `claude mcp add …` command; list with
  hint, created, last use and IP; rights changeable per token (select, no new token; a note says
  MCP clients see changed tools after reconnecting); delete with confirmation. A box "claude.ai,
  ChatGPT & co." gives the connector address (`<origin>/api/mcp`, copy button): those apps sign
  in by OAuth and show up in the list as "App sign-in" (client name, no hint; deleting ends the
  access). Below: the requests made with the own tokens (time, outcome, tool and arguments, IP, client).
- **OAuth consent** (`/oauth/authorize`, outside the app layout): sends to the login page first
  (`/login?next=…`, only paths of this site: `safeNextPath` in shared parses it against the own
  origin, refuses backslashes, control characters and a parsed path that starts with `//`, and
  goes to the parsed path, query and hash;
  the login page checks it again, since the router merges the root route's unchecked search in), then shows which app asks (with a note that the name is
  the client's own and unchecked), where the browser goes back to (the host for http(s), else an
  app on this device named by its scheme: `redirectTarget` in shared), whether it already has access, the rights (read, or read and write; preset from the
  requested scope) and a warning when MCP is not set to "Internet"; Allow / Deny return to the
  app; an invalid or expired request says so instead of redirecting.
- **Connections** (`/profile/connections`): overview of Polar, Paperless, booking source,
  Open Food Facts and MyFitnessPal, each a sub-page:
- **Polar** (`/profile/connections/polar`): "Connect with Polar" (a plain link to `/api/polar/connect`, Polar
  sends the browser back with `?connected=1` or `?error=<code>`), status, last sync and error,
  "Sync now", disconnect (asks first). Without client: hint and link to System → Connections → Polar.
- **Open Food Facts** (`/profile/connections/openfoodfacts`): OFF user name, password (write-only), server
  (production or the staging server), "test sign-in", "remove account" – for reporting products
  (see `nutrition.md`).
- **Booking source** (`/profile/connections/booking-source`): address, token (write-only), test listing which of its
  accounts match one of the user's by IBAN; the fetch button sits on the account (Finances → Accounts).
- **Paperless** (`/profile/connections/paperless`): address, API token (write-only, "stored (…1234)") and
  release tag (only documents with it are read), save, "Test connection" (shows how many
  documents are released), remove token.
- **MyFitnessPal** (`/profile/connections/myfitnesspal`): import of a MyFitnessPal export (ZIP;
  see `nutrition.md`).

### System settings (`/system/…`) – the instance, admins only

The profile menu shows the entry only to admins; others get a hint on the page.

- **Users** (`/system/users`): accounts with admin/disabled badge, creation date and last
  sign-in; set password (inline form; ends the account's sessions, "also delete every other
  access": API tokens, connected AI apps, passkeys, calendar address; ticked by default → `DELETE /api/users/:id/tokens`) and disable (asks first)/enable for other accounts;
  "Create account" (name, email, password ≥ 12 characters, role user).

- **App** (`/system/app`): upload a new APK or remove it (downloading is under Profile → Android
  app, `/profile/app`, for every account via `/api/android/download`); shows version and build (read from the APK), size,
  upload date and SHA-256, plus the code update this server hands out and a warning when APK and
  code update belong to different app versions. Kept in
  `APP_PATH` (Docker: `/data/app`), not part of backups.
- **Backup** (`/system/backup`): schedule (time with the server's time zone, count to keep), "Back up now", list
  with download and delete, result and reason of the last run.
- **Log** (`/system/log`): runs of the background jobs (table `job_run`, 90 days) – backup,
  Polar (one row per hourly pass over the connected accounts), calendars (subscriptions and
  waste dates, one row per pass that synced something), prices (weekday evenings), off (monthly
  lookup of products reported to Open Food Facts): time,
  outcome (OK / partly / error), job, duration, the summary or the failed parts (account,
  calendar or ISIN with its error); filter by job and "errors only". Runs with nothing to do are
  not written. Grouped by day (today, yesterday, date; entries and errors counted in the
  heading), the newest day open, older ones collapsed (`components/DayGroups.tsx`). MCP `get_job_log` (admins).
- **Connections** (`/system/connections`): overview of Polar, Prices & dividends and MCP, each a
  sub-page:
- **MCP** (`/system/connections/mcp`): endpoint address, reachability off / local network only / from outside
  too (with a hint each), the address the server sees for this browser and whether it counts as
  local or is allowlisted, the allowlist (one IP/network per line, "add my address"), link to the
  API tokens. Below: the access log of all requests ("refused only" filter) with the addresses
  blocked right now on top, grouped by day like the job log (also the own tokens' log in the profile).
- **Polar** (`/system/connections/polar`): callback address to register at Polar, client ID, client secret
  (write-only; empty keeps it).
- **Prices & dividends** (`/system/connections/securities`): switches for fetching prices (Lang & Schwarz,
  Tradegate) and announced dividends from DivvyDiary (with the prices), both on by default, saved
  on change (app setting `security_data`; `GET/PUT /api/budget/portfolios/price-fetch/settings`).
