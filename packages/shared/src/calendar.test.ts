import { describe, expect, it } from "vitest";
import {
  addLocalMinutes,
  allDayReminder,
  contactDateOccurrences,
  describeReminder,
  eventInputSchema,
  expandOccurrences,
  isValidContactDate,
  localDateTime,
  monthlyPositions,
  nthWeekdayOfMonth,
  occurrenceEnd,
  recurrenceSchema,
  isValidTimeZone,
  timeZoneCacheSize,
  wasteIcon,
  weekdayIndex,
  zonedInstant,
} from "./calendar.ts";

const rec = (r: Partial<ReturnType<typeof recurrenceSchema.parse>> & { freq: "daily" | "weekly" | "monthly" | "yearly" }) =>
  recurrenceSchema.parse(r);

describe("calendar", () => {
  it("knows weekdays and local arithmetic", () => {
    expect(weekdayIndex("2026-11-09")).toBe(0); // Monday
    expect(weekdayIndex("2026-11-15")).toBe(6);
    expect(addLocalMinutes("2026-11-10T23:30", 45)).toBe("2026-11-11T00:15");
    expect(addLocalMinutes("2026-11-10T00:15", -30)).toBe("2026-11-09T23:45");
    expect(addLocalMinutes("2026-11-10", 2 * 1440)).toBe("2026-11-12");
  });

  it("converts local times of a zone, also around daylight saving", () => {
    expect(zonedInstant("2026-11-10T09:00", "Europe/Berlin").toISOString()).toBe("2026-11-10T08:00:00.000Z");
    expect(zonedInstant("2026-07-01T09:00", "Europe/Berlin").toISOString()).toBe("2026-07-01T07:00:00.000Z");
    expect(zonedInstant("2026-03-29T03:30", "Europe/Berlin").toISOString()).toBe("2026-03-29T01:30:00.000Z");
    expect(zonedInstant("2026-11-10", "UTC").toISOString()).toBe("2026-11-10T00:00:00.000Z");
    expect(localDateTime(new Date("2026-07-01T07:00:00Z"), "Europe/Berlin")).toBe("2026-07-01T09:00");
  });

  it("keeps a bounded number of zone formatters, whatever the spelling", () => {
    const zone = "America/Argentina/Buenos_Aires";
    const expected = zonedInstant("2026-11-10T09:00", zone).toISOString();
    for (let i = 0; i < 20_000; i++) {
      // A different upper/lower case mix of the same zone each time
      const spelling = [...zone].map((c, k) => ((i >> k) & 1 ? c.toUpperCase() : c.toLowerCase())).join("");
      expect(zonedInstant("2026-11-10T09:00", spelling).toISOString()).toBe(expected);
    }
    expect(timeZoneCacheSize()).toBeLessThanOrEqual(64);
    expect(isValidTimeZone("Mars/Base")).toBe(false);
    expect(() => zonedInstant("2026-11-10T09:00", "Mars/Base")).toThrow(RangeError);
    expect(timeZoneCacheSize()).toBeLessThanOrEqual(64);
  });

  it("expands single and daily events", () => {
    expect(expandOccurrences({ start: "2026-11-10", end: "2026-11-12", recurrence: null }, "2026-11-12", "2026-11-20")).toEqual(["2026-11-10"]);
    expect(expandOccurrences({ start: "2026-11-10", end: "2026-11-10", recurrence: null }, "2026-11-11", "2026-11-20")).toEqual([]);
    const daily = { start: "2020-01-01T08:00", end: "2020-01-01T09:00", recurrence: rec({ freq: "daily", interval: 2 }) };
    expect(expandOccurrences(daily, "2026-11-10", "2026-11-14")).toEqual(["2026-11-11T08:00", "2026-11-13T08:00"]);
    const counted = { start: "2026-11-01", end: "2026-11-01", recurrence: rec({ freq: "daily", count: 3 }), exdates: ["2026-11-02"] };
    expect(expandOccurrences(counted, "2026-10-01", "2026-12-01")).toEqual(["2026-11-01", "2026-11-03"]);
  });

  it("expands weekly events on chosen days", () => {
    const e = { start: "2026-11-11T18:00", end: "2026-11-11T19:00", recurrence: rec({ freq: "weekly", byDay: ["MO", "WE"], until: "2026-11-25" }) };
    expect(expandOccurrences(e, "2026-11-01", "2026-12-31")).toEqual([
      "2026-11-11T18:00",
      "2026-11-16T18:00",
      "2026-11-18T18:00",
      "2026-11-23T18:00",
      "2026-11-25T18:00",
    ]);
    const biweekly = { start: "2025-01-06", end: "2025-01-06", recurrence: rec({ freq: "weekly", interval: 2 }) };
    expect(expandOccurrences(biweekly, "2026-11-09", "2026-11-22")).toEqual(["2026-11-09"]);
  });

  it("expands monthly and yearly events, leaving out missing days", () => {
    const monthly = { start: "2026-01-31", end: "2026-01-31", recurrence: rec({ freq: "monthly" }) };
    expect(expandOccurrences(monthly, "2026-01-01", "2026-05-31")).toEqual(["2026-01-31", "2026-03-31", "2026-05-31"]);
    const old = { start: "2001-03-15T10:00", end: "2001-03-15T11:00", recurrence: rec({ freq: "monthly", interval: 3 }) };
    expect(expandOccurrences(old, "2026-10-01", "2026-12-31")).toEqual(["2026-12-15T10:00"]);
    const leap = { start: "2024-02-29", end: "2024-02-29", recurrence: rec({ freq: "yearly" }) };
    expect(expandOccurrences(leap, "2025-01-01", "2028-12-31")).toEqual(["2028-02-29"]);
    expect(expandOccurrences(leap, "2025-01-01", "2026-12-31", true)).toEqual(["2025-02-28", "2026-02-28"]);
  });

  it("includes events that started before the range and still last", () => {
    const e = { start: "2026-11-09", end: "2026-11-11", recurrence: rec({ freq: "weekly" }) };
    expect(expandOccurrences(e, "2026-11-10", "2026-11-10")).toEqual(["2026-11-09"]);
    expect(occurrenceEnd({ start: "2026-11-10T23:00", end: "2026-11-11T01:00", recurrence: null }, "2026-11-17T23:00")).toBe("2026-11-18T01:00");
  });

  it("finds birthdays with and without year", () => {
    expect(isValidContactDate("--02-29")).toBe(true);
    expect(isValidContactDate("2026-02-29")).toBe(false);
    expect(contactDateOccurrences("1980-11-20", "2026-11-01", "2026-11-30")).toEqual([{ day: "2026-11-20", years: 46 }]);
    expect(contactDateOccurrences("--12-24", "2026-11-01", "2027-12-31")).toEqual([
      { day: "2026-12-24", years: null },
      { day: "2027-12-24", years: null },
    ]);
    expect(contactDateOccurrences("--02-29", "2026-01-01", "2026-12-31")).toEqual([{ day: "2026-02-28", years: null }]);
    expect(contactDateOccurrences("2030-01-01", "2026-01-01", "2026-12-31")).toEqual([]);
  });

  it("words reminder offsets", () => {
    expect(allDayReminder(1, "19:00")).toBe(300);
    expect(allDayReminder(0, "09:00")).toBe(-540);
    expect(describeReminder(300, true)).toEqual({ days: 1, time: "19:00" });
    expect(describeReminder(-540, true)).toEqual({ days: 0, time: "09:00" });
    expect(describeReminder(15, false)).toEqual({ minutes: 15 });
  });

  it("picks waste icons by name", () => {
    expect(["Restmüll", "Bio", "Blaue Tonne", "Papier", "Gelber Sack", "Glas", "Grünschnitt", "Sperrmüll", "Schadstoffmobil"].map(wasteIcon)).toEqual([
      "trash",
      "bio",
      "paper",
      "paper",
      "recycling",
      "glass",
      "garden",
      "bulky",
      "hazard",
    ]);
  });

  it("validates events", () => {
    const base = { calendarId: "c", title: "T", allDay: false, timeZone: "Europe/Berlin" };
    expect(eventInputSchema.safeParse({ ...base, start: "2026-11-10T10:00", end: "2026-11-10T09:00" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...base, start: "2026-11-10", end: "2026-11-10" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...base, timeZone: "Mars/Base", start: "2026-11-10T10:00", end: "2026-11-10T11:00" }).success).toBe(false);
    const ok = eventInputSchema.parse({ ...base, start: "2026-11-10T10:00", end: "2026-11-10T11:00", reminders: [15, 60, 15] });
    expect(ok.reminders).toEqual([60, 15]);
  });
});

