import { describe, expect, it } from "vitest";
import { offCompare, offDiffs, offPhotoNeeds, offReportable, offValuesHash, offValuesSame, type OffValues } from "./off.ts";

const base: OffValues = {
  name: "Oatmeal Lemon Pie",
  brand: "Prozis",
  unit: "g",
  nutrients: { energyKcal: 353, fat: 6.5, saturatedFat: 1.3, carbs: 54, sugar: 1.1, fiber: 15, protein: 12, salt: 0 },
  servings: [{ label: null, amount: 80 }],
  packageAmount: 1000,
};

describe("Open Food Facts reports", () => {
  it("finds differing fields beyond rounding", () => {
    const off: OffValues = { ...base, name: "oatmeal lemon pie ", nutrients: { ...base.nutrients, energyKcal: 883, fat: 6.45, salt: null }, servings: [{ label: "100 g", amount: 100 }], packageAmount: null };
    expect(offDiffs(base, off).map((d) => [d.field, d.ours, d.theirs])).toEqual([
      ["packageAmount", 1000, null],
      ["serving", 80, 100],
      ["energyKcal", 353, 883],
      ["salt", 0, null],
    ]);
    expect(offDiffs(base, base)).toEqual([]);
  });

  it("compares every field either side knows", () => {
    const own = { ...base, nutrients: { ...base.nutrients, salt: 0.1, fiber: null } };
    const off = { ...base, nutrients: { ...base.nutrients, salt: 0.13, fiber: 2 } };
    const fields = offCompare(own, off);
    expect(fields.find((f) => f.field === "salt")).toMatchObject({ ours: 0.1, theirs: 0.13, differs: true });
    expect(fields.find((f) => f.field === "fiber")).toMatchObject({ ours: null, theirs: 2, differs: false });
    expect(fields.find((f) => f.field === "fat")).toMatchObject({ ours: 6.5, theirs: 6.5, differs: false });
    expect(offDiffs(own, off).map((d) => d.field)).toEqual(["salt"]);
  });

  it("lists every known field of a new product, never empty ones", () => {
    const own = { ...base, brand: null, nutrients: { ...base.nutrients, fiber: null } };
    expect(offDiffs(own, null).map((d) => d.field)).toEqual(["name", "unit", "packageAmount", "serving", "energyKcal", "fat", "saturatedFat", "carbs", "sugar", "protein", "salt"]);
  });

  it("asks for photos by case", () => {
    expect(offPhotoNeeds("new", [])).toEqual({ front: "required", nutrition: "required", ingredients: "optional" });
    expect(offPhotoNeeds("correction", [{ field: "fat", ours: 1, theirs: 2, differs: true }])).toEqual({ front: "not_needed", nutrition: "recommended", ingredients: "not_needed" });
    expect(offPhotoNeeds("correction", [{ field: "brand", ours: "A", theirs: "B", differs: true }])).toEqual({ front: "recommended", nutrition: "not_needed", ingredients: "not_needed" });
    expect(offPhotoNeeds("correction", [{ field: "serving", ours: 80, theirs: 100, differs: true }])).toEqual({ front: "not_needed", nutrition: "not_needed", ingredients: "not_needed" });
  });

  it("hashes the values", () => {
    expect(offValuesHash(base)).toBe(offValuesHash({ ...base }));
    expect(offValuesHash(base)).not.toBe(offValuesHash({ ...base, packageAmount: 900 }));
    // One's own serving changes nothing; hashes stored before the "2:" form still compare
    expect(offValuesHash({ ...base, servings: [{ label: null, amount: 60 }] })).toBe(offValuesHash(base));
    expect(offValuesSame(offValuesHash(base), { ...base, servings: [] })).toBe(true);
    expect(offValuesSame("00000000", base)).toBe(false);
  });

  it("needs more than a different serving for a correction", () => {
    const off = { ...base, servings: [{ label: null, amount: 100 }] };
    expect(offDiffs(base, off).map((d) => d.field)).toEqual(["serving"]);
    expect(offReportable(offDiffs(base, off))).toBe(false);
    expect(offReportable(offDiffs({ ...base, packageAmount: 900 }, off))).toBe(true);
  });
});
