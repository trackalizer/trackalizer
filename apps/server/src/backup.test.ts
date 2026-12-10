import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createDb, runMigrations } from "@trackalizer/db";
import { describe, expect, it } from "vitest";
import { BackupService, isBackupName, nextRun } from "./backup.ts";
import { listJobRuns } from "./jobLog.ts";
import { setSetting } from "./settings.ts";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trackalizer-backup-"));
  const db = createDb(join(dir, "trackalizer.db"));
  runMigrations(db);
  return { db, dir, service: new BackupService(db, join(dir, "backups"), { tmpDir: join(dir, "tmp") }) };
}

describe("nextRun", () => {
  it("plans today when the time is still ahead", () => {
    const next = nextRun("02:30", new Date(2026, 10, 6, 1, 0));
    expect(next).toEqual(new Date(2026, 10, 6, 2, 30));
  });

  it("plans tomorrow when the time has passed", () => {
    const next = nextRun("02:30", new Date(2026, 10, 6, 2, 30));
    expect(next).toEqual(new Date(2026, 10, 7, 2, 30));
  });
});

describe("BackupService", () => {
  it("writes a restorable gzip copy of the database", async () => {
    const { db, dir, service } = setup();
    setSetting(db, "marker", "hello");

    const run = await service.create();
    expect(run.ok).toBe(true);
    expect(isBackupName(run.file!)).toBe(true);

    const restored = join(dir, "restored.db");
    writeFileSync(restored, gunzipSync(readFileSync(join(service.directory, run.file!))));
    const row = createDb(restored).sqlite.prepare("select value from app_setting where key = 'marker'").get() as {
      value: string;
    };
    expect(JSON.parse(row.value)).toBe("hello");
    expect(service.lastRun()).toMatchObject({ ok: true, file: run.file });
    // No temporary files left behind, neither locally nor in the backup directory
    expect(readdirSync(join(dir, "tmp"))).toEqual([]);
    expect(readdirSync(service.directory)).toEqual([run.file]);
  });

  it("keeps only the configured number of backups", async () => {
    const { service } = setup();
    service.updateSettings({ enabled: false, time: "02:30", keep: 2 });
    mkdirSync(service.directory, { recursive: true });
    for (const name of ["trackalizer-20260101-000000.db.gz", "trackalizer-20260102-000000.db.gz"]) {
      writeFileSync(join(service.directory, name), "");
    }
    await service.create();
    const files = readdirSync(service.directory).filter(isBackupName).sort();
    expect(files).toHaveLength(2);
    expect(files[0]).toBe("trackalizer-20260102-000000.db.gz");
  });

  it("reports an unwritable directory instead of throwing", async () => {
    const { db, dir } = setup();
    writeFileSync(join(dir, "not-a-dir"), "");
    const run = await new BackupService(db, join(dir, "not-a-dir")).create();
    expect(run.ok).toBe(false);
    expect(run.error).toBeTruthy();
    // The job log keeps the failure
    expect(listJobRuns(db, { job: "backup", failed: true, limit: 10 })).toEqual([
      expect.objectContaining({ job: "backup", outcome: "error", message: run.error, details: expect.objectContaining({ trigger: "manual" }) }),
    ]);
  });

  it("rejects path traversal in names", async () => {
    const { service } = setup();
    expect(await service.file("../trackalizer.db")).toBeNull();
  });
});
