import { OFF_PHOTO_KINDS, offPhotoInputSchema, offSendInputSchema, offSettingsInputSchema, type OffPhotoKind } from "@trackalizer/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../middleware.ts";
import { OffReportError, type OffReportService } from "../offReports.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

const STATUS: Record<string, 400 | 404 | 409 | 502> = {
  not_found: 404,
  off_not_configured: 409,
  off_not_open: 409,
  off_not_checked: 409,
  off_nothing_to_send: 400,
  off_invalid_login: 502,
  off_unavailable: 502,
  off_rejected: 502,
};

async function answer<T>(run: () => T | Promise<T>): Promise<[T | { error: string }, 200 | 400 | 404 | 409 | 502]> {
  try {
    return [await run(), 200];
  } catch (err) {
    if (err instanceof OffReportError) return [{ error: err.code }, STATUS[err.code] ?? 502];
    throw err;
  }
}

const langQuery = z.object({ lang: z.enum(["de", "en"]).default("de") });
const isKind = (k: string): k is OffPhotoKind => (OFF_PHOTO_KINDS as readonly string[]).includes(k);

/** Reporting own foods to Open Food Facts (`/api/off`). */
export function offRoutes(service: OffReportService) {
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/settings", (c) => c.json(service.settings(c.get("user")!.id)))
    .put("/settings", zodValidator("json", offSettingsInputSchema), (c) => c.json(service.save(c.get("user")!.id, c.req.valid("json"))))
    .post("/settings/test", async (c) => {
      const [body, status] = await answer(() => service.test(c.get("user")!.id));
      return c.json(body, status);
    })
    .get("/cases", (c) => c.json(service.cases(c.get("user")!.id)))
    .get("/cases/:foodId", async (c) => {
      const [body, status] = await answer(() => service.case(c.get("user")!.id, c.req.param("foodId")));
      return c.json(body, status);
    })
    .post("/cases/:foodId/check", zodValidator("query", langQuery), async (c) => {
      const [body, status] = await answer(() => service.check(c.get("user")!.id, c.req.param("foodId"), c.req.valid("query").lang));
      return c.json(body, status);
    })
    .post("/cases/:foodId/photos", zodValidator("json", offPhotoInputSchema), async (c) => {
      const { kind, image } = c.req.valid("json");
      const [body, status] = await answer(() => service.savePhoto(c.get("user")!.id, c.req.param("foodId"), kind, image));
      return c.json(body, status);
    })
    .get("/cases/:foodId/photos/:kind", (c) => {
      const kind = c.req.param("kind");
      if (!isKind(kind)) return c.json({ error: "not_found" }, 404);
      try {
        const photo = service.photo(c.get("user")!.id, c.req.param("foodId"), kind);
        return c.body(new Uint8Array(photo.data), 200, { "content-type": photo.contentType, "cache-control": "private, no-cache" });
      } catch (err) {
        if (err instanceof OffReportError) return c.json({ error: err.code }, 404);
        throw err;
      }
    })
    .delete("/cases/:foodId/photos/:kind", async (c) => {
      const kind = c.req.param("kind");
      if (!isKind(kind)) return c.json({ error: "not_found" }, 404);
      const [body, status] = await answer(() => service.deletePhoto(c.get("user")!.id, c.req.param("foodId"), kind));
      return c.json(body, status);
    })
    .post("/cases/:foodId/send", zodValidator("json", offSendInputSchema), async (c) => {
      const [body, status] = await answer(() => service.send(c.get("user")!.id, c.req.param("foodId"), c.req.valid("json")));
      return c.json(body, status);
    })
    .post("/cases/:foodId/dismiss", async (c) => {
      const [body, status] = await answer(() => service.dismiss(c.get("user")!.id, c.req.param("foodId")));
      return c.json(body, status);
    })
    .post("/cases/:foodId/reopen", async (c) => {
      const [body, status] = await answer(() => service.reopen(c.get("user")!.id, c.req.param("foodId")));
      return c.json(body, status);
    });
}
