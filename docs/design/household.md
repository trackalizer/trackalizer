# Household: open items, shopping, supplies and inventory

Running accounts per person, the shared shopping list, scanned receipts, products, prices, the cost of the logged food, the stock and the inventory of things owned (serial numbers, warranty, Paperless documents, maintenance). The app screens of these areas are described under "Navigation by areas" in `web-ui.md`; linking receipts to bank bookings in `finances.md`.

## Data model

- **Open items** (`routes/ledgers.ts`, `packages/shared/src/ledgers.ts`): `ledger` per person
  (name, optional `contactId` – set null when the contact goes –, currency, archived),
  `ledger_entry` (day, kind `charge`/`payment`/`purchase`/`other`, description, **signed integer
  cents**: > 0 in the person's favour, < 0 in the user's; balance = sum, > 0 the user owes the
  person) and `ledger_charge` (recurring charge or standing payment: positive amount, first due
  day, `recurrence` as in the calendar without daily). Due occurrences up to the client's
  `today` (only within one day of the server's, `clientToday`; else the server's) are **booked as real entries** on every read (`bookDueCharges`,
  idempotent via `bookedThrough` and a unique `chargeId` + `date`): a deleted booking (cleaning
  cancelled) stays deleted, and a changed amount applies from the next due day on. Only while
  nothing has been booked yet does a changed start or rhythm start over. Deleting a recurring
  entry keeps its bookings. The app shows accounts and records entries; accounts and recurring
  entries are managed on the web. Bookings are **never cleaned up** (the balance is their sum,
  the history answers later questions); the views group them by month instead (`ledgerMonths`:
  current and previous month open, older ones folded to "+added · −paid · balance at month end")
  and show the average per month of the last up to 3 complete months since the first booking
  (`ledgerMonthlyAverage`) – with fixed payments it shows whether they match the charges.
