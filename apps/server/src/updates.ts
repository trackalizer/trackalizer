import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** MIME types of the assets an Expo export contains (images and fonts). */
const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
  json: "application/json",
};

interface Asset {
  hash: string;
  key: string;
  contentType: string;
  fileExtension?: string;
  url: string;
}

export interface UpdateManifest {
  id: string;
  createdAt: string;
  runtimeVersion: string;
  launchAsset: Asset;
  assets: Asset[];
  metadata: Record<string, string>;
  extra: { expoClient?: unknown };
}

interface Loaded {
  manifest: UpdateManifest;
  /** Served asset path → file on disk and content type. */
  files: Map<string, { file: string; contentType: string }>;
}

/** Base64URL SHA-256, as the protocol wants for asset hashes. */
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("base64url");

/** Stable UUID for an update, derived from its bundle (same build → same id). */
function uuidFrom(data: Buffer): string {
  const h = createHash("sha256").update(data).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Code updates for the Android app (Expo Updates protocol v1), built by
 * `apps/mobile/scripts/export-update.mjs` into UPDATES_PATH – in Docker during the image build,
 * so every deploy brings the matching JavaScript. Only apps with the same runtime version (the
 * app's native version) get it; anything else is answered with "no update".
 */
export class AppUpdateService {
  #dir: string | undefined;
  #publicUrl: string;
  #loaded: Promise<Loaded | null> | null = null;

  constructor(dir: string | undefined, publicUrl: string) {
    this.#dir = dir;
    this.#publicUrl = publicUrl.replace(/\/+$/, "");
  }

  /** The export is part of the image and does not change while running; read it once. */
  load(): Promise<Loaded | null> {
    this.#loaded ??= this.#read().catch(() => null);
    return this.#loaded;
  }

  async #read(): Promise<Loaded | null> {
    const dir = this.#dir;
    if (!dir) return null;
    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf8")) as {
      fileMetadata: { android?: { bundle: string; assets: { path: string; ext: string }[] } };
    };
    const info = JSON.parse(await readFile(join(dir, "update.json"), "utf8")) as {
      runtimeVersion: string;
      createdAt: string;
      expoClient?: unknown;
    };
    const android = meta.fileMetadata.android;
    if (!android) return null;

    const files: Loaded["files"] = new Map();
    const url = (path: string) => `${this.#publicUrl}/api/updates/assets/${path}`;
    const bundle = await readFile(join(dir, android.bundle));
    files.set(android.bundle, { file: join(dir, android.bundle), contentType: "application/javascript" });

    const assets: Asset[] = [];
    for (const a of android.assets) {
      const data = await readFile(join(dir, a.path));
      const contentType = MIME[a.ext.toLowerCase()] ?? "application/octet-stream";
      files.set(a.path, { file: join(dir, a.path), contentType });
      assets.push({ hash: sha256(data), key: a.path.split("/").pop()!, contentType, fileExtension: `.${a.ext}`, url: url(a.path) });
    }

    return {
      files,
      manifest: {
        id: uuidFrom(bundle),
        createdAt: info.createdAt,
        runtimeVersion: info.runtimeVersion,
        launchAsset: {
          hash: sha256(bundle),
          key: createHash("md5").update(bundle).digest("hex"),
          contentType: "application/javascript",
          url: url(android.bundle),
        },
        assets,
        metadata: {},
        extra: { expoClient: info.expoClient },
      },
    };
  }
}

/** Multipart body with one "manifest" part, as the protocol's preferred response. */
export function multipartManifest(manifest: UpdateManifest): { body: string; contentType: string } {
  const boundary = `trackalizer-${randomBytes(12).toString("hex")}`;
  const body = [
    `--${boundary}`,
    'content-disposition: form-data; name="manifest"',
    "content-type: application/json; charset=utf-8",
    "",
    JSON.stringify(manifest),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  return { body, contentType: `multipart/mixed; boundary=${boundary}` };
}
