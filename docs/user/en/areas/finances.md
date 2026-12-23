---
description: "Household accounts from your bank's CSV, categories and rules, monthly budgets and net worth: the finances area."
---

# Finances

Under **Finances** you keep your household accounts: accounts with the bookings from your bank's
CSV export, categories and rules that assign the bookings automatically, monthly budgets and your
net worth. The tabs are **Overview · Bookings · Budgets · Accounts · Net worth · Contracts ·
Pensions · Portfolios · Categories · Rules**. The portfolios have [a chapter of their own](./depots).

Only you see your accounts and bookings. The categories are shared by the whole household, so
there can be common budgets too.

## Accounts

**Add account** with name, kind (current account, instant access savings, savings account, credit
card, PayPal, cash, settlement account for a portfolio, other), IBAN and opening balance.

- With the **IBAN** Trackalizer recognises transfers between your own accounts. They count neither
  as income nor as expense.
- The **opening balance** is the balance before the first booking. The balance is the opening
  balance plus all bookings. For Volksbank, ING and DKB Trackalizer reads it from the file on the
  first import.
- Cash is booked by hand. A **cash account** is worth having, so that cash machine withdrawals are
  transfers, not expenses.

## Importing CSV

Bank data comes from your bank's **CSV export**, about once a month. Trackalizer deliberately has no
bank connection of its own. If you run a service that fetches bookings yourself, you can connect it
as a [booking source](#booking-source).

1. On the account, **Import CSV** and choose the file.
2. Trackalizer recognises the format: Sparkasse (CSV-CAMT), Volksbank/Raiffeisenbank, DKB, ING,
   comdirect and PayPal. The **preview** shows the period, new bookings, those already there,
   skipped ones (such as pending) and the category a rule would give.
3. Import. **Show those without a category** leads to what is still to be assigned.

Overlapping exports are no problem: only new bookings are added. An import can be removed again
with its bookings under **Imports**.

**Unknown format**, say another bank's credit card: Trackalizer shows the first rows, and you map
the columns once (date and format, one amount or debit and credit apart, decimal separator,
counterparty, purpose, optionally balance, invert the sign). **Check** shows the result. The mapping
is saved for the account.

Imported bookings keep the bank's date, amount and texts. You only change category, split and note.

### Booking source

For advanced users: under **Profile → Connections → Booking source** you enter the address and token
of a service of your own that fetches bookings from your bank. Trackalizer does not come with such a
service; the interface is described in the
[developer docs](https://github.com/trackalizer/trackalizer/blob/main/docs/design/finances.md). Only an
admin may enter addresses in the local network.

Accounts with the same IBAN then get the button **Fetch bookings**. You enter the PIN each time;
Trackalizer only passes it on and does not store it. If the bank wants an approval, you confirm it in
your banking app. Only new bookings are added, even if you import a CSV file in between. Trackalizer
compares the balance with the bank's and shows a difference. Undo a fetch under **Imports**.

### Older statements from Paperless

If months before your oldest export are missing and the statements are in
[Paperless-ngx](https://docs.paperless-ngx.com/) as PDF, **Older statements** on the account fills
them in. It needs Paperless (under **Profile → Connections → Paperless**), a German IBAN on the
account and [AI set up](../start/first-steps#setting-up-ai-optional).

Trackalizer finds the statements by the account number. **Read** has the AI read a statement and
shows the check "old balance + bookings = new balance" with the new bookings. Only what adds up is
taken over, and only what lies before the first imported booking. The opening balance moves back
accordingly. **Read and take over all** goes through the statements in a row. Statements filed
twice or overlapping add nothing twice.

## Bookings

The **Bookings** tab shows a month (or **All months**), by day. You filter by account and category;
the search covers all months. Small icons show where a category comes from: a rule, a receipt, a
fuel stop. "No category" is marked amber.

A click opens the booking:

- Choose a **category** or tick **Transfer between own accounts**.
- **Split**: break a booking into parts with their own category (or as a transfer), amount and
  note, such as a collective insurance debit. Trackalizer shows what is still to be assigned.
- **Remember as a rule**: your choice becomes a rule for future bookings, with a text suggested from
  the counterparty.
- **Note**.

**Add booking** records cash and anything else without an import. Expenses with a minus, such as
`-12.50`.

<Shot name="finance-bookings" alt="Bookings by day with category and account" />

## Categories

Categories have two levels, such as **Mobility › Fuel & charging**. A set is built in (housing,
food, mobility, health, shopping, leisure, insurance, finance, income, other, with subcategories).
Everyone adds new ones. Renaming (a built-in one can go back to its original name), moving,
leaving out of the evaluation and deleting are for admins only, because the categories belong to
everyone. Deleting removes the category from everyone's bookings.

**Move** puts a subcategory under another top category or makes it a top category of its own, such
as "Server & hosting" from housing to "IT & digital". Bookings, rules, contracts and budgets stay
with the category; only their sums then count towards the new top category. A top category with
subcategories stays where it is.

**Leave out of the evaluation** is for money that is neither income nor expense, such as a loan.
Such categories and their subcategories count in no sum.

## Rules

Rules assign imported and new bookings automatically. A rule has conditions that must all hold:
**Counterparty contains**, **Purpose contains** or **Counterparty or purpose contains**, an amount
from–to, outgoing or incoming and optionally an account. The target is a category or a transfer.

- The **first matching rule** wins. The arrows change the order.
- What you assigned **by hand** no rule changes.
- Rules run on import, on new bookings and after every change to the rules. **Apply rules again**
  runs them by hand.

**Suggestions** at the top group frequent bookings without a category, such as all from the same
counterparty, with count and sum. You choose the category, shorten or lengthen the text if needed
and create the rule. Cash machine withdrawals are suggested as a transfer to the cash account.

<Shot name="finance-rules" alt="Rules: search text and the category it sets" />

## Overview

The **Overview** shows a month, a quarter or a year (switch, the arrows step; a click on the name
jumps to any period):

- **Tiles:** income, expenses, balance, **Invested** (money moved by transfer into portfolios,
  instant access or savings accounts, less withdrawals, with the investment rate) and the
  **savings rate** (balance ÷ income). Plus how many bookings are still without a category.
- **Money flow:** a diagram from income through the budget to expenses by category and
  subcategory, plus what was invested and the surplus or what came from savings. Hovering lights
  up a path, a click opens the period's bookings, for "Invested" the transfers behind it.
- **Categories:** expenses or income, in € or %, with a ring.
- **Accounts:** grouped by kind with balances, total and, where there are any, assets and net worth.
- **Ending soon:** contracts whose end is within the next 60 days; a click jumps to the contract.
  Without any, the card is not shown.
- **Monthly history:** income and expenses of the last 12 or 24 months as bars.

<Shot name="finance-flow" alt="A month's money flow from income through the budget into the categories" />

<Shot name="finance-categories" alt="A month's spending by category with a ring chart" />

## Budgets

Under **Budgets** you plan an amount per month for a category. Subcategories count too.

- **Me** counts your accounts. **Household** counts everyone's accounts. Everyone sees it, only
  admins create and change it. For a household budget you also see how much of it is on your accounts.
- An amount applies from the month shown. Earlier months keep theirs. **End from this month** or
  **Delete entirely** ends a budget.
- Each budget shows "… of …", "… left" or "… over" (amber from 80 %, red beyond), a bar with a line
  for how much of the month has gone by, and small bars of the months before.

Budgets over or nearly used up appear as a note in the overview and on the home page.

<Shot name="finance-budgets" alt="A month's budgets: one exceeded, one almost used up" />

## Receipts, fuel and inventory

Finances connect with other areas:

- **Receipts:** a finished [receipt](./shopping#receipts) is linked to its card payment
  automatically after the import when that is unambiguous (amount, day, for card payments also the
  time, the shop in the text). The booking is then split by the lines: food, products by their
  budget category, purchases for a person in theirs. A category by hand comes first; **Split by
  receipt** splits anyway.
- **Fuel:** card payments at the station are linked to the [fuel stop](./vehicles#fuel-and-costs)
  and get "Fuel & charging". If the fuel stop is missing, **Enter fuel stop** creates it right from
  the booking (vehicle, odometer, litres). Bookings with the number plate in their purpose, such as
  vehicle tax, count as the vehicle's costs.
- **Inventory:** an [item](./inventory#proof-of-purchase) with a budget category passes it to its
  linked booking.

The booking then shows **Receipts paid**, **Fuel stop paid** or **Paid item (inventory)**, or else matching
candidates to **Link**.

## Net worth

The **Net worth** tab shows accounts, portfolios, assets, liabilities and the **net worth**, plus its
history at each month's end over 12 or 24 months.

- Add an **asset or loan**: vehicle, property, other or loan. A vehicle can be linked to one in
  [Vehicles](./vehicles), which then shows its value.
- Values are entered by hand with **Enter value** (for a loan **Enter open debt**), from a day. Sold
  or paid off: enter 0 from that day. Until then the old value counts in the history.
- Items from the [inventory](./inventory#net-worth) with **Count in net worth** appear here as
  assets.

## Contracts

The **Contracts** tab collects running contracts with outgoing money: housing (rent), insurance,
phone and internet, energy, subscriptions, hosting and domains, memberships, donations, loans, taxes and levies (vehicle
tax, dog tax, broadcasting fee). At the top are the fixed costs per
month and year, the number of running contracts and the next cancellation deadline. Clicking the
fixed costs opens the **breakdown**: a ring and a list by kind or by category with the contracts below (clicking
one scrolls to its card), per month or per year (the next 12 months, planned prices included),
plus the **fixed cost ratio**: the share of your income over the last 12 months that goes into
fixed costs. The contracts themselves are grouped **by kind** or **by category** (the top
category, e.g. everything under "Housing"); the switch above the list remembers your choice.

- **Suggestions from the bookings:** Trackalizer looks for recurring debits of about the same
  amount that come monthly, quarterly, half-yearly or yearly. It recognises direct debits by
  mandate reference and creditor ID, PayPal payments by the merchant, otherwise by the payee, and
  the bank's own fees without a payee by the start of the purpose. A yearly fee that comes back at
  the same amount to the cent among many other payments to the same payee (such as a subscription
  at an online shop) becomes a suggestion of its own with exactly that amount.
  **Show bookings** lists the bookings a suggestion comes from. **Take over** opens the contract
  already filled in, **Hide** hides the suggestion; under **Hidden**,
  **Show again** brings it back. Taking it over reads the price history
  from the bookings, earlier raises included.
- **Add contract** also works by hand, e.g. for a contract without a debit. Without conditions
  under "Linking bookings" it gets no bookings.
- **Contract from a booking:** when detection misses a contract (say its first debit was lower
  because of a credit), open one of its bookings and choose **New contract from this booking**. The
  form comes with the provider, amount, category, account and the booking's conditions (mandate,
  else counterparty and amount range). Saving links all matching bookings.
- **Linking:** new bookings that meet a contract's conditions are linked to it; the booking list
  then shows its name. In the booking dialog, **Contract** lets you choose another one or "No
  contract"; that choice stays.
- **Collective debits:** when a provider debits several contracts in one booking and you have split
  it, with the contract number in each part's note (e.g. "12-345 Home"), Trackalizer suggests each
  part as a contract of its own; single debits with that number in the purpose count as well. Such
  a contract needs a purpose text under "Linking bookings" that appears in the part's note; the
  part's amount is what counts.
- **Notices:** **Debit missing** when a payment is clearly overdue. **Price changed** when the
  latest bookings have another amount; the new price only applies after **Take over**, the old one
  stays in the history. **Read the price history from the bookings** (in the "… prices" dialog)
  builds the history again from the bookings; a planned price stays. A line below says what it
  found, such as “No price change found”.
- **Cancelled:** enter the last day under **End of contract (cancelled to)**. Until then the card
  shows "ends on …, does not renew" instead of the cancellation deadline, and the yearly costs
  count it only up to that day. After it the contract counts as ended.
- **Planned price:** when a contract is cheaper in the first year or a raise is announced, enter
  **New price** and **from** when creating it; for an existing contract use the "… prices" dialog
  (from the edit dialog via **Edit prices and planned prices**). The card shows it, highlighted from 60 days before;
  the yearly cost already counts it from its day, and on that day it becomes the contract's price.
  **Add price** there also takes several announced raises and older prices. When the debit comes
  at the planned amount a few days later, the price applies from that debit; when it comes at
  another amount, **Take over** replaces the planned price. The price history says where each price
  comes from: **planned**, **from a debit** or **by hand**.
- **Bookings and prices:** "… bookings" and "… prices" in the card each open a dialog: the
  bookings as on the bookings page (clicking one opens it), the price history with delete and
  **Read the price history from the bookings**.
- **Cancellation:** with minimum term, renewal and notice period (in months, to the end of the
  term, a month or any day) the card shows by when you must cancel. From 60 days before, the
  notice is highlighted.

## Pensions

The **Pensions** tab shows what statutory, occupational and private pensions are to pay later.
These are forecasts of the providers; they do not count towards the net worth.

- **Reading in:** download the overview as a **CSV file** from the German
  [Digitale Rentenübersicht](https://www.rentenuebersicht.de) and pick it under **Read CSV**.
  Trackalizer first shows what it would take over: **new** (an entitlement not there yet), **new
  statement** (a new reference date of a known one) or **already there**. **Take over …** adds the
  new ones. Downloading the overview every year builds up the history – the portal keeps no old
  statements itself.
- **The values:** per entitlement the monthly pension at four levels: **guaranteed** or
  **projected**, each **reached** (as of today) or **reachable** (at the start, with contributions
  going on). Below, when the provider states them, lump sum, capital value and current capital,
  and the reference date – older than 15 months it is shown in amber.
- **Sums:** at the top, the monthly pensions of all entitlements together, per level. As start,
  length and frequency of the payments differ, that is only a rough guide.
- **Contract:** when a contract has the same number as the entitlement's reference, the card offers
  **Link contract "…"**. Then the contribution per month stands next to the expected pension. The
  edit dialog lets you pick any contract.
- **Pension and costs:** the card below the sums sets the expected pension against what
  you spend: the **fixed costs** of your running contracts (without the contributions of
  contracts linked to a pension – they stop in retirement) and your **average expenses** of the
  last 12 months with bookings. One bar per value, the two yardsticks as marks, with the share in
  percent. The projection is for the year the pension starts; the row **Projection in today's
  money** takes it back to today with 2 % inflation a year. The **?** beside the title explains
  with your own numbers what is compared, how to read the bars and percentages and what the card
  cannot know.
- **Costs in retirement:** contracts with an end date before the first pension starts – such as a
  loan – drop out by themselves. Whatever else changes you enter on the contract under **In
  retirement per month**, in today's money: empty means as today, **0** means it ends (such as
  disability insurance), an amount replaces today's (such as health insurance). The card then
  measures against the **fixed costs in retirement** and the estimated **average expenses in
  retirement** (the expenses without the pension contributions and with the same changes); today's
  values stand small beside them, and the **?** lists the contracts that change.
- **Deductions in retirement:** the pensions are gross; in retirement, income tax and – for those
  in statutory health insurance – health and care insurance still come off. How much that is
  depends on the kind of pension and your other income; Trackalizer does not work it out itself.
  With **Set deductions** on the card you enter your estimate in percent. **An own rate per
  pillar** gives each pillar its own rate, as statutory, occupational and private pensions bear
  very different deductions; a pillar without its own rate takes the general one. Say whether you
  will be in statutory or private health insurance, and the dialog explains what comes off which
  pillar for you; you still enter the rates yourself. Then the card
  compares net, with the gross amounts small beside them. Left empty, it compares gross.
- **Statements:** at the bottom of each card, **… statements** opens a window with all stored
  statements: the reachable pension as bars over the years, the list below.
- **Documents:** with Paperless connected, **Documents** on each card opens a window with the
  matching letters, by date; a click opens them in Paperless. The search is for the
  reference, with and without spaces. If that finds too little or too much, enter a search of
  your own under **Paperless search** in the edit dialog, such as a tag.
- **By hand:** **Add entitlement** for pensions not in the portal, and **Add statement** for a
  reference date (from an older letter, say). The form is filled in from the newest statement,
  and the note below the date names it. Pick a date that is already stored and it shows that
  statement's values; saving replaces it. In the **… statements** window, the pencil opens a statement
  for editing.

## In the app

The app's **Finances** tab has a switch at the top, **Overview · Bookings · Accounts**. It shows the overview with period, tiles, money flow (scroll sideways, tap
instead of hover), categories and accounts, the month's budgets (read only), the bookings (assign,
split, remember as a rule, add by hand), the net worth (enter values, add, edit), the contracts
(read only): fixed costs per month and year with the breakdown by kind or category and the share of
income, the contracts with their warnings, and for each its term, notice, price history and
bookings, and the pensions (read only): the monthly pensions together, pension and costs (in retirement),
and for each entitlement the newest statement, facts, history and the documents in Paperless. Accounts, CSV import, budgets, categories, rules, contracts
and suggestions, pensions and the portfolios are edited in the browser.
