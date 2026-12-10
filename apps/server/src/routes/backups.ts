import { Readable } from "node:stream";
import { backupSettingsSchema } from "@trackalizer/shared";
import { Hono } from "hono";
import { BackupStorageUnreachableError, type BackupService } from "../backup.ts";
import { requireAdmin } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

export function backupRoutes(backups: BackupService) {
  return new Hono<AppEnv>()
    .use(requireAdmin)
    .onError((err, c) => {
      if (err instanceof BackupStorageUnreachableError) return c.json({ error: "backup_storage_unreachable" }, 503);
      throw err;
    })
    .get("/", async (c) => c.json(await backups.overview()))
    .put("/settings", zodValidator("json", backupSettingsSchema), (c) =>
      c.json(backups.updateSettings(c.req.valid("json"))),
    )
    .post("/", async (c) => {
      const run = await backups.create("manual");
      return c.json(run, run.ok ? 201 : 500);
    })
    .get("/:name/download", async (c) => {
      const name = c.req.param("name");
      const file = await backups.download(name);
      if (!file) return c.json({ error: "not_found" }, 404);
      return c.body(Readable.toWeb(file.stream) as ReadableStream, 200, {
        "content-type": "application/gzip",
        "content-length": String(file.size),
        "content-disposition": `attachment; filename="${name}"`,
      });
    })
    .delete("/:name", async (c) =>
      (await backups.remove(c.req.param("name"))) ? c.body(null, 204) : c.json({ error: "not_found" }, 404),
    );
}
