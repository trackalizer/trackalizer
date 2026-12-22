# Nutrition

Foods, diary, recipes, dishes and daily goals: data model, sources and UI. Cross-cutting topics (stack, auth, AI, MCP) are in `architecture.md`, general UI rules in `web-ui.md`.

## Data model

- **Nutrition:** `food` holds nutrients per 100 g/ml (one column per nutrient, null = unknown;
  catalog `NUTRIENTS` in `packages/shared/src/nutrition.ts`), unit, servings (JSON) and
  `source` ("off" = cached Open Food Facts product without owner, "own" = belongs to a user).
  `food_entry` is one eaten item: `date` as local calendar day (`YYYY-MM-DD`, no time zone
  conversion), `meal` (breakfast, lunch, dinner, snacks, drinks – fixed), amount in the food's unit,
  optional serving label and count. Name and nutrient **totals are copied** at entry time, so
  the history stays stable when a food changes or is deleted; editing the amount scales the
  stored totals. `sourceId` + `externalId` for imports (MyFitnessPal).
  `food_favorite` (user, food) marks favourites. `kind` of an entry: `food` (food × amount),
  `quick` (values entered directly, no food) or `estimate` (AI estimate reviewed by the user).
- **Recipes:** a food with `source` "recipe" (owner, unit g, one unnamed serving) plus `recipe`
  (servings, optional cooked weight) and `recipe_ingredient` (food, amount, position). On save
  the nutrients per 100 g are computed from the ingredients (`calculateRecipe` in
  `packages/shared/src/recipes.ts`) and stored on the food row – searching and logging then work
  as for any food. Per 100 g refers to the cooked weight if given (cooking changes water, not
  nutrients), else to the ingredient weight (ml counted as g). No recipes inside recipes. Own
  foods used as ingredients cannot be deleted (`food_in_use`); the same answer when another account
  has the food in stock, or prices for it (by hand or from receipts). The own stock and hand-entered
  prices go with the food; the delete dialog says so.
- **Dishes:** `dish` (owner, name) and `dish_item` (position plus a copy of a diary entry: kind,
  optional food link, name, amount, serving, totals). Saved from chosen diary entries
  (`POST /api/dishes`); logging (`POST /api/dishes/:id/log`, factor 0.1–10) inserts the parts as
  single entries with amount, servings and totals scaled – unlike a recipe, which is one food.
  The editor replaces name and parts at once (`PUT /api/dishes/:id`; helpers `resizeDishItem`,
  `dishItemFromFood` in `packages/shared/src/dishes.ts`). `POST /api/dishes/:id/copy` (name from
  the UI, "… (Kopie)") copies any dish, also one of another account, as a new own dish.
  Copies, so a dish stays when entries or foods change. Entries of one logged dish share
  `food_entry.groupId` + `groupName` (also set on the entries a dish was saved from; copying a
  meal gives the copies a new group); `DELETE /api/diary/groups/:groupId` removes the whole group.
- **Goals:** `user_profile` (sex, birth date, height, activity level, BMR formula – one row per
  user) and `nutrition_goal` (settings as JSON, valid from a day on; one row per day at most).
  A day is measured against the goal valid then; days before the first goal use the first one. Automatic goals store only the settings
  (direction, pace, protein g/kg, fat %); the targets are computed per day from the weight
  (and body fat) measured up to that day and the age then – see "Daily goals" below.

## Daily goals

Computed in `packages/shared/src/goals.ts` (server for the diary, web for the live preview):

1. BMR with the chosen formula: Mifflin-St Jeor (default), Harris-Benedict (revised 1984) or
   Katch-McArdle (lean mass, needs body fat – scales measure it by bioimpedance, imprecise).
