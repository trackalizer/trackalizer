import { describe, expect, it } from "vitest";
import { createMeasurementSchema } from "./schemas.ts";

describe("createMeasurementSchema", () => {
  it("accepts a plausible weight", () => {
    const result = createMeasurementSchema.safeParse({ metric: "body.weight", value: 82.4 });
    expect(result.success).toBe(true);
  });

  it("rejects implausible values", () => {
    const result = createMeasurementSchema.safeParse({ metric: "body.weight", value: 4 });
    expect(result.success).toBe(false);
  });

  it("rejects unknown metrics", () => {
    const result = createMeasurementSchema.safeParse({ metric: "body.unknown", value: 1 });
    expect(result.success).toBe(false);
  });
});
