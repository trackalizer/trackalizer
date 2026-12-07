import { describe, expect, it } from "vitest";
import { addMonths, consumptionByYear, odometerFit, suggestVehicle, kmPerDay, nextReminder, reminderDue, tripGaps, tripLate, tripOverlaps } from "./vehicles.ts";

describe("vehicles", () => {
  it("adds months, keeping the end of the month", () => {
    expect(addMonths("2026-11-12", 24)).toBe("2028-11-12");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 3)).toBe("2027-03-15");
  });

  it("estimates km per day and the due day of km reminders", () => {
    const points = [
      { date: "2026-09-01", km: 10_000 },
      { date: "2026-11-01", km: 13_050 },
    ];
    expect(kmPerDay(points, "2026-11-12")).toBe(50);
    expect(kmPerDay([points[0]!], "2026-11-12")).toBeNull();
    expect(reminderDue({ dueDate: null, dueKm: 14_000 }, { km: 13_050, perDay: 50 }, "2026-11-12")).toEqual({ due: "2026-12-01", overdue: false });
    // The earlier of date and km
    expect(reminderDue({ dueDate: "2026-11-20", dueKm: 14_000 }, { km: 13_050, perDay: 50 }, "2026-11-12")).toEqual({ due: "2026-11-20", overdue: false });
    expect(reminderDue({ dueDate: "2026-11-01", dueKm: null }, { km: null, perDay: null }, "2026-11-12")).toEqual({ due: "2026-11-01", overdue: true });
  });

  it("plans the next reminder from the day and km it was done", () => {
    const r = { dueDate: "2026-11-30", dueKm: 30_000, intervalMonths: 12, intervalKm: 15_000 };
    expect(nextReminder(r, { date: "2026-11-20", km: 29_500 })).toEqual({ dueDate: "2027-11-20", dueKm: 44_500 });
    expect(nextReminder({ ...r, intervalMonths: null, intervalKm: null }, { date: "2026-11-20", km: null })).toBeNull();
  });

  it("finds gaps and overlaps in the km chain, ignoring cancelled trips", () => {
    const trips = [
      { id: "a", startKm: 100, endKm: 150, cancelledAt: null },
      { id: "b", startKm: 150, endKm: 180, cancelledAt: "x" },
      { id: "c", startKm: 200, endKm: 220, cancelledAt: null },
    ];
    expect(tripGaps(90, trips)).toEqual([
      { fromKm: 90, toKm: 100 },
      { fromKm: 150, toKm: 200 },
    ]);
    expect(tripOverlaps({ startKm: 150, endKm: 200 }, trips)).toBe(false);
    expect(tripOverlaps({ startKm: 140, endKm: 160 }, trips)).toBe(true);
    expect(tripOverlaps({ startKm: 100, endKm: 150 }, trips, "a")).toBe(false);
  });

  it("marks late entries and computes consumption over full-tank stretches", () => {
    expect(tripLate("2026-11-01", "2026-11-08T20:00:00Z")).toBe(false);
    expect(tripLate("2026-11-01", "2026-11-09T08:00:00Z")).toBe(true);
    const stops = [
      { date: "2025-12-20", kind: "fuel", km: 1000, quantity: 40, fullTank: true },
      { date: "2026-01-05", kind: "fuel", km: 1500, quantity: 30, fullTank: true },
      // Partial stop without the next full one: not counted yet
      { date: "2026-01-20", kind: "fuel", km: 1900, quantity: 10, fullTank: false },
      { date: "2026-01-21", kind: "insurance", km: null, quantity: null, fullTank: true },
    ];
    expect(consumptionByYear(stops)).toEqual(new Map([[2026, 6]]));
  });

  it("suggests the vehicle a read odometer fits", () => {
    const vehicles = [
      { id: "dodge", km: 12_400, archived: false },
      { id: "touran", km: 151_800, archived: false },
      { id: "old", km: 152_000, archived: true },
      { id: "new", km: null, archived: false },
    ];
    expect(suggestVehicle(vehicles, 152_310)?.id).toBe("touran");
    expect(suggestVehicle(vehicles, 12_455)?.id).toBe("dodge");
    expect(suggestVehicle(vehicles, 90_000)).toBeNull();
    expect(odometerFit({ km: 12_400 }, 12_300)).toBe("below");
    expect(odometerFit({ km: 12_400 }, 18_000)).toBe("jump");
    expect(odometerFit({ km: null }, 5)).toBe("ok");
  });
});
