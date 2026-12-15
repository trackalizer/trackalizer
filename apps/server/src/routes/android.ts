import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { MAX_APK_BYTES, type AndroidAppService } from "../android.ts";
import { requireAdmin, requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";

/** Download of the Android app for signed-in users; upload/replace under System → App (admins). */
export function androidRoutes(android: AndroidAppService, onChange: () => Promise<void>) {
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/", async (c) => c.json(await android.info()))
    .get("/download", async (c) => {
      const info = await android.info();
      if (!info.available) return c.json({ error: "not_found" }, 404);
      return c.body(Readable.toWeb(createReadStream(android.path)) as ReadableStream, 200, {
        "content-type": "application/vnd.android.package-archive",
        "content-length": String(info.size),
        "content-disposition": 'attachment; filename="trackalizer.apk"',
        "cache-control": "no-store",
      });
    })
    .put(
      "/",
      requireAdmin,
      bodyLimit({ maxSize: MAX_APK_BYTES, onError: (c) => c.json({ error: "file_too_large" }, 413) }),
      async (c) => {
        const saved = await android.save(new Uint8Array(await c.req.arrayBuffer()));
        if ("error" in saved) return c.json({ error: saved.error }, 400);
        await onChange();
        return c.json(saved);
      },
    )
    .delete("/", requireAdmin, async (c) => {
      await android.remove();
      await onChange();
      return c.body(null, 204);
    });
}