describe("monthly on a weekday", () => {
  const rule = (setPos: number, extra: object = {}) => recurrenceSchema.parse({ freq: "monthly", setPos, ...extra });

  it("finds the n-th and last weekday of a month", () => {
    expect(nthWeekdayOfMonth(2026, 12, 6, 1)).toBe(6); // first Sunday of December 2026
    expect(nthWeekdayOfMonth(2026, 11, 6, 1)).toBe(1);
    expect(nthWeekdayOfMonth(2026, 11, 6, -1)).toBe(29);
    expect(nthWeekdayOfMonth(2027, 2, 0, 4)).toBe(22);
    expect(nthWeekdayOfMonth(2027, 2, 0, -1)).toBe(22);
  });

  it("repeats on the first Sunday and the last Friday", () => {
    const first = { start: "2026-12-06", end: "2026-12-06", recurrence: rule(1) };
    expect(expandOccurrences(first, "2026-12-01", "2027-04-30")).toEqual(["2026-12-06", "2027-01-03", "2027-02-07", "2027-03-07", "2027-04-04"]);
    const last = { start: "2026-11-27T18:00", end: "2026-11-27T19:00", recurrence: rule(-1, { count: 3 }) };
    expect(expandOccurrences(last, "2026-01-01", "2027-12-31")).toEqual(["2026-11-27T18:00", "2026-12-25T18:00", "2027-01-29T18:00"]);
  });

  it("starts with the start even when it is not the position, and skips whole periods", () => {
    // Started on the 15th: the first Sunday of November is before it
    const e = { start: "2026-11-15", end: "2026-11-15", recurrence: rule(1) };
    expect(expandOccurrences(e, "2026-11-01", "2026-12-31")).toEqual(["2026-12-06"]);
    expect(expandOccurrences(e, "2030-05-01", "2030-05-31")).toEqual(["2030-05-05"]);
  });

  it("validates the position and offers the start's choices", () => {
    expect(recurrenceSchema.safeParse({ freq: "monthly", setPos: 5 }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: "monthly", setPos: -1 }).success).toBe(true);
    expect(recurrenceSchema.parse({ freq: "monthly" }).setPos).toBeUndefined();
    expect(monthlyPositions("2026-12-06")).toEqual([null, 1]);
    expect(monthlyPositions("2026-11-29")).toEqual([null, -1]);
    expect(monthlyPositions("2026-11-24")).toEqual([null, 4, -1]);
    expect(monthlyPositions("2026-12-06", -1)).toEqual([null, 1, -1]);
  });
});
