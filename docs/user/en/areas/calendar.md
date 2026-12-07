---
description: "Address book with birthdays, your own events, public holidays, subscribed calendars and waste collection dates, with reminders in the app."
---

# Contacts and calendar

**Contacts** are your address book with birthdays and anniversaries. The **calendar** shows your
own events together with birthdays, public holidays, subscribed calendars, waste collection dates
and what is due for your vehicles and inventory. The Android app reminds you of them.

## Contacts

Every contact shows as a card with phone numbers, email addresses, addresses (linked to the map at
OpenStreetMap), birthday, further days and notes.

- **New contact** creates one: first name, last name, nickname, company, any number of phone
  numbers, addresses and email addresses with a kind such as "Mobile" or "Home".
- **Birthday and further days:** day and month; the year is optional. Leave it empty if you do not
  know it. Under "Further days (yearly)" you enter, for example, a wedding anniversary.
- **Groups:** freely named, such as "Family" or "Work", several per contact. Enter or a comma adds
  a group; groups used before are suggested. The group chips above the list filter.
- **Search** by name, company, email or phone number.
- **Favourites:** the star marks a contact. Favourites come first and appear in the Contacts tile
  on the overview, with buttons to call and write. Below them the tile shows the next birthday or
  anniversary within 30 days.

In the app you call a contact directly, send a text or open the address in your maps app.
Contacts can be edited there too.

<Shot name="contacts" alt="Contacts with search, groups and favourites" />

## Calendar

The calendar has three views:

- **Month:** six weeks, up to three items per day; "+n more" opens the week. Clicking a day
  creates an all-day event there.
- **Week:** an hour grid with a row for all-day events. Clicking an hour creates an event.
- **List:** the next 60 days.

Trackalizer remembers the view you used last. The app has **List** and **Month**.

Birthdays show with a cake and the age, such as "Anna (41)", anniversaries with a heart. Clicking
one opens the contact. Calendars with an icon show it instead of the colour dot; waste collection
dates show a bin, organic, paper, packaging and so on by waste type.

<Shot name="calendar-month" alt="Month view of the calendar with events, birthdays and due dates" />

### Events

**New event** opens the dialog, the same on the web and in the app:

- Title, calendar, **All day** or with a time, start and end, location, notes.
- **Repeat:** daily, weekly (on chosen weekdays), monthly, yearly, each every n days, weeks, months
  or years. Monthly goes by the day of the month ("on the 15th") or by the weekday ("on the first
  Sunday", "on the last Friday"). The repetition never ends, ends on a date or after a number of
  times.
- **Reminders:** as set for the calendar, or your own, such as "1 day before" or, for all-day
  events, "The day before at 19:00".

When you change or delete an event of a series, Trackalizer asks: **Only this event** or **All
events of the series**. Repeating events keep their time across daylight saving changes.

### Managing calendars

Under **Manage calendars** you create and set up calendars:

| Kind | What |
|---|---|
| **Own calendar** | for your events; one exists from the start |
| **Birthdays** | comes from the contacts by itself; can only be hidden |
| **Public holidays** | choose country and state. Germany by state, Austria nationwide. The statutory holidays are computed, not fetched; holidays of single towns or communities are missing. |
| **Subscribe to a calendar** | an `.ics` or `webcal` address, such as school holidays or club dates. Fetched again every 12 hours. |
| **Waste collection** | provider, place, street and house number from the provider's directory |
| **Vehicles**, **Inventory** | come by themselves with the first vehicle or item: what is due, such as inspections, maintenance, end of legal warranty and guarantee |

For each calendar you set name, colour and icon, reminders for all its events, whether it is shown
(hidden calendars do not remind either) and whether it goes into the calendar for the phone (see
below). Subscribed calendars and waste collection show when they were last fetched, with **Fetch
now**. Their events cannot be changed in Trackalizer.

::: info Waste collection
About 175 districts, towns and waste providers in Germany can be fetched directly, mostly
through AWIDO, abfall.io, Jumomind/MyMüll, AbfallNavi and C-Trace. Search for your district or
town in the **Provider** field, then pick place, street and house number; where there is only one
entry, Trackalizer picks it for you. If your provider is missing, subscribe to its ICS calendar if
it offers one. If the dates come by letter, the AI reads them from a photo (see below). Waste
collection dates remind you the evening before at 19:00 by default.
:::

Only an admin may subscribe to addresses in the local network, so nobody can probe the home
network through the server.

<Shot name="calendar-settings" alt="Manage calendars: own ones, birthdays, vehicles, inventory and holidays" />

### Dates from an image

With [AI set up](../start/first-steps#setting-up-ai-optional), Trackalizer reads dates from a
photo or PDF, such as a letter from the waste provider, a school holiday plan or a fixture list:

1. **Dates from image** in the calendar or under Manage calendars (in the app in the calendar or
   via Share → **Dates**).
2. Pick an image or PDF, optionally a hint for the AI ("only paper", "only home matches") and the
   year, if the letter names none.
3. Check the list: correct date, time and title; deselected rows are not added. Without a time an
   event is all day.
4. Add them to an own calendar or create a new one, with colour, icon and reminders.

### Showing it in the phone's calendar

At the bottom of **Manage calendars** you create a secret address that calendar apps can subscribe
to: in Google Calendar with "From URL", on Android for example with ICSx⁵, on Apple devices with
"Add calendar subscription". It contains all calendars with "Include in the calendar for the
phone", with repetitions and reminders.

::: warning Keep the address to yourself
Anyone who knows the address sees your events. **New address** makes the old one invalid, **Turn
off** ends all subscriptions.
:::

## In the app

- **List** (60 days) and **Month** with coloured dots and the chosen day below.
- **+** and tapping an own event open the event dialog. Birthdays, subscriptions and waste
  collection dates open read-only.
- Managing calendars and setting up subscriptions is done in the browser.
- **Reminders** arrive as notifications on the phone, without a push service. The app schedules
  them for the next 30 days, so open it at least once a month (see
  [Android app](../start/android-app#reminders)). If you declined notifications, the calendar shows
  a hint with the way to the settings.
