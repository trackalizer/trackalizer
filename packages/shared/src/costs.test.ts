import { describe, expect, it } from "vitest";
import { periodCost, priceAt, recipePricePer100, sumCosts } from "./costs.ts";

const p = (date: string, price: number, amount: number) => ({ date, shopName: "Rewe", price, quantity: 1, weighed: false, amount });

describe("food costs", () => {
  // newest first: 1 l milk for 1.19 € in November, for 0.99 € in October
  const milk = [p("2026-11-01", 119, 1000), p("2026-10-01", 99, 1000)];

  it("prices a day by the purchases up to it, before the first by the first", () => {
    expect(priceAt(milk, "ml", "2026-11-05")).toBeCloseTo(10.9); // (119 + 99) / 2000 × 100
    expect(priceAt(milk, "ml", "2026-10-15")).toBeCloseTo(9.9);
    expect(priceAt(milk, "ml", "2026-09-01")).toBeCloseTo(9.9);
    expect(priceAt([], "ml", "2026-11-05")).toBeNull();
    expect(priceAt([{ ...p("2026-11-01", 119, 0), amount: null }], "ml", "2026-11-05")).toBeNull();
  });

  it("prices a recipe by its priced ingredients over the whole weight", () => {
    // 500 g pasta at 30 ct/100 g, 400 g sauce at 50 ct/100 g, salt without price; cooked 1200 g
    const ingredients = [
      { per100: 30, amount: 500 },
      { per100: 50, amount: 400 },
      { per100: null, amount: 10 },
    ];
    expect(recipePricePer100(ingredients, 1200)).toBeCloseTo(29.17, 2); // 350 ct / 1200 g
    expect(recipePricePer100(ingredients, null)).toBeCloseTo(38.46, 2); // 350 ct / 910 g
    expect(recipePricePer100([{ per100: null, amount: 10 }], null)).toBeNull();
  });

  it("sums entries with a price and tells the share of kcal they cover", () => {
    expect(
      sumCosts([
        { cost: 120.4, energyKcal: 300 },
        { cost: 30.3, energyKcal: 100 },
        { cost: null, energyKcal: 400 },
      ]),
    ).toEqual({ cents: 151, coverage: 0.5 });
    expect(sumCosts([{ cost: 50, energyKcal: null }, { cost: null, energyKcal: null }])).toEqual({ cents: 50, coverage: 0.5 });
    expect(sumCosts([{ cost: null, energyKcal: 400 }])).toBeNull();
  });

  it("averages a period over the days with a cost", () => {
    expect(
      periodCost([
        { cost: { cents: 600, coverage: 1 }, energyKcal: 2000 },
        { cost: { cents: 400, coverage: 0.5 }, energyKcal: 2000 },
        { cost: null, energyKcal: 1800 },
      ]),
    ).toEqual({ cents: 1000, days: 2, average: 500, coverage: 0.75 });
    expect(periodCost([{ cost: null, energyKcal: 1800 }])).toBeNull();
  });
});
