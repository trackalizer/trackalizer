// A backup directory on a `hard` NFS mount blocks every access while its server is down, without an
// error. These tests replace the backup directory's file layer with one that never answers and
// check that the server stays responsive and reports the problem instead of hanging.
import { createReadStream, createWriteStream, mkdtempSync, readdirSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { createDb, runMigrations } from "@trackalizer/db";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { BackupService, type BackupFs } from "./backup.ts";
import { loadEnv } from "./env.ts";

const never = <T>(): Promise<T> => new Promise<T>(() => {});

/** The share's server is down: every call blocks forever. */
function hangingFs(calls: string[] = []): BackupFs {
  const hang = (op: string) => (path: string) => {
    calls.push(`${op} ${path}`);
    return never<never>();
  };
  return {
    mkdir: hang("mkdir"),
    readdir: hang("readdir"),
    stat: hang("stat"),
    rename: hang("rename"),
    rm: hang("rm"),
    createWriteStream: (path) => {
      calls.push(`write ${path}`);
      return new Writable({ write() {} });
    },
    createReadStream: (path) => {
      calls.push(`read ${path}`);
      return new Readable({ read() {} });
    },
  };
}

/** A real directory whose server can be switched off (`state.down`): calls then block forever. */
function switchableFs(state: { down: boolean }, counts = { readdir: 0 }): BackupFs {
  const gate =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> =>
      state.down ? never<R>() : fn(...args);
  return {
    mkdir: gate((path: string, options: { recursive: true }) => fsp.mkdir(path, options)),
    readdir: gate((path: string) => {
      counts.readdir++;
      return fsp.readdir(path);
    }),
    stat: gate((path: string) => fsp.stat(path)),
    rename: gate((from: string, to: string) => fsp.rename(from, to)),
    rm: gate((path: string, options?: { force?: boolean }) => fsp.rm(path, options)),
    createWriteStream: (path) => createWriteStream(path),
    createReadStream: (path) => createReadStream(path),
  };
}

/** Works until the copy starts, then the share stops answering in the middle of it. */
function hangsDuringCopy(calls: string[]): BackupFs {
  return {
    ...hangingFs(calls),
    mkdir: (path, options) => fsp.mkdir(path, options),
  };
}

/** Largest gap between ticks of a 5 ms timer while `work` runs: how long the event loop was blocked. */
async function maxEventLoopGap<T>(work: () => Promise<T>): Promise<{ result: T; gap: number }> {
  let last = performance.now();
  let gap = 0;
  const probe = setInterval(() => {
    const now = performance.now();
    gap = Math.max(gap, now - last);
    last = now;
  }, 5);
  try {
    const result = await work();
    return { result, gap };
  } finally {
    clearInterval(probe);
  }
}

async function timed(request: Response | Promise<Response>): Promise<{ res: Response; ms: number }> {
  const start = performance.now();
  const res = await request;
  return { res, ms: performance.now() - start };
}

function setupService(fs: BackupFs, directory = "/mnt/share/backups", listMaxAgeMs?: number, timeoutMs = 300) {
  const dir = mkdtempSync(join(tmpdir(), "trackalizer-hang-"));
  const db = createDb(join(dir, "trackalizer.db"));
  runMigrations(db);
  const tmpDir = join(dir, "tmp");
  return { tmpDir, dir, service: new BackupService(db, directory, { fs, tmpDir, timeoutMs, listMaxAgeMs }) };
}

const share = () => join(mkdtempSync(join(tmpdir(), "trackalizer-share-")), "backups");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("backup directory that does not answer", () => {
  it("fails the backup run with 'unreachable' instead of hanging, without blocking the event loop", async () => {
    const calls: string[] = [];
    // A long deadline, so a loop blocked while waiting for it (gap of at least 1500 ms) stands out
    // from the short pauses of the local SQLite snapshot on a busy CI runner
    const { service, tmpDir } = setupService(hangingFs(calls), undefined, undefined, 1500);

    const { result: run, gap } = await maxEventLoopGap(() => service.create());

    expect(run).toMatchObject({ ok: false, errorCode: "unreachable", errorParams: { directory: "/mnt/share/backups" } });
    expect(run.error).toMatch(/not reachable/);
    expect(service.lastRun()).toMatchObject({ ok: false, errorCode: "unreachable" });
    // The SQLite snapshot was written locally; only the copy touched the share
    expect(calls).toEqual(["mkdir /mnt/share/backups"]);
    expect(readdirSync(tmpDir)).toEqual([]);
    expect(gap).toBeLessThan(1000);
  });

  it("gives up a copy that stops moving and cleans up the partial file once the stream closes", async () => {
    const calls: string[] = [];
    const { service, tmpDir } = setupService(hangsDuringCopy(calls), share());

    const run = await service.create();

    expect(run).toMatchObject({ ok: false, errorCode: "unreachable" });
    const target = calls.find((c) => c.startsWith("write "))!.slice("write ".length);
    expect(target).toMatch(/\/backups\/\.trackalizer-\d{8}-\d{6}\.db\.gz\.tmp$/);
    expect(calls).toContain(`rm ${target}`);
    expect(calls.some((c) => c.startsWith("rename "))).toBe(false);
    expect(readdirSync(tmpDir)).toEqual([]);
  });

  it("does not let a second backup hang on the first one", async () => {
    const { service } = setupService(hangingFs());
    const [a, b] = await Promise.all([service.create(), service.create()]);
    expect(a).toBe(b);
    // After the failed run, the next one starts fresh (and fails the same way)
    expect((await service.create()).errorCode).toBe("unreachable");
  });

  it("reports listing, download and delete as unreachable", async () => {
    const { service } = setupService(hangingFs());
    expect(await service.list()).toEqual({ files: [], unreachable: true });
    expect(await service.overview()).toMatchObject({ backups: [], storageUnreachable: true });
    await expect(service.file("trackalizer-20260101-000000.db.gz")).rejects.toThrow(/not reachable/);
    await expect(service.download("trackalizer-20260101-000000.db.gz")).rejects.toThrow(/not reachable/);
    await expect(service.remove("trackalizer-20260101-000000.db.gz")).rejects.toThrow(/not reachable/);
    // Invalid names never reach the share
    expect(await service.file("../trackalizer.db")).toBeNull();
    expect(await service.download("../trackalizer.db")).toBeNull();
  });

  it("keeps at most three calls on the share at once (threadpool threads), however many requests come in", async () => {
    const calls: string[] = [];
    const { service } = setupService(hangingFs(calls));
    const name = "trackalizer-20260101-000000.db.gz";
    const many = <T>(fn: () => Promise<T>) => Array.from({ length: 5 }, fn);

    const [overviews, files, removes, downloads, run] = await Promise.all([
      Promise.allSettled(many(() => service.overview())),
      Promise.allSettled(many(() => service.file(name))),
      Promise.allSettled(many(() => service.remove(name))),
      Promise.allSettled(many(() => service.download(name))),
      service.create(),
    ]);

    // Two slots for listing, backups and deletes, one for downloads; everything else gave up waiting
    expect(calls).toHaveLength(3);
    expect(calls).toEqual(expect.arrayContaining([`readdir /mnt/share/backups`, `stat /mnt/share/backups/${name}`]));
    for (const o of overviews) expect(o).toMatchObject({ status: "fulfilled", value: { storageUnreachable: true } });
    for (const r of [...files, ...removes, ...downloads]) expect(r).toMatchObject({ status: "rejected" });
    expect(run).toMatchObject({ ok: false, errorCode: "unreachable" });
  });

  it("serves the list from memory, and the last known list while the directory does not answer", async () => {
    const state = { down: false };
    const counts = { readdir: 0 };
    const { service } = setupService(switchableFs(state, counts), share(), 400);

    const run = await service.create();
    expect(run.ok).toBe(true);
    const scans = counts.readdir;
    expect((await service.overview()).backups.map((b) => b.name)).toEqual([run.file]);
    expect((await service.overview()).backups.map((b) => b.name)).toEqual([run.file]);
    expect(counts.readdir).toBe(scans); // both from memory

    state.down = true;
    await sleep(450); // list is stale now
    const first = await timed(Promise.resolve(service.overview().then((o) => new Response(JSON.stringify(o)))));
    expect(await first.res.json()).toMatchObject({ backups: [{ name: run.file }], storageUnreachable: true });
    expect(first.ms).toBeGreaterThanOrEqual(250); // waited for the deadline once
    const again = performance.now();
    expect(await service.overview()).toMatchObject({ backups: [{ name: run.file }], storageUnreachable: true });
    expect(performance.now() - again).toBeLessThan(200); // then answers without asking again: well under the 250 ms deadline, with room for a busy CI runner

    state.down = false;
    await sleep(450);
    const back = await service.overview();
    expect(back.storageUnreachable).toBeUndefined();
    expect(back.backups.map((b) => b.name)).toEqual([run.file]);
  });

  it("keeps the list in step with deletes", async () => {
    const { service } = setupService(switchableFs({ down: false }), share());
    const run = await service.create();
    expect(await service.remove(run.file!)).toBe(true);
    expect((await service.overview()).backups).toEqual([]);
  });

  it("lets a backup run while a download hangs", async () => {
    const state = { down: false };
    const { service } = setupService(
      { ...switchableFs(state), createReadStream: () => new Readable({ read() {} }) },
      share(),
    );
    const first = await service.create();
    const download = await service.download(first.file!);
    expect(download).not.toBeNull();
    // The one download slot is taken by the hanging stream: a second download gives up …
    await expect(service.download(first.file!)).rejects.toThrow(/not reachable/);
    // … but backups have their own slots
    await sleep(1100); // next file name (timestamp in seconds)
    expect((await service.create()).ok).toBe(true);
    download!.stream.destroy();
  });
});

describe("api while the backup directory does not answer", () => {
  const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
    WEB_DIST: "/nonexistent",
    DATABASE_PATH: ":memory:",
    BACKUP_PATH: "/mnt/share/backups",
    APP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-app-")),
  });

  async function setup() {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env, { backup: { fs: hangingFs(), timeoutMs: 1500 } });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    return { app, cookie };
  }

  /** While `pending` is still open: health and an ordinary API request answer at once. */
  async function expectResponsive(app: Awaited<ReturnType<typeof setup>>["app"], cookie: string, pending: Response | Promise<Response>) {
    let settled = false;
    void Promise.resolve(pending).then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 100));
    const health = await timed(app.request("/api/health"));
    const measurements = await timed(app.request("/api/measurements?categories=body", { headers: { cookie } }));
    expect(settled).toBe(false);
    expect(health.res.status).toBe(200);
    expect(await health.res.json()).toEqual({ status: "ok" });
    expect(measurements.res.status).toBe(200);
    expect(health.ms).toBeLessThan(200);
    expect(measurements.ms).toBeLessThan(200);
  }

  it("stays responsive during a backup, which then fails as unreachable", async () => {
    const { app, cookie } = await setup();
    const backup = app.request("/api/backups", { method: "POST", headers: { cookie } });
    await expectResponsive(app, cookie, backup);
    const res = await backup;
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ ok: false, errorCode: "unreachable" });
  });

  it("stays responsive during a backup listing, which then reports the storage as unreachable", async () => {
    const { app, cookie } = await setup();
    const listing = app.request("/api/backups", { headers: { cookie } });
    await expectResponsive(app, cookie, listing);
    const res = await listing;
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ backups: [], storageUnreachable: true, settings: { time: "02:30" } });
  });

  it("answers download and delete with 503 backup_storage_unreachable", async () => {
    const { app, cookie } = await setup();
    const name = "trackalizer-20260101-000000.db.gz";
    const download = await app.request(`/api/backups/${name}/download`, { headers: { cookie } });
    expect(download.status).toBe(503);
    expect(await download.json()).toEqual({ error: "backup_storage_unreachable" });
    const removed = await app.request(`/api/backups/${name}`, { method: "DELETE", headers: { cookie } });
    expect(removed.status).toBe(503);
  });
});
