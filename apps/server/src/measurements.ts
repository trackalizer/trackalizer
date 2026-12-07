import { measurement, type Db } from "@trackalizer/db";
import { getMetric, type ImportMeasurementsResult, type MeasurementDto, type MetricKey } from "@trackalizer/shared";
import { and, eq, inArray } from "drizzle-orm";

type Row = typeof measurement.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function toMeasurementDto(row: Row, sourceName: string | null): MeasurementDto {
  return {
    id: row.id,
    metric: row.metric as MetricKey,
    value: row.value,
    unit: row.unit,
    measuredAt: row.measuredAt.toISOString(),
    source: sourceName,
    note: row.note,
  };
}


export interface MeasurementGroup {
  measuredAt: Date;
  note?: string;
  values: { metric: MetricKey; value: number }[];
}

/**
 * Writes the values of one moment. If one of the metrics already has a value at exactly this
 * moment, the group is a duplicate: without `replace` nothing is written ("exists"), with it
 * the old values of these metrics are deleted first.
 */
export function writeMeasurementGroup(
  tx: Tx,
  userId: string,
  group: MeasurementGroup,
  options: { replace: boolean; sourceId?: string | null },
): { rows: Row[]; replaced: boolean } | "exists" {
  const existing = and(
    eq(measurement.userId, userId),
    eq(measurement.measuredAt, group.measuredAt),
    inArray(
      measurement.metric,
      group.values.map((v) => v.metric),
    ),
  );
  const found = !!tx.select({ id: measurement.id }).from(measurement).where(existing).get();
  if (found) {
    if (!options.replace) return "exists";
    tx.delete(measurement).where(existing).run();
  }
  const rows = tx
    .insert(measurement)
    .values(
      group.values.map((v) => ({
        userId,
        metric: v.metric,
        value: v.value,
        unit: getMetric(v.metric)!.unit,
        measuredAt: group.measuredAt,
        sourceId: options.sourceId ?? null,
        note: group.note,
      })),
    )
    .returning()
    .all();
  return { rows, replaced: found };
}

/** Writes many moments at once (imports); duplicates are skipped or replaced, never an error. */
export function importMeasurements(
  db: Db,
  userId: string,
  input: { entries: { measuredAt: string; note?: string; values: MeasurementGroup["values"] }[]; replace: boolean },
  sourceId: string | null,
): ImportMeasurementsResult {
  return db.transaction((tx) => {
    const result: ImportMeasurementsResult = { created: 0, replaced: 0, skipped: [] };
    for (const entry of input.entries) {
      const written = writeMeasurementGroup(
        tx,
        userId,
        { measuredAt: new Date(entry.measuredAt), note: entry.note, values: entry.values },
        { replace: input.replace, sourceId },
      );
      if (written === "exists") result.skipped.push(entry.measuredAt);
      else if (written.replaced) result.replaced += 1;
      else result.created += 1;
    }
    return result;
  });
}

/**
 * Values of a connector: a known externalId of this source updates its value, a new one is
 * added (e.g. today's steps keep growing).
 */
export function upsertSourceValues(
  tx: Tx,
  userId: string,
  sourceId: string,
  values: { metric: MetricKey; value: number; measuredAt: string | Date; externalId: string }[],
): { created: number; updated: number; unchanged: number } {
  const counts = { created: 0, updated: 0, unchanged: 0 };
  for (const v of values) {
    const measuredAt = new Date(v.measuredAt);
    const unit = getMetric(v.metric)!.unit;
    const existing = tx
      .select()
      .from(measurement)
      .where(and(eq(measurement.sourceId, sourceId), eq(measurement.externalId, v.externalId)))
      .get();
    if (!existing) {
      tx.insert(measurement)
        .values({ userId, metric: v.metric, value: v.value, unit, measuredAt, sourceId, externalId: v.externalId })
        .run();
      counts.created++;
    } else if (existing.value !== v.value || existing.measuredAt.getTime() !== measuredAt.getTime() || existing.metric !== v.metric) {
      tx.update(measurement).set({ metric: v.metric, value: v.value, unit, measuredAt }).where(eq(measurement.id, existing.id)).run();
      counts.updated++;
    } else counts.unchanged++;
  }
  return counts;
}
