import type { Db } from "@trackalizer/db";
import { oauthAuthorizeQuerySchema, oauthDecisionSchema } from "@trackalizer/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { requireUser } from "../middleware.ts";
import { loadMcpSettings } from "./mcp.ts";
import {
  authorizationServerMetadata,
  decide,
  describeRequest,
  exchange,
  OAuthError,
  protectedResourceMetadata,
  registerClient,
  revoke,
  type OAuthUrls,
} from "../oauth.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** The body of a token or revocation request: form-encoded as the spec says, JSON accepted too. */
async function formOf(c: Context): Promise<Record<string, string>> {
  const type = c.req.header("content-type") ?? "";
  const raw = type.includes("application/json") ? await c.req.json().catch(() => ({})) : await c.req.parseBody().catch(() => ({}));
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === "string")) as Record<string, string>;
}

const basicOf = (c: Context) => /^Basic\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];

function oauthError(c: Context, err: unknown) {
  if (!(err instanceof OAuthError)) throw err;
  if (err.status === 401) c.header("WWW-Authenticate", 'Basic realm="trackalizer"');
  return c.json({ error: err.code, error_description: err.message }, err.status as 400 | 401 | 429);
}

/**
 * `/api/oauth`: registration, token and revocation are public (the clients call them from their
 * servers or browsers, hence CORS); the consent page's two calls need the user's session.
 */
export function oauthRoutes(db: Db, urls: OAuthUrls) {
  const open = cors({ origin: "*", allowMethods: ["POST", "OPTIONS"], allowHeaders: ["content-type", "authorization"] });
  return (
    new Hono<AppEnv>()
      .use("/register", open)
      .use("/token", open)
      .use("/revoke", open)
      .post("/register", async (c) => {
        try {
          // Only clients that may reach /api/mcp from anywhere need to register (claude.ai, ChatGPT)
          if (loadMcpSettings(db).access !== "any") throw new OAuthError("access_denied", "MCP access is not open to everyone", 403);
          return c.json(registerClient(db, await c.req.json().catch(() => null)), 201);
        } catch (err) {
          return oauthError(c, err);
        }
      })
      .post("/token", async (c) => {
        c.header("Cache-Control", "no-store");
        try {
          return c.json(exchange(db, await formOf(c), basicOf(c)));
        } catch (err) {
          return oauthError(c, err);
        }
      })
      .post("/revoke", async (c) => {
        try {
          revoke(db, await formOf(c), basicOf(c));
          return c.body(null, 200);
        } catch (err) {
          return oauthError(c, err);
        }
      })
      // Consent page: what is asked for, then the user's answer (returns where the browser goes next)
      .get("/authorize", requireUser, zodValidator("query", oauthAuthorizeQuerySchema), (c) => {
        try {
          return c.json(describeRequest(db, urls, c.get("user")!.id, c.req.valid("query")));
        } catch (err) {
          return oauthError(c, err);
        }
      })
      .post("/authorize", requireUser, zodValidator("json", oauthDecisionSchema), (c) => {
        try {
          return c.json({ redirect: decide(db, urls, c.get("user")!.id, c.req.valid("json")) });
        } catch (err) {
          return oauthError(c, err);
        }
      })
  );
}

/**
 * Discovery at the site root (`/.well-known/…`): the MCP endpoint's protected resource metadata
 * (also under the path-suffixed name RFC 9728 uses) and the authorization server metadata.
 */
export function oauthDiscovery(urls: OAuthUrls) {
  const resource = (c: Context) => c.json(protectedResourceMetadata(urls));
  const server = (c: Context) => c.json(authorizationServerMetadata(urls));
  return new Hono()
    .use(cors({ origin: "*", allowMethods: ["GET", "OPTIONS"] }))
    .get("/oauth-protected-resource", resource)
    .get("/oauth-protected-resource/api/mcp", resource)
    .get("/oauth-authorization-server", server)
    .get("/oauth-authorization-server/api/mcp", server);
}
