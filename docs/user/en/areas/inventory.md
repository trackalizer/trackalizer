---
description: "The inventory: serial numbers, purchase date and invoice, statutory and manufacturer's warranty, maintenance and repairs of your things."
---

# Inventory

The **inventory** keeps track of what you own and need the facts for later: the robot mower, the
TV, the drill. Serial number, when and where bought, the invoice, legal warranty and guarantee,
maintenance and repairs.

## Items

**Add item** with:

- Name, category (free text, such as "Garden"; categories used before are suggested),
  manufacturer, model, serial number, location (such as "basement" or "shed"), notes.
- Purchase date, price and where bought.
- **Legal warranty and guarantee** (see below).

The list is grouped by category and shows per item manufacturer and model, the location, until when
it is covered (marked when that ends within 60 days) and the next maintenance. The search finds
name, manufacturer, model and serial number. The **Incomplete** filter shows items without an
invoice or booking.

**Status:** In use, Defective, Sold or Disposed, each with a date. Sold and disposed items are kept
and sit folded at the bottom of the list.

<Shot name="inventory-list" alt="Inventory by category with a warranty that ends soon" />

## Legal warranty and guarantee

Trackalizer keeps the two apart, as German law does:

- **Legal warranty (seller):** statutory, against the seller, from the purchase date. 24 months for
  new goods; none, for example, for things bought used from a private person.
- **Guarantee (manufacturer):** voluntary from the manufacturer, often longer after registering.
  You enter the end date, or "n months from purchase" fills it in.

The item shows both ends with the days left. While it is in use or defective, the ends appear in
the **Inventory** calendar and remind you a week before.

<Shot name="inventory-item" alt="An item with details, legal warranty and guarantee" />

## Documents from Paperless

If you use [Paperless-ngx](https://docs.paperless-ngx.com/), link the invoice, guarantee card,
manual or anything else with **Link from Paperless**. The search is prefilled with manufacturer,
model or name. Trackalizer only reads and changes nothing in Paperless. **Open in Paperless** jumps
to the document.

Set up Paperless under **Profile → Connections → Paperless**: address, API token (in Paperless
under Profile → API auth token) and optionally a **Release tag**. With a tag Trackalizer only sees
documents carrying it; without one, everything the token sees. **Test connection** shows how many
documents are released.

## Proof of purchase

Optionally link the item to its **receipt** (a finished receipt around the purchase date) and its
**bank booking**. Trackalizer suggests bookings: first one with the order number from the invoice in
Paperless, then one of exactly the price (up to 120 days before the purchase, for prepayment), then
larger collective bookings.

- If the item has a **budget category**, the linked booking takes it, with the name as a note,
  unless you categorised the booking by hand. A collective booking is split: the price goes into the
  item's category, the rest by the rules.
- If you need no proof, say paid cash or a gift, tick **No invoice needed** or **No booking
  needed**. The item then no longer counts as incomplete.

## Net worth

**Count in net worth** creates an asset with the price on the purchase date. You enter later values
there. This is meant for valuable things only and is off by default.

## Maintenance and history

- **Task:** title (such as "replace blades"), due date, optionally repeat every n months. **Done**
  with a date, optionally cost and note. A repeating task is then created again, counted from the
  day it was done.
- **History:** finished tasks and entries like "battery replaced" or a repair, with the total cost.

Due dates appear in the **Inventory** calendar and as reminders in the app.

## In the app

The app shows the list and the items as in the browser (an item with the switch **Details · Care**), opens Paperless documents in the browser,
creates and edits items, marks tasks done and adds history entries. Documents, receipts, bookings
and net worth are linked in the browser.
