import { z } from "zod";
import { checkValueRanges, measurementValuesSchema } from "./schemas.ts";

/** What an API token may do: read everything, or also write measurements. */
export const TOKEN_SCOPES = ["read", "write"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

/** Prefix of every API token, so it is recognisable in configs and secret scanners. */
export const API_TOKEN_PREFIX = "trk_";

export const createApiTokenSchema = z.object({
  name: z.string().trim().min(1).max(60),
  scope: z.enum(TOKEN_SCOPES),
});

export type CreateApiTokenInput = z.infer<typeof createApiTokenSchema>;

/** Changes the rights of an existing token; the token itself stays the same. */
export const updateApiTokenSchema = z.object({ scope: z.enum(TOKEN_SCOPES) });
export type UpdateApiTokenInput = z.infer<typeof updateApiTokenSchema>;

export interface ApiTokenDto {
  id: string;
  /** Personal tokens: the name given; OAuth access: the client's name (e.g. "Claude"). */
  name: string;
  /** "oauth": access an AI app got through its sign-in (OAuth), renewed by the app itself. */
  kind: "personal" | "oauth";
  scope: TokenScope;
  /** Last characters of the token, to tell tokens apart. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
}

/** Answer to creating a token: the only time the token itself is sent. */
export interface CreatedApiTokenDto extends ApiTokenDto {
  token: string;
}

/**
 * Who may reach the MCP endpoint: nobody, clients in the local network (private, loopback,
 * link-local and CGNAT/Tailscale addresses), or everyone with a valid token.
 */
export const MCP_ACCESS = ["off", "local", "any"] as const;
export type McpAccess = (typeof MCP_ACCESS)[number];

/** A trusted address outside the local network: one IP or a network (CIDR). */
export const allowedAddressSchema = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);

export const mcpSettingsSchema = z.object({
  access: z.enum(MCP_ACCESS),
  /**
   * Fixed addresses outside the local network (e.g. the own static IP): they count as local for
   * "local" access and are never blocked after failed attempts.
   */
  allowlist: z.array(allowedAddressSchema).max(20).default([]),
});
export type McpSettings = z.infer<typeof mcpSettingsSchema>;
export type McpSettingsInput = z.input<typeof mcpSettingsSchema>;

export interface McpSettingsDto extends McpSettings {
  /** The address the server sees for the calling browser, whether it is local and whether the allowlist covers it. */
  clientIp: string | null;
  clientLocal: boolean;
  clientAllowed: boolean;
}

/** A group of measurements as written by the MCP tool `add_measurements` (one entry = one moment). */
const measurementGroupSchema = z
  .object({
    measuredAt: z.iso.datetime({ offset: true }),
    note: z.string().max(500).optional(),
    values: measurementValuesSchema,
  })
  .superRefine(checkValueRanges);

export const importMeasurementsSchema = z.object({
  entries: z.array(measurementGroupSchema).min(1).max(1000),
  /** Existing values at the same moment: replaced with `replace`, otherwise the entry is skipped. */
  replace: z.boolean().default(false),
});

export type ImportMeasurementsInput = z.input<typeof importMeasurementsSchema>;

export interface ImportMeasurementsResult {
  created: number;
  replaced: number;
  /** Moments (as given) that already had values and were left alone. */
  skipped: string[];
}

/** MCP requests are logged this long. */
export const MCP_LOG_DAYS = 90;
/**
 * An address outside the local network that sends this many requests with an unknown token
 * within MCP_BLOCK_MINUTES is refused for MCP_BLOCK_MINUTES after the last of them.
 */
export const MCP_BLOCK_FAILURES = 10;
export const MCP_BLOCK_MINUTES = 60;

/**
 * unauthorized = an unknown token; no_token = none sent (a client finding out how to sign in);
 * expired = an OAuth access token past its time (the client renews it). Only unknown tokens
 * count towards blocking an address.
 */
export const MCP_LOG_OUTCOMES = ["ok", "error", "unauthorized", "no_token", "expired", "not_local", "disabled", "blocked"] as const;
export type McpLogOutcome = (typeof MCP_LOG_OUTCOMES)[number];

/** One request to the MCP endpoint. */
export interface McpLogEntryDto {
  id: number;
  at: string;
  /** Token name (also of deleted tokens); null for refused requests */
  tokenName: string | null;
  /** Only in the admin view: whose token */
  userName?: string | null;
  ip: string | null;
  userAgent: string | null;
  /** JSON-RPC method ("tools/call" …) or HTTP method */
  method: string;
  tool: string | null;
  args: string | null;
  outcome: McpLogOutcome;
  status: number;
  durationMs: number;
}

/** System → MCP: the log of all requests and the addresses blocked right now. */
export interface McpAdminLogDto {
  entries: McpLogEntryDto[];
  blocked: { ip: string; failures: number; until: string }[];
}

// ---------- OAuth for MCP clients (claude.ai, ChatGPT connectors) ----------

/** Prefixes of OAuth access and refresh tokens (both start with the API token prefix). */
export const OAUTH_ACCESS_PREFIX = "trk_oa_";
export const OAUTH_REFRESH_PREFIX = "trk_or_";
/** Lifetimes: access token, refresh token (renewed with every use), authorization code. */
export const OAUTH_ACCESS_SECONDS = 3600;
export const OAUTH_REFRESH_DAYS = 60;
export const OAUTH_CODE_SECONDS = 300;

/** The parameters of an authorization request (the consent page passes them through). */
export const oauthAuthorizeQuerySchema = z.object({
  response_type: z.literal("code"),
  client_id: z.string().min(1).max(200),
  redirect_uri: z.string().min(1).max(2000),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(2000).optional(),
  scope: z.string().max(200).optional(),
  resource: z.string().max(2000).optional(),
});
export type OAuthAuthorizeQuery = z.infer<typeof oauthAuthorizeQuerySchema>;

/** The user's answer on the consent page. */
export const oauthDecisionSchema = oauthAuthorizeQuerySchema.extend({
  approve: z.boolean(),
  /** The rights the user grants (may differ from what the client asked for). */
  grant: z.enum(TOKEN_SCOPES),
});
export type OAuthDecisionInput = z.infer<typeof oauthDecisionSchema>;

// The shared package compiles without DOM or Node types
declare const URL: new (input: string) => { protocol: string; host: string };

/**
 * Where the browser goes after the answer: a web host for http(s) addresses, else an app on the
 * device, named by its scheme only (whatever follows the scheme is not shown).
 */
export type RedirectTarget = { kind: "web"; host: string } | { kind: "app"; scheme: string };

export function redirectTarget(uri: string): RedirectTarget {
  const url = new URL(uri);
  if (url.protocol === "https:" || url.protocol === "http:") return { kind: "web", host: url.host };
  return { kind: "app", scheme: url.protocol.slice(0, -1) };
}

/** What the consent page shows about a request. */
export interface OAuthRequestDto {
  clientName: string;
  /** Where the browser returns to. */
  returnTo: RedirectTarget;
  /** Rights the client asked for ("write" when its scope names it, else "read"). */
  requested: TokenScope;
  /** Whether the user already granted this client access (it is replaced). */
  existing: boolean;
}
