import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { apiToken, dataSource, oauthClient, oauthCode, type Db } from "@trackalizer/db";
import {
  OAUTH_ACCESS_PREFIX,
  OAUTH_ACCESS_SECONDS,
  OAUTH_CODE_SECONDS,
  OAUTH_REFRESH_DAYS,
  OAUTH_REFRESH_PREFIX,
  redirectTarget,
  type OAuthAuthorizeQuery,
  type OAuthDecisionInput,
  type OAuthRequestDto,
  type TokenScope,
} from "@trackalizer/shared";
import { and, asc, eq, gt, inArray, lt, notExists, sql } from "drizzle-orm";
import { hashToken } from "./tokens.ts";

/*
 * OAuth 2.1 authorization server for MCP clients that sign in instead of sending a personal
 * token (claude.ai and ChatGPT connectors), following the MCP authorization spec:
 * - discovery: protected resource metadata (RFC 9728) and authorization server metadata (RFC 8414);
 * - dynamic client registration (RFC 7591) – registering grants nothing by itself;
 * - authorization code with PKCE (S256 only); the user signs in and consents on `/oauth/authorize`
 *   and picks the rights (read or write);
 * - access tokens (1 h) and rotating refresh tokens (60 days from the last use).
 * A grant is an `api_token` row with `clientId`: it shows in Profile → API tokens, its rights can
 * be changed and deleting it revokes the access; the MCP log and blocking treat it like a token.
 */

/** Unused clients (no access granted) are removed after this long; at most this many wait at once. */
const UNUSED_CLIENT_HOURS = 24;
const MAX_UNUSED_CLIENTS = 100;
const MAX_REDIRECT_URIS = 10;

export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unsupported_grant_type"
  | "invalid_target"
  | "invalid_redirect_uri"
  | "invalid_client_metadata"
  | "access_denied"
  | "temporarily_unavailable";

export class OAuthError extends Error {
  code: OAuthErrorCode;
  status: number;
  constructor(code: OAuthErrorCode, description?: string, status = 400) {
    super(description ?? code);
    this.code = code;
    this.status = status;
  }
}

const AUTH_METHODS = ["none", "client_secret_post", "client_secret_basic"] as const;
type AuthMethod = (typeof AUTH_METHODS)[number];

/** https, http on the own machine, or a private-use scheme of an app (reverse domain, e.g. com.example.app:/cb). */
export function isAllowedRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return /^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+:$/i.test(url.protocol);
}

const sha256url = (value: string) => createHash("sha256").update(value).digest("base64url");

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface OAuthUrls {
  /** The instance address (PUBLIC_URL origin) – the issuer. */
  issuer: string;
  /** The protected resource: the MCP endpoint. */
  resource: string;
}

export function oauthUrls(publicUrl: string): OAuthUrls {
  const issuer = new URL(publicUrl).origin;
  return { issuer, resource: `${issuer}/api/mcp` };
}

