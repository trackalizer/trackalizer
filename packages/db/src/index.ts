import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema/index.ts";

export * from "./schema/index.ts";
export { schema };

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../migrations");

export function createDb(path: string) {
  if (path !== ":memory:") {
    // The database holds password hashes, sessions and the auth secret: a new file (and folder) is
    // readable by its owner only. SQLite gives the -wal and -shm files the same mode.
    mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
    closeSync(openSync(path, "a", 0o600));
  }
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema, casing: "snake_case" });
  return Object.assign(db, { sqlite });
}

export type Db = ReturnType<typeof createDb>;

/**
 * Applies pending migrations. Foreign keys are off meanwhile: drizzle runs the migrations in one
 * transaction, where `PRAGMA foreign_keys=OFF` in a migration has no effect, so rebuilding a table
 * (create new, copy, drop old, rename) would fire ON DELETE actions of the rows pointing at it.
 */
export function runMigrations(db: Db) {
  db.sqlite.pragma("foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder });
    const broken = db.sqlite.pragma("foreign_key_check") as unknown[];
    if (broken.length) throw new Error(`Migration left ${broken.length} broken foreign keys`);
  } finally {
    db.sqlite.pragma("foreign_keys = ON");
  }
}
