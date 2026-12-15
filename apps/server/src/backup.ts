import { createReadStream, createWriteStream } from "node:fs";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Transform, type Readable, type Writable } from "node:stream";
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
/** Copies of an interrupted run in the backup directory (removed on the next rotation). */
const TMP_PATTERN = /^\.trackalizer-\d{8}-\d{6}\.db\.gz\.tmp$/;
/** Local snapshot and gzip of an interrupted run next to the database (removed by the next run). */
const LOCAL_TMP_PATTERN = /^\.trackalizer-\d{8}-\d{6}\.db\.gz\.tmp-(db|gz)(-journal)?$/;
/** Backups contain password hashes and the auth secret: owner-only, whatever the umask is. */
const PRIVATE_FILE = 0o600;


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

/**
 * File operations on the backup directory. It may be a network share mounted `hard` (NFS): while
 * the server behind it is down, every call blocks until it is back, without an error. Replaced in
 * tests to simulate such a share.
 */
export interface BackupFs {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  readdir(path: string): Promise<string[]>;
  stat(path: string): Promise<{ size: number; mtime: Date }>;
  rename(from: string, to: string): Promise<void>;
  rm(path: string, options?: { force?: boolean }): Promise<void>;
  createWriteStream(path: string): Writable;
  createReadStream(path: string): Readable;
}

const nodeFs: BackupFs = {
  mkdir: (path, options) => fsp.mkdir(path, options),
  readdir: (path) => fsp.readdir(path),
  stat: (path) => fsp.stat(path),
  rename: (from, to) => fsp.rename(from, to),
  rm: (path, options) => fsp.rm(path, options),
  createWriteStream: (path) => createWriteStream(path, { mode: PRIVATE_FILE }),
  createReadStream: (path) => createReadStream(path),
};

/**
 * Limits how many file operations on the backup directory run at once. Each one occupies a thread
 * of libuv's small threadpool (also used for password hashing and DNS lookups) and, on a hanging
 * share, keeps it until the share answers again – even after its caller gave up. A slot is
 * therefore only freed when the operation itself has finished; waiting for a slot has a deadline.
 */
class ShareSlots {
  private active = 0;
  private readonly waiters: (() => void)[] = [];
  private readonly size: number;

  constructor(size: number) {
    this.size = size;
  }

  /** Resolves with the function that frees the slot, or rejects with `onTimeout()` after `ms`. */
  acquire(ms: number, onTimeout: () => Error): Promise<() => void> {
    const grant = () => {
      this.active++;
      let freed = false;
      return () => {
        if (freed) return;
        freed = true;
        this.active--;
        this.waiters.shift()?.();
      };
    };
    if (this.active < this.size) return Promise.resolve(grant());
    return new Promise((resolve, reject) => {
      const waiter = () => {
        clearTimeout(timer);
        resolve(grant());
      };
      const timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        reject(onTimeout());
      }, ms);
      this.waiters.push(waiter);
    });
  }
}

/** The backup directory gave no answer in time (e.g. a `hard` NFS mount whose server is down). */
export class BackupStorageUnreachableError extends Error {
  readonly code = "backup_storage_unreachable";
  constructor(directory: string, timeoutMs: number) {
    super(`Backup storage ${directory} not reachable (no answer within ${timeoutMs / 1000} s)`);
  }
}

export interface BackupOptions {
  /**
   * Local directory for the database snapshot and its gzip before they are copied to the backup
   * directory; it must not be on the (possibly unreachable) share, because SQLite writes the
   * snapshot synchronously on the main thread. Default: the system's temp directory.
   */
  tmpDir?: string;
  /** How long an operation on the backup directory may stay without progress. */
  timeoutMs?: number;
  /** How long the cached backup list is used without looking at the directory again. */
  listMaxAgeMs?: number;
  fs?: BackupFs;
}

