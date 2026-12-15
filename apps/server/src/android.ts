import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { updatesOriginMismatch, type AndroidAppDto } from "@trackalizer/shared";
import { readZipEntry } from "./zip.ts";

/** Upper limit for an uploaded APK (the arm64 build is about 40 MB). */
export const MAX_APK_BYTES = 200 * 1024 * 1024;

const FILE = "trackalizer.apk";
const META = "trackalizer.apk.json";

interface Meta {
  uploadedAt: string;
  sha256: string;
  version: string | null;
  versionCode: number | null;
  /** Missing in metadata of uploads before they were read (filled in on the next info()) */
  packageName?: string | null;
  certSha256?: string | null;
  updatesUrl?: string | null;
}


/** Version, versionCode, package name and update address from the app config Expo embeds in the APK. */
function apkVersion(data: Uint8Array): { version: string | null; versionCode: number | null; packageName: string | null; updatesUrl: string | null } {
  try {
    const raw = readZipEntry(data, "assets/app.config");
    const config = raw
      ? (JSON.parse(raw.toString("utf8")) as {
          version?: unknown;
          android?: { versionCode?: unknown; package?: unknown };
          updates?: { enabled?: unknown; url?: unknown };
        })
      : {};
    return {
      version: typeof config.version === "string" ? config.version : null,
      versionCode: typeof config.android?.versionCode === "number" ? config.android.versionCode : null,
      packageName: typeof config.android?.package === "string" ? config.android.package : null,
      updatesUrl: config.updates?.enabled !== false && typeof config.updates?.url === "string" ? config.updates.url : null,
    };
  } catch {
    return { version: null, versionCode: null, packageName: null, updatesUrl: null };
  }
}

/** The only package the server accepts and links to this domain. */
export const APP_PACKAGE = "app.trackalizer";

/**
 * SHA-256 of the "Android Debug" certificate in the debug.keystore that ships with the
 * Expo/React Native template. Its key is public, so an APK signed with it is never accepted.
 */
const TEMPLATE_DEBUG_CERT_SHA256 = "FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C";

export function isTemplateDebugCert(certSha256: string | null): boolean {
  return certSha256?.toUpperCase() === TEMPLATE_DEBUG_CERT_SHA256;
}

/** Why an uploaded APK is refused, or null if it is acceptable. */
export function apkUploadError(apk: { packageName: string | null; certSha256: string | null }): "apk_wrong_package" | "apk_debug_signed" | null {
  if (apk.packageName !== APP_PACKAGE) return "apk_wrong_package";
  if (isTemplateDebugCert(apk.certSha256)) return "apk_debug_signed";
  return null;
}

/**
 * The origin an Android app reports in a passkey sign-in: "android:apk-key-hash:" plus the
 * SHA-256 of its signing certificate, base64url without padding. Null without a certificate.
 */
export function androidPasskeyOrigin(certSha256: string | null): string | null {
  if (!certSha256 || isTemplateDebugCert(certSha256)) return null;
  return `android:apk-key-hash:${Buffer.from(certSha256.replaceAll(":", ""), "hex").toString("base64url")}`;
}

/** APK Signature Scheme v2 and v3 blocks in the APK Signing Block. */
const SIGNATURE_BLOCK_IDS = [0x7109871a, 0xf05368c0];

/**
 * SHA-256 of the first signer's certificate ("AB:CD:…", as keytool and assetlinks.json write
 * it), read from the APK Signing Block that sits right before the ZIP central directory
 * (scheme v2/v3: signer → signed data → digests, certificates). Null without such a block.
 */
