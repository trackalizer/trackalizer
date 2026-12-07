import { constants, createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { Db } from "@trackalizer/db";
import {
  DEFAULT_BACKUP_SETTINGS,
  type BackupFileDto,
  type BackupOverviewDto,
  type BackupRunDto,
  type BackupSettings,
} from "@trackalizer/shared";
import { writeJobRun } from "./jobLog.ts";
import { getSetting, setSetting } from "./settings.ts";

const FILE_PATTERN = /^trackalizer-(\d{8})-(\d{6})\.db\.gz$/;

export function isBackupName(name: string): boolean {
  return FILE_PATTERN.test(name);
}

/** Next local time matching "HH:MM" strictly after `now`. */
export function nextRun(time: string, now: Date): Date {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

function timestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function describeError(err: unknown, directory: string): Pick<BackupRunDto, "error" | "errorCode" | "errorParams"> {
  const code = (err as NodeJS.ErrnoException)?.code;
  const errorParams = { directory, uid: String(process.getuid?.() ?? "?") };
  if (code === "EACCES" || code === "EPERM")
    return { error: `Folder ${directory} is not writable for UID ${errorParams.uid}`, errorCode: "not_writable", errorParams };
  if (code === "ENOSPC") return { error: `No space left in ${directory}`, errorCode: "no_space", errorParams };
  if (code === "ENOENT") return { error: `Folder ${directory} does not exist`, errorCode: "missing", errorParams };
  return { error: err instanceof Error ? err.message : String(err), errorCode: "unknown", errorParams };
}

/**
 * Consistent backups of the SQLite database while the server keeps running
 * (SQLite online backup → gzip), with a daily schedule and rotation.
 */
export class BackupService {
  readonly directory: string;
  private readonly db: Db;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<BackupRunDto> | undefined;

  constructor(db: Db, directory: string) {
    this.db = db;
    this.directory = resolve(directory);
  }

  settings(): BackupSettings {
    return { ...DEFAULT_BACKUP_SETTINGS, ...getSetting<Partial<BackupSettings>>(this.db, "backup") };
  }

  updateSettings(settings: BackupSettings): BackupSettings {
    setSetting(this.db, "backup", settings);
    this.schedule();
    return settings;
  }

  lastRun(): BackupRunDto | null {
    return getSetting<BackupRunDto>(this.db, "backup_last_run") ?? null;
  }

  nextRun(): Date | null {
    const s = this.settings();
    return s.enabled ? nextRun(s.time, new Date()) : null;
  }

  async list(): Promise<BackupFileDto[]> {
    let names: string[];
    try {
      names = await readdir(this.directory);
    } catch {
      return [];
    }
    const files = await Promise.all(
      names.filter(isBackupName).map(async (name) => {
        const info = await stat(join(this.directory, name));
        return { name, size: info.size, createdAt: info.mtime.toISOString() };
      }),
    );
    return files.sort((a, b) => b.name.localeCompare(a.name));
  }

  async overview(): Promise<BackupOverviewDto> {
    return {
      settings: this.settings(),
      directory: this.directory,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      nextRun: this.nextRun()?.toISOString() ?? null,
      lastRun: this.lastRun(),
      backups: await this.list(),
    };
  }

  /** Path of an existing backup, or null for unknown / invalid names. */
  async path(name: string): Promise<string | null> {
    if (!isBackupName(name)) return null;
    const file = join(this.directory, name);
    try {
      await access(file, constants.R_OK);
      return file;
    } catch {
      return null;
    }
  }

  async remove(name: string): Promise<boolean> {
    const file = await this.path(name);
    if (!file) return false;
    await rm(file);
    return true;
  }

  /** Creates a backup now. Concurrent calls share the running backup. */
  create(trigger: BackupRunDto["trigger"] = "manual"): Promise<BackupRunDto> {
    this.running ??= this.write(trigger).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async write(trigger: BackupRunDto["trigger"]): Promise<BackupRunDto> {
    const now = new Date();
    const name = `trackalizer-${timestamp(now)}.db.gz`;
    const tmpDb = join(this.directory, `.${name}.tmp-db`);
    const tmpGz = join(this.directory, `.${name}.tmp`);
    let run: BackupRunDto;
    let removed = 0;
    try {
      await mkdir(this.directory, { recursive: true });
      await this.db.sqlite.backup(tmpDb);
      await pipeline(createReadStream(tmpDb), createGzip({ level: 9 }), createWriteStream(tmpGz));
      await rename(tmpGz, join(this.directory, name));
      removed = await this.rotate(this.settings().keep);
      run = { at: now.toISOString(), ok: true, file: name, trigger };
      console.log(`Backup ${name} created${removed ? `, ${removed} old backup(s) removed` : ""}`);
    } catch (err) {
      run = { at: now.toISOString(), ok: false, trigger, ...describeError(err, this.directory) };
      console.error(`Backup failed: ${run.error}`);
    } finally {
      await rm(tmpDb, { force: true }).catch(() => {});
      await rm(tmpGz, { force: true }).catch(() => {});
    }
    setSetting(this.db, "backup_last_run", run);
    writeJobRun(this.db, {
      job: "backup",
      startedAt: now,
      outcome: run.ok ? "ok" : "error",
      message: run.ok ? `${name}${removed ? `, ${removed} old backup(s) removed` : ""}` : (run.error ?? "failed"),
      details: { trigger, ...(run.ok ? { file: name, removed } : { errorCode: run.errorCode }) },
    });
    return run;
  }

  private async rotate(keep: number): Promise<number> {
    const old = (await this.list()).slice(keep);
    await Promise.all(old.map((f) => rm(join(this.directory, f.name))));
    return old.length;
  }

  /** (Re)plans the next scheduled backup according to the settings. */
  schedule(): void {
    clearTimeout(this.timer);
    const next = this.nextRun();
    if (!next) return;
    // setTimeout is limited to ~24.8 days; daily schedules stay far below that.
    this.timer = setTimeout(async () => {
      await this.create("schedule");
      this.schedule();
    }, next.getTime() - Date.now());
    this.timer.unref();
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}
