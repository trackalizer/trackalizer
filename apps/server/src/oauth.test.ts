import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiToken, createDb, runMigrations, type Db } from "@trackalizer/db";
import type { ApiTokenDto, McpLogEntryDto, OAuthRequestDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { isAllowedRedirect } from "./oauth.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  APP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-app-")),
  PUBLIC_URL: "https://track.example.org",
});
const origin = "https://track.example.org";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "a-long-enough-code-verifier-for-pkce-0123456789-abcdefghijklmnop";
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
/** claude.ai calls from the internet */
const outside = { incoming: { socket: { remoteAddress: "203.0.113.7" } } };

describe("isAllowedRedirect", () => {
  it("allows https, loopback http and app schemes", () => {
    for (const u of [REDIRECT, "http://localhost:6274/callback", "http://127.0.0.1:33418/cb", "com.example.app:/oauth"]) expect(isAllowedRedirect(u), u).toBe(true);
    for (const u of ["http://evil.example/cb", "javascript:alert(1)", "https://a.example/cb#x", "data:text/html,x", "not a url"]) expect(isAllowedRedirect(u), u).toBe(false);
  });
});

describe("oauth for MCP clients", () => {
  let app: ReturnType<typeof createApp>["app"];
  let db: Db;
  let cookie: string;

  beforeEach(async () => {
    db = createDb(":memory:");
    runMigrations(db);
    app = createApp(db, env).app;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }),
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    // claude.ai reaches the server from the internet
    await app.request("/api/mcp/settings", { method: "PUT", headers: { "content-type": "application/json", origin, cookie }, body: JSON.stringify({ access: "any" }) });
  });

  const session = (method = "GET", body?: unknown) =>
    ({ method, headers: { "content-type": "application/json", origin, cookie }, body: body && JSON.stringify(body) }) as RequestInit;
  const form = (body: Record<string, string>, headers: Record<string, string> = {}) =>
    ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(body).toString() }) as RequestInit;
  const mcp = (token: string | null) =>
    app.request(
      "/api/mcp",
      {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      },
      outside,
    );

  async function register(body: Record<string, unknown> = { client_name: "Claude", redirect_uris: [REDIRECT] }) {
    const res = await app.request("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as { client_id: string; client_secret?: string; error?: string } };
  }

  const query = (clientId: string, extra: Record<string, string> = {}) => ({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    state: "xyz",
    resource: `${origin}/api/mcp`,
    ...extra,
  });

  async function authorize(clientId: string, grant: "read" | "write" = "read", approve = true) {
    const res = await app.request("/api/oauth/authorize", session("POST", { ...query(clientId), approve, grant }));
    expect(res.status).toBe(200);
    return new URL(((await res.json()) as { redirect: string }).redirect);
  }

  async function tokens(clientId: string, code: string, verifier = VERIFIER) {
    const res = await app.request("/api/oauth/token", form({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: REDIRECT, client_id: clientId }));
    return { status: res.status, body: (await res.json()) as { access_token: string; refresh_token: string; expires_in: number; scope: string; error?: string } };
  }

  it("is found from the MCP endpoint's 401: resource and authorization server metadata", async () => {
    const res = await mcp(null);
    expect(res.status).toBe(401);
    const challenge = res.headers.get("www-authenticate")!;
    const metaUrl = /resource_metadata="([^"]+)"/.exec(challenge)![1]!;
    expect(metaUrl).toBe(`${origin}/.well-known/oauth-protected-resource/api/mcp`);
    const resource = (await (await app.request(new URL(metaUrl).pathname)).json()) as { resource: string; authorization_servers: string[] };
    expect(resource).toMatchObject({ resource: `${origin}/api/mcp`, authorization_servers: [origin] });
    const server = (await (await app.request("/.well-known/oauth-authorization-server")).json()) as Record<string, unknown>;
    expect(server).toMatchObject({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      code_challenge_methods_supported: ["S256"],
    });
    // A client without a token does not count towards blocking
    const log = (await (await app.request("/api/mcp/settings/log", session())).json()) as { entries: McpLogEntryDto[] };
    expect(log.entries[0]).toMatchObject({ outcome: "no_token" });
  });

  it("registers a client, asks the user and hands out tokens that work at /api/mcp", async () => {
    expect((await register({ redirect_uris: ["http://evil.example/cb"] })).status).toBe(400);
    const { status, body: client } = await register();
    expect(status).toBe(201);

    // Consent page: needs the session, shows the client and where the browser returns to
    expect((await app.request(`/api/oauth/authorize?${new URLSearchParams(query(client.client_id))}`)).status).toBe(401);
    const info = (await (await app.request(`/api/oauth/authorize?${new URLSearchParams(query(client.client_id, { scope: "read write" }))}`, session())).json()) as OAuthRequestDto;
    expect(info).toEqual({ clientName: "Claude", returnTo: { kind: "web", host: "claude.ai" }, requested: "write", existing: false });
    // An unregistered redirect URI or another resource is refused on the page (never redirected to)
    expect((await app.request(`/api/oauth/authorize?${new URLSearchParams(query(client.client_id, { redirect_uri: "https://evil.example/cb" }))}`, session())).status).toBe(400);
    expect((await app.request(`/api/oauth/authorize?${new URLSearchParams(query(client.client_id, { resource: "https://other.example/mcp" }))}`, session())).status).toBe(400);

    // Denied: back with access_denied
    expect(Object.fromEntries((await authorize(client.client_id, "read", false)).searchParams)).toMatchObject({ error: "access_denied", state: "xyz" });

    const back = await authorize(client.client_id, "read");
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("xyz");
    const code = back.searchParams.get("code")!;
    // PKCE: a wrong verifier fails – and the code is spent
    expect((await tokens(client.client_id, code, "x".repeat(50))).body.error).toBe("invalid_grant");
    expect((await tokens(client.client_id, code)).body.error).toBe("invalid_grant");

    const fresh = (await authorize(client.client_id, "read")).searchParams.get("code")!;
    const issued = await tokens(client.client_id, fresh);
    expect(issued.status).toBe(200);
    expect(issued.body).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "read" });
    expect(issued.body.access_token).toMatch(/^trk_oa_/);
    expect((await mcp(issued.body.access_token)).status).toBe(200);

    // Listed with the personal tokens, as OAuth access named after the client
    const list = (await (await app.request("/api/tokens", session())).json()) as ApiTokenDto[];
    expect(list).toEqual([expect.objectContaining({ name: "Claude", kind: "oauth", scope: "read" })]);

    // Expired: 401 "expired" with invalid_token (not counted as a wrong token); the refresh token renews it
    db.update(apiToken).set({ expiresAt: new Date(Date.now() - 1000) }).run();
    const expired = await mcp(issued.body.access_token);
    expect(expired.status).toBe(401);
    expect(expired.headers.get("www-authenticate")).toContain('error="invalid_token"');
    const refreshed = await app.request("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: issued.body.refresh_token, client_id: client.client_id }));
    const renewed = (await refreshed.json()) as { access_token: string; refresh_token: string };
    expect((await mcp(renewed.access_token)).status).toBe(200);
    // The old refresh token is spent
    expect((await app.request("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: issued.body.refresh_token, client_id: client.client_id }))).status).toBe(400);

    // Signing in again keeps one entry (with the newly chosen rights)
    const again = (await authorize(client.client_id, "write")).searchParams.get("code")!;
    const second = await tokens(client.client_id, again);
    expect(second.body.scope).toBe("write");
    const after = (await (await app.request("/api/tokens", session())).json()) as ApiTokenDto[];
    expect(after).toEqual([expect.objectContaining({ kind: "oauth", scope: "write" })]);

    // Deleting the entry ends the access, refresh included
    expect((await app.request(`/api/tokens/${after[0]!.id}`, session("DELETE"))).status).toBe(204);
    expect((await mcp(second.body.access_token)).status).toBe(401);
    expect((await app.request("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: second.body.refresh_token, client_id: client.client_id }))).status).toBe(400);
  });

  it("registers clients only while MCP is open to everyone and makes room by dropping the oldest unused one", async () => {
    for (const access of ["off", "local"]) {
      await app.request("/api/mcp/settings", session("PUT", { access }));
      expect((await register()).status, access).toBe(403);
    }
    await app.request("/api/mcp/settings", session("PUT", { access: "any" }));
    const first = (await register()).body.client_id;
    for (let i = 1; i < 100; i++) expect((await register()).status).toBe(201);
    // The 101st waits too; the oldest unused client is gone instead
    expect((await register()).status).toBe(201);
    const oldest = await app.request("/api/oauth/authorize?" + new URLSearchParams(query(first)), session());
    expect(oldest.status).toBe(400);
  });

  it("answers a malformed Basic header with invalid_client", async () => {
    // "%%%" (no colon) and "%:x" (a broken escape in the client id)
    for (const basic of ["JSUl", "JTp4"]) {
      const res = await app.request("/api/oauth/token", form({ grant_type: "authorization_code", code: "x" }, { authorization: `Basic ${basic}` }));
      expect(res.status, basic).toBe(401);
      expect(await res.json()).toMatchObject({ error: "invalid_client" });
    }
  });

  it("ends the grant when a rotated refresh token comes back", async () => {
    const { body: client } = await register();
    const issued = await tokens(client.client_id, (await authorize(client.client_id)).searchParams.get("code")!);
    const refresh = (token: string) => app.request("/api/oauth/token", form({ grant_type: "refresh_token", refresh_token: token, client_id: client.client_id }));
    const renewed = (await (await refresh(issued.body.refresh_token)).json()) as { access_token: string; refresh_token: string };
    // The old refresh token again: someone else has a copy, so the access ends for both
    expect((await refresh(issued.body.refresh_token)).status).toBe(400);
    expect((await refresh(renewed.refresh_token)).status).toBe(400);
    expect((await mcp(renewed.access_token)).status).toBe(401);
  });

  it("checks the secret of confidential clients and revokes on request", async () => {
    const { body: client } = await register({ client_name: "ChatGPT", redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_basic" });
    expect(client.client_secret).toBeTruthy();
    const code = (await authorize(client.client_id)).searchParams.get("code")!;
    const basic = (secret: string) => ({ authorization: `Basic ${Buffer.from(`${client.client_id}:${secret}`).toString("base64")}` });
    const wrong = await app.request("/api/oauth/token", form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: REDIRECT }, basic("nope")));
    expect(wrong.status).toBe(401);
    const code2 = (await authorize(client.client_id)).searchParams.get("code")!;
    const res = await app.request("/api/oauth/token", form({ grant_type: "authorization_code", code: code2, code_verifier: VERIFIER, redirect_uri: REDIRECT }, basic(client.client_secret!)));
    expect(res.status).toBe(200);
    const { access_token } = (await res.json()) as { access_token: string };
    expect((await mcp(access_token)).status).toBe(200);
    expect((await app.request("/api/oauth/revoke", form({ token: access_token }, basic(client.client_secret!)))).status).toBe(200);
    expect((await mcp(access_token)).status).toBe(401);
  });
});
