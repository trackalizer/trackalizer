import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./types.ts";

type AuthedEnv = AppEnv & { Variables: { user: NonNullable<AppEnv["Variables"]["user"]> } };

/** Rejects requests without a valid session. */
export const requireUser = createMiddleware<AuthedEnv>(async (c, next) => {
  if (!c.get("user")) return c.json({ error: "unauthorized" }, 401);
  await next();
});

/** Instance settings (System): only for admins. */
export const requireAdmin = createMiddleware<AuthedEnv>(async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  await next();
});
