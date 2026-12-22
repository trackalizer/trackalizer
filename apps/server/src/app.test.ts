import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { createDb, runMigrations } from "@trackalizer/db";
import { apiToken, loginEvent, oauthClient, oauthCode, passkey, session, user, verification } from "@trackalizer/db";
import type { AndroidAppDto, LoginEventDto, SessionDto, UserAdminDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { androidPasskeyOrigin } from "./android.ts";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  APP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-app-")),
});

/** Length-prefixed (uint32 LE) bytes, as in an APK signature block. */
const lp = (data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32LE(data.length);
  return Buffer.concat([len, data]);
};

/** APK Signing Block with one v2 signer carrying `cert` as its certificate. */
function signingBlock(cert: Buffer): Buffer {
  const signedData = Buffer.concat([lp(Buffer.alloc(0)), lp(lp(cert))]);
  const value = lp(lp(lp(signedData)));
  const pair = Buffer.alloc(12);
  pair.writeBigUInt64LE(BigInt(4 + value.length));
  pair.writeUInt32LE(0x7109871a, 8);
  const pairs = Buffer.concat([pair, value]);
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(pairs.length + 8 + 16));
  return Buffer.concat([size, pairs, size, Buffer.from("APK Sig Block 42", "latin1")]);
}

/** ZIP archive with one deflated file (enough to stand in for an APK), optionally signed. */
function zip(name: string, content: string, cert?: Buffer): Uint8Array {
  const data = deflateRawSync(Buffer.from(content));
  const raw = Buffer.from(content);
  const fileName = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(fileName.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(fileName.length, 28);
  central.writeUInt32LE(0, 42);
  const block = cert ? signingBlock(cert) : Buffer.alloc(0);
  const centralOffset = local.length + fileName.length + data.length + block.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + fileName.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return new Uint8Array(Buffer.concat([local, fileName, data, block, central, fileName, end]));
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s) for a base32 secret – what an authenticator app shows. */
function totp(secret: string, now = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

function setup() {
  const db = createDb(":memory:");
  runMigrations(db);
  return createApp(db, env).app;
}

async function signUp(app: ReturnType<typeof setup>, email: string) {
  return app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
    body: JSON.stringify({ email, password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
}

describe("api", () => {
  let app: ReturnType<typeof setup>;
  beforeEach(() => {
    app = setup();
  });

  it("reports health", async () => {
    const res = await app.request("/api/health");
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("sends a content security policy with the web app", async () => {
    const res = await app.request("/");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
  });

  it("accepts the Android app as origin, not other schemes", async () => {
    await signUp(app, "me@example.com");
    const signIn = (origin: string) =>
      app.request("/api/auth/sign-in/email", {
        method: "POST",
        // the Expo client sends its scheme as expo-origin; withAppOrigin turns it into the origin
        headers: { "content-type": "application/json", "expo-origin": origin },
        body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password" }),
      });
    const ok = await signIn("trackalizer://");
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get("set-cookie")!.split(";")[0]!;
    expect(cookie).toContain("session_token");

    // requests with the session cookie are checked against the trusted origins (CSRF)
    const signOut = (origin: string) =>
      app.request("/api/auth/sign-out", {
        method: "POST",
        headers: { "content-type": "application/json", "expo-origin": origin, cookie },
        body: "{}",
      });
    expect((await signOut("evil://")).status).toBe(403);
    expect((await signOut("trackalizer://")).status).toBe(200);
  });

  it("counts sign-in attempts per client address, not per forwarded header", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env, { authRateLimit: true });
    await signUp(app, "me@example.com");
    const signIn = (peer: string, forwarded: string) =>
      app.request(
        "/api/auth/sign-in/email",
        {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": forwarded },
          body: JSON.stringify({ email: "me@example.com", password: "wrong-password-123" }),
        },
        { incoming: { socket: { remoteAddress: peer } } },
      );
    // A client on the internet: its own header does not count, a new value each time changes nothing
    const statuses = [];
    for (let i = 1; i <= 4; i++) statuses.push((await signIn("203.0.113.50", `198.51.100.${i}`)).status);
    expect(statuses).toEqual([401, 401, 401, 429]);
    expect(new Set(db.select().from(loginEvent).all().map((e) => e.ipAddress))).toEqual(new Set(["203.0.113.50"]));
    // Behind a reverse proxy in the local network: the address it adds is the client
    db.delete(loginEvent).run();
    expect((await signIn("10.0.0.2", "203.0.113.5")).status).toBe(401);
    expect(db.select().from(loginEvent).all().map((e) => e.ipAddress)).toEqual(["203.0.113.5"]);
    // A proxy outside the local network counts once it is listed in TRUSTED_PROXIES
    const listed = createApp(db, { ...env, TRUSTED_PROXIES: ["198.51.100.0/24"] }).app;
    db.delete(loginEvent).run();
    await listed.request(
      "/api/auth/sign-in/email",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.6" },
        body: JSON.stringify({ email: "me@example.com", password: "wrong-password-123" }),
      },
      { incoming: { socket: { remoteAddress: "198.51.100.20" } } },
    );
    expect(db.select().from(loginEvent).all().map((e) => e.ipAddress)).toEqual(["203.0.113.6"]);
  });

  it("accepts changes with a session cookie only from the own origin or the app", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const { user: me } = (await res.json()) as { user: { id: string } };
    const post = (path: string, headers: Record<string, string>, body?: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { cookie, "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const refused = { error: "invalid_origin" };
    const token = { name: "Test", scope: "read" };
    const foreign: Record<string, string>[] = [{ origin: "https://evil.example" }, { origin: "https://sub.localhost:3000" }, { "sec-fetch-site": "same-site" }];
    for (const headers of foreign) {
      const tokens = await post("/api/tokens", headers, token);
      expect([tokens.status, await tokens.json()], JSON.stringify(headers)).toEqual([403, refused]);
      const reset = await post(`/api/users/${me.id}/two-factor/reset`, headers);
      expect([reset.status, await reset.json()], JSON.stringify(headers)).toEqual([403, refused]);
    }
    // The web app, the Android app (expo-origin) and clients that send no origin at all
    expect((await post("/api/tokens", { origin: "http://localhost:3000" }, token)).status).toBe(201);
    expect((await post("/api/tokens", { "expo-origin": "trackalizer://" }, token)).status).toBe(201);
    expect((await post("/api/tokens", { "sec-fetch-site": "same-origin" }, token)).status).toBe(201);
    expect((await post("/api/tokens", {}, token)).status).toBe(201);
    expect((await post(`/api/users/${me.id}/two-factor/reset`, { origin: "http://localhost:3000" })).status).toBe(204);
    // Reading stays possible; OAuth token requests without a cookie are not affected
    expect((await app.request("/api/tokens", { headers: { cookie, origin: "https://evil.example" } })).status).toBe(200);
    const oauth = await app.request("/api/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" },
      body: "grant_type=authorization_code&code=nope",
    });
    expect(await oauth.json()).not.toEqual(refused);
  });

  it("logs sign-in attempts of the own account", async () => {
    await signUp(app, "me@example.com");
    const signIn = (password: string, email = "me@example.com") =>
      app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          "user-agent": "Trackalizer-App/0.1.0 (Android)",
          "x-forwarded-for": "203.0.113.7, 10.0.0.1",
        },
        body: JSON.stringify({ email, password }),
      });
    expect((await signIn("wrong-password-123")).status).toBe(401);
    expect((await signIn("a-very-secure-password", "unknown@example.com")).status).toBe(401);
    const ok = await signIn("a-very-secure-password");
    const cookie = ok.headers.get("set-cookie")!.split(";")[0]!;

    const logins = (await (await app.request("/api/profile/logins", { headers: { cookie } })).json()) as LoginEventDto[];
    // newest first; the attempt for an unknown address is not logged
    expect(logins.map((l) => [l.method, l.success, l.userAgent])).toEqual([
      ["password", true, "Trackalizer-App/0.1.0 (Android)"],
      ["password", false, "Trackalizer-App/0.1.0 (Android)"],
    ]);
    // Better Auth reports 127.0.0.1 under test; in production it reads X-Forwarded-For
    expect(logins[0]!.ipAddress).toBeTruthy();
    expect((await app.request("/api/profile/logins")).status).toBe(401);
  });

  it("lists signed-in devices even when the session is older than a day, and signs one out", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const app = createApp(db, env).app;
    const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
    const first = cookieOf(await signUp(app, "me@example.com"));
    const second = cookieOf(
      await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", "user-agent": "Phone" },
        body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password" }),
      }),
    );
    // Both sessions two days old: Better Auth's own list would answer 403 SESSION_NOT_FRESH
    db.update(session).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).run();
    expect((await app.request("/api/auth/list-sessions", { headers: { cookie: first } })).status).toBe(403);

    const list = (await (await app.request("/api/profile/sessions", { headers: { cookie: first } })).json()) as SessionDto[];
    expect(list).toHaveLength(2);
    expect(JSON.stringify(list)).not.toContain("token");
    const phone = list.find((x) => x.userAgent === "Phone")!;

    expect((await app.request("/api/profile/sessions/unknown", { method: "DELETE", headers: { cookie: first } })).status).toBe(404);
    expect((await app.request(`/api/profile/sessions/${phone.id}`, { method: "DELETE", headers: { cookie: first } })).status).toBe(204);
    expect((await app.request("/api/profile/sessions", { headers: { cookie: second } })).status).toBe(401);
    expect(await (await app.request("/api/profile/sessions", { headers: { cookie: first } })).json()).toHaveLength(1);
  });

  it("offers the uploaded Android app to signed-in users", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const info = async () => (await (await app.request("/api/android", { headers: { cookie } })).json()) as AndroidAppDto;
    const upload = (body: Uint8Array) =>
      app.request("/api/android", { method: "PUT", headers: { cookie, "content-type": "application/octet-stream" }, body });

    expect((await info()).available).toBe(false);
    expect((await app.request("/api/android/download", { headers: { cookie } })).status).toBe(404);
    expect((await upload(new TextEncoder().encode("not an apk"))).status).toBe(400);

    const apk = zip("assets/app.config", JSON.stringify({ version: "0.2.0", android: { versionCode: 42, package: "app.trackalizer" } }));
    expect((await upload(apk)).status).toBe(200);
    expect(await info()).toMatchObject({
      available: true,
      size: apk.length,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      version: "0.2.0",
      versionCode: 42,
    });

    const download = await app.request("/api/android/download", { headers: { cookie } });
    expect(download.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(apk);
    expect((await app.request("/api/android/download")).status).toBe(401);

    // Unsigned: no app link for passkeys
    expect(await (await app.request("/.well-known/assetlinks.json")).json()).toEqual([]);

    // Signed: package and certificate fingerprint link the app to this domain
    const cert = Buffer.from("a stand-in for a DER certificate");
    const fingerprint = createHash("sha256").update(cert).digest("hex").toUpperCase().match(/../g)!.join(":");
    const signed = zip("assets/app.config", JSON.stringify({ version: "0.4.0", android: { versionCode: 50, package: "app.trackalizer" } }), cert);
    expect((await upload(signed)).status).toBe(200);
    expect(await info()).toMatchObject({ packageName: "app.trackalizer", certSha256: fingerprint });
    expect(await (await app.request("/.well-known/assetlinks.json")).json()).toEqual([
      {
        relation: ["delegate_permission/common.get_login_creds", "delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: "app.trackalizer", sha256_cert_fingerprints: [fingerprint] },
      },
    ]);
    expect(androidPasskeyOrigin(fingerprint)).toBe(`android:apk-key-hash:${createHash("sha256").update(cert).digest("base64url")}`);

    expect((await app.request("/api/android", { method: "DELETE", headers: { cookie } })).status).toBe(204);
    expect((await info()).available).toBe(false);
  });

  it("warns when the uploaded APK loads code updates from another server", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const upload = async (updates: object) =>
      (await (
        await app.request("/api/android", {
          method: "PUT",
          headers: { cookie, "content-type": "application/octet-stream" },
          body: zip("assets/app.config", JSON.stringify({ version: "0.4.0", android: { versionCode: 1, package: "app.trackalizer" }, updates })),
        })
      ).json()) as AndroidAppDto;
    const own = new URL(env.PUBLIC_URL).origin;

    expect(await upload({ enabled: true, url: "https://other.example.org/api/updates/manifest" })).toMatchObject({
      updatesUrl: "https://other.example.org/api/updates/manifest",
      updatesOriginMismatch: true,
    });
    expect(await upload({ enabled: true, url: `${own}/api/updates/manifest` })).toMatchObject({ updatesOriginMismatch: false });
    expect(await upload({ enabled: false })).toMatchObject({ updatesUrl: null, updatesOriginMismatch: false });
    expect((await app.request("/api/android", { method: "DELETE", headers: { cookie } })).status).toBe(204);
  });

  it("only accepts an APK of the Trackalizer package", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const upload = (body: Uint8Array) =>
      app.request("/api/android", { method: "PUT", headers: { cookie, "content-type": "application/octet-stream" }, body });
    const cert = Buffer.from("a stand-in for a DER certificate");
    for (const android of [{ versionCode: 1, package: "org.example.tracker" }, { versionCode: 1 }]) {
      const res = await upload(zip("assets/app.config", JSON.stringify({ version: "0.4.0", android }), cert));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "apk_wrong_package" });
    }
    expect(((await (await app.request("/api/android", { headers: { cookie } })).json()) as AndroidAppDto).available).toBe(false);
  });

  // Pushes ~60 MB through the app: on a CI runner busy with another job it outlasts the 5 s default
  it("refuses oversized bodies before reading them, but keeps the large uploads", async () => {
    const big = (bytes: number) => JSON.stringify({ email: "a@example.com", padding: "x".repeat(bytes) });
    const post = (path: string, body: string, headers: Record<string, string> = {}, method = "POST") =>
      app.request(path, { method, headers: { "content-type": "application/json", origin: "http://localhost:3000", ...headers }, body });
    // Public endpoints: a small limit, without credentials
    for (const path of ["/api/oauth/register", "/api/mcp", "/api/auth/sign-in/email"]) {
      const res = await post(path, big(2 * 1024 * 1024));
      expect(res.status, path).toBe(413);
      expect(await res.json()).toEqual({ error: "file_too_large" });
    }
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    // Signed-in JSON routes: the default limit
    expect((await post("/api/goals", big(16 * 1024 * 1024), { cookie }, "PUT")).status).toBe(413);
    // The two upload routes keep their own, larger limits
    const apk = zip(
      "assets/app.config",
      JSON.stringify({ android: { package: "app.trackalizer" }, padding: randomBytes(18 * 1024 * 1024).toString("base64") }),
    );
    expect(apk.length).toBeGreaterThan(16 * 1024 * 1024);
    const upload = await app.request("/api/android", { method: "PUT", headers: { cookie, "content-type": "application/octet-stream" }, body: apk });
    expect(upload.status).toBe(200);
    const mfp = await app.request("/api/import/mfp?dryRun=true", { method: "POST", headers: { cookie }, body: new Uint8Array(20 * 1024 * 1024) });
    expect(mfp.status).toBe(400);
  }, 20_000);

  it("rejects unauthenticated access to measurements", async () => {
    const res = await app.request("/api/measurements");
    expect(res.status).toBe(401);
  });

  it("allows only the first sign-up and reports it", async () => {
    const open = async () => ((await (await app.request("/api/signup")).json()) as { open: boolean }).open;
    expect(await open()).toBe(true);
    expect((await signUp(app, "first@example.com")).status).toBe(200);
    expect(await open()).toBe(false);
    expect((await signUp(app, "second@example.com")).status).toBe(403);
    expect(await (await app.request("/api/signup")).json()).toEqual({ open: false, origin: "http://localhost:3000" });
  });

  it("needs the setup code for the first account and creates only one", async () => {
    const fresh = () => {
      const db = createDb(":memory:");
      runMigrations(db);
      return { db, ...createApp(db, { ...env, SETUP_TOKEN: undefined }) };
    };
    const signUpWith = (app: ReturnType<typeof setup>, email: string, setupCode?: string) =>
      app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email, password: "a-very-secure-password", name: "Test", ...(setupCode === undefined ? {} : { setupCode }) }),
      });
    const { db, app, setupCode } = fresh();
    expect(setupCode).toMatch(/^\S{12,}$/);
    expect((await signUpWith(app, "first@example.com")).status).toBe(403);
    expect((await signUpWith(app, "first@example.com", "wrong-code-0000")).status).toBe(403);
    const ok = await signUpWith(app, "first@example.com", setupCode!);
    expect(ok.status).toBe(200);
    expect(db.select({ role: user.role }).from(user).all()).toEqual([{ role: "admin" }]);
    // The code is spent once the first account exists
    expect((await signUpWith(app, "second@example.com", setupCode!)).status).toBe(403);

    // Two sign-ups at the same time with the right code: exactly one account
    const race = fresh();
    const results = await Promise.all(["a@example.com", "b@example.com"].map((e) => signUpWith(race.app, e, race.setupCode!)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(race.db.select({ role: user.role }).from(user).all()).toEqual([{ role: "admin" }]);
    // SETUP_TOKEN sets the code
    const own = createDb(":memory:");
    runMigrations(own);
    expect(createApp(own, { ...env, SETUP_TOKEN: "my-own-setup-code-1234" }).setupCode).toBe("my-own-setup-code-1234");
  });

  it("asks for an authenticator code after the password once two-factor authentication is on", async () => {
    const origin = "http://localhost:3000";
    const cookieOf = (res: Response) =>
      res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0]!)
        .join("; ");
    const json = { "content-type": "application/json", origin };
    const post = (path: string, body: unknown, cookie = "") =>
      app.request(path, { method: "POST", headers: { ...json, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    const password = "a-very-secure-password";
    const session = cookieOf(await signUp(app, "me@example.com"));

    // Switch on: password → TOTP URI and backup codes; on only after the first code
    const enabled = await post("/api/auth/two-factor/enable", { password }, session);
    expect(enabled.status).toBe(200);
    const { totpURI, backupCodes } = (await enabled.json()) as { totpURI: string; backupCodes: string[] };
    expect(totpURI).toMatch(/^otpauth:\/\/totp\/Trackalizer:me%40example\.com\?/);
    expect(backupCodes.length).toBeGreaterThan(5);
    const secret = new URL(totpURI).searchParams.get("secret")!;
    expect((await post("/api/auth/two-factor/verify-totp", { code: totp(secret) }, session)).status).toBe(200);

    // Sign-in: the password alone gives no session, the code does
    const first = await post("/api/auth/sign-in/email", { email: "me@example.com", password });
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    const pending = cookieOf(first);
    expect((await app.request("/api/measurements", { headers: { cookie: pending } })).status).toBe(401);
    expect((await post("/api/auth/two-factor/verify-totp", { code: "000000" }, pending)).status).toBe(401);
    const verified = await post("/api/auth/two-factor/verify-totp", { code: totp(secret) }, pending);
    expect(verified.status).toBe(200);
    expect((await app.request("/api/measurements", { headers: { cookie: cookieOf(verified) } })).status).toBe(200);

    // A backup code works once
    const again = cookieOf(await post("/api/auth/sign-in/email", { email: "me@example.com", password }));
    expect((await post("/api/auth/two-factor/verify-backup-code", { code: backupCodes[0] }, again)).status).toBe(200);
    const third = cookieOf(await post("/api/auth/sign-in/email", { email: "me@example.com", password }));
    expect((await post("/api/auth/two-factor/verify-backup-code", { code: backupCodes[0] }, third)).status).toBe(401);

    // The sign-in log shows the completed sign-ins, not the half-way step
    const logins = (await (await app.request("/api/profile/logins", { headers: { cookie: cookieOf(verified) } })).json()) as LoginEventDto[];
    expect(logins.filter((l) => l.success)).toHaveLength(2);

    // The admin can switch it off for an account that lost its phone
    const users = (await (await app.request("/api/users", { headers: { cookie: cookieOf(verified) } })).json()) as UserAdminDto[];
    expect(users[0]!.twoFactor).toBe(true);
    expect((await post(`/api/users/${users[0]!.id}/two-factor/reset`, {}, cookieOf(verified))).status).toBe(204);
    expect(await (await post("/api/auth/sign-in/email", { email: "me@example.com", password })).json()).not.toHaveProperty("twoFactorRedirect");
  });

  it("ends the account's sessions when a password is set or changed; admins can delete its tokens", async () => {
    const origin = "http://localhost:3000";
    const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
    const adminHeaders = { cookie: cookieOf(await signUp(app, "admin@example.com")), "content-type": "application/json", origin };
    const post = (path: string, body: unknown, headers: Record<string, string> = adminHeaders) =>
      app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
    const signIn = async (password: string) => {
      const res = await post("/api/auth/sign-in/email", { email: "user@example.com", password }, { "content-type": "application/json", origin });
      expect(res.status).toBe(200);
      return { cookie: cookieOf(res), "content-type": "application/json", origin };
    };
    const status = async (headers: Record<string, string>) => (await app.request("/api/measurements", { headers })).status;
    const created = await post("/api/auth/admin/create-user", { email: "user@example.com", password: "another-secure-password", name: "User" });
    const userId = ((await created.json()) as { user: { id: string } }).user.id;

    // The admin sets a new password: the account's sessions end
    const before = await signIn("another-secure-password");
    expect((await post("/api/auth/admin/set-user-password", { userId, newPassword: "a-brand-new-password" })).status).toBe(200);
    expect(await status(before)).toBe(401);

    // The user changes the password without asking for it: the other sessions end anyway, the
    // current one goes on with the new cookie
    const phone = await signIn("a-brand-new-password");
    const laptop = await signIn("a-brand-new-password");
    const changed = await post("/api/auth/change-password", { currentPassword: "a-brand-new-password", newPassword: "yet-another-password" }, laptop);
    expect(changed.status).toBe(200);
    expect(await status(phone)).toBe(401);
    const current = changed.headers.get("set-cookie") ? { ...laptop, cookie: cookieOf(changed) } : laptop;
    expect(await status(current)).toBe(200);

    // API tokens and OAuth grants of the account: only admins delete them
    expect((await post("/api/tokens", { name: "Laptop", scope: "read" }, current)).status).toBe(201);
    const removeTokens = (headers: Record<string, string>) => app.request(`/api/users/${userId}/tokens`, { method: "DELETE", headers });
    expect((await removeTokens(current)).status).toBe(403);
    expect((await removeTokens(adminHeaders)).status).toBe(204);
    expect(await status(current)).toBe(401);
    expect(await (await app.request("/api/tokens", { headers: await signIn("yet-another-password") })).json()).toEqual([]);
  });

  it("leaves no other way into an account after a reset that also deletes its access", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env);
    const origin = "http://localhost:3000";
    const cookiesOf = (res: Response) =>
      res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0]!)
        .join("; ");
    const as = (cookie: string) => ({ cookie, "content-type": "application/json", origin });
    const post = (path: string, body: unknown, headers: Record<string, string>) => app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
    const signIn = (password: string) => post("/api/auth/sign-in/email", { email: "user@example.com", password }, as(""));
    const status = async (path: string, headers: Record<string, string> = {}) => (await app.request(path, { headers })).status;
    const oldPassword = "another-secure-password";

    const admin = as(cookiesOf(await signUp(app, "admin@example.com")));
    const created = await post("/api/auth/admin/create-user", { email: "user@example.com", password: oldPassword, name: "User" }, admin);
    const userId = ((await created.json()) as { user: { id: string } }).user.id;
    const adminId = db.select().from(user).all().find((u) => u.id !== userId)!.id;
    const member = as(cookiesOf(await signIn(oldPassword)));

    // Both accounts have every kind of access
    db.insert(oauthClient).values({ id: "client", name: "Example app", redirectUris: "[]", authMethod: "none" }).run();
    const feeds: string[] = [];
    for (const [id, headers] of [[adminId, admin], [userId, member]] as const) {
      expect((await post("/api/tokens", { name: "Laptop", scope: "read" }, headers)).status).toBe(201);
      feeds.push(new URL(((await (await post("/api/calendar/feed", {}, headers)).json()) as { url: string }).url).pathname);
      db.insert(apiToken).values({ userId: id, name: "Example app", tokenHash: `access-${id}`, hint: "", scope: "read", clientId: "client" }).run();
      db.insert(oauthCode)
        .values({ codeHash: `code-${id}`, clientId: "client", userId: id, redirectUri: "https://app.example.com/cb", codeChallenge: "x", scope: "read", expiresAt: new Date(Date.now() + 60_000) })
        .run();
      db.insert(passkey).values({ id: `passkey-${id}`, userId: id, publicKey: "x", credentialID: `credential-${id}`, counter: 0, deviceType: "singleDevice", backedUp: false }).run();
    }
    expect(await Promise.all(feeds.map((f) => status(f)))).toEqual([200, 200]);
    // A sign-in with the old password that still waits for its second factor
    const enabled = (await (await post("/api/auth/two-factor/enable", { password: oldPassword }, member)).json()) as { totpURI: string };
    const secret = new URL(enabled.totpURI).searchParams.get("secret")!;
    expect((await post("/api/auth/two-factor/verify-totp", { code: totp(secret) }, member)).status).toBe(200);
    const pending = as(cookiesOf(await signIn(oldPassword)));
    expect(db.select().from(verification).all().some((v) => v.value === userId)).toBe(true);

    // As the web client does it: the password first, then the rest; a session opened in between ends too
    expect((await post("/api/auth/admin/set-user-password", { userId, newPassword: "a-brand-new-password" }, admin)).status).toBe(200);
    db.insert(session).values({ id: "between", token: "between", userId, expiresAt: new Date(Date.now() + 3_600_000) }).run();
    expect((await app.request(`/api/users/${userId}/tokens`, { method: "DELETE", headers: admin })).status).toBe(204);

    for (const table of [apiToken, oauthCode, passkey, session]) {
      expect(new Set(db.select({ userId: table.userId }).from(table).all().map((r) => r.userId))).toEqual(new Set([adminId]));
    }
    expect(await Promise.all(feeds.map((f) => status(f)))).toEqual([200, 404]);
    expect((await post("/api/auth/two-factor/verify-totp", { code: totp(secret) }, pending)).status).toBe(401);
    expect(await status("/api/measurements", member)).toBe(401);
    // The admin's own access goes on, and the new password works (with the second factor)
    expect(await status("/api/measurements", admin)).toBe(200);
    expect(await (await signIn("a-brand-new-password")).json()).toMatchObject({ twoFactorRedirect: true });
  });

  it("keeps the password minimum for created accounts and at least one admin", async () => {
    const origin = "http://localhost:3000";
    const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
    const signedUp = await signUp(app, "admin@example.com");
    const adminId = ((await signedUp.clone().json()) as { user: { id: string } }).user.id;
    const admin = { cookie: cookieOf(signedUp), "content-type": "application/json", origin };
    const post = (path: string, body: unknown, headers: Record<string, string> = admin) =>
      app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
    const answer = async (res: Response) => [res.status, ((await res.json()) as { code?: string }).code];

    expect(await answer(await post("/api/auth/admin/create-user", { email: "short@example.com", password: "elevenchars", name: "Short" }))).toEqual([
      400,
      "PASSWORD_TOO_SHORT",
    ]);
    // The only admin cannot demote or disable themselves
    for (const [path, body] of [
      ["/api/auth/admin/set-role", { userId: adminId, role: "user" }],
      ["/api/auth/admin/update-user", { userId: adminId, data: { role: "user" } }],
      ["/api/auth/admin/ban-user", { userId: adminId }],
    ] as const) {
      expect(await answer(await post(path, body)), path).toEqual([400, "LAST_ADMIN"]);
    }
    // With a second admin the first one may step down
    const created = await post("/api/auth/admin/create-user", { email: "second@example.com", password: "another-secure-password", name: "Second", role: "admin" });
    expect(created.status).toBe(200);
    // Accounts are disabled, not deleted: other accounts' stock and prices hang on their foods
    const secondId = ((await created.json()) as { user: { id: string } }).user.id;
    expect((await post("/api/auth/admin/remove-user", { userId: secondId })).status).toBe(404);
    expect(((await (await app.request("/api/users", { headers: admin })).json()) as UserAdminDto[]).map((u) => u.id)).toContain(secondId);
    expect((await post("/api/auth/admin/set-role", { userId: adminId, role: "user" })).status).toBe(200);
  });

  it("keeps the last admin active whatever value disables the account", async () => {
    const origin = "http://localhost:3000";
    const signedUp = await signUp(app, "admin@example.com");
    const adminId = ((await signedUp.clone().json()) as { user: { id: string } }).user.id;
    const admin = { cookie: signedUp.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin };
    const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: admin, body: JSON.stringify(body) });
    const answer = async (res: Response) => [res.status, ((await res.json()) as { code?: string }).code];
    const active = async () => ((await (await app.request("/api/users", { headers: admin })).json()) as UserAdminDto[])[0]!.banned === false;

    for (const banned of [true, 1, "true", "false"]) {
      expect(await answer(await post("/api/auth/admin/update-user", { userId: adminId, data: { banned } })), String(banned)).toEqual([400, "LAST_ADMIN"]);
      expect(await active(), String(banned)).toBe(true);
    }
    for (const role of [5, { 0: "admin" }, null]) {
      expect(await answer(await post("/api/auth/admin/update-user", { userId: adminId, data: { role } })), JSON.stringify(role)).toEqual([400, "LAST_ADMIN"]);
    }
    // With a second admin the same request goes through
    expect((await post("/api/auth/admin/create-user", { email: "second@example.com", password: "another-secure-password", name: "Second", role: "admin" })).status).toBe(200);
    expect((await post("/api/auth/admin/update-user", { userId: adminId, data: { banned: 1 } })).status).toBe(200);
  });

  it("makes the first account admin; admins manage further accounts and the system", async () => {
    const origin = "http://localhost:3000";
    const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;
    const adminHeaders = { cookie: cookieOf(await signUp(app, "admin@example.com")), "content-type": "application/json", origin };
    const post = (path: string, body: unknown, headers: Record<string, string> = adminHeaders) =>
      app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
    const signIn = (email: string, password: string) =>
      post("/api/auth/sign-in/email", { email, password }, { "content-type": "application/json", origin });

    // The admin creates a second account; it is a plain user
    const created = await post("/api/auth/admin/create-user", { email: "user@example.com", password: "another-secure-password", name: "User" });
    expect(created.status).toBe(200);
    const userId = ((await created.json()) as { user: { id: string } }).user.id;
    const userLogin = await signIn("user@example.com", "another-secure-password");
    expect(userLogin.status).toBe(200);
    const userHeaders = { cookie: cookieOf(userLogin), "content-type": "application/json", origin };

    const users = (await (await app.request("/api/users", { headers: adminHeaders })).json()) as UserAdminDto[];
    expect(users.map((u) => [u.email, u.role, u.banned])).toEqual([
      ["admin@example.com", "admin", false],
      ["user@example.com", "user", false],
    ]);
    expect(users[1]!.lastSignInAt).not.toBeNull();

    // System routes are for admins only; the user's own data stays reachable
    expect((await app.request("/api/users", { headers: userHeaders })).status).toBe(403);
    expect((await app.request("/api/backups", { headers: userHeaders })).status).toBe(403);
    expect((await app.request("/api/mcp/settings", { method: "PUT", headers: userHeaders, body: JSON.stringify({ access: "any" }) })).status).toBe(403);
    expect((await app.request("/api/android", { method: "DELETE", headers: userHeaders })).status).toBe(403);
    expect((await app.request("/api/measurements", { headers: userHeaders })).status).toBe(200);
    expect((await post("/api/auth/admin/create-user", { email: "x@example.com", password: "another-secure-password", name: "X" }, userHeaders)).status).toBe(403);

    // A new password set by the admin works, the old one no longer
    expect((await post("/api/auth/admin/set-user-password", { userId, newPassword: "a-brand-new-password" })).status).toBe(200);
    expect((await signIn("user@example.com", "another-secure-password")).status).toBe(401);
    expect((await signIn("user@example.com", "a-brand-new-password")).status).toBe(200);

    // A disabled account cannot sign in until enabled again
    expect((await post("/api/auth/admin/ban-user", { userId })).status).toBe(200);
    const banned = await signIn("user@example.com", "a-brand-new-password");
    expect(banned.status).toBe(403);
    expect(((await banned.json()) as { code: string }).code).toBe("BANNED_USER");
    expect((await post("/api/auth/admin/unban-user", { userId })).status).toBe(200);
    expect((await signIn("user@example.com", "a-brand-new-password")).status).toBe(200);

    // Signing in as another user is not offered
    expect((await post("/api/auth/admin/impersonate-user", { userId })).status).toBe(404);
  });

  it("stores the app areas per user", async () => {
    const res = await signUp(app, "me@example.com");
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const get = async () => (await (await app.request("/api/profile/areas", { headers })).json()) as unknown[];
    expect(await get()).toEqual([
      { area: "nutrition", enabled: true, pinned: true },
      { area: "body", enabled: true, pinned: true },
      { area: "activity", enabled: true, pinned: true },
      { area: "calendar", enabled: true, pinned: false },
      { area: "contacts", enabled: true, pinned: false },
      { area: "ledgers", enabled: true, pinned: false },
      { area: "shopping", enabled: true, pinned: false },
      { area: "vehicles", enabled: true, pinned: false },
      { area: "inventory", enabled: true, pinned: false },
      { area: "budget", enabled: true, pinned: false },
      { area: "insights", enabled: true, pinned: false },
    ]);
    const put = (body: unknown) => app.request("/api/profile/areas", { method: "PUT", headers, body: JSON.stringify(body) });
    const saved = await put([
      { area: "body", enabled: true, pinned: true },
      { area: "nutrition", enabled: true, pinned: false },
    ]);
    expect(saved.status).toBe(200);
    expect((await get())[0]).toEqual({ area: "body", enabled: true, pinned: true });
    expect((await put([{ area: "body", enabled: true, pinned: true }, { area: "body", enabled: false, pinned: false }])).status).toBe(400);
  });

  it("stores and lists measurements for the signed-in user", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const headers = { cookie, "content-type": "application/json" };

    const created = await app.request("/api/measurements", {
      method: "POST",
      headers,
      body: JSON.stringify({ metric: "body.weight", value: 82.4 }),
    });
    expect(created.status).toBe(201);

    const invalid = await app.request("/api/measurements", {
      method: "POST",
      headers,
      body: JSON.stringify({ metric: "body.weight", value: 2 }),
    });
    expect(invalid.status).toBe(400);
    const body = (await invalid.json()) as { error: string; issues: { message: string; params: unknown }[] };
    expect(body.error).toBe("invalid_input");
    expect(body.issues[0]).toMatchObject({ message: "out_of_range", params: { min: 20, max: 400 } });

    const list = await app.request("/api/measurements?metric=body.weight", { headers });
    const items = (await list.json()) as Array<Record<string, unknown>>;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ metric: "body.weight", value: 82.4, unit: "kg" });

    const batch = (values: unknown) =>
      app.request("/api/measurements/batch", {
        method: "POST",
        headers,
        body: JSON.stringify({ measuredAt: "2026-11-08T09:57:00+01:00", values }),
      });
    const saved = await batch([
      { metric: "body.weight", value: 92.3 },
      { metric: "body.skeletal_muscle_mass", value: 35.3 },
      { metric: "vitals.heart_rate", value: 100 },
    ]);
    expect(saved.status).toBe(201);
    const rows = (await saved.json()) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({ metric: "body.skeletal_muscle_mass", unit: "kg", measuredAt: "2026-11-08T08:57:00.000Z" });
    expect((await batch([{ metric: "body.weight", value: 92 }, { metric: "body.weight", value: 93 }])).status).toBe(400);
    const outOfRange = await batch([{ metric: "body.weight", value: 92 }, { metric: "body.fat_percentage", value: 95 }]);
    expect(((await outOfRange.json()) as { issues: { params: unknown }[] }).issues[0]).toMatchObject({
      params: { metric: "body.fat_percentage", min: 1, max: 80 },
    });
    expect(await (await app.request("/api/measurements", { headers })).json()).toHaveLength(4);

    // The same weighing again is a duplicate unless it replaces the old values
    const again = await batch([{ metric: "body.weight", value: 92.1 }]);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "measurement_exists" });
    const replaced = await app.request("/api/measurements/batch", {
      method: "POST",
      headers,
      body: JSON.stringify({ measuredAt: "2026-11-08T08:57:00Z", replace: true, values: [{ metric: "body.weight", value: 92.1 }] }),
    });
    expect(replaced.status).toBe(201);
    const all = (await (await app.request("/api/measurements", { headers })).json()) as Array<{ metric: string; value: number }>;
    expect(all).toHaveLength(4);
    expect(all.filter((m) => m.metric === "body.weight").map((m) => m.value)).toContain(92.1);
    expect(all.find((m) => m.metric === "body.skeletal_muscle_mass")).toBeDefined();
  });

  it("syncs device values by external id", async () => {
    const res = await signUp(app, "sync@example.com");
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const sync = (values: unknown) =>
      app.request("/api/measurements/sync", { method: "POST", headers, body: JSON.stringify({ connector: "health_connect", values }) });
    const status = async () => (await (await app.request("/api/measurements/sync/health_connect", { headers })).json()) as { lastSyncAt: string | null };

    expect(await status()).toEqual({ lastSyncAt: null });
    const day = (metric: string, value: number, date: string) => ({ metric, value, measuredAt: `${date}T00:00:00+01:00`, externalId: `${metric}:${date}` });
    const first = await sync([day("activity.steps", 4000, "2026-11-07"), day("activity.steps", 1200, "2026-11-08"), day("sleep.duration", 420, "2026-11-08")]);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ created: 3, updated: 0, unchanged: 0 });

    // today's steps grew, yesterday stays
    const second = (await (await sync([day("activity.steps", 4000, "2026-11-07"), day("activity.steps", 6500, "2026-11-08")])).json()) as {
      created: number;
      updated: number;
      unchanged: number;
    };
    expect(second).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
    expect((await status()).lastSyncAt).not.toBeNull();

    const steps = (await (await app.request("/api/measurements?metric=activity.steps", { headers })).json()) as Array<{ value: number; source: string }>;
    expect(steps.map((s) => [s.value, s.source])).toEqual([
      [6500, "Health Connect"],
      [4000, "Health Connect"],
    ]);
    expect((await sync([day("activity.steps", 999999, "2026-11-08")])).status).toBe(400);
    const list = async (q: string) => (await app.request(`/api/measurements?${q}`, { headers })).json() as Promise<Array<{ metric: string }>>;
    expect(new Set((await list("categories=activity,sleep")).map((m) => m.metric))).toEqual(new Set(["activity.steps", "sleep.duration"]));
    expect(await list("categories=body")).toEqual([]);
    expect((await app.request("/api/measurements?categories=money", { headers })).status).toBe(400);
    expect((await app.request("/api/measurements/sync/polar", { headers })).status).toBe(404);
  });

  it("creates, lists and downloads backups", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;

    const created = await app.request("/api/backups", { method: "POST", headers: { cookie } });
    expect(created.status).toBe(201);
    const { file } = (await created.json()) as { file: string };

    const overview = (await (await app.request("/api/backups", { headers: { cookie } })).json()) as {
      backups: { name: string }[];
      settings: { time: string };
    };
    expect(overview.backups.map((b) => b.name)).toContain(file);
    expect(overview.settings.time).toBe("02:30");

    const download = await app.request(`/api/backups/${file}/download`, { headers: { cookie } });
    expect(download.status).toBe(200);
    expect(download.headers.get("content-type")).toBe("application/gzip");

    const invalid = await app.request("/api/backups/settings", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ enabled: true, time: "25:00", keep: 14 }),
    });
    expect(invalid.status).toBe(400);
  });

  it("stores, serves and removes the profile photo", async () => {
    const res = await signUp(app, "me@example.com");
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const photo = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);

    expect((await app.request("/api/profile/photo", { headers: { cookie } })).status).toBe(404);
    const bad = await app.request("/api/profile/photo", {
      method: "PUT",
      headers: { cookie, "content-type": "text/plain" },
      body: photo,
    });
    expect(bad.status).toBe(400);
    const tooLarge = await app.request("/api/profile/photo", {
      method: "PUT",
      headers: { cookie, "content-type": "image/webp" },
      body: new Uint8Array(400 * 1024),
    });
    expect(tooLarge.status).toBe(413);

    const put = await app.request("/api/profile/photo", {
      method: "PUT",
      headers: { cookie, "content-type": "image/webp" },
      body: photo,
    });
    const { image } = (await put.json()) as { image: string };
    expect(image).toMatch(/^\/api\/profile\/photo\?v=\d+$/);

    const session = (await (await app.request("/api/auth/get-session", { headers: { cookie } })).json()) as {
      user: { image: string };
    };
    expect(session.user.image).toBe(image);

    const served = await app.request(image, { headers: { cookie } });
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(photo);

    expect((await app.request("/api/profile/photo", { method: "DELETE", headers: { cookie } })).status).toBe(204);
    expect((await app.request("/api/profile/photo", { headers: { cookie } })).status).toBe(404);
  });
});
