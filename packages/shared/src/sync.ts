import { z } from "zod";
import { checkValueRanges, metricKeySchema } from "./schemas.ts";

/** Connectors that push values from a device (the app reads them and sends them on). */
export const SYNC_CONNECTORS = ["health_connect"] as const;
export type SyncConnector = (typeof SYNC_CONNECTORS)[number];

/**
 * Values read from a device. `externalId` identifies a value in the source (e.g.
 * "activity.steps:2026-11-08"), so a later sync updates it instead of adding a duplicate.
 */
export const syncMeasurementsSchema = z
  .object({
    connector: z.enum(SYNC_CONNECTORS),
    values: z
      .array(
        z.object({
          metric: metricKeySchema,
          value: z.number().finite(),
          measuredAt: z.iso.datetime({ offset: true }),
          externalId: z.string().min(1).max(200),
        }),
      )
      .max(2000),
  })
  .superRefine(checkValueRanges);

export type SyncMeasurementsInput = z.input<typeof syncMeasurementsSchema>;

export interface SyncResultDto {
  created: number;
  updated: number;
  unchanged: number;
  lastSyncAt: string;
}

export interface SyncStatusDto {
  /** Last successful sync of this connector, null = never. */
  lastSyncAt: string | null;
}
