import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import type { UpdateManifest } from "./updates.ts";

/** Minimal export as written by apps/mobile/scripts/export-update.mjs. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "trackalizer-update-"));
  mkdirSync(join(dir, "_expo/static/js/android"), { recursive: true });
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "_expo/static/js/android/entry-abc.hbc"), "bundle-bytes");
  writeFileSync(join(dir, "assets/0a328cd9"), "png-bytes");
  writeFileSync(
    join(dir, "metadata.json"),
    JSON.stringify({
      version: 0,
      bundler: "metro",
      fileMetadata: { android: { bundle: "_expo/static/js/android/entry-abc.hbc", assets: [{ path: "assets/0a328cd9", ext: "png" }] } },
    }),
  );
  writeFileSync(join(dir, "update.json"), JSON.stringify({ runtimeVersion: "0.1.0", createdAt: "2026-11-07T20:00:00.000Z", expoClient: { name: "Trackalizer" } }));
  return dir;
}

function setup(updatesPath?: string) {
  const env = loadEnv({
    WEB_DIST: "/nonexistent",
    DATABASE_PATH: ":memory:",
    BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
    PUBLIC_URL: "https://track.example.org",
    ...(updatesPath ? { UPDATES_PATH: updatesPath } : {}),
  });
  const db = createDb(":memory:");
  runMigrations(db);
  return createApp(db, env).app;
}

const headers = (runtime: string) => ({
  "expo-protocol-version": "1",
  "expo-platform": "android",
  "expo-runtime-version": runtime,
  accept: "application/expo+json, application/json, multipart/mixed",
});

describe("code updates (Expo Updates protocol v1)", () => {
  it("serves the manifest and assets for the matching runtime version", async () => {
    const app = setup(fixture());
    const res = await app.request("/api/updates/manifest", { headers: headers("0.1.0") });
    expect(res.status).toBe(200);
    expect(res.headers.get("expo-protocol-version")).toBe("1");
    expect(res.headers.get("expo-sfv-version")).toBe("0");
    const type = res.headers.get("content-type")!;
    expect(type).toMatch(/^multipart\/mixed; boundary=/);

    const body = await res.text();
    const boundary = type.split("boundary=")[1]!;
    const part = body.split(`--${boundary}`)[1]!;
    expect(part).toContain('name="manifest"');
    const manifest = JSON.parse(part.slice(part.indexOf("\r\n\r\n") + 4).trim()) as UpdateManifest;
    expect(manifest).toMatchObject({
      runtimeVersion: "0.1.0",
      createdAt: "2026-11-07T20:00:00.000Z",
      extra: { expoClient: { name: "Trackalizer" } },
      launchAsset: {
        contentType: "application/javascript",
        hash: createHash("sha256").update("bundle-bytes").digest("base64url"),
        url: "https://track.example.org/api/updates/assets/_expo/static/js/android/entry-abc.hbc",
      },
      assets: [{ key: "0a328cd9", contentType: "image/png", fileExtension: ".png" }],
    });
    expect(manifest.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

    const asset = await app.request(new URL(manifest.assets[0]!.url).pathname);
    expect(asset.headers.get("content-type")).toBe("image/png");
    expect(createHash("sha256").update(Buffer.from(await asset.arrayBuffer())).digest("base64url")).toBe(manifest.assets[0]!.hash);
    expect((await app.request("/api/updates/assets/../metadata.json")).status).toBe(404);
    expect((await app.request("/api/updates/status")).status).toBe(401);
  });

  it("answers 'no update' for other runtime versions or without an export", async () => {
    const app = setup(fixture());
    expect((await app.request("/api/updates/manifest", { headers: headers("0.0.9") })).status).toBe(204);
    expect((await app.request("/api/updates/manifest", { headers: { ...headers("0.1.0"), "expo-platform": "ios" } })).status).toBe(400);
    expect((await setup().request("/api/updates/manifest", { headers: headers("0.1.0") })).status).toBe(204);
  });
});
