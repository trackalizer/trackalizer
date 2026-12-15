import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { dataSource } from "./tracking.ts";

/**
 * Sign-in attempts for an existing account (successful and failed), shown under Profile.
 * Attempts for unknown email addresses are not stored. Pruned after LOGIN_EVENT_DAYS.
 */
export const loginEvent = sqliteTable(
  "login_event",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "password" | "passkey" */
    method: text().notNull(),
    success: integer({ mode: "boolean" }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: integer({ mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('subsec') * 1000)`),
  },
  (t) => [index("login_event_user_created_idx").on(t.userId, t.createdAt)],
);

/**
 * OAuth clients that registered themselves (RFC 7591 dynamic client registration), e.g. the
 * claude.ai or ChatGPT connector. Registering grants nothing: access needs the user's consent.
 */
export const oauthClient = sqliteTable("oauth_client", {
  id: text().primaryKey(),
  name: text().notNull(),
  /** JSON array of the allowed redirect URIs (exact match). */
  redirectUris: text().notNull(),
  /** "none" (public client with PKCE), "client_secret_post" or "client_secret_basic" */
  authMethod: text().notNull(),
  /** SHA-256 of the client secret (confidential clients only). */
  secretHash: text(),
  createdAt: integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`),
});

/** Authorization codes waiting to be exchanged (single use, a few minutes, PKCE S256). */
export const oauthCode = sqliteTable("oauth_code", {
  codeHash: text().primaryKey(),
  clientId: text()
    .notNull()
    .references(() => oauthClient.id, { onDelete: "cascade" }),
  userId: text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  redirectUri: text().notNull(),
  codeChallenge: text().notNull(),
  /** "read" | "write", chosen on the consent page */
  scope: text().notNull(),
  expiresAt: integer({ mode: "timestamp_ms" }).notNull(),
});

/**
 * API tokens for MCP clients: personal ones (Claude Code, local AI tools) and the access an
 * OAuth client got with the user's consent (`clientId`; short-lived access token plus a rotating
 * refresh token). Only SHA-256 hashes are stored. Each token has its own data source, so values
 * it writes stay recognisable after the token is deleted.
 */
export const apiToken = sqliteTable(
  "api_token",
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    tokenHash: text().notNull().unique(),
    /** Last characters of the token, shown to tell tokens apart. */
    hint: text().notNull(),
    /** "read" | "write" */
    scope: text().notNull(),
    sourceId: text().references(() => dataSource.id, { onDelete: "set null" }),
    lastUsedAt: integer({ mode: "timestamp_ms" }),
    lastUsedIp: text(),
    /** OAuth access: the client it was granted to (null = personal token). */
    clientId: text().references(() => oauthClient.id, { onDelete: "cascade" }),
    /** OAuth access: when the access token (`tokenHash`) runs out. */
    expiresAt: integer({ mode: "timestamp_ms" }),
    /** OAuth access: SHA-256 of the refresh token (replaced on every use) and its end. */
    refreshHash: text().unique(),
    refreshExpiresAt: integer({ mode: "timestamp_ms" }),
    /** OAuth access: the refresh token replaced last; if it comes back, the grant is ended. */
    previousRefreshHash: text().unique(),
    createdAt: integer({ mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('subsec') * 1000)`),
  },
  (t) => [index("api_token_user_idx").on(t.userId)],
);

/**
 * Every request to the MCP endpoint (`/api/mcp`): accepted ones with the token and the tool
 * called, refused ones (unknown token, not local, disabled, blocked) with address and client.
 * Shown under Profile → API tokens (own tokens) and System → MCP (all, admins); the refused
 * ones drive the temporary block of an address. Pruned after MCP_LOG_DAYS.
 */
export const mcpLog = sqliteTable(
  "mcp_log",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    createdAt: integer({ mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('subsec') * 1000)`),
    /** Null for refused requests; kept (set null) when the token is deleted */
    tokenId: text().references(() => apiToken.id, { onDelete: "set null" }),
    /** Token name at the time, so entries stay readable after the token is deleted */
    tokenName: text(),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    ipAddress: text(),
    userAgent: text(),
    /** JSON-RPC method ("tools/call", "initialize" …) or the HTTP method for other requests */
    method: text().notNull(),
    /** Tool name and shortened arguments of a tools/call */
    tool: text(),
    args: text(),
    /** "ok" | "error" | "unauthorized" | "not_local" | "disabled" | "blocked" */
    outcome: text().notNull(),
    status: integer().notNull(),
    durationMs: integer().notNull(),
  },
  (t) => [
    index("mcp_log_created_idx").on(t.createdAt),
    index("mcp_log_ip_created_idx").on(t.ipAddress, t.createdAt),
    index("mcp_log_user_created_idx").on(t.userId, t.createdAt),
  ],
);

/**
 * Runs of the background jobs (backup, Polar, calendars, prices): one row per run that did
 * something, with its outcome, a short message and figures. Shown under System → Log (admins)
 * and MCP `get_job_log`. Pruned after JOB_LOG_DAYS.
 */
export const jobRun = sqliteTable(
  "job_run",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    /** "backup" | "polar" | "calendar" | "prices" */
    job: text().notNull(),
    startedAt: integer({ mode: "timestamp_ms" }).notNull(),
    durationMs: integer().notNull(),
    /** "ok" | "partial" (some parts failed) | "error" */
    outcome: text().notNull(),
    /** Short summary or error, English (the web UI shows it as is). */
    message: text().notNull().default(""),
    /** Figures and failed parts, e.g. { saved: 357 } or { failed: [{ part, error }] }. */
    details: text({ mode: "json" }).$type<Record<string, unknown>>(),
  },
  (t) => [index("job_run_started_idx").on(t.startedAt), index("job_run_job_started_idx").on(t.job, t.startedAt)],
);
