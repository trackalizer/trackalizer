import { describe, expect, it } from "vitest";
import { coveredUntil, inventoryIncomplete, legalWarrantyEnd, orderNumbers } from "./inventory.ts";

describe("inventory", () => {
  it("finds order numbers of Amazon and of shops that label them", () => {
    expect(orderNumbers("Bestelldatum 09.07.2025\nBestellnummer 303-2793014-6846715\nBestellinformationen")).toEqual(["303-2793014-6846715"]);
    expect(orderNumbers("Kunden-Nr: KSL17219\nAuftrags-Nr: ASL28839\nRechnungs-Nr: RSL28133")).toEqual(["ASL28839"]);
    expect(orderNumbers("Bestell-Nr. 4711-42 · Order No. A-12345 · Order #99881")).toEqual(["4711-42", "A-12345", "99881"]);
    // Words after the label are no order numbers
    expect(orderNumbers("Bestellung erhalten, Order confirmation")).toEqual([]);
  });

  it("counts the legal warranty from the purchase and takes the later cover end", () => {
    expect(legalWarrantyEnd({ purchaseDate: "2025-01-31", legalWarrantyMonths: 24 })).toBe("2027-01-30");
    expect(legalWarrantyEnd({ purchaseDate: "2025-01-31", legalWarrantyMonths: null })).toBeNull();
    expect(coveredUntil({ purchaseDate: "2025-01-31", legalWarrantyMonths: 24, guaranteeUntil: "2028-01-01" })).toBe("2028-01-01");
  });

  it("leaves out what is not needed when telling incomplete items", () => {
    const item = { status: "in_use", hasInvoice: false, noInvoiceNeeded: false, bookingId: null, noBookingNeeded: false };
    expect(inventoryIncomplete(item)).toBe(true);
    expect(inventoryIncomplete({ ...item, noInvoiceNeeded: true })).toBe(true);
    expect(inventoryIncomplete({ ...item, noInvoiceNeeded: true, noBookingNeeded: true })).toBe(false);
    expect(inventoryIncomplete({ ...item, hasInvoice: true, bookingId: "b" })).toBe(false);
    expect(inventoryIncomplete({ ...item, status: "sold" })).toBe(false);
  });
});
