# Contacts and calendar

Contacts, own events and repetitions, birthdays, public holidays, subscribed calendars, waste collection dates and the feed for phone calendars.

## Data model

- **Contacts and calendar:** `contact` (names, company; phones, emails, addresses and further
  yearly dates as JSON lists; birthday "YYYY-MM-DD" or "--MM-DD" without year, as in vCard;
  `groups` as a JSON list of free names – "Familie", "Arbeit" –, several per contact, compared
  ignoring case; `GET /api/contacts?group=` filters).
  `calendar` per user with `kind`: `local` (own events; one created by default), `birthdays`
  (exactly one, generated from the contacts, cannot be deleted), `subscription` (ICS address) or
  `waste` (provider and address in `config`) or `vehicles` (exactly one, created with the first
  vehicle, cannot be deleted; its occurrences are the open vehicle reminders) or `inventory` (exactly one,
  created with the first inventory item, cannot be deleted; maintenance tasks and warranty ends, see
  `household.md`) or `holidays`
  (country and state in `config`, several allowed; occurrences computed, not stored); colour, optional icon (key from `CALENDAR_ICONS`;
  waste calendars without one get the icon of each waste type, `wasteIcon` by name), default
  reminders, `visible`, `inFeed`, time zone. `calendar_event`: local wall-clock times in the event's zone – all-day
  "YYYY-MM-DD" (end inclusive), timed "YYYY-MM-DDTHH:mm" –, optional `recurrence` (daily/weekly
  with weekdays/monthly – by day of the month or, with `setPos` 1–4/−1, on the start's weekday in
  that week of the month, e.g. the first Sunday/yearly, interval, until or count), `exdates`, own reminders or null (=
  the calendar's). Repetitions are expanded on the local values (`expandOccurrences` in
  `packages/shared/src/calendar.ts`), so 09:00 stays 09:00 across daylight saving. Reminders
  are minutes before the start; all-day events start at 00:00, so 300 = 19:00 the evening
  before. Changing or deleting one occurrence of a series adds it to `exdates` (and saves the
  changed one as an event of its own). Synced calendars are read-only; their events keep the
  source's UID (`uid`, unique per calendar), so ids stay stable across syncs.

## Data sources

- **Public holidays** (calendar kind `holidays`, `packages/shared/src/holidays.ts`): computed from
  fixed dates and Easter, no outside source. Germany by state (state-wide holidays only, with the
  years they apply from: Women's Day Berlin 2019/MV 2023, Children's Day Thuringia 2019,
  Reformation Day in the north 2018 and everywhere in 2017, Repentance Day everywhere until 1994;
  holidays of single towns or catholic communities left out) and Austria (nationwide). Occurrences
  have kind `holiday` with the `holiday` key and the German name as `title`; holiday and state
  names are proper names kept in de/en in that file, so web, app and feed share them. Default
  icon "party", no reminders. Further countries (Switzerland by canton …) fit in the same rules.

- **ICS subscriptions** (calendar kind `subscription`): any http(s)/webcal address of an ICS
  file (school holidays, clubs, other towns' waste calendars). The server fetches it every 12
  hours (and on "fetch now"), at most 5 MB (counted while reading, after decompression; more →
  `calendar_too_large`) and at most 20,000 events with 2,000 excluded dates each
  (`MAX_ICS_EVENTS`, `MAX_ICS_EXDATES`; reading an event's excluded dates stops at the limit, and a
  TZID is checked once per EXDATE line), and replaces the calendar's events by UID
  (`apps/server/src/ics.ts`: VEVENT with DTSTART/DTEND/DURATION, TZID or UTC times converted
  to the calendar's zone, RRULE with FREQ/INTERVAL/simple BYDAY/monthly n-th or last weekday (BYDAY=1SU, -1FR or
  BYSETPOS)/UNTIL/COUNT, EXDATE, changed
  occurrences via RECURRENCE-ID; other rules keep only the first occurrence). Addresses that
  resolve to the local network (or any other special-purpose address, in any spelling) may only be
  subscribed by admins, link-local ones by nobody – no probing of the home network through the
  server. The fetch goes through `safeFetch` (`architecture.md`): connection pinned to the checked
  address, redirects (at most 3) checked again per hop.
