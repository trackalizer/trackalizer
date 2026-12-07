import { describe, expect, it } from "vitest";
import { dishItemFromFood, groupEntries, resizeDishItem, spreadPrice, type DishItemDto } from "./dishes.ts";
import type { FoodDto } from "./nutrition.ts";

const e = (id: string, groupId: string | null = null, groupName: string | null = null) => ({ id, groupId, groupName });

describe("groupEntries", () => {
  it("keeps single entries and collects dish parts under their first position", () => {
    const rows = groupEntries([e("a"), e("b", "g1", "Döner"), e("c"), e("d", "g1", "Döner"), e("f", "g2", "Müsli")]);
    expect(rows.map((r) => (r.kind === "entry" ? r.entry.id : `${r.name}:${r.entries.map((x) => x.id).join("")}`))).toEqual([
      "a",
      "Döner:bd",
      "c",
      "Müsli:f",
    ]);
  });
});

describe("dish editor helpers", () => {
  const values = { energyKcal: 100, fat: 2, saturatedFat: null, carbs: 10, sugar: null, fiber: null, protein: 5, salt: null };
  const oats: FoodDto = { id: "f", source: "off", name: "Hafer", brand: null, barcode: null, unit: "g", nutrients: values, servings: [{ label: "Portion", amount: 40 }], packageAmount: null, favorite: false, mine: false, ownerName: null };

  it("creates a part from a food with its first serving and resizes by amount", () => {
    const part = dishItemFromFood(oats);
    expect(part).toMatchObject({ kind: "food", amount: 40, nutrients: { energyKcal: 40, protein: 2, salt: null } });
    expect(resizeDishItem(part, 60)).toMatchObject({ amount: 60, nutrients: { energyKcal: 60, carbs: 6 } });
  });

  it("resizes parts without food by kcal", () => {
    const estimate: DishItemDto = { ...dishItemFromFood(oats, 100), kind: "estimate", foodId: null, amount: 1 };
    expect(resizeDishItem(estimate, 50)).toMatchObject({ amount: 1, nutrients: { energyKcal: 50, protein: 2.5, fat: 1 } });
    const empty = { ...estimate, nutrients: { ...estimate.nutrients, energyKcal: 0 } };
    expect(resizeDishItem(empty, 80).nutrients.energyKcal).toBe(80);
  });
});

describe("spreadPrice", () => {
  it("spreads by kcal and adds up to the price", () => {
    const parts = spreadPrice(850, [600, 200, 0]);
    expect(parts).toEqual([637.5, 212.5, 0]);
    expect(spreadPrice(1000, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBeCloseTo(1000, 6);
  });

  it("spreads evenly without kcal", () => {
    expect(spreadPrice(900, [0, null, 0])).toEqual([300, 300, 300]);
    expect(spreadPrice(500, [])).toEqual([]);
  });
});
