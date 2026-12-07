import { describe, expect, it } from "vitest";
import { formatExerciseStart } from "./polar.ts";

describe("formatExerciseStart", () => {
  const now = new Date("2026-11-10T12:00:00");
  it("shows the recorded local time and leaves out the current year", () => {
    expect(formatExerciseStart({ startTime: "2026-11-07T18:30:00+01:00", timeKnown: true }, "de", { now })).toBe("Sa., 07.11., 18:30");
  });
  it("adds the year of older sessions and drops a placeholder time", () => {
    expect(formatExerciseStart({ startTime: "2024-10-15T12:00:00+02:00", timeKnown: false }, "de", { now })).toBe("Di., 15.10.2024");
    expect(formatExerciseStart({ startTime: "2026-11-07T18:30:00+01:00", timeKnown: true }, "de", { now, time: false })).toBe("Sa., 07.11.");
  });
});
