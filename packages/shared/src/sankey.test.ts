import { describe, expect, it } from "vitest";
import { budgetFlow } from "./budgetFlow.ts";
import { pathLinks, sankeyLayout, spreadLabels } from "./sankey.ts";

describe("sankeyLayout", () => {
  it("stacks nodes per column and bands without crossing", () => {
    const l = sankeyLayout(
      [
        { key: "salary", label: "Salary", value: 300, column: 0 },
        { key: "budget", label: "Budget", value: 300, column: 1 },
        { key: "rent", label: "Rent", value: 100, column: 2 },
        { key: "food", label: "Food", value: 150, column: 2 },
        { key: "surplus", label: "Surplus", value: 50, column: 2 },
        { key: "none", label: "None", value: 0, column: 2 },
      ],
      [
        { source: "salary", target: "budget", value: 300 },
        { source: "budget", target: "food", value: 150 },
        { source: "budget", target: "rent", value: 100 },
        { source: "budget", target: "surplus", value: 50 },
      ],
      { width: 310, height: 316, nodeWidth: 10, gap: 8, marginRight: 10 },
    );
    // Three nodes, two gaps: 300 px for 300
    expect(l.scale).toBe(1);
    expect(l.nodes.filter((n) => n.column === 2).map((n) => [n.key, n.x, n.y, n.height])).toEqual([
      ["rent", 290, 0, 100],
      ["food", 290, 108, 150],
      ["surplus", 290, 266, 50],
    ]);
    expect(l.nodes.find((n) => n.key === "budget")).toMatchObject({ x: 145, y: 8, height: 300 });
    const out = l.links.filter((x) => x.source === "budget");
    // In the order of the targets, not of the input
    expect(out.map((x) => [x.target, x.y0, x.y1])).toEqual([
      ["food", 108, 108],
      ["rent", 8, 0],
      ["surplus", 258, 266],
    ]);
    expect(out[1]!.path).toBe("M155,8C222.5,8 222.5,0 290,0L290,100C222.5,100 222.5,108 155,108Z");
  });

  it("spreads a column with room to spare up to the largest gap", () => {
    const l = sankeyLayout(
      [
        { key: "a", label: "A", value: 100, column: 0 },
        { key: "b", label: "B", value: 30, column: 1 },
        { key: "c", label: "C", value: 30, column: 1 },
      ],
      [],
      { width: 100, height: 200, gap: 4, maxGap: 20 },
    );
    // Column 0 sets the scale (200 px for 100); column 1 has 80 px to spare: a 20 px gap, centred
    expect(l.scale).toBe(2);
    expect(l.nodes.filter((n) => n.column === 1).map((n) => [n.y, n.height])).toEqual([
      [30, 60],
      [110, 60],
    ]);
  });

  it("puts nodes beside their targets and leaves room beside those without", () => {
    const nodes = [
      { key: "mid", label: "", value: 200, column: 0 },
      { key: "a", label: "", value: 100, column: 1 },
      { key: "small", label: "", value: 1, column: 1 },
      { key: "alone", label: "", value: 99, column: 1 },
      { key: "a1", label: "", value: 60, column: 2 },
      { key: "a2", label: "", value: 40, column: 2 },
      { key: "small1", label: "", value: 1, column: 2 },
    ];
    const links = [
      { source: "mid", target: "a", value: 100 },
      { source: "mid", target: "small", value: 1 },
      { source: "mid", target: "alone", value: 99 },
      { source: "a", target: "a1", value: 60 },
      { source: "a", target: "a2", value: 40 },
      { source: "small", target: "small1", value: 1 },
    ];
    const l = sankeyLayout(nodes, links, { width: 300, height: 300, gap: 8, maxGap: 30, tree: { column: 1, slot: 24 } });
    const at = (key: string) => l.nodes.find((n) => n.key === key)!;
    const center = (key: string) => at(key).y + at(key).height / 2;
    const end = (key: string) => at(key).y + at(key).height;
    expect(l.nodes).toHaveLength(nodes.length);
    expect(center("small")).toBeCloseTo(center("small1"));
    expect(center("a")).toBeCloseTo((at("a1").y + end("a2")) / 2);
    expect(end("small1")).toBeLessThan(at("alone").y);
    expect(end("a2")).toBeLessThan(at("small").y);
    // The least row height counts, and all of it fits
    expect(center("small") - end("a2")).toBeGreaterThanOrEqual(12 + 8 - 0.01);
    expect(at("a1").y).toBeGreaterThanOrEqual(-0.01);
    expect(end("alone")).toBeLessThanOrEqual(300.01);
  });

  it("finds the path through a node, not on through the hub", () => {
    const links = [
      { source: "salary", target: "mid", value: 3 },
      { source: "mid", target: "housing", value: 2 },
      { source: "mid", target: "food", value: 1 },
      { source: "housing", target: "rent", value: 2 },
    ];
    expect([...pathLinks(links, "rent", "mid")]).toEqual([links[3], links[1]]);
    expect([...pathLinks(links, "salary", "mid")]).toEqual([links[0]]);
  });

  it("draws nothing without values", () => {
    expect(sankeyLayout([], [], { width: 100, height: 100 })).toEqual({ nodes: [], links: [], scale: 0 });
  });

  it("spreads labels apart within bounds", () => {
    expect(spreadLabels([10, 12, 13, 100], 10, 5, 200)).toEqual([10, 20, 30, 100]);
    expect(spreadLabels([95, 96, 97], 10, 0, 100)).toEqual([80, 90, 100]);
  });
});

