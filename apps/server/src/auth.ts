import { randomBytes, timingSafeEqual } from "node:crypto";
import { passkey } from "@better-auth/passkey";
import { schema, type Db } from "@trackalizer/db";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { admin, twoFactor } from "better-auth/plugins";
import { APIError, createAuthMiddleware, getIP, isAPIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, count, eq, lt } from "drizzle-orm";
import type { Env } from "./env.ts";

/** How long sign-in attempts are kept. */
export const LOGIN_EVENT_DAYS = 180;

/** Sign-in endpoints whose attempts are logged, with the method shown in the UI. */
const LOGIN_PATHS: Record<string, "password" | "passkey"> = {
  "/sign-in/email": "password",
  "/passkey/verify-authentication": "passkey",
  // Second step of a password sign-in with two-factor authentication
  "/two-factor/verify-totp": "password",
  "/two-factor/verify-backup-code": "password",
};

/** Sign-up is open only for the first account (it becomes the admin); admins create further ones. */
export function isSignupOpen(db: Db): boolean {
  const [row] = db.select({ n: count() }).from(schema.user).all();
  return (row?.n ?? 0) === 0;
}

/**
 * The code for creating the first account: SETUP_TOKEN, or generated (printed to the log on
 * start). Null once an account exists.
 */
export function createSetupCode(db: Db, configured: string | undefined): string | null {
  if (!isSignupOpen(db)) return null;
  return configured ?? randomBytes(12).toString("base64url");
}