export function apkCertSha256(zip: Uint8Array): string | null {
  try {
    const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return null;
    const cdOffset = buf.readUInt32LE(eocd + 16);
    if (buf.toString("latin1", cdOffset - 16, cdOffset) !== "APK Sig Block 42") return null;
    const blockSize = Number(buf.readBigUInt64LE(cdOffset - 24));
    const start = cdOffset - blockSize - 8;
    // ID-value pairs between the leading size and the trailing size + magic
    let p = start + 8;
    const end = cdOffset - 24;
    while (p + 12 <= end) {
      const pairLength = Number(buf.readBigUInt64LE(p));
      const id = buf.readUInt32LE(p + 8);
      const value = buf.subarray(p + 12, p + 8 + pairLength);
      if (SIGNATURE_BLOCK_IDS.includes(id)) {
        // length-prefixed sequence of signers → first signer → signed data
        const signers = value.subarray(4, 4 + value.readUInt32LE(0));
        const signer = signers.subarray(4, 4 + signers.readUInt32LE(0));
        const signedData = signer.subarray(4, 4 + signer.readUInt32LE(0));
        const digestsLength = signedData.readUInt32LE(0);
        const certificates = signedData.subarray(4 + digestsLength + 4, 4 + digestsLength + 4 + signedData.readUInt32LE(4 + digestsLength));
        const certificate = certificates.subarray(4, 4 + certificates.readUInt32LE(0));
        if (!certificate.length) return null;
        const hex = createHash("sha256").update(certificate).digest("hex").toUpperCase();
        return hex.match(/../g)!.join(":");
      }
      p += 8 + pairLength;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * The Android app (APK) offered for download to signed-in users. Uploaded under System → App and
 * kept in APP_PATH (Docker: /data/app), so it survives image updates. Not part of backups – it
 * can be built and uploaded again.
 */
export class AndroidAppService {
  #dir: string;
  #publicUrl: string;

  /** `publicUrl`: this server's address, which the app's code-update address should match. */
  constructor(dir: string, publicUrl: string) {
    this.#dir = dir;
    this.#publicUrl = publicUrl;
  }

  get path(): string {
    return join(this.#dir, FILE);
  }

  async info(): Promise<AndroidAppDto> {
    try {
      const [{ size }, meta] = await Promise.all([
        stat(this.path),
        readFile(join(this.#dir, META), "utf8").then((s) => JSON.parse(s) as Meta),
      ]);
      // Uploaded before package, certificate and update address were read: read them once now
      if (meta.certSha256 === undefined || meta.packageName === undefined || meta.updatesUrl === undefined) {
        const data = await readFile(this.path);
        const read = apkVersion(data);
        meta.packageName = read.packageName;
        meta.updatesUrl = read.updatesUrl;
        meta.certSha256 = apkCertSha256(data);
        await writeFile(join(this.#dir, META), JSON.stringify(meta));
      }
      return {
        available: true,
        size,
        uploadedAt: meta.uploadedAt,
        sha256: meta.sha256,
        version: meta.version ?? null,
        versionCode: meta.versionCode ?? null,
        packageName: meta.packageName ?? null,
        certSha256: meta.certSha256 ?? null,
        updatesUrl: meta.updatesUrl ?? null,
        updatesOriginMismatch: updatesOriginMismatch(meta.updatesUrl, this.#publicUrl),
      };
    } catch {
      return { available: false, size: null, uploadedAt: null, sha256: null, version: null, versionCode: null };
    }
  }

  /**
   * Stores a new APK. Refuses data that is not an APK (ZIP archive), another package than
   * Trackalizer's and an APK signed with the public template debug key.
   */
  async save(data: Uint8Array): Promise<AndroidAppDto | { error: "invalid_apk" | "apk_wrong_package" | "apk_debug_signed" }> {
    // An APK is a ZIP file: local file header "PK\x03\x04"
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b || data[2] !== 0x03 || data[3] !== 0x04) return { error: "invalid_apk" };
    const read = { ...apkVersion(data), certSha256: apkCertSha256(data) };
    const error = apkUploadError(read);
    if (error) return { error };
    await mkdir(this.#dir, { recursive: true });
    const tmp = join(this.#dir, `.upload-${randomUUID()}`);
    try {
      await writeFile(tmp, data);
      await rename(tmp, this.path);
    } finally {
      await rm(tmp, { force: true });
    }
    const meta: Meta = {
      uploadedAt: new Date().toISOString(),
      sha256: createHash("sha256").update(data).digest("hex"),
      ...read,
    };
    await writeFile(join(this.#dir, META), JSON.stringify(meta));
    return this.info();
  }

  async remove(): Promise<void> {
    await rm(this.path, { force: true });
    await rm(join(this.#dir, META), { force: true });
  }
}
