import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { appSetting, type Db } from "@trackalizer/db";
import { eq } from "drizzle-orm";

export function getSetting<T>(db: Db, key: string): T | undefined {
  const row = db.select().from(appSetting).where(eq(appSetting.key, key)).get();
  return row?.value as T | undefined;
}

export function setSetting<T>(db: Db, key: string, value: T): void {
  db.insert(appSetting)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSetting.key, set: { value, updatedAt: new Date() } })
    .run();
}

/**
 * The session secret: AUTH_SECRET if set, otherwise a secret generated on first start and kept
 * in the database, so that a backup restores sessions (and later encrypted credentials) too.
 */
export function resolveAuthSecret(db: Db, configured: string | undefined, databasePath: string): string {
  if (configured) return configured;
  const stored = getSetting<string>(db, "auth_secret");
  if (stored) return stored;

  // Earlier versions kept the generated secret in a file next to the database.
  const legacyFile = databasePath === ":memory:" ? null : resolve(dirname(resolve(databasePath)), ".auth-secret");
  const secret =
    legacyFile && existsSync(legacyFile)
      ? readFileSync(legacyFile, "utf8").trim()
      : randomBytes(32).toString("base64");
  setSetting(db, "auth_secret", secret);
  console.log("Generated AUTH_SECRET and stored it in the database");
  return secret;
}
