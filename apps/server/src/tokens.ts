import { createHash, randomBytes } from "node:crypto";
import { apiToken, dataSource, schema, type Db } from "@trackalizer/db";
import {
  API_TOKEN_PREFIX,
  type ApiTokenDto,
  type CreateApiTokenInput,
  type CreatedApiTokenDto,
  type UpdateApiTokenInput,
  type TokenScope,
} from "@trackalizer/shared";
import { and, desc, eq } from "drizzle-orm";

/** `lastUsedAt` is written at most this often per token. */
const LAST_USED_INTERVAL_MS = 60_000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toDto(row: typeof apiToken.$inferSelect): ApiTokenDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.clientId ? "oauth" : "personal",
    scope: row.scope as TokenScope,
    hint: row.hint,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    lastUsedIp: row.lastUsedIp,
  };
}

export function listTokens(db: Db, userId: string): ApiTokenDto[] {
  return db.select().from(apiToken).where(eq(apiToken.userId, userId)).orderBy(desc(apiToken.createdAt)).all().map(toDto);
}

/** Creates a token with its own data source ("mcp"); the token is only returned here. */
export function createToken(db: Db, userId: string, input: CreateApiTokenInput): CreatedApiTokenDto {
  const token = API_TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const row = db.transaction((tx) => {
    const source = tx.insert(dataSource).values({ userId, connector: "mcp", name: input.name }).returning().get();
    return tx
      .insert(apiToken)
      .values({
        userId,
        name: input.name,
        scope: input.scope,
        tokenHash: hashToken(token),
        hint: token.slice(-4),
        sourceId: source.id,
      })
      .returning()
      .get();
  });
  return { ...toDto(row), token };
}

/**
 * Changes the rights of a token. Takes effect with the next request (each one is checked
 * against the stored scope); MCP clients see added or removed tools once they list them again.
 */
export function updateToken(db: Db, userId: string, id: string, input: UpdateApiTokenInput): ApiTokenDto | null {
  const row = db
    .update(apiToken)
    .set({ scope: input.scope })
    .where(and(eq(apiToken.id, id), eq(apiToken.userId, userId)))
    .returning()
    .get();
  return row ? toDto(row) : null;
}

/** Deletes the token; its data source stays, so values it wrote keep their origin. */
export function deleteToken(db: Db, userId: string, id: string): boolean {
  return db.delete(apiToken).where(and(eq(apiToken.id, id), eq(apiToken.userId, userId))).returning().all().length > 0;
}

export interface TokenAuth {
  tokenId: string;
  tokenName: string;
  scope: TokenScope;
  sourceId: string | null;
  user: typeof schema.user.$inferSelect;
}

/**
 * Looks up a bearer token and records its use; null if unknown or its account is disabled,
 * "expired" for an OAuth access token past its time (the client renews it with its refresh token).
 */
export function verifyToken(db: Db, token: string, ip: string | null): TokenAuth | "expired" | null {
  if (!token.startsWith(API_TOKEN_PREFIX)) return null;
  const found = db
    .select({ token: apiToken, user: schema.user })
    .from(apiToken)
    .innerJoin(schema.user, eq(schema.user.id, apiToken.userId))
    .where(eq(apiToken.tokenHash, hashToken(token)))
    .get();
  if (!found || found.user.banned) return null;
  const now = new Date();
  if (found.token.expiresAt && found.token.expiresAt <= now) return "expired";
  if (!found.token.lastUsedAt || now.getTime() - found.token.lastUsedAt.getTime() > LAST_USED_INTERVAL_MS || found.token.lastUsedIp !== ip) {
    db.update(apiToken).set({ lastUsedAt: now, lastUsedIp: ip }).where(eq(apiToken.id, found.token.id)).run();
  }
  return { tokenId: found.token.id, tokenName: found.token.name, scope: found.token.scope as TokenScope, sourceId: found.token.sourceId, user: found.user };
}
