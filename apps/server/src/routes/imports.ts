import { mfpImportQuerySchema, type MfpImportStatusDto } from "@trackalizer/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteMfpImport, importMfp, MAX_MFP_BYTES, mfpImportStatus, readMfpExport } from "../mfp.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** One-time imports from other apps (MyFitnessPal export). */
export const importRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/mfp", (c) => c.json(mfpImportStatus(c.get("db"), c.get("user")!.id) satisfies MfpImportStatusDto))
  // Body: the export ZIP (or one of its CSV files); with dryRun=true only counted
  .post(
    "/mfp",
    bodyLimit({ maxSize: MAX_MFP_BYTES, onError: (c) => c.json({ error: "file_too_large" }, 413) }),
    zodValidator("query", mfpImportQuerySchema),
    async (c) => {
      const data = readMfpExport(new Uint8Array(await c.req.arrayBuffer()));
      if (!data) return c.json({ error: "mfp_unrecognized" }, 400);
      return c.json(importMfp(c.get("db"), c.get("user")!.id, data, c.req.valid("query")));
    },
  )
  .delete("/mfp", (c) =>
    deleteMfpImport(c.get("db"), c.get("user")!.id) ? c.body(null, 204) : c.json({ error: "not_found" }, 404),
  );
