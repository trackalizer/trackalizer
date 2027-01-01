---
description: "Following your securities portfolios: holdings, performance, returns, dividends and taxes from Scalable Capital and DKB exports."
---

# Portfolios

Under **Finances → Portfolios** you follow your securities portfolios ("depots"): holdings,
performance, return, dividends and taxes. They are built from your broker's exports. Scalable
Capital and DKB are built in.

At the top you choose the view (**Overview · Positions · Analysis · Dividends · Taxes ·
Transactions · Portfolios**) and all portfolios or one. Key figures, charts and columns with a
question mark explain on hover or tap what they mean and how they are calculated.

## Adding a portfolio

In the **Portfolios** view, **Add portfolio** with name, broker (Scalable Capital, DKB, other
broker), **Depot number** and **settlement account**.

- The **settlement account** is an account under [Finances](./finances#accounts) on which the import
  books deposits, buys, sales, distributions and fees. If the savings plans run straight from the
  current account, leave it empty.
- With the **Depot number** Trackalizer reads savings plans, buys and income from current
  account bookings that name the portfolio (at DKB "Depot 0506…").

## Importing an export

**Import export** first shows a preview (new transactions, those already imported, skipped rows)
and then imports. An import can be removed again. If Trackalizer does not know one of Scalable's
transaction types, it names it with number of rows and sum; those rows are then missing in the
portfolio and on the settlement account.

- **Scalable Capital:** export the transactions as CSV in the broker. The file holds the whole
  history since opening: buys and savings plans, sales, distributions, fees, corporate actions such
  as splits and mergers.
- **DKB:** DKB offers only a holdings export. It sets the holdings on its day. The transactions
  before and after it Trackalizer reads from the current account's bookings (savings plans, buys,
  income, fund mergers), also from [older statements](./finances#older-statements-from-paperless).

## Prices

The portfolio value needs prices. They come from several sources; per day the best counts: by hand
before DKB export before Scalable before the exchanges.

- **By hand:** in the **Portfolios** view click a position's price, **Enter price**.
  Prices by hand, from the DKB export and through Claude count for your own portfolios only; the
  fetched ones are shared by all accounts. So a price that is already there for a security can hint
  that another account has or had it; you do not see who or how much.
- **Automatically:** on weekdays after 23:15 the server fetches the daily prices of every security a
  portfolio holds or held from Lang & Schwarz (else Tradegate). The exchanges see the ISINs. An
  admin switches this off under **System settings → Connections → Prices & dividends**.
- **Scalable through Claude:** if you have Scalable as a connector in Claude, Claude can enter the
  prices with their monthly history through Trackalizer's MCP interface.

If a fetched price is more than 1.5 % off the broker's price of the same day, the position is
flagged. Then check ISIN, split or price.

## Overview

- **Key figures:** portfolio value (plus cash), invested (cost basis of the shares held), price
  gain, realised, dividends, fees & taxes, total return, return p. a. (IRR), time-weighted total and
  volatility p. a.
- **Performance:** portfolio value as a line over the invested capital, in € or time-weighted in %,
  for YTD, 1, 3, 5 years or all.
- **Allocation** as a ring by position, type (ETFs & funds, stocks, cash) or portfolio.
- **Top & flop** since buying.

**Positions** merges the holdings over the portfolios: shares, price with its date, value, cost,
gain/loss, weight, dividends, with a filter by type and sorting. **Transactions** lists all buys,
sales, distributions and fees with filter and search.

<Shot name="depot-overview" alt="Portfolio key figures: value, invested, price gain, dividends, return" />

<Shot name="depot-chart" alt="The portfolio's performance against the money paid in" />

## Analysis

- **Return** as a heatmap (months × years) or as bars per year.
- **Performance per year:** start, end, paid in, dividends, gain, TWR and IRR.
- **Portfolio comparison:** time-weighted return of the portfolios from a common start.
- **Asset classes** or **own categories** (such as world, emerging markets, single stocks) that you
  assign to the securities yourself.
- **Risk:** volatility per position.

## Dividends

Tiles show dividends this year and over 12 months, average per month, dividend yield, yield on cost,
growth over 5 years and what is expected for the year and the next 12 months. Below are bars per
year, the months of a year against the year before and a list per security.

The **dividend calendar** shows the next 12 months. It is estimated from your past payments.
Dividends announced on DivvyDiary (pay day and amount, in euros at the ECB rate) replace the
estimate. An admin switches this off under **Prices & dividends** too.

<Shot name="depot-dividends" alt="Dividend calendar for the next twelve months" />

## Taxes

The German taxes on investment income, per **tax year**:

- **Saver's allowance** (€1,000, €2,000 for a joint assessment) and how it is split into
  **exemption orders** per portfolio: allocated, used, left, not allocated. Used is estimated
  from dividends, realised gains, interest on accounts at the same bank and the advance lump sum. If
  the bank shows another value, you enter it as **Per bank**.
- **Advance lump sum** (Vorabpauschale) for accumulating funds, for the year before and estimated
  for the running year. Trackalizer fills in the base rate where it is published; otherwise you
  enter it.
- **Retirement portfolio** (Altersvorsorgedepot): choose this **portfolio type** in the portfolio.
  There is no tax while you save, so it does not count here, and no German tax comes off its expected
  dividends. The portfolio's card shows the [subsidy](#subsidy-of-a-retirement-portfolio).
- **Orders waiting for their statement:** if you fetch bookings through a
  [booking source](./finances#booking-source), securities orders lack price and shares. They are listed at the top
  of the **Overview** and count in your net worth only. Once DKB's purchase statement is in Paperless, Trackalizer
  completes them after the fetch, once a day or with **Look in Paperless**. Importing the current account's CSV
  completes them, too; sales only that way.
- **DKB income statements from Paperless:** **Get from Paperless** reads distributions, advance
  lump sums and fund mergers with taxes and allowance used. The credits on the current account get
  their tax this way.

::: warning Estimate
The tax figures are estimated from your transactions. Your banks' tax certificates are what counts.
:::

<Shot name="depot-taxes" alt="Exemption orders per portfolio with the amount used" />

## Portfolios view

A card per portfolio with value, cost, gain, distributions, realised, fees and the settlement
account's balance, the holdings with price and date, sold positions and imports folded. Here you
import, edit the portfolio or delete it.

### Subsidy of a retirement portfolio

From 2027, a retirement portfolio shows for the running year:

- **Own contribution:** the deposits into the portfolio, less withdrawals.
- **Expected basic allowance** (Grundzulage): 50 % on the first €360, 25 % on the rest up to €1,800, so at
  most €540. Below €120 a year there is no allowance.
- **Left up to €1,800** and the allowance that amount would still bring.
- **Forecast:** enter the **savings rate per month** in the portfolio, and it says here whether you will reach
  the full allowance this year: what was paid in so far plus the rate for every month left. If it is not
  enough, you see what is missing and which rate would be needed from now on. The forecast is the lighter
  part of the bar.

Earlier years are folded below. The child allowance, the bonus for savers under 25 and the rules for
spouses are not included. The expected allowance is an estimate and not part of your net worth.
Trackalizer does not recognise an allowance paid out yet: if the broker books it as a deposit, it counts
as your own contribution. If the portfolio has purchases but no deposits, nothing is shown.

The portfolios' value counts in the [net worth](./finances#net-worth). The app shows the portfolios
only there, as part of the net worth.