- **Waste collection** (calendar kind `waste`, `apps/server/src/waste.ts` and `waste/`): the
  provider's public directory, picked once step by step; the server fetches the dates from
  January of the current year on (12-hourly) and keeps past years. A provider is one district or
  town on a platform; config `{ provider, path: [{ id, name }], address }`, provider `adk` or
  `<platform>:<instance>[~<town>]`. Each platform has a driver with `next(instance, path)` (the
  next step: kind place / district / street / houseNumber / area, a pick-list or free text,
  `final`, and whether the path is already complete) and `collections(instance, path, year)`;
  the client merges rows to one event per day and waste type (UID `<provider>:<day>:<type>`).
  Platforms: `adk` (Alb-Donau-Kreis portal, OData), `ctrace` (C-Trace portals, session in the
  path, lists as JSON or OData, dates as ICS), `awido` (cubefour JSON), `abfallio` (abfall.io
  form wizard replayed per request with ICS export; `v3:` = GraphQL widget), `jumomind`
  (Jumomind/MyMüll) and `abfallnavi` (regio iT). The district list (`waste/catalog.ts`, about
  175 entries) is generated by `apps/server/scripts/waste-catalog.py` from the source list of
  the Home Assistant integration "Waste Collection Schedule" (MIT), which the drivers also
  follow; left out are widget keys that no longer answer, keys that only answer the provider's
  own website (Origin allowlist; we do not fake it) and portals whose export fails. A new entry
  is checked live before it ships (walk to real dates). Default reminder 19:00 the evening
  before; elsewhere an ICS subscription or "Dates from image" does the job. Provider and address
  are fixed once the calendar exists (editing changes name, colour, icon, reminders, visibility
  only); a move or another provider means deleting the calendar and creating a new one.
  Bins the portal does not know (the blue paper bin of a private collector, announced by
  letter) come in via "Dates from image": the AI reads the letter, the dates go into an own
  calendar ("Blaue Tonne") with the same evening reminder.
- **Feed for phone calendar apps:** `GET /api/calendar/feed/<token>.ics?lang=de|en` – secret
  token per user (`user_setting` `calendarFeed`, create/renew/remove under Calendar → Manage),
  all calendars with `inFeed`, repeating events as RRULE, contact dates as yearly all-day
  events, holidays as single all-day events from last year to three years ahead, reminders as
  VALARM. Its titles for birthdays and holidays are the one place the server words text. A
  disabled (banned) account's feed answers 404; the request log shows the path with the token
  replaced by "…" (`logLine` in `app.ts`, which also drops every query string).

## UI (web `/calendar`, `/contacts`)

- Calendar: Month (6-week grid, up to 3 items per day, "+n more" opens that week; clicking a day
  creates an all-day event there) · Week (time grid with an all-day row, overlapping events side
  by side, clicking an hour creates an event) · List (60 days); the view and day are in the URL,
  the last view is remembered in the browser. The event dialog is the same as in the app.
  Birthdays show a cake icon with "Anna (41)" (anniversaries a heart); their dialog links to the
  contact. Events of a calendar with an icon show it in the calendar's colour instead of the dot
  (waste: bin, organic, paper, packaging, glass, garden, bulky, hazardous – by waste type);
  the icon is chosen under Manage calendars and when adding dates from an image.
- "Dates from image" (calendar header and manage page; app: calendar tab and "Send to" →
  Dates): image or PDF (app: gallery or camera), optional hint and year → the AI's list with a
  tick, date, time and title per row to correct → into an existing own calendar or a new one
  (name from the most frequent title, colour, reminders; default 19:00 the evening before).
- Manage calendars (`/calendar/settings`): own calendars, the birthdays calendar, public holidays
  (country → state; the name follows the state until changed), subscriptions (ICS address) and waste collection (provider searched by district or town, then
  its directory step by step – place, district, street, house number as the platform needs; a
  step with one entry is picked by itself) with colour, name, default reminders, shown/hidden (hidden calendars do
  not remind) and "include in the calendar for the phone"; synced ones show the last fetch or
  its error and "fetch now". Below: the secret feed address with copy, renew, turn off.
- Contacts: search (name, company, email, phone digits), favourites first, each contact as a
  business card (phones, emails, addresses to OpenStreetMap, birthday, further dates, notes) with
  a star and "Edit contact"; group chips above the cards filter ("All", "Familie 3" …), groups
  are added in the form (Enter or comma, groups used elsewhere offered as chips). Dates are day + month + optional year (empty = unknown). Birthdays
  and anniversaries show a cake or heart icon with the name (and age) in the calendar views.
  Header links "Calendar" and "Contacts"; below `md` the header shows icons only.
