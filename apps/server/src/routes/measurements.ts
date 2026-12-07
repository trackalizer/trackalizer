import { dataSource, measurement } from "@trackalizer/db";
import {
  createMeasurementSchema,
  createMeasurementsSchema,
  getMetric,
  isDailyMetric,
  listMeasurementsQuerySchema,
  METRICS,
  SYNC_CONNECTORS,
  syncMeasurementsSchema,
  type SyncConnector,
  type SyncResultDto,
  type SyncStatusDto,
} from "@trackalizer/shared";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { Hono } from "hono";
import { toMeasurementDto, upsertSourceValues, writeMeasurementGroup } from "../measurements.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** Display names of the device connectors (shown as the source of their values). */
const CONNECTOR_NAMES: Record<SyncConnector, string> = { health_connect: "Health Connect" };

export const measurementRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/sync/:connector", (c) => {
    const connector = c.req.param("connector") as SyncConnector;
    if (!SYNC_CONNECTORS.includes(connector)) return c.json({ error: "not_found" }, 404);
    const source = c
      .get("db")
      .select({ lastSyncAt: dataSource.lastSyncAt })
      .from(dataSource)
      .where(and(eq(dataSource.userId, c.get("user")!.id), eq(dataSource.connector, connector)))
      .get();
    return c.json({ lastSyncAt: source?.lastSyncAt?.toISOString() ?? null } satisfies SyncStatusDto);
  })
  // Values read from a device (Health Connect): one data source per user and connector; a known
  // externalId updates its value (today's steps keep growing), a new one is added.
  .post("/sync", zodValidator("json", syncMeasurementsSchema), (c) => {
    const input = c.req.valid("json");
    const userId = c.get("user")!.id;
    const now = new Date();
    const result = c.get("db").transaction((tx) => {
      let source = tx
        .select({ id: dataSource.id })
        .from(dataSource)
        .where(and(eq(dataSource.userId, userId), eq(dataSource.connector, input.connector)))
        .get();
      source ??= tx
        .insert(dataSource)
        .values({ userId, connector: input.connector, name: CONNECTOR_NAMES[input.connector] })
        .returning({ id: dataSource.id })
        .get();
      const counts = upsertSourceValues(tx, userId, source.id, input.values);
      tx.update(dataSource).set({ lastSyncAt: now }).where(eq(dataSource.id, source.id)).run();
      return counts;
    });
    return c.json({ ...result, lastSyncAt: now.toISOString() } satisfies SyncResultDto);
  })
  .get("/", zodValidator("query", listMeasurementsQuerySchema), async (c) => {
    const q = c.req.valid("query");
    const user = c.get("user")!;
    const rows = await c
      .get("db")
      .select({ m: measurement, source: dataSource.name })
      .from(measurement)
      .leftJoin(dataSource, eq(dataSource.id, measurement.sourceId))
      .where(
        and(
          eq(measurement.userId, user.id),
          q.metric ? eq(measurement.metric, q.metric) : undefined,
          q.categories
            ? inArray(
                measurement.metric,
                METRICS.filter((m) => q.categories!.includes(m.category)).map((m) => m.key),
              )
            : undefined,
          q.daily
            ? inArray(
                measurement.metric,
                METRICS.filter((m) => isDailyMetric(m.key) === (q.daily === "true")).map((m) => m.key),
              )
            : undefined,
          q.from ? gte(measurement.measuredAt, new Date(q.from)) : undefined,
          q.to ? lte(measurement.measuredAt, new Date(q.to)) : undefined,
        ),
      )
      .orderBy(desc(measurement.measuredAt))
      .limit(q.limit);
    return c.json(rows.map((r) => toMeasurementDto(r.m, r.source)));
  })
  .post("/", zodValidator("json", createMeasurementSchema), async (c) => {
    const input = c.req.valid("json");
    const user = c.get("user")!;
    const [row] = await c
      .get("db")
      .insert(measurement)
      .values({
        userId: user.id,
        metric: input.metric,
        value: input.value,
        unit: getMetric(input.metric)!.unit,
        measuredAt: input.measuredAt ? new Date(input.measuredAt) : new Date(),
        note: input.note,
      })
      .returning();
    return c.json(toMeasurementDto(row!, null), 201);
  })
  .post("/batch", zodValidator("json", createMeasurementsSchema), async (c) => {
    const input = c.req.valid("json");
    const user = c.get("user")!;
    const measuredAt = input.measuredAt ? new Date(input.measuredAt) : new Date();
    const written = c
      .get("db")
      .transaction((tx) =>
        writeMeasurementGroup(tx, user.id, { measuredAt, note: input.note, values: input.values }, { replace: input.replace }),
      );
    if (written === "exists") return c.json({ error: "measurement_exists" }, 409);
    return c.json(
      written.rows.map((r) => toMeasurementDto(r, null)),
      201,
    );
  })
  .delete("/:id", async (c) => {
    const user = c.get("user")!;
    const deleted = await c
      .get("db")
      .delete(measurement)
      .where(and(eq(measurement.id, c.req.param("id")), eq(measurement.userId, user.id)))
      .returning({ id: measurement.id });
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
