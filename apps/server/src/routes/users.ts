import { apiToken, loginEvent, oauthCode, twoFactor, user } from "@trackalizer/db";
import type { UserAdminDto } from "@trackalizer/shared";
import { asc, eq, max } from "drizzle-orm";
import { Hono } from "hono";
import { requireAdmin } from "../middleware.ts";
import type { AppEnv } from "../types.ts";

/**
 * System → Users (admins): the accounts with role, state and last sign-in. Changes (create,
 * disable, set password) go through Better Auth's admin endpoints under /api/auth/admin; resetting
 * two-factor authentication is ours.
 */
export const userRoutes = new Hono<AppEnv>()
  .use(requireAdmin)
  // After a new password: the account's API tokens, OAuth grants and pending OAuth codes go too
  .delete("/:id/tokens", (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    if (!db.select({ id: user.id }).from(user).where(eq(user.id, id)).get()) return c.json({ error: "not_found" }, 404);
    db.delete(apiToken).where(eq(apiToken.userId, id)).run();
    db.delete(oauthCode).where(eq(oauthCode.userId, id)).run();
    return c.body(null, 204);
  })
  // Two-factor authentication off for an account that lost its phone and backup codes
  .post("/:id/two-factor/reset", (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const found = db.update(user).set({ twoFactorEnabled: false, updatedAt: new Date() }).where(eq(user.id, id)).returning({ id: user.id }).all();
    if (!found.length) return c.json({ error: "not_found" }, 404);
    db.delete(twoFactor).where(eq(twoFactor.userId, id)).run();
    return c.body(null, 204);
  })
  .get("/", (c) => {
  const db = c.get("db");
  const lastSignIn = db
    .select({ userId: loginEvent.userId, at: max(loginEvent.createdAt).as("at") })
    .from(loginEvent)
    .where(eq(loginEvent.success, true))
    .groupBy(loginEvent.userId)
    .as("last_sign_in");
  const rows = db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      twoFactor: user.twoFactorEnabled,
      createdAt: user.createdAt,
      lastSignInAt: lastSignIn.at,
    })
    .from(user)
    .leftJoin(lastSignIn, eq(lastSignIn.userId, user.id))
    .orderBy(asc(user.createdAt))
    .all();
  return c.json(
    rows.map(
      (r): UserAdminDto => ({
        id: r.id,
        name: r.name,
        email: r.email,
        role: r.role === "admin" ? "admin" : "user",
        banned: r.banned,
        twoFactor: r.twoFactor,
        createdAt: r.createdAt.toISOString(),
        lastSignInAt: r.lastSignInAt === null ? null : new Date(r.lastSignInAt).toISOString(),
      }),
    ),
  );
});
