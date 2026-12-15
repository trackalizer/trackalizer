import { exercise, dataSource } from "@trackalizer/db";
import { MFP_CONNECTOR } from "../mfp.ts";
import { listExercisesQuerySchema, polarClientSchema, type ExerciseDto } from "@trackalizer/shared";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { Hono } from "hono";
import { requireAdmin, requireUser } from "../middleware.ts";
import { PolarError, type PolarService } from "../polar.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** Where the web app shows the result of connecting (Profile → Connections → Polar). */
const PROFILE_PAGE = "/profile/connections/polar";

const errorStatus = (code: string) => (code === "polar_not_connected" || code === "polar_not_configured" ? 409 : 502);

export function polarRoutes(polar: PolarService) {
  // The client id is part of the instance setting (admins); the others only see whether one is set
  const statusFor = (user: { id: string; role?: string | null }) => {
    const status = polar.status(user.id);
    return user.role === "admin" ? status : { ...status, clientId: null };
  };
  return (
    new Hono<AppEnv>()
      // Polar sends the browser back here after sign-in; answers with a redirect to the profile.
      .get("/callback", async (c) => {
        const user = c.get("user");
        if (!user) return c.redirect(`/?error=unauthorized`);
        const { code, state, error } = c.req.query();
        if (error || !code || !state) return c.redirect(`${PROFILE_PAGE}?error=${encodeURIComponent(error ?? "polar_denied")}`);
        try {
          await polar.connect(user.id, code, state);
        } catch (e) {
          return c.redirect(`${PROFILE_PAGE}?error=${e instanceof PolarError ? e.code : "polar_unavailable"}`);
        }
        // First sync right away, so the user sees data; a failure shows in the status
        await polar.sync(user.id).catch(() => undefined);
        return c.redirect(`${PROFILE_PAGE}?connected=1`);
      })
      .use(requireUser)
      .get("/", (c) => c.json(statusFor(c.get("user")!)))
      .put("/client", requireAdmin, zodValidator("json", polarClientSchema), (c) => {
        polar.saveClient(c.req.valid("json"));
        return c.json(statusFor(c.get("user")!));
      })
      // Starts the sign-in at Polar (browser navigation, not fetch).
      .get("/connect", (c) => {
        try {
          return c.redirect(polar.authorizeUrl(c.get("user")!.id));
        } catch (e) {
          return c.redirect(`${PROFILE_PAGE}?error=${e instanceof PolarError ? e.code : "polar_unavailable"}`);
        }
      })
      .post("/sync", async (c) => {
        try {
          return c.json(await polar.sync(c.get("user")!.id));
        } catch (e) {
          const code = e instanceof PolarError ? e.code : "polar_unavailable";
          return c.json({ error: code }, errorStatus(code));
        }
      })
      .delete("/connection", async (c) => {
        await polar.disconnect(c.get("user")!.id);
        return c.body(null, 204);
      })
  );
}

/** Training sessions from connectors (Polar), newest first. */
export const exerciseRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", zodValidator("query", listExercisesQuerySchema), (c) => {
    const q = c.req.valid("query");
    const rows = c
      .get("db")
      .select({ e: exercise, source: dataSource.name, connector: dataSource.connector })
      .from(exercise)
      .leftJoin(dataSource, eq(dataSource.id, exercise.sourceId))
      .where(
        and(
          eq(exercise.userId, c.get("user")!.id),
          q.from ? gte(exercise.startTime, new Date(q.from)) : undefined,
          q.to ? lte(exercise.startTime, new Date(q.to)) : undefined,
        ),
      )
      .orderBy(desc(exercise.startTime))
      .limit(q.limit)
      .all();
    return c.json(
      rows.map(({ e, source, connector }): ExerciseDto => {
        // Start with the offset of the place it was recorded, e.g. 2026-11-08T18:30:00+01:00
        const local = new Date(e.startTime.getTime() + e.utcOffset * 60_000).toISOString().slice(0, 19);
        const sign = e.utcOffset < 0 ? "-" : "+";
        const abs = Math.abs(e.utcOffset);
        const offset = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
        return {
          id: e.id,
          startTime: `${local}${offset}`,
          durationSec: e.durationSec,
          sport: e.sport,
          detailedSport: e.detailedSport,
          kcal: e.kcal,
          heartRateAvg: e.heartRateAvg,
          heartRateMax: e.heartRateMax,
          distance: e.distance,
          source,
          timeKnown: connector !== MFP_CONNECTOR,
        };
      }),
    );
  });