- **Shopping list** (`routes/shopping.ts`, `packages/shared/src/shopping.ts`): **shared by all
  accounts of the instance** (a household) – no owner filter; `addedBy`/`checkedBy` only name who
  did it. `shop` (name, position), `shopping_item` (name, free-text quantity, note, `shopIds` –
  empty = any shop –, `checkedAt`); filtering by a shop shows its items plus those without one
  (`inShop`). Adding a name that is already open (ignoring case) returns the existing item
  (`existing: true`) instead of a second row. Checked items stay for a day (undo), then the next
  read removes them. `shopping_usual` (one row per lower-case name: last quantity and shops,
  count) feeds the suggestions while typing and "often bought"; deleting a shop removes it from
  items and suggestions. Web and app reload the list every 10–15 s while open; shops are managed
  on the web. **Bought for a person:** an item can point to a `ledger` (`ledgerId`) – only to one
  of the signed-in user's own (others see the name, `ledgerMine` false, and may keep it when
  editing). `POST /api/shopping/book` turns such items into one `purchase` entry on that ledger
  (amount = their part of the receipt, in the user's favour, text "Rewe: Milch, Brot") and sets
  `ledgerEntryId`, so they are not offered again (409 `shopping_booked`); a booked item keeps its
  person. Suggestions remember the person, but return it only to its owner. A receipt (below)
  books them with the prices from the receipt instead.
- **Receipts** (`routes/receipts.ts`, `packages/shared/src/receipts.ts`): owned by the account
  that scanned them; the image is never stored. `POST /api/receipts/scan` (image or PDF, AI
  feature `receipt`) creates an **open receipt** at once: `receipt` (shop as read, matched to a
  `shop` by name, date, time, total in cents, `doneAt`) and `receipt_line` (printed text, a
  readable name as search term, quantity – packs, or kg when `weighed` –, `price` in cents after
  discounts and without deposit, `deposit`, `state`). The same shop, date, time and total again:
  409 `receipt_duplicate`. A line's `state` is `open`, `food` (→ `foodId`, any food the user may
  see), `product` (→ `productId`) or `ignored` (deposit returns, coupons, bags). Earlier assignments
  come from the user's receipt lines at the same shop with the same text (lower-case, collapsed
  spaces): a text that always meant one thing is assigned by the next scan and fills the other
  open lines of the receipt when one is assigned; a text that meant several (one article number
  for several flavours) stays open, and the line DTO's `suggestions` list them, most used first. A line can
  be **for a person** (`ledgerId`, one of the user's ledgers): the scan gets the user's unbooked
  shopping items for a person (checked off or not) and the AI matches lines to them
  (`shoppingItemId`); at done, a person's line without one takes an unbooked item of that person
  with the same article (`sameArticle`: a word of 4+ letters in common).
  `POST /api/receipts/:id/done` needs every line assigned (409 `receipt_open_lines`), then books
  one `purchase` per person (sum of price + deposit of their lines, receipt date, "Rewe: Milch,
  Brot"), keeps it on the lines (`ledgerEntryId`) and marks the matched shopping items booked
  (and checked off). An item for a person checked off after its receipt was done takes the
  booking of such a line instead of offering a second one. Done receipts leave the open list, stay
  read-only (deletable; bookings stay) and keep their lines for prices.
- **Products** (`product`, `routes/products.ts`): things bought that are not food (washing-up
  liquid, toilet paper) – one row per concrete article (name, brand, package in g, ml or
  pieces), owned by the account. Foods get a **package** too (`food.packageAmount` in the food's
  unit; from Open Food Facts `product_quantity`, else entered; `PUT /api/foods/:id/package` for
  the account's own foods and for cached products, 404 for other accounts' foods).
- **Prices** (`priceStats` in `receipts.ts`): bought amount = packs × package, or kg × 1000 for
  weighed lines. The price of a food or product is the average per 100 g/ml (per piece) over its
  purchases of the last 90 days (total price / total amount), else its last purchase; without a
  package only per pack. `GET /api/receipts/prices` lists all bought foods and products,
  `?foodId=`/`?productId=` one with its purchases.
- **Prices by hand** (`manual_price`): for things bought without a receipt or long ago – food
  (not a recipe, 409 `price_recipe`; its price comes from the ingredients) or own product, day,
  cents, either packs or an amount in the item's unit, optional note (where bought).
  `POST /api/receipts/prices`, `DELETE /api/receipts/prices/:id`. They join the purchases
  (`manualId` instead of `receiptId`, the note as shop): an amount counts like a weighed line (no
  price per pack), packs like packs. So they feed the average, the diary costs and recipes;
  stock prices (taking out for a person) stay with the receipts.
- **Cost of the logged food** (`apps/server/src/costs.ts`, `packages/shared/src/costs.ts`): computed
  when read, never stored. A food's price on a day is the unrounded average per 100 g/ml of its
  purchases up to that day (same 90-day window), before its first purchase the price of that
  first day; a recipe's from its ingredients over its weight (cooked, else raw), ingredients
  without a price counting as nothing. Food entries get `cost` (cents, 0.1 precision; quick
  entries and estimates none); the day and each summary day get `cost` = sum plus `coverage`
  (share of the kcal with a price), null when nothing has a price; the period statistics total,
  average per day with prices and kcal-weighted coverage. A recipe returns the cost per
  ingredient at today's price, in all, per serving and per 100 g, and the unpriced ingredients.
- **Stock** (`routes/stock.ts`, `packages/shared/src/stock.ts`): per account, `stock_item` per
  food or product kept in stock (count in packs, may go below zero when the count was off) and
  `stock_move` as its history (`kind`: `count` – initial or corrected count, stored as the
  difference –, `receipt`, `take` – for a person –, `use` – used up oneself –; date, change, links
  to receipt and ledger entry). A done receipt adds its lines that are not for a person and whose
  food/product is kept in stock (weighed lines only with a known package). **Taking out for a
  person** (`POST /api/stock/:id/take` with `ledgerId`) books a `purchase` on the ledger: packs ×
  average price per pack (`priceStats`), or the amount given; without either 409
  `stock_no_price`. Deleting that booking does not put the packs back. Taking is offered on the
  stock page and from the ledger ("from stock"), "−1" marks an opened pack used up. Products can
  also be created on their own (initial count before the first receipt).
- **Minimum stock** (`minQuantity`, `listName`; `PUT /api/stock/:id/settings`): when a move takes
  the stock from at least the minimum to below it, the item goes on the household's shopping list
  under `listName` (else its name) – with quantity and shops of its last time on the list, else
  the shop of its last receipt – unless an open item of that name is there. Only the drop lists
  it: removed from the list by hand it stays away until the stock was back up. Setting a minimum
  above the stock lists it at once.
- **Use per day and reorder** (`dailyUse`, `reorderDays`; `stockOutlook` in shared): a fixed daily
  use (packs/day, e.g. dog food) is booked automatically from the day after it is set –
  `usedThrough` is the last booked day, the days since are added to the newest move when it is a
  `daily` one (one history line per stretch). Without one the use is measured over the last 90
  days from what left the stock (taken, used up, daily, counts that came out lower – a higher count
  is usually a refill without a receipt), needing 14 days of history. `daysLeft`/`runsOut` follow
  from it. With `reorderDays` the item goes on the shopping list once it lasts no more than that
  (`reorderListed` marks the run-down until it lasts longer again). There is no timer:
  `refreshStock` runs on every stock read and on the shopping list read (for everyone's stock, as
  the list is shared), with the client's `?today=` when it is a calendar day within one day of
  the server's, else the server's day (`clientToday`, `apps/server/src/today.ts`; also used by the
  inventory and vehicle routes). Settings saved without these fields (older
  apps) leave them unchanged.

## Inventory

Things one owns and wants to find the facts for later – the robot mower, the TV, the drill: serial
number, when and where bought, the invoice in Paperless, warranty end, maintenance. Area key
`inventory` in `AREAS` (switchable like the others), web `/inventory`, `/inventory/$id`.

### Data model

- **Items** (`apps/server/src/inventory.ts`, `routes/inventory.ts`, `packages/shared/src/inventory.ts`):
  `inventory_item` per account – name, category (free text, suggestions from the user's other
  items, compared ignoring case), manufacturer, model, serial number, location (room, shed …),
  purchase date, price in cents, shop (free text), notes; `status` `in_use`/`defective`/`sold`/
  `disposed` with `statusDate` (sold/disposed ones are folded away in the list, never deleted
  silently).
- **Warranty, two kinds kept apart** (German law): the legal warranty ("Gewährleistung", against
  the seller) is `legalWarrantyMonths` from the purchase date – default 24, null for none (bought
  used from a private person); the manufacturer's guarantee ("Garantie", voluntary, often extended
  by registering) is `guaranteeUntil` as a date (the form offers "n months from purchase" to fill
  it). Both ends are computed/shown per item; `coveredUntil` = the later one. Items whose cover
  ends within 60 days are marked in the list.
- **Paperless documents** (`inventory_document`): item, Paperless document id, role `invoice`/
  `warranty`/`manual`/`other`, title copied when linked (the list shows it without asking
  Paperless). Linking uses the existing Paperless search (`GET /api/paperless/documents`), prefilled
  with manufacturer, model or name; read only, nothing is written to Paperless. The item links to
  the document in Paperless (`<address>/documents/<id>/details`). Without Paperless set up the
  section is hidden.
- **Purchase proof (optional):** `receiptId` (a scanned receipt) and/or `bookingId` (the bank
  booking), both set null when the other side goes. Booking candidates (`match`): `order` – the
  purpose names an order number (`orderNumbers`: Amazon style `303-1234567-1234567`, or the value
  with a digit after "Auftrags-Nr.", "Bestell-Nr.", "Bestellnummer", "Order No." …) found in the
  OCR text of the item's Paperless documents (any amount, 120 days before to 60 after the
  purchase; Paperless errors only mean none), then `exact` – the price, 120 days before
  (prepayment, "Vorkasse") to 30 after –, then `larger` – collective bookings, closest amount
  first, at most 20, 3 days before to 30 after.
