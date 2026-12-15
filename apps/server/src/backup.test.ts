import { createReadStream, createWriteStream, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createDb, runMigrations } from "@trackalizer/db";
import { describe, expect, it, vi } from "vitest";
import { BackupService, isBackupName, nextRun, type BackupFs } from "./backup.ts";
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

  // POSIX file modes only; Windows has no owner/group/other bits
  it.skipIf(process.platform === "win32")("creates the database, its sidecar files and backups owner-only", async () => {
    const { db, dir, service } = setup();
    const mode = (path: string) => statSync(path).mode & 0o777;
    const snapshotModes: number[] = [];
    const backup = db.sqlite.backup.bind(db.sqlite);
    vi.spyOn(db.sqlite, "backup").mockImplementation(async (target, options) => {
      const result = await backup(target, options);
      snapshotModes.push(mode(target));
      return result;
    });

    const run = await service.create();
    expect(run.ok).toBe(true);
    expect(mode(join(dir, "trackalizer.db"))).toBe(0o600);
    expect(mode(join(dir, "trackalizer.db-wal"))).toBe(0o600);
    expect(snapshotModes).toEqual([0o600]);
    expect(mode(join(service.directory, run.file!))).toBe(0o600);
  });

  it.skipIf(process.platform === "win32")("writes the compressed snapshot owner-only", async () => {
    const { db, dir } = setup();
    const tmpDir = join(dir, "tmp");
    const gzModes: number[] = [];
    const fs: BackupFs = {
      mkdir: (path, options) => fsp.mkdir(path, options),
      readdir: (path) => fsp.readdir(path),
      stat: (path) => fsp.stat(path),
      rename: (from, to) => fsp.rename(from, to),
      rm: (path, options) => fsp.rm(path, options),
      createWriteStream: (path) => {
        // Called while the compressed snapshot waits in tmpDir to be copied
        for (const name of readdirSync(tmpDir)) gzModes.push(statSync(join(tmpDir, name)).mode & 0o777);
        return createWriteStream(path);
      },
      createReadStream: (path) => createReadStream(path),
    };
    const run = await new BackupService(db, join(dir, "backups"), { tmpDir, fs }).create();
    expect(run.ok).toBe(true);
    expect(gzModes).toEqual([0o600]);
  });

  it("removes snapshot leftovers of an interrupted run", async () => {
    const { dir, service } = setup();
    const tmpDir = join(dir, "tmp");
    mkdirSync(tmpDir, { recursive: true });
    const leftovers = [".trackalizer-20260101-000000.db.gz.tmp-db", ".trackalizer-20260101-000000.db.gz.tmp-gz"];
    for (const name of leftovers) writeFileSync(join(tmpDir, name), "old snapshot");
    writeFileSync(join(tmpDir, "unrelated.txt"), "keep");

    const run = await service.create();
    expect(run.ok).toBe(true);
    expect(readdirSync(tmpDir)).toEqual(["unrelated.txt"]);
  });

  it("rejects path traversal in names", async () => {
    const { service } = setup();
    expect(await service.file("../trackalizer.db")).toBeNull();
  });
});