function describeError(err: unknown, directory: string): Pick<BackupRunDto, "error" | "errorCode" | "errorParams"> {
  const code = (err as NodeJS.ErrnoException)?.code;
  const errorParams = { directory, uid: String(process.getuid?.() ?? "?") };
  if (err instanceof BackupStorageUnreachableError) return { error: err.message, errorCode: "unreachable", errorParams };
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
  private readonly tmpDir: string;
  private readonly timeoutMs: number;
  private readonly listMaxAgeMs: number;
  private readonly fs: BackupFs;
  private readonly db: Db;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<BackupRunDto> | undefined;
  /** Backups and the backup run; downloads have their own slot, so they never hold up a backup. */
  private readonly slots = new ShareSlots(2);
  private readonly downloadSlots = new ShareSlots(1);
  /** Last known content of the backup directory, kept up to date by create, rotate and remove. */
  private cache: { files: BackupFileDto[]; at: number } | undefined;
  /** When the directory last failed to answer; until a later scan works, listings use the cache. */
  private unreachableAt: number | undefined;
  private scanning: Promise<BackupFileDto[]> | undefined;

  constructor(db: Db, directory: string, options: BackupOptions = {}) {
    this.db = db;
    this.directory = resolve(directory);
    this.tmpDir = resolve(options.tmpDir ?? tmpdir());
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.listMaxAgeMs = options.listMaxAgeMs ?? 60_000;
    this.fs = options.fs ?? nodeFs;
  }

  /**
   * Runs an operation on the backup directory with a deadline, so a hanging share turns into an
   * error instead of a request (or backup run) that never ends. The blocked call itself cannot be
   * cancelled; it finishes once the share answers again.
   */
  private async onShare<T>(op: () => Promise<T>, slots = this.slots): Promise<T> {
    const start = Date.now();
    const free = await slots.acquire(this.timeoutMs, () => this.unreachable());
    const running = op();
    // The slot stays taken until the operation itself is done, not just until the deadline
    running.then(free, free);
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(this.unreachable()), Math.max(0, this.timeoutMs - (Date.now() - start)));
    });
    try {
      return await Promise.race([running, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  private unreachable(): BackupStorageUnreachableError {
    this.unreachableAt = Date.now();
    return new BackupStorageUnreachableError(this.directory, this.timeoutMs);
  }

  /**
   * Copies a local file into the backup directory. Fails when no data moved for `timeoutMs`
   * (a slow but working share is fine); a partly written target is removed once its stream has
   * closed, which on a hanging share only happens after it answers again.
   */
  private async copyToShare(source: string, target: string): Promise<void> {
    const free = await this.slots.acquire(this.timeoutMs, () => this.unreachable());
    const out = this.fs.createWriteStream(target);
    if (out.closed) free();
    else out.once("close", free);
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(this.unreachable()), this.timeoutMs);
    };
    const watchdog = new Transform({
      transform(chunk, _enc, done) {
        arm();
        done(null, chunk);
      },
    });
    arm();
    try {
      await pipeline(createReadStream(source), watchdog, out, { signal: controller.signal });
    } catch (err) {
      const cleanup = () => void this.onShare(() => this.fs.rm(target, { force: true })).catch(() => {});
      if (out.closed) cleanup();
      else out.once("close", cleanup);
      out.destroy();
      throw controller.signal.aborted ? controller.signal.reason : err;
    } finally {
      clearTimeout(timer);
    }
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

  /** Reads the backup directory, one call at a time (each occupies a threadpool thread). */
  private async scan(): Promise<BackupFileDto[]> {
    let names: string[];
    try {
      names = await this.fs.readdir(this.directory);
    } catch {
      return [];
    }
    const files: BackupFileDto[] = [];
    for (const name of names.filter(isBackupName)) {
      const info = await this.fs.stat(join(this.directory, name));
      files.push({ name, size: info.size, createdAt: info.mtime.toISOString() });
    }
    return files.sort((a, b) => b.name.localeCompare(a.name));
  }

  /** Reads the backup directory now. Concurrent calls share one scan. */
  private rescan(): Promise<BackupFileDto[]> {
    this.scanning ??= this.onShare(() => this.scan())
      .then((files) => {
        this.cache = { files, at: Date.now() };
        this.unreachableAt = undefined;
        return files;
      })
      .finally(() => {
        this.scanning = undefined;
      });
    return this.scanning;
  }

  private setCache(files: BackupFileDto[]): void {
    this.cache = { files: [...files].sort((a, b) => b.name.localeCompare(a.name)), at: this.cache?.at ?? Date.now() };
  }

  /**
   * The backups, newest first. A recent list is served from memory; after the directory failed to
   * answer, the last known list is served for a while instead of asking it again.
   */
  async list(): Promise<{ files: BackupFileDto[]; unreachable: boolean }> {
    const now = Date.now();
    if (this.unreachableAt !== undefined && now - this.unreachableAt < this.listMaxAgeMs)
      return { files: this.cache?.files ?? [], unreachable: true };
    if (this.cache && now - this.cache.at < this.listMaxAgeMs) return { files: this.cache.files, unreachable: false };
    try {
      return { files: await this.rescan(), unreachable: false };
    } catch (err) {
      if (err instanceof BackupStorageUnreachableError) return { files: this.cache?.files ?? [], unreachable: true };
      throw err;
    }
  }

  async overview(): Promise<BackupOverviewDto> {
    const { files, unreachable } = await this.list();
    return {
      settings: this.settings(),
      directory: this.directory,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      nextRun: this.nextRun()?.toISOString() ?? null,
      lastRun: this.lastRun(),
      backups: files,
      ...(unreachable ? { storageUnreachable: true } : {}),
    };
  }

  /** Path and size of an existing backup, or null for unknown / invalid names. */
  async file(name: string): Promise<{ path: string; size: number } | null> {
    if (!isBackupName(name)) return null;
    const path = join(this.directory, name);
    try {
      const { size } = await this.onShare(() => this.fs.stat(path));
      return { path, size };
    } catch (err) {
      if (err instanceof BackupStorageUnreachableError) throw err;
      return null;
    }
  }

  /**
   * Opens a backup for download, or null for unknown / invalid names. One download at a time:
   * its read stream holds the download slot until it has closed.
   */
  async download(name: string): Promise<{ stream: Readable; size: number } | null> {
    if (!isBackupName(name)) return null;
    const path = join(this.directory, name);
    let size: number;
    try {
      ({ size } = await this.onShare(() => this.fs.stat(path), this.downloadSlots));
    } catch (err) {
      if (err instanceof BackupStorageUnreachableError) throw err;
      return null;
    }
    const free = await this.downloadSlots.acquire(this.timeoutMs, () => this.unreachable());
    const stream = this.fs.createReadStream(path);
    stream.once("close", free);
    return { stream, size };
  }

  async remove(name: string): Promise<boolean> {
    const file = await this.file(name);
    if (!file) return false;
    await this.onShare(() => this.fs.rm(file.path));
    if (this.cache) this.setCache(this.cache.files.filter((f) => f.name !== name));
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
    // Snapshot and gzip are written locally: better-sqlite3's backup() opens and writes the target
    // synchronously on the main thread, so a hanging share there would freeze the whole server.
    const tmpDb = join(this.tmpDir, `.${name}.tmp-db`);
    const tmpGz = join(this.tmpDir, `.${name}.tmp-gz`);
    const shareTmp = join(this.directory, `.${name}.tmp`);
    let run: BackupRunDto;
    let removed = 0;
    let phase: "local" | "share" = "local";
    let copied = false;
    try {
      await fsp.mkdir(this.tmpDir, { recursive: true });
      await this.removeLocalLeftovers();
      // Created empty and owner-only first: SQLite keeps the mode of an existing target
      await fsp.writeFile(tmpDb, "", { mode: PRIVATE_FILE });
      await this.db.sqlite.backup(tmpDb);
      await pipeline(createReadStream(tmpDb), createGzip({ level: 9 }), createWriteStream(tmpGz, { mode: PRIVATE_FILE }));
      await fsp.rm(tmpDb, { force: true });
      // Only now the backup directory: copy under a temporary name, then rename (same file system,
      // so the finished name never shows a partial file)
      phase = "share";
      await this.onShare(() => this.fs.mkdir(this.directory, { recursive: true }));
      await this.copyToShare(tmpGz, shareTmp);
      copied = true;
      await this.onShare(() => this.fs.rename(shareTmp, join(this.directory, name)));
      removed = await this.rotate(this.settings().keep);
      run = { at: now.toISOString(), ok: true, file: name, trigger };
      console.log(`Backup ${name} created${removed ? `, ${removed} old backup(s) removed` : ""}`);
    } catch (err) {
      run = { at: now.toISOString(), ok: false, trigger, ...describeError(err, phase === "local" ? this.tmpDir : this.directory) };
      console.error(`Backup failed: ${run.error}`);
      // A failed copy cleans up after itself; after a failed rename the copy is left over
      if (copied) void this.onShare(() => this.fs.rm(shareTmp, { force: true })).catch(() => {});
    } finally {
      await fsp.rm(tmpDb, { force: true }).catch(() => {});
      await fsp.rm(tmpGz, { force: true }).catch(() => {});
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

  /** Removes snapshot files that a killed run left next to the database. */
  private async removeLocalLeftovers(): Promise<void> {
    for (const name of (await fsp.readdir(this.tmpDir)).filter((n) => LOCAL_TMP_PATTERN.test(n)))
      await fsp.rm(join(this.tmpDir, name), { force: true });
  }

  private async rotate(keep: number): Promise<number> {
    const files = await this.rescan();
    const old = files.slice(keep);
    await this.onShare(async () => {
      for (const f of old) await this.fs.rm(join(this.directory, f.name));
      // Leftovers of runs that failed while the directory did not answer
      for (const name of (await this.fs.readdir(this.directory)).filter((n) => TMP_PATTERN.test(n)))
        await this.fs.rm(join(this.directory, name), { force: true });
    });
    this.setCache(files.slice(0, keep));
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
