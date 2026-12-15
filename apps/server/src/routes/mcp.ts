import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Db } from "@trackalizer/db";
import { createApiTokenSchema, mcpSettingsSchema, updateApiTokenSchema, type McpLogOutcome, type McpSettings, type McpSettingsDto } from "@trackalizer/shared";
import { Hono } from "hono";
import { createMcpServer, type InternalGet, type InternalInit } from "../mcp.ts";
import { requireAdmin, requireUser } from "../middleware.ts";
import { adminMcpLog, blockedUntil, describeRequest, ownMcpLog, recentlyLogged, writeMcpLog } from "../mcpLog.ts";
import { clientAddress, isAllowedAddress, isLocalAddress, isTrustedAddress } from "../network.ts";
import { getSetting, setSetting } from "../settings.ts";
import type { OAuthUrls } from "../oauth.ts";
import { createToken, deleteToken, listTokens, updateToken, verifyToken, type TokenAuth } from "../tokens.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

const DEFAULT_SETTINGS: McpSettings = { access: "local", allowlist: [] };
/** Log entries a page shows. */
const LOG_LIMIT = 200;

export function loadMcpSettings(db: Db): McpSettings {
  const parsed = mcpSettingsSchema.safeParse(getSetting(db, "mcp"));
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

/** Personal API tokens (Profile → API tokens); only with a browser or app session. */
export const tokenRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(listTokens(c.get("db"), c.get("user")!.id)))
  .post("/", zodValidator("json", createApiTokenSchema), (c) =>
    c.json(createToken(c.get("db"), c.get("user")!.id, c.req.valid("json")), 201),
  )
  // Rights of an existing token (read ↔ write) without a new token
  .patch("/:id", zodValidator("json", updateApiTokenSchema), (c) => {
    const token = updateToken(c.get("db"), c.get("user")!.id, c.req.param("id"), c.req.valid("json"));
    return token ? c.json(token) : c.json({ error: "not_found" }, 404);
  })
  .delete("/:id", (c) =>
    deleteToken(c.get("db"), c.get("user")!.id, c.req.param("id")) ? c.body(null, 204) : c.json({ error: "not_found" }, 404),
  )
  // Requests made with the own tokens (Profile → API tokens)
  .get("/log", (c) => c.json(ownMcpLog(c.get("db"), c.get("user")!.id, LOG_LIMIT)));

const settingsDto = (settings: McpSettings, ip: string | null): McpSettingsDto => ({
  ...settings,
  clientIp: ip,
  clientLocal: isLocalAddress(ip),
  clientAllowed: isAllowedAddress(ip, settings.allowlist),
});

/** Instance setting: who may reach the MCP endpoint (System → Connections → MCP; changing it: admins). */
export const mcpSettingRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => {
    const settings = loadMcpSettings(c.get("db"));
    const dto = settingsDto(settings, clientAddress(c));
    // The allowlist is the admins' business; others only learn whether their own address may connect
    return c.json(c.get("user")!.role === "admin" ? dto : { ...dto, allowlist: [] });
  })
  .put("/", requireAdmin, zodValidator("json", mcpSettingsSchema), (c) => {
    setSetting(c.get("db"), "mcp", c.req.valid("json"));
    return c.json(settingsDto(c.req.valid("json"), clientAddress(c)));
  })
  // All requests (?refused=1: only refused ones) and the blocked addresses (System → Connections → MCP)
  .get("/log", requireAdmin, (c) => {
    const db = c.get("db");
    return c.json(adminMcpLog(db, LOG_LIMIT, c.req.query("refused") === "1", loadMcpSettings(db).allowlist));
  });

/**
 * The MCP endpoint (Streamable HTTP, `/api/mcp`). Checks the access setting and the bearer
 * token, then serves the request with a server bound to the token. Read tools answer through
 * the regular API routes (`get`), so they return exactly what the app sees.
 */
export function mcpEndpoint(db: Db, urls: OAuthUrls, get: (path: string, auth: TokenAuth, init?: InternalInit) => ReturnType<InternalGet>) {
  // Where a client finds out how to sign in (OAuth discovery, RFC 9728)
  const challenge = `Bearer realm="trackalizer", resource_metadata="${urls.issuer}/.well-known/oauth-protected-resource/api/mcp"`;
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const auth = authInfo!.extra!.auth as TokenAuth;
      return createMcpServer(db, auth, (path, init) => get(path, auth, init), "1.0.0");
    },
    { onerror: (error) => console.error("MCP:", error.message) },
  );

  return new Hono<AppEnv>().all("/", async (c) => {
    const started = Date.now();
    const { access, allowlist } = loadMcpSettings(db);
    const ip = clientAddress(c);
    const userAgent = c.req.header("user-agent") ?? null;
    // Refused requests are logged with the HTTP method only; the body is read once the token is known
    let request: ReturnType<typeof describeRequest> = describeRequest(c.req.method, null);
    const log = (outcome: McpLogOutcome, status: number, auth?: TokenAuth) =>
      writeMcpLog(db, {
        ...request,
        ip,
        userAgent,
        outcome,
        status,
        durationMs: Date.now() - started,
        tokenId: auth?.tokenId ?? null,
        tokenName: auth?.tokenName ?? null,
        userId: auth?.user.id ?? null,
      });

    // Refusals before the token check are logged once a minute per address and outcome
    const logRefused = (outcome: McpLogOutcome, status: number) => {
      if (!recentlyLogged(db, ip, outcome)) log(outcome, status);
    };
    if (access === "off") {
      logRefused("disabled", 403);
      return c.json({ error: "mcp_disabled" }, 403);
    }
    if (access === "local" && !isTrustedAddress(ip, allowlist)) {
      logRefused("not_local", 403);
      return c.json({ error: "mcp_not_local" }, 403);
    }
    // Too many unknown tokens from this address: refused for a while (logged once a minute)
    const until = blockedUntil(db, ip, allowlist);
    if (until) {
      logRefused("blocked", 429);
      c.header("Retry-After", String(Math.ceil((until.getTime() - Date.now()) / 1000)));
      return c.json({ error: "mcp_blocked" }, 429);
    }

    const header = c.req.header("authorization") ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
    const auth = token ? verifyToken(db, token, ip) : null;
    if (!auth || auth === "expired") {
      // Only unknown tokens count towards blocking; no token or an expired one is a client signing in or renewing
      if (!token) logRefused("no_token", 401);
      else log(auth === "expired" ? "expired" : "unauthorized", 401);
      c.header("WWW-Authenticate", token ? `${challenge}, error="invalid_token"` : challenge);
      return c.json({ error: "unauthorized" }, 401);
    }
    if (c.req.method === "POST") request = describeRequest(c.req.method, await c.req.raw.clone().json().catch(() => null));
    const res = await handler.fetch(c.req.raw, {
      authInfo: { token: token!, clientId: auth.tokenId, scopes: [auth.scope], extra: { auth } },
    });
    log(res.status < 400 ? "ok" : "error", res.status, auth);
    return res;
  });
}
