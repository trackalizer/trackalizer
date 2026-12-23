import { describe, expect, it } from "vitest";
import { cardPayment, fuelMatch, receiptMatch, receiptSplit, shopNamed, stationNamed } from "./bookingMatch.ts";

const REWE = "REWE SAGT DANKE. 12345678/Musterstr./Musterstadt/DE 07.11.2026 um 09:05:38 Uhr 56012345/012345/ECTL/ 50010517/0123456789/0/1229 REF 123456/260021";
const CASHBACK = "REWE SAGT DANKE. 12345678/Musterstr./Musterstadt/DE 24.10.2026 um 09:06:04 Uhr 56054321/054321/ECTL/NPIN Zahlung 34,03 EUR Auszahlung 60,00 EUR 50010517";

describe("booking match", () => {
  it("reads the payment day, time and a cash-back from a card purpose", () => {
    expect(cardPayment(REWE)).toEqual({ date: "2026-11-07", time: "09:05", paid: null, cash: null });
    expect(cardPayment(CASHBACK)).toEqual({ date: "2026-10-24", time: "09:06", paid: 3403, cash: 6000 });
    // Values torn by a space of the bank's line breaks
    expect(cardPayment(CASHBACK.replace("60,00", "60,0 0").replace("09:06", "09: 06"))).toEqual({ date: "2026-10-24", time: "09:06", paid: 3403, cash: 6000 });
    expect(cardPayment("Miete November")).toEqual({ date: null, time: null, paid: null, cash: null });
  });

  it("finds the shop's telling word in the bank's texts", () => {
    expect(shopNamed("REWE", "REWE Markt Muster oHG")).toBe(true);
    expect(shopNamed("ALDI SÜD", "ALDI SUED SAGT DANKE")).toBe(true);
    expect(shopNamed("dm-drogerie markt", "DM Drogeriemarkt 1234")).toBe(true);
    expect(shopNamed("Edeka", "REWE Markt")).toBe(false);
  });

  it("matches by amount and the card's own day and time, else by name within five days", () => {
    const b = { date: "2026-11-09", amount: -2037, counterparty: "REWE Markt Muster oHG", purpose: REWE };
    expect(receiptMatch({ date: "2026-11-07", time: "09:04", total: 2037, shopName: "REWE" }, b)).toBe("sure");
    // Another shop name but day and time fit
    expect(receiptMatch({ date: "2026-11-07", time: "09:10", total: 2037, shopName: "Kiosk" }, b)).toBe("sure");
    // Times far apart: only the shop's name makes it sure
    expect(receiptMatch({ date: "2026-11-07", time: "15:00", total: 2037, shopName: "Kiosk" }, b)).toBe("likely");
    expect(receiptMatch({ date: "2026-11-08", time: "09:04", total: 2037, shopName: "REWE" }, b)).toBeNull();
    expect(receiptMatch({ date: "2026-11-07", time: "09:04", total: 2038, shopName: "REWE" }, b)).toBeNull();
    // A cash-back: the purchase part counts
    expect(receiptMatch({ date: "2026-10-24", time: "09:05", total: 3403, shopName: "REWE" }, { date: "2026-10-26", amount: -9403, counterparty: "REWE", purpose: CASHBACK })).toBe("sure");
    // No payment day in the purpose (PayPal, other banks)
    const plain = { date: "2026-11-10", amount: -1599, counterparty: "dm-drogerie markt", purpose: "Kartenzahlung" };
    expect(receiptMatch({ date: "2026-11-07", time: null, total: 1599, shopName: "dm" }, plain)).toBe("sure");
    expect(receiptMatch({ date: "2026-11-07", time: null, total: 1599, shopName: "Müller" }, plain)).toBe("likely");
    expect(receiptMatch({ date: "2026-11-01", time: null, total: 1599, shopName: "dm" }, plain)).toBeNull();
    expect(receiptMatch({ date: "2026-11-07", time: null, total: 1599, shopName: "dm" }, { ...plain, amount: 1599 })).toBeNull();
  });

  it("splits a booking by the receipt's lines, a cash-back as a transfer", () => {
    const lines = [
      { categoryId: "groceries", note: "", amount: 1200 },
      { categoryId: "drugstore", note: "", amount: 450 },
      { categoryId: "groceries", note: "", amount: 800 },
      { categoryId: "help", note: "für Erika", amount: 439 },
      // A bag, ignored on the receipt: goes with the largest part
      { categoryId: null, note: "", amount: 10 },
    ];
    expect(receiptSplit(lines, { amount: -2899, purpose: "" })).toEqual([
      { categoryId: "groceries", transfer: false, amount: -2010, note: "" },
      { categoryId: "drugstore", transfer: false, amount: -450, note: "" },
      { categoryId: "help", transfer: false, amount: -439, note: "für Erika" },
    ]);
    // A small rest (rounding) goes with the largest part; the cash-back is a transfer
    expect(receiptSplit([{ categoryId: "groceries", note: "", amount: 3402 }], { amount: -9403, purpose: CASHBACK })).toEqual([
      { categoryId: "groceries", transfer: false, amount: -3403, note: "" },
      { categoryId: null, transfer: true, amount: -6000, note: "" },
    ]);
    // A large rest stays without a category
    expect(receiptSplit([{ categoryId: "groceries", note: "", amount: 1000 }], { amount: -3000, purpose: "" })).toEqual([
      { categoryId: "groceries", transfer: false, amount: -1000, note: "" },
      { categoryId: null, transfer: false, amount: -2000, note: "" },
    ]);
  });

  it("matches fuel stops by amount and day, sure when a station is named", () => {
    expect(stationNamed("ARAL AG")).toBe(true);
    expect(stationNamed("Tankstelle Müller")).toBe(true);
    expect(stationNamed("Ionity GmbH")).toBe(true);
    expect(stationNamed("Edeka Müller")).toBe(false);
    const stop = { date: "2026-11-07", amount: 7210 };
    expect(fuelMatch(stop, { date: "2026-11-09", amount: -7210, counterparty: "ARAL AG", purpose: "ARAL 07.11.2026 um 17:31:02 Uhr" })).toBe("sure");
    expect(fuelMatch(stop, { date: "2026-11-09", amount: -7210, counterparty: "ARAL AG", purpose: "ARAL 08.11.2026 um 17:31:02 Uhr" })).toBeNull();
    expect(fuelMatch(stop, { date: "2026-11-10", amount: -7210, counterparty: "Autohof", purpose: "" })).toBe("likely");
    expect(fuelMatch(stop, { date: "2026-11-13", amount: -7210, counterparty: "Shell", purpose: "" })).toBeNull();
    expect(fuelMatch(stop, { date: "2026-11-08", amount: -7200, counterparty: "Shell", purpose: "" })).toBeNull();
  });
});
