---
description: "Open items: running accounts with a person such as a household help – charges, payments and the balance between them."
---

# Open items

**Open items** are running accounts with a person, for example a household help: recurring
charges such as cleaning or a laundry flat rate on one side, your payments and purchases on the
other. The balance says who owes whom how much.

## Creating an account

**New account** creates one account per person: name, optionally the matching contact, notes. The
overview shows each account's balance ("You owe Anna €45.00", "Anna owes you €12.00" or
"Settled"), the next due date and the latest booking.

**Archive** a settled account you no longer need. It leaves the list but is kept.

<Shot name="ledgers-list" alt="Two accounts with an open balance in each direction" />

## Bookings

A **booking** has a date, a kind, a description and an amount in the person's favour or in yours:

| Kind | Example | Effect |
|---|---|---|
| **Charge** | Cleaning | you owe more |
| **Payment** | Bank transfer | you owe less |
| **Purchase** | Weekly shopping for the person, or the person shopped for you | depends on who paid |
| **Other** | anything else | your choice |

Bookings are grouped by month. The current and the previous month are open; older ones show
"added", "paid" and the balance at month end, folded. Nothing is deleted by itself: the balance is
the sum of all bookings, and the history answers questions later.

At the top is the **average per month** of the last up to three complete months. If "paid" stays
well below "added", the amount you owe grows. This shows whether a standing order matches the
charges.

<Shot name="ledger-entries" alt="An account's bookings by month with the balance at month end" />

## Recurring bookings

Under **Recurring** you set up charges (cleaning every Tuesday, say) and payments (your standing
order): amount, first due day, rhythm weekly on chosen days, monthly or yearly.

- On the due day Trackalizer books them automatically as real bookings, marked "booked
  automatically".
- If something is cancelled once, delete that single booking. It stays deleted.
- A new amount applies from the next due day; earlier bookings stay as they are.
- When you end a recurring booking, its bookings so far are kept.

<Shot name="ledger-account" alt="The household help's account with balance and weekly booking" />

## Purchases for a person

When you shop for someone, you do not have to book it by hand:

- **Shopping list:** an item can be "for" a person. **Book as purchase** books checked-off items
  with the amount from the receipt on their account.
- **Receipt:** if you assign lines of a receipt to a person, **Mark done** books their share,
  deposit included, as a purchase with a text like "Rewe: milk, bread".
- **Stock:** **Take out for …** books packs from your stock at the average price.

More under [Shopping and stock](./shopping).

## In the app

The app shows the accounts with balance and bookings and records new bookings, also **From stock**.
Accounts and recurring bookings are set up in the browser.
