import { jobLogQuerySchema } from "@trackalizer/shared";
import { Hono } from "hono";
import { listJobRuns } from "../jobLog.ts";
import { requireAdmin } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** The background jobs' log (admins: it covers every account). */
export const jobRoutes = new Hono<AppEnv>()
  .use(requireAdmin)
  .get("/", zodValidator("query", jobLogQuerySchema), (c) => c.json(listJobRuns(c.get("db"), c.req.valid("query"))));
