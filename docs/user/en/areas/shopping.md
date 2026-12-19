---
description: "Shopping list, receipts, stock and prices: what is missing goes on the list, the receipt fills the stock and records prices."
---

# Shopping and stock

The **Shopping list** area has four tabs: **List · Receipts · Stock · Prices**. Together they form
a chain: what is missing goes on the list. The receipt from shopping provides prices, refills the
stock and books purchases for others. What runs low comes back onto the list by itself.

## Shopping list

The list is **shared by all accounts** of your instance, the whole household. Everyone sees who
added or checked off an item. Web and app reload it every few seconds.

- **Add:** name and quantity, such as "milk" and "2". While you type, Trackalizer suggests what
  you bought before, with quantity and shop from then. An item already on the list is not added
  twice. **Often bought** shows your regulars.
- **Shops:** you can assign shops to an item. The filter at the top shows a shop's items plus all
  without a shop, which count everywhere. Shops are created and ordered in the browser.
- **Check off:** checked-off items stay visible for a day, in case you tapped by mistake, and then
  disappear.
- **For a person:** an item can be "for" a person from your [open items](./ledgers). Once such
  items are checked off, a note with **Book as purchase** appears. You enter the amount from the
  receipt, and it is booked on their account.

<Shot name="shopping-list" alt="Shopping list with shops, input line and frequently bought items" />

## Receipts

With [AI set up](../start/first-steps#setting-up-ai-optional), Trackalizer reads receipts:

1. **Read receipt** (in the browser as a photo or PDF, in the app with the camera or via Share →
   **Receipt**). The AI reads shop, date, time, total and the lines with quantity, price after
   discounts and deposit. The image is not stored.
2. **Assign the lines:** each line is assigned to a **food**, a **product** (something that is not
   food, such as washing-up liquid) or **Ignore** (bottle returns, coupons, bags). In the app the
   quickest way at home is the **barcode of the pack**.
3. Trackalizer **learns along**: a text that always meant the same thing at this shop is assigned
   by itself on the next receipt. If a text stood for several flavours before, it suggests them.
4. If the **pack size** is missing, Trackalizer asks for it, so it can compute the price per
   100 g, 100 ml or piece.
5. **Mark done** once all lines are assigned. This books purchases for people and refills the
   stock.

If the lines add up to a different total than the receipt, Trackalizer points it out. Finished
receipts stay for reference. The same receipt (same shop, day, time and total) is not created
twice.

If your bank accounts are in Trackalizer, a finished receipt shows which booking paid it, or
suggests matching bookings. Card payments are matched automatically after the import when they are
unambiguous (see [Finances](./finances#receipts-fuel-and-inventory)).

## Prices

**Prices** lists everything you bought with the average price per 100 g, 100 ml or piece from the
purchases of the last 90 days (else the last purchase). An entry opens its purchases.

- **Enter price** for things bought without a receipt, such as at the market: food or product,
  amount paid for a number of packs or a quantity, day, where bought. Such prices are marked "by
  hand" and can be deleted again.
- **Products** are managed here too: name, brand, unit (piece, g, ml) and pack size. Create one per
  concrete article, so different brands do not mix their prices.

Prices feed the **costs** in the nutrition diary, per entry, meal and day, and the cost per serving
of recipes. Recipes get their price from their ingredients.

<Shot name="shopping-prices" alt="Prices per 100 g and per pack with the last purchase" />

## Stock

The **stock** counts what is at home, in packs.

- **Add to stock:** choose a food or product (products can also be created here) and say how many
  packs are there now. In the app also by barcode.
- **Refill:** finished receipts refill the stock, with all lines whose food or product is kept in
  stock and that are not for a person.
- **Take out:** **Used up myself** or **Take out for …** a person. The latter books the packs at the
  average price (or an amount you choose) as a purchase on their account. In the app "−1" marks an
  opened pack as used.
- **Counted again:** corrects the count when it is off.
- **History:** every change with its date: counted, from a receipt, taken out or used up.

The list shows the estimated value of the stock at average prices.

<Shot name="shopping-stock" alt="Stock in packs with minimum and days left" />

### Minimum stock and reordering

Per stock item you set:

- **At least (packs):** when the stock drops below it, the item goes on the shopping list, under a
  name of your choice, with quantity and shop from last time. Once per drop: if you remove it from
  the list by hand, it stays away until the stock was back above the minimum.
- **Use per day:** a fixed amount, such as dog food, is booked off automatically every day. Without
  it Trackalizer measures the use from what was taken out and used up over the last 90 days (from
  14 days of history on). This gives "lasts 12 days, until 15 Dec".
- **On the list … days before empty:** the item goes on the list that many days before it runs out.

## In the app

The app has a switch at the top, **List · Receipts · Stock · Prices** (Receipts with the number of
open ones): the list, the **Receipts** (photograph or share, open and finished ones, assign
lines by food search, barcode, new food or product), **Stock** (add by search or barcode, take out,
count again, "lasts until") and **Prices**. Shops are managed in the browser.
