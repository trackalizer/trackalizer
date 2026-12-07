import { describe, expect, it } from "vitest";
import { ledgerMonthlyAverage, ledgerMonths, previousMonth, withRunningBalance } from "./ledgers.ts";

const entries = withRunningBalance([
  { date: "2026-08-20", amount: 4500 },
  { date: "2026-09-03", amount: 4500 },
  { date: "2026-09-15", amount: -10000 },
  { date: "2026-10-01", amount: 4500 },
  { date: "2026-10-01", amount: 2000 },
  { date: "2026-10-10", amount: -3250 },
  { date: "2026-11-05", amount: 4500 },
]).reverse();

describe("ledger months", () => {
  it("groups newest first with sums and the balance at the end of each month", () => {
    const months = ledgerMonths(entries);
    expect(months.map((m) => [m.month, m.plus, m.minus, m.endBalance, m.entries.length])).toEqual([
      ["2026-11", 4500, 0, 6750, 1],
      ["2026-10", 6500, -3250, 2250, 3],
      ["2026-09", 4500, -10000, -1000, 2],
      ["2026-08", 4500, 0, 4500, 1],
    ]);
  });

  it("steps back over the year", () => {
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-11")).toBe("2026-10");
  });

  it("averages the last complete months, not before the first entry", () => {
    // Aug, Sep, Oct (November is still running)
    expect(ledgerMonthlyAverage(entries, "2026-11-11")).toEqual({ months: 3, plus: Math.round(15500 / 3), minus: Math.round(-13250 / 3) });
    // Account started in October: only October counts
    expect(ledgerMonthlyAverage(entries.filter((e) => e.date >= "2026-10"), "2026-11-11")).toEqual({ months: 1, plus: 6500, minus: -3250 });
    // No complete month yet
    expect(ledgerMonthlyAverage(entries.filter((e) => e.date >= "2026-11"), "2026-11-11")).toBeNull();
    expect(ledgerMonthlyAverage([], "2026-11-11")).toBeNull();
  });
});