- **Budget category (optional):** `budgetCategoryId` (migration 0054). A linked booking takes it
  whole (`categorySource` "inventory", splits removed) and the item's name as note when it has
  none – unless the booking was categorised by hand; receipts linked to the booking go first. A
  collective booking (several items, or more than the items' prices) is split instead: a part per
  item with its price, category and name as note, the rest in the category the rules give the
  booking; items without a price, or worth more than the booking, take it whole (the most
  expensive one decides). Changing the category, price or name moves the booking along; removing it, unlinking or deleting the item hands
  the booking back to the rules (a note equal to the name goes). An item saved without the field
  (older app) keeps its category. The booking lists its items (`inventory`) and links to them.
- **Net worth (optional):** "Count in net worth" creates a `budget_asset` (kind `other`, the
  item's name) with the price as its value on the purchase date and keeps `assetId`; later values
  are entered on the asset as usual. Deleting the item leaves the asset (unlinked). Only for
  valuable things – off by default.
- **Maintenance and history** (`inventory_task`, pattern of `vehicle_reminder` without km): title,
  `dueDate`, repetition in months, `doneAt`, optional cents and note. A repeating task done is
  followed by a new row from the day it was done (mower blades every 3 months in season, winter
  storage yearly). A row created as already done without a due date is a plain history entry
  (repair, battery replaced) – so the done rows are the item's history with its costs.
- **Calendar:** calendar kind `inventory` (exactly one, created with the first item, cannot be
  deleted, like `vehicles`): its all-day occurrences (kind `inventory` with `inventoryId` and
  `inventoryKind` task/warranty/guarantee) are the open tasks' due dates and the warranty and
  guarantee ends still ahead of items `in_use`/`defective`. Default reminder a week before at
  09:00, so they also reach the app and the feed (titles in the feed's language).
- **Routes** (`/api/inventory`, changes answer with the item's detail; `?today=` the client's day, within one day of the server's):
  items `GET/POST /`, `GET/PUT/DELETE /:id`; documents `POST /:id/documents`,
  `PUT/DELETE /:id/documents/:did` (role); proof `GET /:id/receipts` (finished receipts within a
  week of the purchase), `PUT /:id/receipt`, `GET /:id/bookings` (expenses of exactly the price,
  3 days before to 30 days after the purchase), `PUT /:id/booking`; `PUT /:id/asset {counted}`
  (off removes an asset that still holds only the purchase value, else archives it); tasks
  `POST /:id/tasks`, `PUT/DELETE /:id/tasks/:tid`, `POST /:id/tasks/:tid/done`.
- **Errors:** `not_found` (404, also another user's item), `inventory_document_exists` (409, the
  same document twice on an item), `task_done` (409), `paperless_*` as in `architecture.md`.
- **MCP:** `get_inventory` (read): list with filters status/category/"cover ends within n days",
  or one item with its documents, tasks and history. Write: `set_inventory_budget_category` (ids,
  category or null; reads each item and saves it with the new category through the regular route,
  so linked bookings follow).

### UI

- **Web:** list grouped by category (name, manufacturer · model, location, "warranty until …"
  with a mark when it ends soon, next due task, "no invoice"/"no booking" for items in use –
  `hasInvoice`: a Paperless document with role invoice or a linked receipt; not for items marked
  `noInvoiceNeeded`/`noBookingNeeded` – checkboxes in the purchase proof section, migration 0055,
  kept when a client saves without them), search across name,
  manufacturer, model and serial number, filter "incomplete (n)"; sold/disposed folded. An item shows its facts, warranty and guarantee with the days
  left, documents (link, role, unlink, "Link from Paperless"), purchase proof, tasks ("done" with
  today, optional cost) and history with the total cost. Create, edit, status, tasks and documents
  on the web.
- **App:** list and item view as on the web (open a Paperless document in the browser), create and
  edit items, mark tasks done and add history entries; linking documents and bookings stays on the
  web.

### Later

- Photo of the type plate → manufacturer, model, serial number read by AI (feature `inventory`,
  like the odometer photo); the photo is not stored.
- Prefill purchase date, price and shop from the OCR text of the linked Paperless invoice.
- Photos of the items themselves are not stored in Trackalizer – documents belong in Paperless.