2. Total expenditure = BMR × activity factor (1.2 / 1.375 / 1.55 / 1.725 / 1.9), or with
   activity "measured": BMR + measured active calories × share (100 / 75 / 50 %, default 75).
   Past days (before the client's `today`, sent with diary and summary requests) use the day's
   own value, later days the average of the last 7 full days (at least 3 with values), today
   that average or today's value so far if higher (a big training raises today's target at
   once, like MyFitnessPal's exercise calories; a quiet day lowers it only once over); without
   values the factor applies (`activeMissing`). Values come from any connector by
   `externalId` `activity.active_energy:<date>`, Polar first. Week/month statistics use the same
   expenditure for the energy balance.
   With activity "adaptive" the expenditure is estimated from the user's own data
   (`estimateAdaptiveTdee`): over the 84 full days before the day (for later days: before
   today; 12 weeks because 4 swung by ±350 kcal on two years of real data) the average intake of the logged days – days without entries are left out, not
   counted as 0 – minus the slope of a least-squares line through all weighings × 7700 kcal/kg.
   It needs 14 logged days and 3 weighings spanning 14 days; outside BMR … 2.5 × BMR it counts
   as implausible (partly logged days). Missing or implausible: the factor applies and the UI
   says why. The goals response carries the estimate always, for comparison.
3. Lose/gain: ± pace × 7700 kcal / 7 per day; never below the lower limit – the BMR, or an own
   value (`minKcal`, from 1200 kcal) for people whose expenditure is barely above it. The
   calculation shows the deficit that remains after the limit, the fastest pace that fits, and
   warns when the target is below the BMR. Rounded to 10 kcal.
4. Protein = g/kg × weight (default 1.8), fat = % of kcal (default 30), carbs get the rest.

Sex is male or female only – the formulas know no other. Manual goals are four fixed numbers
and need no profile.

**Weekend extra** (`weekendExtra` on both kinds of goal, 0–1,000 kcal, default 0; `splitWeek`):
Saturday and Sunday get that much more, Monday to Friday 2 × extra ÷ 5 less (rounded to 10 kcal),
so the week keeps 7 × the daily target. Protein stays; carbs and fat follow the kcal left after
it. The lower limit applies to the week's average (the daily target before the split); a weekday
below 90 % of the BMR is pointed out (`split.belowBmr`). Days are rated against their own split
target. The diary day carries `week` (`weekStatus`): the seven targets' sum, eaten and planned on
the days before, and the day's budget = week target − eaten before − the later days' targets.

## Data sources

- **Open Food Facts:** open food database with barcodes and many German products; basis for
  search and scanning. Read only, no account needed; requests carry a `User-Agent` naming
  Trackalizer, as OFF asks.
  - Search: `search.openfoodfacts.org/search` (the old `cgi/search.pl` is often unavailable).
    Only on explicit request ("Search Open Food Facts" / Enter) because of OFF's rate limits;
    typing searches the local foods only.
  - Barcode: `world.openfoodfacts.org/api/v2/product/<code>`, after the local foods.
  - Every product used lands in the local cache (`food` with `source` "off", no owner, shared by
    the instance). Products without name or energy value are skipped – the user creates them
    as own food (with barcode).
  - Mapping: name in the UI language, else the generic one; first brand; kcal from kJ if
    missing; `serving_quantity` becomes a serving; the unit is what the nutrients refer to:
    `nutrition_data_per` (100g / 100ml – OFF keeps 100 ml values under its `_100g` keys, and a
    drink may be recorded per 100 g), else `ml` if the product is sold in ml
    (`product_quantity_unit`, else the `quantity` text – the search API has only that – or a
    serving in ml); the pack amount from `product_quantity`, else the `quantity` text (not for
    multipacks, and only when the pack's unit is the nutrients' one).
  - Data is ODbL: the UI shows the source next to OFF results.
  - Wrong values: create an own food with the same barcode (label photo); the barcode lookup
    prefers the own food, logged entries keep their values.
- **Nutrition label photo:** photograph the label of an unknown product, the AI model chosen
  in the profile reads name, nutrients per 100 g/ml and serving size into the "own food" form
  for review (see `architecture.md`, AI requests); off unless AI is set up. With a barcode the
  photo is kept until the product is reported to Open Food Facts (below).
- **MyFitnessPal:** no public API. Replace rather than connect: import the history from the
  export (Premium, "Export data": a ZIP with CSVs; it may refuse long ranges – two years work)
  under Profile → Connections → MyFitnessPal (`apps/server/src/mfp.ts`, `POST /api/import/mfp`).
  - Limits: upload 30 MB; from the ZIP at most 20 CSVs, each read once, at most 50 MB per file
    and 100 MB together unpacked (`zip.ts` stops inflating at the limit); all CSVs of one export
    (or the single CSV) together at most 300,000 rows and 6 million cells (`parseCsv` stops at
    the limit). Larger exports are refused as unrecognised.
  - Files are recognised by their headers (German or English), not by name. Nutrition: per day
    and meal only the **totals** (no single foods) → one quick entry "MyFitnessPal" per meal
    (own meal names → snacks); salt = sodium × 2.5. Measurements: weight (kg, or lb converted).
    Exercise: the steps of a connected device ("Polar calorie adjustment" rows, maximum per day)
    → `activity.steps`; other rows with minutes → `exercise` (sport guessed from the name).
    The device's calorie adjustment is not imported (it is not active kcal).
  - Local days via the browser's time zone: weighings at 08:00, steps at midnight, trainings at
    noon (`timeKnown: false` in the API, so the UI shows only the day). One data source "MyFitnessPal" per user, external ids `meal:<date>:<meal>`,
    `<metric>:<date>`, `exercise:<date>:<name>:<n>` – importing again updates instead of
    doubling. Days with own data stay untouched: diary days with other entries, weighings or
    steps of that day from elsewhere, trainings of that day from Polar.
  - Choosing the file shows a dry run (found / new / already imported / skipped per part); the
    parts can be deselected; "remove import" deletes everything of the data source.
  - Later: the same import page for other apps (Cronometer, Lose It!, Yazio, FatSecret …) –
    one reader per export format producing the same `MfpData`-like structure.

## Contributing to Open Food Facts

Own foods with a barcode that OFF lacks or has wrong values for are reported back – with the
user's own OFF account, one product at a time, only after explicit confirmation
(`apps/server/src/offReports.ts`, `offWriter.ts`, shared logic in `packages/shared/src/off.ts`).

- **Cases** (derived, no own column): an own food of the user with a barcode and an `off` cache
  row with the same barcode = **correction**; no `off` row (or checked and unknown at OFF) =
  **new**; without a barcode = cannot be reported. `offCompare` puts every field either side
  knows next to each other and marks what differs beyond rounding (kcal ±1, salt ±0.01, other
  grams ±0.1, pack size and serving ±0.5, the base of the nutrients, name and brand ignoring
  case); only those can be sent, our empty values never; a correction without differences
  besides the serving is no case (`offReportable` – the serving is often one's own portion; it
  can go along with other changes). A new product is
  only ready after "Check at OFF" (we only know products we have fetched); the check works for
  corrections too and tells which images OFF has selected.
- **Photos** (`food_photo`: food, kind `front` / `nutrition` / `ingredients`, JPEG up to 2000 px
  on the long side, in the database): only for reporting. The label photo of the own-food form
  (web and app) is kept when the food has a barcode. Deleted after the upload or with "do not
  report"; briefly part of backups while they exist. Needed (`offPhotoNeeds`): **new** – front
  and nutrition table required, ingredients optional; **correction** – nutrition table
  recommended when nutrients or the unit differ, front when name, brand or pack size do; a
  differing serving alone asks for none.
  A photo OFF already has counts as there.
- **Asking for photos (app):** after a barcode scan of an own food with an open case (logging,
  receipt line, stock), the scanner asks for the missing required or recommended photos while
  the product is at hand – "Take photo" (camera, one after the other) or "Not now" (quiet for
  that product for 30 days, kept on the phone); while a photo goes up the scanner shows
  "Front is uploading (1/2) …" and pauses, then "Photo saved" before it goes on. The app's Foods
  tab lists the open cases with their checklist and a photo button per missing photo (with the
  same status line on the card); sending is done on the web, whose photo cards show a spinner
  while uploading and "Saved" afterwards.
- **Account:** OFF user name (not the email) and password per user (`user_setting`
  "openFoodFacts", password encrypted like the Paperless token) and the server – production
  `world.openfoodfacts.org` or the staging server `world.openfoodfacts.net` (HTTP basic auth
  "off:off", its own accounts; writes there never reach the real database; values read there do
  not go into the shared cache). "Test sign-in" uses `cgi/auth.pl` (`body=1`, 403 = refused).
  OFF plans to replace password sign-in by Keycloak tokens – then this part needs a change.
- **Language:** OFF keeps the name and the photos per language (`product_name_de`, `front_de`),
  the numbers count for all. The report view asks for the language of the pack (default German);
  a new product gets it as its main language (`lang`).
- **Sending** (API v2, the stable path): `cgi/product_jqm2.pl` (form fields; `lc`, `app_name`,
  `product_name_<lang>`, `brands`, `quantity`, `serving_size`, `nutrition_data_per` 100g/100ml,
  `nutriment_<id>` with its unit; fields left out stay at OFF; "not modified" counts as done),
  then each photo via `cgi/product_image_upload.pl` as `front_<lang>` etc. (selected at once; the
  same picture again counts as done). Only ticked fields that differ go out; a new product always
  gets its name. Our `User-Agent` as for reading; no automatic sends, no rate limit for writes.
- **Afterwards:** `off_contribution` (one row per food: status open / sent / dismissed, last
  check with "known at OFF" and OFF's images, hash of our values at send or dismiss, fields and
  photos sent, error code of a failed send). A change of our values reopens a sent or dismissed
  case – not of the serving alone (the hashes leave it out; "2:" marks them, older ones included
  it and still compare). After sending, OFF is read again (production: the cache too) and a hash of OFF's values
  kept (`offValuesHash`); when it now matches, the web offers to delete the own food (diary
  entries keep their values) – keeping it is fine: the barcode lookup prefers it, so later edits
  at OFF never reach the diary.
- **Monthly lookup** (job `off` in the job log): sent products whose last check is 30 days old
  are looked up at OFF again (hourly runs, at most 20 per run, 5 s apart – OFF allows 15 product
  reads a minute). OFF's values changed since the send → the case opens again with
  `changedAtOff` ("changed at OFF", with a note in the report view); unchanged → stays sent.
  Products sent before this existed get their reference at the first lookup.
- **API** (`/api/off`): `GET/PUT settings`, `POST settings/test`, `GET cases`, `GET cases/:foodId`,
  `POST cases/:foodId/check?lang=`, `POST cases/:foodId/photos` ({kind, image}), `GET/DELETE
  cases/:foodId/photos/:kind`, `POST cases/:foodId/send` ({fields, photos, lang}), `…/dismiss`,
  `…/reopen`. Errors `off_not_configured`, `off_invalid_login`, `off_rejected`,
  `off_unavailable`, `off_not_checked`, `off_not_open`, `off_nothing_to_send`.
- **UI (web):** Foods → "Open Food Facts" (`?list=off`): sections open, sent (date, link to the
  OFF page), not reported (reopen); one row per product with name, brand, barcode, case and a
  checklist – values (count, or "check at OFF" for an unchecked new one), front, nutrition,
  ingredients (tick = ours or at OFF, red/amber circle = required/recommended missing, grey =
  optional, dash = not needed) – and the state ("ready to send", "photos missing", "check at
  OFF"). The serving is unticked by default ("only send it when the pack states this serving" –
  ours is often one's own amount; nutrients are per 100 g/ml either way). Without an account a note points to Profile → Connections → Open Food Facts. Own foods with an open
  case carry a small "OFF" mark in the own list. The report view: the language of the pack, OFF's
  value next to ours for every field (a tick on the differing ones, "=" for the same, OFF-only
  values without one; the base "per 100 g / per 100 ml" as its own row, and when it differs a
  note that the numbers differ slightly because of it (density) although both are right), the photos (preview, take/replace, remove), the licence note (values
  ODbL, photos CC BY-SA, under the OFF account's name), "Send" / "Do not report" / "Reopen".
- **MCP:** read tool `get_off_contributions` (the cases with differing fields, photos, state);
  no write tool.

## UI

- Tabs at the top of the area: Day · Week · Month · Foods · Goals; day, week and month keep
  `?date=`.
- Day view (`/nutrition?date=YYYY-MM-DD`, without date = today): day navigation, totals
  (kcal, protein, carbs, fat; further nutrients folded out), the cost of the day with the share
  of kcal that has a price (only when something has one), "n foods without a price" folding out
  those foods with "Enter price" each (web and app; see Prices by hand in `household.md`), one
  card per meal (cost next to kcal; each entry's cost after its amount).
- Add: dialog (full screen on the phone) with search – when empty "Recent", "Favourites" or
  "Recipes", own
  foods and cache while typing, Open Food Facts on button/Enter, 8–14 digits = barcode lookup –
  or "create your own food"; then amount in g/ml or servings with a live preview.
- The dialog stays open after adding ("n added", "Done"), so several foods go in a row. "Quick
  add" logs an entry without food (name, kcal, optional macros).
- "Estimate with AI" (only when AI is set up): photo and/or description → review list of
  components (name and grams editable, values scale with the grams, remove, total) → one
  "estimate" entry per component; afterwards they are edited like quick entries.
- The own-food form has "Photograph nutrition label" (only with AI): fills name and brand if
  empty, unit, all values and the serving; the user checks and saves.
- Tapping an entry edits amount and meal (quick entries: name, values, meal); the bin deletes
  it. The star in the amount step marks a favourite. The copy icon of a meal copies entries of
  another day/meal (default: same meal yesterday, all selected).
- Foods (`/nutrition/foods?list=favorites|own|recipes`): favourites, own foods and recipes; own
  foods can be created, edited and deleted (diary entries keep their copied values, the entry
  just loses the link). Own foods and dishes of other accounts appear too, marked "by <name>",
  usable but without edit/delete.
- Dishes: the bookmark of a meal saves chosen entries (all selected) under a name; the AI
  estimate review offers "also save as dish" with a name. The add dialog has a "Dishes" list
  and shows matching dishes above the foods while typing; a dish is logged with an amount factor
  (1 = as saved) and its parts land as single entries. Foods page list "Dishes": edit, delete,
  duplicate (every dish, also of other accounts; the copy opens in the editor, e.g. to swap a part).
  App: "As dish" below a meal, dishes in the add search and estimate, list in Foods (tap opens
  the editor, duplicate and delete sit in the editor; a tap on another account's dish offers a copy).
- Dish editor (web modal, app screen): name; optional price paid (e.g. a döner bought – logging
  spreads it, times the factor, over the parts by kcal, and it counts for the cost instead of the
  receipt prices; a dish saved from entries with a price takes their sum; shown in the dish list
  and the log dialog); per part the size – g/ml for foods, kcal for parts
  without food (all values scale in proportion) –, remove; add a food from the search or a part
  without food (name, kcal). Saves everything at once (`PUT /api/dishes/:id`); diary entries
  logged earlier stay as they are.
- In the meal list the parts of a dish sit indented under a header (bookmark, dish name, "Dish · n parts", kcal
  sum). Only the header's bin deletes the dish (the header itself does not react to taps, since
  a stray tap between parts that open on tap must not offer it); it asks first, naming the whole
  dish and the number of parts, and removes all parts;
  single parts stay editable and deletable on their own.
- Recipe editor (`/nutrition/recipes/$id`, `new` to create): name, servings, optional cooked
  weight, ingredients from the same search as the add dialog (recipes hidden), live values per
  serving and – from the saved ingredients' receipt prices – the cost per serving and in all,
  naming ingredients without a price. In the add dialog a recipe is logged in servings or grams
  like any food.
- Goals (automatic): "Activity" – factor from the profile, measured active calories (shows
  the 7-day average, share 100/75/50 %) or "from my data (adaptive)"; the calculation lists BMR,
  counted active calories and total expenditure. A box "Expenditure from your data" shows the
  adaptive estimate (logged days, weighings, average eaten, kg/week) or what is missing – with
  the adaptive source chosen, otherwise below the calculation for comparison. The app shows the
  same calculation and box read-only.
- Targets: calories prominent (large number, "of" target, "left"/"over", wide bar), macros
  small below with thin bars; amber when over. Without targets the reason why and a link to the
  goals page.
- Breakdown (day view, web and app): tapping calories or a macro in the targets folds out where
  it comes from – one row per meal with entries (amount, share of the day's target, without a
  target of what was eaten), a meal folded out lists its entries by contribution (unknown values
  last; parts of a dish one by one). Web inside the targets card, app as a card below it (an
  entry there opens the editor). `breakdownByMeal` in `packages/shared/src/breakdown.ts`.
- Each meal card shows its macros below the kcal ("P 52 · C 70 · F 14", German E/K/F).
- Goals (`/nutrition/goals`): goal (automatic/manual, direction, pace, protein g/kg, fat %),
  for automatic goals a summary of the body data with a link to the profile and the weight
  (asked for only when no measurement exists, then saved as a measurement), live calculation
  BMR → TDEE → target; "weekend extra" with the resulting Mon–Fri and Sat/Sun targets and a
  warning when the weekdays drop well below the BMR. Saving applies from today.
- Under the day's targets (web and app): the split ("Weekend: +400 kcal" / "Weekday: −160 kcal
  for the weekend") and from Tuesday on the week so far against the plan and the day's budget
  ("for the week to work out: … kcal this day"). The app's goals screen names the split.
- Week (`/nutrition/week`): seven bars (kcal) with a dashed line for each day's target, coloured
  by rating; month (`/nutrition/month`): calendar (Monday first) with coloured days and kcal.
  Clicking a day opens the day view. Below both: statistics (days on target, Ø kcal vs. Ø
  target, energy balance vs. estimated expenditure ≈ kg body fat, weight change, Ø macros, cost
  in all and per day with prices).
- Rating per day (`classifyDay` in `packages/shared/src/summary.ts`): within ±10 % of the kcal
  target = on target (teal), above = over (amber), below = well under (blue); not logged = no
  colour; today and later = "in progress" (grey). Statistics count logged, finished days only.
- Barcode scanning with the camera comes with the Android app (phase 2).