describe("budgetFlow", () => {
  const cat = (id: string, parentId: string | null, position = 0) => ({ id, parentId, name: id, preset: null, neutral: false, position });
  const categories = [cat("income", null), cat("salary", "income"), cat("interest", "income", 1), cat("housing", null), cat("rent", "housing"), cat("power", "housing", 1), cat("food", null)];
  const texts = { middle: "Budget", surplus: "Surplus", invested: "Invested", deficit: "Savings", uncategorised: "None", general: "(general)" };

  it("breaks income and expenses down into subcategories", () => {
    const f = budgetFlow(
      [
        { categoryId: "salary", amount: 300000 },
        { categoryId: "interest", amount: 1000 },
        { categoryId: "rent", amount: -35000 },
        { categoryId: "power", amount: -8000 },
        { categoryId: "housing", amount: -2000 },
        { categoryId: "food", amount: -40000 },
        { categoryId: null, amount: -1000 },
      ],
      categories,
      (c) => c.name!,
      texts,
      15000,
    );
    expect(f).toMatchObject({ income: 301000, expenses: 86000, total: 301000, rows: 7 });
    expect(f.nodes.map((n) => [n.key, n.column, n.label, n.value])).toEqual([
      ["in:salary", 0, "salary", 300000],
      ["in:interest", 0, "interest", 1000],
      ["middle", 1, "Budget", 301000],
      ["out:housing", 2, "housing", 45000],
      ["out:food", 2, "food", 40000],
      ["out:null", 2, "None", 1000],
      ["invested", 2, "Invested", 15000],
      ["surplus", 2, "Surplus", 200000],
      ["sub:rent", 3, "rent", 35000],
      ["sub:power", 3, "power", 8000],
      ["sub:housing", 3, "housing (general)", 2000],
    ]);
    expect(f.links).toContainEqual({ source: "out:housing", target: "sub:rent", value: 35000 });
    expect(f.nodes.find((n) => n.key === "out:food")!.share).toBeCloseTo(40000 / 301000);
  });

  it("adds what came from savings and keeps a refund inside its top category", () => {
    const f = budgetFlow(
      [
        { categoryId: "salary", amount: 1000 },
        { categoryId: "rent", amount: -3000 },
        { categoryId: "power", amount: 500 },
      ],
      categories,
      (c) => c.name!,
      texts,
    );
    expect(f.nodes.map((n) => [n.key, n.value])).toEqual([
      ["in:salary", 1000],
      ["deficit", 1500],
      ["middle", 2500],
      ["out:housing", 2500],
    ]);
    expect(f.rows).toBe(1);
  });

  it("shows all that was invested, the part beyond the surplus from savings", () => {
    const flow = (rent: number, invested: number) => {
      const f = budgetFlow([{ categoryId: "salary", amount: 1000 }, { categoryId: "rent", amount: rent }], categories, (c) => c.name!, texts, invested);
      const value = (key: string) => f.nodes.find((n) => n.key === key)?.value ?? 0;
      return [f.total, value("invested"), value("surplus"), value("deficit")];
    };
    expect(flow(-600, 300)).toEqual([1000, 300, 100, 0]);
    expect(flow(-600, 400)).toEqual([1000, 400, 0, 0]);
    expect(flow(-600, 500)).toEqual([1100, 500, 0, 100]);
    expect(flow(-1200, 500)).toEqual([1700, 500, 0, 700]);
    // More taken out than put in: nothing invested
    expect(flow(-1200, -100)).toEqual([1200, 0, 0, 200]);
  });
});