const sameCode = (given: unknown, expected: string) => {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

const MIN_PASSWORD_LENGTH = 12;

/**
 * Whether an admin endpoint takes the account out of the active admins: demoted or
 * disabled. Roles may come as one name or a list.
 */
function leavesAdmins(path: string, body: Record<string, unknown> | undefined): boolean {
  const isAdmin = (role: unknown) => (Array.isArray(role) ? role.includes("admin") : typeof role === "string" && role.split(",").includes("admin"));
  if (path === "/admin/ban-user") return true;
  if (path === "/admin/set-role") return !isAdmin(body?.role);
  if (path === "/admin/update-user") {
    const data = body?.data as Record<string, unknown> | undefined;
    // The database stores any truthy value as banned (1, "true", even "false")
    return (!!data && "role" in data && !isAdmin(data.role)) || !!data?.banned;
  }
  return false;
}

/** True when `userId` is the last account with role admin that is not disabled. */
function isLastAdmin(db: Db, userId: string): boolean {
  const admins = db
    .select({ id: schema.user.id, role: schema.user.role, banned: schema.user.banned })
    .from(schema.user)
    .all()
    .filter((u) => !u.banned && (u.role ?? "").split(",").includes("admin"));
  return admins.length === 1 && admins[0]!.id === userId;
}

/**
 * Admin plugin endpoints Trackalizer does not offer: signing in as another user, and deleting an
 * account – its own foods go with it, and with them other accounts' stock and prices. Disabling an
 * account keeps the data.
 */
const BLOCKED_PATHS = new Set(["/admin/impersonate-user", "/admin/stop-impersonating", "/admin/remove-user"]);

/**
 * Logs sign-in attempts for existing accounts (successful and failed). A plugin, not a hook in
 * the options, so it runs after the two-factor plugin: a password sign-in that still needs the
 * code has turned into `twoFactorRedirect` by then and is logged only when the code is checked.
 */
function signInLog(db: Db) {
  return {
    id: "trackalizer-sign-in-log",
    hooks: {
      after: [
        {
          matcher: (ctx: { path?: string }) => !!ctx.path && ctx.path in LOGIN_PATHS,
          handler: createAuthMiddleware(async (ctx) => {
            const method = LOGIN_PATHS[ctx.path];
            if (!method) return;
            // Password correct, second factor still to come: logged once the code was checked
            const returned = ctx.context.returned as { twoFactorRedirect?: boolean } | undefined;
            if (returned && typeof returned === "object" && returned.twoFactorRedirect) return;
            const headers = ctx.headers ?? ctx.request?.headers;
            // A code checked without a pending sign-in (its "two_factor" cookie) confirms switching
            // two-factor authentication on – no sign-in
            if (ctx.path.startsWith("/two-factor/") && !/(^|[;\s.])two_factor=/.test(headers?.get("cookie") ?? "")) return;
            const success = !isAPIError(ctx.context.returned) && !!ctx.context.newSession;
            let userId = ctx.context.newSession?.user.id;
            const email = (ctx.body as { email?: unknown } | undefined)?.email;
            if (!userId && typeof email === "string") {
              userId = db
                .select({ id: schema.user.id })
                .from(schema.user)
                .where(eq(schema.user.email, email.trim().toLowerCase()))
                .get()?.id;
            }
            if (!userId) return; // unknown account (or failed passkey/code): nothing to show to anyone
            db.insert(schema.loginEvent)
              .values({
                userId,
                method,
                success,
                ipAddress: headers ? getIP(headers, ctx.context.options) : null,
                userAgent: headers?.get("user-agent")?.slice(0, 500) ?? null,
              })
              .run();
            const cutoff = new Date(Date.now() - LOGIN_EVENT_DAYS * 86_400_000);
            db.delete(schema.loginEvent)
              .where(and(eq(schema.loginEvent.userId, userId), lt(schema.loginEvent.createdAt, cutoff)))
              .run();
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

/** `passkeyOrigins`: the web origin and the Android app's (updated in place when an APK is uploaded). */
export function createAuth(
  db: Db,
  env: Env,
  secret: string,
  passkeyOrigins: string[] = [new URL(env.PUBLIC_URL).origin],
  options: { rateLimit?: boolean; setupCode?: string | null } = {},
) {
  const publicUrl = new URL(env.PUBLIC_URL);

  return betterAuth({
    appName: "Trackalizer",
    baseURL: env.PUBLIC_URL,
    basePath: "/api/auth",
    secret,
    // "trackalizer://" is the Android app (deep-link scheme in apps/mobile/app.json).
    trustedOrigins: [publicUrl.origin, "trackalizer://", ...env.TRUSTED_ORIGINS],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    // Production default, set explicitly so tests check it too (Better Auth skips it under test).
    advanced: { disableOriginCheck: false },
    ...(options.rateLimit === undefined ? {} : { rateLimit: { enabled: options.rateLimit } }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
    },
    plugins: [
      passkey({
        rpID: publicUrl.hostname,
        rpName: "Trackalizer",
        origin: passkeyOrigins,
      }),
      // User management under System: create, disable (ban), set password; role "admin" or "user"
      admin({ defaultRole: "user", adminRoles: ["admin"] }),
      // Optional per account: a password sign-in then asks for an authenticator code (TOTP) or a
      // backup code; passkeys need none (they are two factors already). Trusted devices: 30 days.
      twoFactor({ issuer: "Trackalizer" }),
      // Last: sees the final answer of the other plugins (see signInLog)
      signInLog(db),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (BLOCKED_PATHS.has(ctx.path)) throw new APIError("NOT_FOUND");
        // Self sign-up only for the first account; admin-created users go through /admin/create-user
        if (ctx.path === "/sign-up/email") {
          if (!isSignupOpen(db)) throw new APIError("FORBIDDEN", { message: "Sign-up is disabled", code: "SIGNUP_DISABLED" });
          // The first account needs the setup code from the log (or SETUP_TOKEN)
          const body = ctx.body as { setupCode?: unknown } | undefined;
          if (!options.setupCode || !sameCode(body?.setupCode, options.setupCode)) {
            throw new APIError("FORBIDDEN", { message: "Setup code required", code: "SETUP_CODE_INVALID" });
          }
          if (body) delete body.setupCode;
        }
        // Better Auth applies the minimum length to sign-up and set-password, not to create-user
        if (ctx.path === "/admin/create-user") {
          const password = (ctx.body as { password?: unknown } | undefined)?.password;
          if (typeof password === "string" && password.length < MIN_PASSWORD_LENGTH) {
            throw new APIError("BAD_REQUEST", { message: "Password too short", code: "PASSWORD_TOO_SHORT" });
          }
        }
        // The instance keeps at least one active admin (else only a database edit helps)
        const body = ctx.body as Record<string, unknown> | undefined;
        if (typeof body?.userId === "string" && leavesAdmins(ctx.path, body) && isLastAdmin(db, body.userId)) {
          throw new APIError("BAD_REQUEST", { message: "The last admin cannot be removed", code: "LAST_ADMIN" });
        }
        // A changed password always ends the account's other sessions
        if (ctx.path === "/change-password") {
          return { context: { body: { ...(ctx.body as object), revokeOtherSessions: true } } };
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        // A password set by an admin ends all sessions of that account
        if (ctx.path === "/admin/set-user-password" && !isAPIError(ctx.context.returned)) {
          const userId = (ctx.body as { userId?: unknown } | undefined)?.userId;
          if (typeof userId === "string") await ctx.context.internalAdapter.deleteUserSessions(userId);
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // The first account is the instance's admin. Checked again right before the insert:
          // two sign-ups at the same time both pass the check before the password hash
          before: async (user, ctx) => {
            const open = isSignupOpen(db);
            if (ctx?.path === "/sign-up/email" && !open) {
              throw new APIError("FORBIDDEN", { message: "Sign-up is disabled", code: "SIGNUP_DISABLED" });
            }
            return open ? { data: { ...user, role: "admin" } } : { data: user };
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * The Android app cannot set an Origin header; its auth client sends the scheme as
 * "expo-origin" instead. Use it as origin so Better Auth's origin check applies to the app as
 * well (same as the server part of @better-auth/expo, without pulling Expo into the server).
 */
export function withAppOrigin(request: Request): Request {
  const appOrigin = request.headers.get("expo-origin");
  if (!appOrigin || request.headers.get("origin")) return request;
  const headers = new Headers(request.headers);
  headers.set("origin", appOrigin);
  return new Request(request, { headers });
}