/** RFC 8414 authorization server metadata. */
export function authorizationServerMetadata({ issuer }: OAuthUrls) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    registration_endpoint: `${issuer}/api/oauth/register`,
    revocation_endpoint: `${issuer}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: [...AUTH_METHODS],
    revocation_endpoint_auth_methods_supported: [...AUTH_METHODS],
    scopes_supported: ["read", "write"],
  };
}

/** RFC 9728 protected resource metadata of the MCP endpoint. */
export function protectedResourceMetadata({ issuer, resource }: OAuthUrls) {
  return {
    resource,
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: ["read", "write"],
    resource_name: "Trackalizer",
  };
}

// ---------- registration ----------

export interface RegisteredClient {
  client_id: string;
  client_secret?: string;
  client_id_issued_at: number;
  client_secret_expires_at?: number;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: AuthMethod;
}

/** RFC 7591: registers a client from its metadata. */
export function registerClient(db: Db, body: unknown, now = new Date()): RegisteredClient {
  const meta = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const uris = meta.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > MAX_REDIRECT_URIS || !uris.every((u) => typeof u === "string" && u.length <= 2000)) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris: 1 to 10 URLs");
  }
  if (!uris.every((u: string) => isAllowedRedirect(u))) throw new OAuthError("invalid_redirect_uri", "https, loopback http or an app scheme only");
  const method = (meta.token_endpoint_auth_method ?? "none") as AuthMethod;
  if (!AUTH_METHODS.includes(method)) throw new OAuthError("invalid_client_metadata", "token_endpoint_auth_method");
  const grants = Array.isArray(meta.grant_types) ? meta.grant_types : ["authorization_code", "refresh_token"];
  if (!grants.includes("authorization_code")) throw new OAuthError("invalid_client_metadata", "grant_types must include authorization_code");
  const rawName = typeof meta.client_name === "string" ? meta.client_name.trim() : "";
  const name = (rawName || new URL(uris[0] as string).hostname || "MCP client").slice(0, 100);

  // Registering is open: clients nobody granted access to are dropped after a day, and only so
  // many wait at once – a new one replaces the oldest of them
  const unused = notExists(db.select({ id: apiToken.id }).from(apiToken).where(eq(apiToken.clientId, oauthClient.id)));
  db.delete(oauthClient)
    .where(and(unused, lt(oauthClient.createdAt, new Date(now.getTime() - UNUSED_CLIENT_HOURS * 3_600_000))))
    .run();
  const waiting = db.select({ id: oauthClient.id }).from(oauthClient).where(unused).orderBy(asc(oauthClient.createdAt), asc(sql`rowid`)).all();
  const surplus = waiting.slice(0, Math.max(0, waiting.length - MAX_UNUSED_CLIENTS + 1)).map((c) => c.id);
  if (surplus.length) db.delete(oauthClient).where(inArray(oauthClient.id, surplus)).run();

  const id = randomUUID();
  const secret = method === "none" ? undefined : randomBytes(32).toString("base64url");
  db.insert(oauthClient)
    .values({ id, name, redirectUris: JSON.stringify(uris), authMethod: method, secretHash: secret ? hashToken(secret) : null, createdAt: now })
    .run();
  return {
    client_id: id,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(now.getTime() / 1000),
    client_name: name,
    redirect_uris: uris as string[],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: method,
  };
}

// ---------- authorization (consent) ----------

function clientOf(db: Db, id: string) {
  return db.select().from(oauthClient).where(eq(oauthClient.id, id)).get();
}

/**
 * Checks an authorization request; errors here are shown on the consent page and never sent to
 * the redirect URI (it is not trusted before the client and URI check out).
 */
function checkRequest(db: Db, urls: OAuthUrls, q: OAuthAuthorizeQuery) {
  const client = clientOf(db, q.client_id);
  if (!client) throw new OAuthError("invalid_client", "unknown client");
  if (!(JSON.parse(client.redirectUris) as string[]).includes(q.redirect_uri)) throw new OAuthError("invalid_redirect_uri", "redirect_uri not registered");
  // RFC 8707: a client naming a resource must mean this MCP endpoint
  if (q.resource && q.resource.replace(/\/$/, "") !== urls.resource && q.resource.replace(/\/$/, "") !== urls.issuer) {
    throw new OAuthError("invalid_target", "unknown resource");
  }
  return client;
}

const requestedScope = (scope: string | undefined): TokenScope => (scope?.split(/\s+/).includes("write") ? "write" : "read");

/** What the consent page shows. */
export function describeRequest(db: Db, urls: OAuthUrls, userId: string, q: OAuthAuthorizeQuery): OAuthRequestDto {
  const client = checkRequest(db, urls, q);
  const existing = !!db
    .select({ id: apiToken.id })
    .from(apiToken)
    .where(and(eq(apiToken.userId, userId), eq(apiToken.clientId, client.id)))
    .get();
  return { clientName: client.name, returnTo: redirectTarget(q.redirect_uri), requested: requestedScope(q.scope), existing };
}

function redirectWith(uri: string, params: Record<string, string | undefined>): string {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  return url.toString();
}

/** The user's answer: the redirect back to the client with a code, or with access_denied. */
export function decide(db: Db, urls: OAuthUrls, userId: string, input: OAuthDecisionInput, now = new Date()): string {
  const client = checkRequest(db, urls, input);
  if (!input.approve) return redirectWith(input.redirect_uri, { error: "access_denied", state: input.state, iss: urls.issuer });
  db.delete(oauthCode).where(lt(oauthCode.expiresAt, now)).run();
  const code = randomBytes(32).toString("base64url");
  db.insert(oauthCode)
    .values({
      codeHash: hashToken(code),
      clientId: client.id,
      userId,
      redirectUri: input.redirect_uri,
      codeChallenge: input.code_challenge,
      scope: input.grant,
      expiresAt: new Date(now.getTime() + OAUTH_CODE_SECONDS * 1000),
    })
    .run();
  return redirectWith(input.redirect_uri, { code, state: input.state, iss: urls.issuer });
}

// ---------- token endpoint ----------

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: TokenScope;
}

/** The calling client, authenticated by its registered method (secret in the body or Basic header). */
function authenticateClient(db: Db, form: Record<string, string>, basic: string | undefined) {
  let id = form.client_id;
  let secret = form.client_secret;
  if (basic) {
    const decoded = Buffer.from(basic, "base64").toString();
    const at = decoded.indexOf(":");
    if (at < 0) throw new OAuthError("invalid_client", undefined, 401);
    try {
      id = decodeURIComponent(decoded.slice(0, at));
      secret = decodeURIComponent(decoded.slice(at + 1));
    } catch {
      throw new OAuthError("invalid_client", "malformed Basic credentials", 401);
    }
  }
  if (!id) throw new OAuthError("invalid_client", "client_id missing", 401);
  const client = clientOf(db, id);
  if (!client) throw new OAuthError("invalid_client", "unknown client", 401);
  if (client.authMethod !== "none" && (!secret || !client.secretHash || !safeEqual(hashToken(secret), client.secretHash))) {
    throw new OAuthError("invalid_client", "client authentication failed", 401);
  }
  return client;
}

function newTokens(now: Date) {
  const access = OAUTH_ACCESS_PREFIX + randomBytes(32).toString("base64url");
  const refresh = OAUTH_REFRESH_PREFIX + randomBytes(32).toString("base64url");
  return {
    access,
    refresh,
    values: {
      tokenHash: hashToken(access),
      hint: access.slice(-4),
      expiresAt: new Date(now.getTime() + OAUTH_ACCESS_SECONDS * 1000),
      refreshHash: hashToken(refresh),
      refreshExpiresAt: new Date(now.getTime() + OAUTH_REFRESH_DAYS * 86_400_000),
    },
  };
}

/** POST /api/oauth/token: code → tokens, refresh token → new tokens (the old refresh token is spent). */
export function exchange(db: Db, form: Record<string, string>, basic: string | undefined, now = new Date()): TokenResponse {
  const client = authenticateClient(db, form, basic);
  const respond = (access: string, refresh: string, scope: string): TokenResponse => ({
    access_token: access,
    token_type: "Bearer",
    expires_in: OAUTH_ACCESS_SECONDS,
    refresh_token: refresh,
    scope: scope as TokenScope,
  });

  if (form.grant_type === "authorization_code") {
    if (!form.code || !form.code_verifier || !form.redirect_uri) throw new OAuthError("invalid_request", "code, code_verifier and redirect_uri are required");
    const row = db.select().from(oauthCode).where(eq(oauthCode.codeHash, hashToken(form.code))).get();
    // Single use: gone whatever the outcome
    if (row) db.delete(oauthCode).where(eq(oauthCode.codeHash, row.codeHash)).run();
    if (!row || row.clientId !== client.id || row.expiresAt <= now) throw new OAuthError("invalid_grant", "unknown or expired code");
    if (row.redirectUri !== form.redirect_uri) throw new OAuthError("invalid_grant", "redirect_uri differs");
    if (!safeEqual(sha256url(form.code_verifier), row.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE check failed");
    const tokens = newTokens(now);
    // One grant per user and client: signing in again replaces the tokens and keeps the entry
    const existing = db
      .select({ id: apiToken.id })
      .from(apiToken)
      .where(and(eq(apiToken.userId, row.userId), eq(apiToken.clientId, client.id)))
      .get();
    db.transaction((tx) => {
      if (existing) {
        tx.update(apiToken).set({ ...tokens.values, scope: row.scope }).where(eq(apiToken.id, existing.id)).run();
      } else {
        const source = tx.insert(dataSource).values({ userId: row.userId, connector: "mcp", name: client.name }).returning().get();
        tx.insert(apiToken)
          .values({ userId: row.userId, name: client.name, scope: row.scope, sourceId: source.id, clientId: client.id, createdAt: now, ...tokens.values })
          .run();
      }
    });
    return respond(tokens.access, tokens.refresh, row.scope);
  }

  if (form.grant_type === "refresh_token") {
    if (!form.refresh_token) throw new OAuthError("invalid_request", "refresh_token is required");
    const row = db
      .select()
      .from(apiToken)
      .where(and(eq(apiToken.refreshHash, hashToken(form.refresh_token)), eq(apiToken.clientId, client.id), gt(apiToken.refreshExpiresAt, now)))
      .get();
    if (!row) {
      // A refresh token that was already replaced: someone else holds a copy, so the grant ends
      const reused = db
        .select({ id: apiToken.id })
        .from(apiToken)
        .where(and(eq(apiToken.previousRefreshHash, hashToken(form.refresh_token)), eq(apiToken.clientId, client.id)))
        .get();
      if (reused) db.delete(apiToken).where(eq(apiToken.id, reused.id)).run();
      throw new OAuthError("invalid_grant", "unknown or expired refresh token");
    }
    const tokens = newTokens(now);
    db.update(apiToken).set({ ...tokens.values, previousRefreshHash: row.refreshHash }).where(eq(apiToken.id, row.id)).run();
    return respond(tokens.access, tokens.refresh, row.scope);
  }

  throw new OAuthError("unsupported_grant_type");
}

/** RFC 7009: revoking an access or refresh token ends the client's access (the grant is deleted). */
export function revoke(db: Db, form: Record<string, string>, basic: string | undefined): void {
  const client = authenticateClient(db, form, basic);
  if (!form.token) return;
  const hash = hashToken(form.token);
  const row = db
    .select({ id: apiToken.id, tokenHash: apiToken.tokenHash, refreshHash: apiToken.refreshHash })
    .from(apiToken)
    .where(and(eq(apiToken.clientId, client.id), sql`(${apiToken.tokenHash} = ${hash} or ${apiToken.refreshHash} = ${hash})`))
    .get();
  if (row) db.delete(apiToken).where(eq(apiToken.id, row.id)).run();
}
