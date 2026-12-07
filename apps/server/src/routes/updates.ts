import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { multipartManifest, type AppUpdateService } from "../updates.ts";
import type { AppEnv } from "../types.ts";
import { requireUser } from "../middleware.ts";
import type { AppCodeUpdateDto } from "@trackalizer/shared";

const PROTOCOL_HEADERS = { "expo-protocol-version": "1", "expo-sfv-version": "0", "cache-control": "private, max-age=0" };

/**
 * Public on purpose: the app checks before anyone signs in, and the bundle holds only the
 * open-source app code – no data, no secrets.
 */
export function updateRoutes(updates: AppUpdateService) {
  return new Hono<AppEnv>()
    .get("/manifest", async (c) => {
      const platform = c.req.header("expo-platform");
      if (platform && platform !== "android") return c.json({ error: "unsupported_platform" }, 400);
      const loaded = await updates.load();
      if (!loaded || c.req.header("expo-runtime-version") !== loaded.manifest.runtimeVersion) {
        return c.body(null, 204, PROTOCOL_HEADERS);
      }
      const accept = c.req.header("accept") ?? "";
      if (!accept.includes("multipart/mixed") && /application\/(expo\+)?json/.test(accept)) {
        return c.body(JSON.stringify(loaded.manifest), 200, { ...PROTOCOL_HEADERS, "content-type": "application/expo+json" });
      }
      const { body, contentType } = multipartManifest(loaded.manifest);
      return c.body(body, 200, { ...PROTOCOL_HEADERS, "content-type": contentType });
    })
    // For System → App: which code update this server hands out.
    .get("/status", requireUser, async (c) => {
      const m = (await updates.load())?.manifest;
      return c.json(m ? ({ runtimeVersion: m.runtimeVersion, createdAt: m.createdAt, id: m.id } satisfies AppCodeUpdateDto) : null);
    })
    .get("/assets/*", async (c) => {
      const path = c.req.path.replace(/^.*?\/updates\/assets\//, "");
      const entry = (await updates.load())?.files.get(path);
      if (!entry) return c.json({ error: "not_found" }, 404);
      return c.body(Readable.toWeb(createReadStream(entry.file)) as ReadableStream, 200, {
        "content-type": entry.contentType,
        "cache-control": "public, max-age=31536000, immutable",
      });
    });
}
