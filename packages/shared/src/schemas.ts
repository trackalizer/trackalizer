import { z } from "zod";
import { METRIC_KEYS, getMetric, type MetricKey } from "./metrics.ts";

export const metricKeySchema = z.enum(METRIC_KEYS);

export const createMeasurementSchema = z
  .object({
    metric: metricKeySchema,
    value: z.number().finite(),
    /** ISO 8601 timestamp; defaults to "now" on the server. */
    measuredAt: z.iso.datetime({ offset: true }).optional(),
    note: z.string().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    const def = getMetric(data.metric);
    if (def && (data.value < def.min || data.value > def.max)) {
      // The message is an error code; clients translate it using the params.
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "out_of_range",
        params: { min: def.min, max: def.max },
      });
    }
  });

export type CreateMeasurementInput = z.infer<typeof createMeasurementSchema>;

/** Values of one moment: each metric at most once. */
export const measurementValuesSchema = z
  .array(z.object({ metric: metricKeySchema, value: z.number().finite() }))
  .min(1)
  .max(METRIC_KEYS.length)
  .refine((v) => new Set(v.map((x) => x.metric)).size === v.length, { message: "invalid_input" });

/** Adds an `out_of_range` issue (with the metric and its limits) for every implausible value. */
export function checkValueRanges(data: { values: { metric: MetricKey; value: number }[] }, ctx: z.RefinementCtx) {
  data.values.forEach((v, i) => {
    const def = getMetric(v.metric);
    if (def && (v.value < def.min || v.value > def.max)) {
      ctx.addIssue({
        code: "custom",
        path: ["values", i, "value"],
        message: "out_of_range",
        params: { metric: v.metric, min: def.min, max: def.max },
      });
    }
  });
}

/** Several measurements taken at the same moment (e.g. one weighing of a body composition scale). */
export const createMeasurementsSchema = z
  .object({
    measuredAt: z.iso.datetime({ offset: true }).optional(),
    note: z.string().max(500).optional(),
    /**
     * A metric that already has a value at exactly this moment is a duplicate (the same weighing
     * imported twice): without `replace` the request fails with 409 `measurement_exists`, with it
     * the old values are replaced.
     */
    replace: z.boolean().default(false),
    values: measurementValuesSchema,
  })
  .superRefine(checkValueRanges);

export type CreateMeasurementsInput = z.input<typeof createMeasurementsSchema>;

const METRIC_CATEGORIES = ["body", "activity", "vitals", "sleep"] as const;

export const listMeasurementsQuerySchema = z.object({
  metric: metricKeySchema.optional(),
  /** Comma-separated metric categories, e.g. "body" or "activity,vitals,sleep". */
  categories: z
    .string()
    .transform((s) => s.split(",").map((c) => c.trim()))
    .pipe(z.array(z.enum(METRIC_CATEGORIES)).min(1))
    .optional(),
  /** "true": only daily device values (activity area), "false": only the others (weighings). */
  daily: z.enum(["true", "false"]).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(500),
});

export type ListMeasurementsQuery = z.infer<typeof listMeasurementsQuerySchema>;

export interface MeasurementDto {
  id: string;
  metric: MetricKey;
  value: number;
  unit: string;
  measuredAt: string;
  /** Name of the data source (e.g. the API token that wrote it); null for manual entries. */
  source: string | null;
  note: string | null;
}
