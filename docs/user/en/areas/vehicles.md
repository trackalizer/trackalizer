---
description: "Odometer readings, fuel stops and costs, reminders for the roadworthiness test, service and tyres, and a logbook for the tax office."
---

# Vehicles

Under **Vehicles** you keep, per car (or motorbike), odometer readings, fuel stops and costs,
reminders for the roadworthiness test, service and tyres, and if you like a **logbook for the tax
office**.

## Adding a vehicle

**Add vehicle** with name (such as "Golf"), number plate, model, drive (petrol, diesel, electric,
hybrid, LPG, CNG) and notes.

The list shows per vehicle plate and model, the current odometer with its date, the next reminder
due and, with a logbook, gaps in the km chain. Archived vehicles sit folded below.

A vehicle has the tabs **Overview · Odometer** (or **Logbook**) **· Costs · Reminders · Settings**.

## Overview

At the top are the reminders due, below them a table **Per year**: km driven, costs, cost per km,
consumption (l/100 km or kWh/100 km) and, with a logbook, the business share.

- The **km** come from odometer readings, fuel stops with an odometer and trips. The highest value
  is the current odometer.
- The **consumption** is computed from full tank to full tank. Partial stops in between count too.

<Shot name="vehicle-overview" alt="Vehicle overview: due next and costs per year" />

## Odometer

A reading now and then is enough, for km per year and for reminders by km. Fuel stops with an
odometer count too. For vehicles with a logbook the **Logbook** tab replaces this tab.

## Fuel and costs

**Fuel / costs** records date, kind, amount and optionally the odometer. Kinds are fuel, charging,
service, repair, tyres, roadworthiness test, insurance, vehicle tax, parking, toll / vignette,
wash / care and other.

Fuel and charging add the quantity (litres or kWh) and **full tank** or **fully charged**. The
consumption needs odometer and quantity.

<Shot name="vehicle-costs" alt="Fuel stops and costs, fuel stops with the paid booking" />

### Link to your finances

If you keep your accounts under [Finances](./finances):

- **Bookings with the plate** in their purpose, such as vehicle tax or insurance, count as the
  vehicle's costs automatically (marked "from a booking in Finances"). You change them under
  **Finances → Bookings**. For a split collective booking, the part whose note names the plate
  counts.
- **Card payments at the station** are linked to the fuel stop automatically after an import when
  they are unambiguous. The fuel stop then shows "paid: account, date". Otherwise the **Paid**
  section offers matching bookings ("sure match" or "possible"), which you link with **Link**.

## Reminders

**Add reminder:** the kind (roadworthiness test, service, tyre change, other) fills in the title
and the usual repetition: test every 24 months, service every 12 months or 15,000 km, tyres every
6 months. You enter **Due on** and/or **or at km**.

- It is due at whichever comes first: the date or the odometer. Trackalizer dates reminders by km
  from the km per day of the last year.
- **Done** with day and odometer. With a repetition the next one is planned from that day and
  odometer.
- Reminders appear in the **Vehicles** calendar (see [Contacts and calendar](./calendar)) and as
  notifications in the app 7 days before and on the day.

## Logbook for the tax office

If you drive a company car or claim trips against tax, a vehicle can keep a logbook following the
rules of the German tax office ("Fahrtenbuch"). Switch it on under **Settings → Keep a logbook for
the tax office**, with the day and the odometer at the start.

::: warning No way back once trips are entered
As long as there are no trips, **Back to private** switches back. With trips entered the logbook
stays, and the vehicle can only be archived, not deleted. The logbook must be kept.
:::

### Adding trips

**Add trip:** kind (business, commute, private), date, **Start km** (prefilled from the end of the
last trip), **End km** or **or km driven**, a remark (such as "detour because of a traffic jam").
Business trips also need **Destination**, **Purpose** and **Business partner**.

Trackalizer checks what the tax office expects:

- **A closed km chain:** if km are missing between two trips, a warning "Gaps in the logbook"
  appears. Add the missing trips, private ones too.
- Refused are trips in the future, before the logbook starts, with km overlapping another trip, and
  those whose date and km do not fit the order of the others.
- **Time of entry:** is kept. Trips entered more than 7 days after their day are marked.

### Changing and cancelling

Trips cannot be deleted:

- **Change trip** needs a reason. The previous state is kept; "changed n×" opens the history with
  each change, its reason and the old state.
- A wrong trip is **cancelled** with a reason. It stays visible, struck through.

### Export

Per year you export the logbook as **CSV** (for Excel) or via **Print / PDF**. Both include the time
of entry, changes and cancellations.

## Photos instead of typing

With [AI set up](../start/first-steps#setting-up-ai-optional) the app reads photos:

- **Read from the dashboard:** the total odometer. Miles are converted.
- **Photograph the fuel pump:** amount, litres and price per litre from the pump or the receipt.

This works for an odometer reading, a trip and a fuel stop, or via **Share** to Trackalizer with
**Odometer (dashboard)** or **Fuel stop (pump)**. For a shared image you choose **Which vehicle?**.
If the reading is below the last one or far above it, Trackalizer points it out, in case it is the
wrong vehicle. Then you continue with **Add trip up to here** or **Fuel stop with this odometer**.

## In the app

The app shows the vehicles with their overview, records odometer readings, trips and costs (also by
photo), shows the latest entries under a switch **Overview · Logbook** (or **Readings**) **· Costs**, cancels trips and marks reminders done. Creating reminders, the
export and the settings are done in the browser.
