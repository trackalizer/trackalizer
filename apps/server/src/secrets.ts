import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = "v1";

/**
 * Encrypts credentials (API keys, later bank and broker access) for storage in the database.
 * AES-256-GCM with a key derived from the auth secret (HKDF), so a backup contains everything
 * needed – unless AUTH_SECRET is set by hand and kept apart. Stored as "v1:iv:tag:data" (base64).
 */
export class SecretBox {
  #key: Buffer;

  constructor(authSecret: string) {
    this.#key = Buffer.from(hkdfSync("sha256", authSecret, "trackalizer", "credentials-v1", 32));
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key, iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64"))).join(":");
  }

  /** Null when the value cannot be decrypted (e.g. the auth secret changed). */
  decrypt(stored: string): string | null {
    const [version, iv, tag, data] = stored.split(":");
    if (version !== VERSION || !iv || !tag || data === undefined) return null;
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.#key, Buffer.from(iv, "base64"));
      decipher.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  }
}
