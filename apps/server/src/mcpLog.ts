import { mcpLog, schema, type Db } from "@trackalizer/db";
import {
  MCP_BLOCK_FAILURES,
  MCP_BLOCK_MINUTES,
  MCP_LOG_DAYS,
  type McpAdminLogDto,
  type McpLogEntryDto,
  type McpLogOutcome,
} from "@trackalizer/shared";
import { and, desc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { isTrustedAddress } from "./network.ts";

export interface McpLogInput {
  tokenId?: string | null;
  tokenName?: string | null;
  userId?: string | null;
  ip: string | null;
  userAgent: string | null;
  method: string;
  tool?: string | null;
  args?: string | null;
  outcome: McpLogOutcome;
  status: number;
  durationMs: number;
}

/** Arguments of a tool call as shown in the log: JSON, cut to this length. */
const MAX_ARGS = 300;
/** JSON-RPC method and tool name as stored in the log: cut to this length. */
const MAX_NAME = 100;
const MINUTE = 60_000;

/** JSON-RPC method, tool and shortened arguments of an MCP request body (first call of a batch). */
export function describeRequest(httpMethod: string, body: unknown): { method: string; tool: string | null; args: string | null } {
  const first = Array.isArray(body) ? body[0] : body;
  const call = first && typeof first === "object" ? (first as { method?: unknown; params?: { name?: unknown; arguments?: unknown } }) : null;
  if (!call || typeof call.method !== "string") return { method: httpMethod, tool: null, args: null };
  const name = cut(call.method, MAX_NAME);
  const method = Array.isArray(body) && body.length > 1 ? `${name} (+${body.length - 1})` : name;
  if (call.method !== "tools/call") return { method, tool: null, args: null };
  const tool = typeof call.params?.name === "string" ? cut(call.params.name, MAX_NAME) : null;
  // No arguments (or an empty object) are stored as null, so the log shows no "{}"
  const raw = call.params?.arguments === undefined ? null : JSON.stringify(call.params.arguments);
  const args = raw === "{}" ? null : raw;
  return { method, tool, args: args && cut(args, MAX_ARGS) };
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Writes one entry and drops entries older than MCP_LOG_DAYS. */
export function writeMcpLog(db: Db, entry: McpLogInput, now = new Date()): void {
  db.insert(mcpLog)
    .values({ ...entry, ipAddress: entry.ip, userAgent: entry.userAgent?.slice(0, 300) ?? null, createdAt: now })
    .run();
  db.delete(mcpLog)
    .where(lt(mcpLog.createdAt, new Date(now.getTime() - MCP_LOG_DAYS * 86_400_000)))
    .run();
}

/**
 * Until when an address is refused: after MCP_BLOCK_FAILURES requests with an unknown token
 * within MCP_BLOCK_MINUTES, for MCP_BLOCK_MINUTES after the last of them. Local and allowlisted
 * addresses are never blocked (a misconfigured client at home should not lock its owner out).
 */
export function blockedUntil(db: Db, ip: string | null, allowlist: readonly string[], now = new Date()): Date | null {
  if (!ip || isTrustedAddress(ip, allowlist)) return null;
  const failures = db
    .select({ at: mcpLog.createdAt })
    .from(mcpLog)
    .where(
      and(
        eq(mcpLog.ipAddress, ip),
        eq(mcpLog.outcome, "unauthorized"),
        gte(mcpLog.createdAt, new Date(now.getTime() - MCP_BLOCK_MINUTES * MINUTE)),
      ),
    )
    .orderBy(desc(mcpLog.createdAt))
    .all();
  if (failures.length < MCP_BLOCK_FAILURES) return null;
  return new Date(failures[0]!.at.getTime() + MCP_BLOCK_MINUTES * MINUTE);
}

/**
 * Whether a refused request with this outcome from this address was logged in the last minute:
 * one entry per minute is enough for `blocked`, `disabled`, `not_local` and `no_token`. Requests
 * without an address count as one sender of their own.
 * (`unauthorized` is always logged: blockedUntil counts those entries.)
 */
export function recentlyLogged(db: Db, ip: string | null, outcome: McpLogOutcome, now = new Date()): boolean {
  return !!db
    .select({ id: mcpLog.id })
    .from(mcpLog)
    .where(and(ip === null ? isNull(mcpLog.ipAddress) : eq(mcpLog.ipAddress, ip), eq(mcpLog.outcome, outcome), gte(mcpLog.createdAt, new Date(now.getTime() - MINUTE))))
    .get();
}

function toDto(row: typeof mcpLog.$inferSelect, userName?: string | null): McpLogEntryDto {
  return {
    id: row.id,
    at: row.createdAt.toISOString(),
    tokenName: row.tokenName,
    ...(userName === undefined ? {} : { userName }),
    ip: row.ipAddress,
    userAgent: row.userAgent,
    method: row.method,
    tool: row.tool,
    args: row.args,
    outcome: row.outcome as McpLogOutcome,
    status: row.status,
    durationMs: row.durationMs,
  };
}

/** Requests made with the user's own tokens, newest first. */
export function ownMcpLog(db: Db, userId: string, limit: number): McpLogEntryDto[] {
  return db
    .select()
    .from(mcpLog)
    .where(eq(mcpLog.userId, userId))
    .orderBy(desc(mcpLog.createdAt))
    .limit(limit)
    .all()
    .map((r) => toDto(r));
}

/** All requests (optionally only refused ones) and the addresses blocked now – System → Connections → MCP. */
export function adminMcpLog(db: Db, limit: number, refusedOnly: boolean, allowlist: readonly string[], now = new Date()): McpAdminLogDto {
  const rows = db
    .select({ log: mcpLog, userName: schema.user.name })
    .from(mcpLog)
    .leftJoin(schema.user, eq(schema.user.id, mcpLog.userId))
    .where(refusedOnly ? inArray(mcpLog.outcome, ["unauthorized", "not_local", "disabled", "blocked"]) : undefined)
    .orderBy(desc(mcpLog.createdAt))
    .limit(limit)
    .all();
  // Candidates: addresses with failures in the last block period
  const since = new Date(now.getTime() - MCP_BLOCK_MINUTES * MINUTE);
  const ips = db
    .selectDistinct({ ip: mcpLog.ipAddress })
    .from(mcpLog)
    .where(and(eq(mcpLog.outcome, "unauthorized"), gte(mcpLog.createdAt, since)))
    .all()
    .flatMap((r) => (r.ip ? [r.ip] : []));
  const blocked = ips.flatMap((ip) => {
    const until = blockedUntil(db, ip, allowlist, now);
    if (!until) return [];
    const failures = db
      .select({ id: mcpLog.id })
      .from(mcpLog)
      .where(and(eq(mcpLog.ipAddress, ip), eq(mcpLog.outcome, "unauthorized"), gte(mcpLog.createdAt, since)))
      .all().length;
    return [{ ip, failures, until: until.toISOString() }];
  });
  return { entries: rows.map((r) => toDto(r.log, r.userName ?? null)), blocked };
}
