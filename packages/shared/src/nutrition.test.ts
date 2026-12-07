import { describe, expect, it } from "vitest";
import { createFoodSchema, scaleNutrients, servingChoices, sumNutrients, type Nutrients } from "./nutrition.ts";

const per100: Nutrients = { energyKcal: 200, fat: 10, saturatedFat: null, carbs: 20, sugar: 5, fiber: null, protein: 8, salt: 0.5 };

describe("nutrients", () => {
  it("scales per-100 values and keeps unknown values unknown", () => {
    expect(scaleNutrients(per100, 50)).toMatchObject({ energyKcal: 100, fat: 5, saturatedFat: null, salt: 0.25 });
  });

  it("sums known values; unknown only when every part is unknown", () => {
    const sum = sumNutrients([per100, { ...per100, saturatedFat: 2, fiber: null }]);
    expect(sum).toMatchObject({ energyKcal: 400, saturatedFat: 2, fiber: null });
  });
});

describe("createFoodSchema", () => {
  const base = { name: "Quark", nutrients: { ...per100 } };

  it("requires an energy value", () => {
    expect(createFoodSchema.safeParse({ ...base, nutrients: { ...per100, energyKcal: null } }).success).toBe(false);
    expect(createFoodSchema.safeParse(base).success).toBe(true);
  });

  it("checks barcodes", () => {
    expect(createFoodSchema.safeParse({ ...base, barcode: "4013200254742" }).success).toBe(true);
    const bad = createFoodSchema.safeParse({ ...base, barcode: "12ab" });
    expect(bad.error?.issues[0]?.message).toBe("invalid_barcode");
  });
});

describe("servingChoices", () => {
  it("adds the package after the servings unless a serving has its size", () => {
    expect(servingChoices({ servings: [], packageAmount: 80 }, "Pack")).toEqual([{ label: "Pack", amount: 80 }]);
    expect(servingChoices({ servings: [{ label: "Glas", amount: 250 }], packageAmount: 1250 }, "Pack")).toEqual([
      { label: "Glas", amount: 250 },
      { label: "Pack", amount: 1250 },
    ]);
    expect(servingChoices({ servings: [{ label: "1 Can", amount: 500 }], packageAmount: 500 }, "Pack")).toEqual([{ label: "1 Can", amount: 500 }]);
    expect(servingChoices({ servings: [], packageAmount: null }, "Pack")).toEqual([]);
  });
});
