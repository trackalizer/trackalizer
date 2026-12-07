import { describe, expect, it } from "vitest";
import { boughtAmount, priceStats, receiptShopKey, receiptTextKey } from "./receipts.ts";
import { sameArticle } from "./shopping.ts";

describe("receipt prices", () => {
  const p = (date: string, price: number, quantity: number, amount: number | null, weighed = false) => ({ date, shopName: "Rewe", price, quantity, weighed, amount });

  it("averages the last 90 days by amount, else takes the last purchase", () => {
    const purchases = [p("2026-11-01", 119, 1, 1000), p("2026-10-01", 436, 4, 4000), p("2026-06-01", 999, 1, 1000)];
    expect(priceStats(purchases, "ml", "2026-11-11")).toEqual({ perUnit: 11, perPack: 111, count: 2, lastDate: "2026-11-01", lastShop: "Rewe" });
    expect(priceStats([p("2026-01-01", 250, 1, 500)], "g", "2026-11-11")).toMatchObject({ perUnit: 50, perPack: 250, count: 1 });
    expect(priceStats([p("2026-11-01", 300, 2, null)], "pcs", "2026-11-11")).toMatchObject({ perUnit: null, perPack: 150 });
    // Weighed only: no pack price
    expect(priceStats([p("2026-11-01", 120, 0.6, 600, true)], "g", "2026-11-11")).toMatchObject({ perUnit: 20, perPack: null });
    expect(priceStats([], "g", "2026-11-11")).toBeNull();
  });

  it("derives the bought amount from packs or weight", () => {
    expect(boughtAmount({ quantity: 12, weighed: false }, { unit: "ml", packageAmount: 1000 })).toBe(12000);
    expect(boughtAmount({ quantity: 0.532, weighed: true }, { unit: "g", packageAmount: null })).toBe(532);
    expect(boughtAmount({ quantity: 2, weighed: false }, { unit: "g", packageAmount: null })).toBeNull();
    expect(boughtAmount({ quantity: 1, weighed: true }, { unit: "pcs", packageAmount: 8 })).toBeNull();
  });

  it("recognises texts and shops again", () => {
    expect(receiptTextKey("  JA!  H-Milch 3,5% ")).toBe("ja! h-milch 3,5%");
    expect(receiptShopKey("shop-1", "REWE")).toBe("shop-1");
    expect(receiptShopKey(null, " REWE  Markt ")).toBe("name:rewe markt");
  });
});

describe("sameArticle", () => {
  it("matches a word of 4+ letters either way", () => {
    expect(sameArticle("Hähnchen-Unterkeulen 1kg", ["Hähnchen-Unterkeulen XXL", "566414 Hähn. Unterkeu XXL"])).toBe(true);
    expect(sameArticle("Toastbrot", ["Toast"])).toBe(true);
    expect(sameArticle("Brot", ["Toast", null])).toBe(false);
    expect(sameArticle("Milch 1l", ["Butter 250g"])).toBe(false);
  });
});
