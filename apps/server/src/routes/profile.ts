import { loginEvent, session, user, userPhoto, userProfile, userSetting, type Db } from "@trackalizer/db";
import { areaSettingsSchema, completeAreaSettings, profileSchema, type AreaSetting, type LoginEventDto, type Profile, type SessionDto } from "@trackalizer/shared";
import { and, desc, eq, gt } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** Body data for the energy calculation, or null if not entered (or no longer valid). */
export function loadProfile(db: Db, userId: string): Profile | null {
  const row = db.select().from(userProfile).where(eq(userProfile.userId, userId)).get();
  if (!row) return null;
  const parsed = profileSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

const AREAS_KEY = "areas";

/** Areas of the app (on/off, tab bar) for a user, completed to all known areas. */
function loadAreas(db: Db, userId: string): AreaSetting[] {
  const row = db
    .select()
    .from(userSetting)
    .where(and(eq(userSetting.userId, userId), eq(userSetting.key, AREAS_KEY)))
    .get();
  return completeAreaSettings(row?.value);
}

/** The browser resizes photos to 256 px; this leaves plenty of room. */
const MAX_PHOTO_BYTES = 300 * 1024;
const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"];

export const profileRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/body", async (c) => c.json(loadProfile(c.get("db"), c.get("user")!.id)))
  .get("/areas", (c) => c.json(loadAreas(c.get("db"), c.get("user")!.id)))
  .put("/areas", zodValidator("json", areaSettingsSchema), (c) => {
    const userId = c.get("user")!.id;
    const value = completeAreaSettings(c.req.valid("json"));
    c.get("db")
      .insert(userSetting)
      .values({ userId, key: AREAS_KEY, value })
      .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
      .run();
    return c.json(value);
  })
  // Signed-in devices. Better Auth's list-sessions demands a session younger than a day
  // ("fresh"), which a long-lived sign-in never is – so the list comes from here.
  .get("/sessions", (c) => {
    const rows = c
      .get("db")
      .select()
      .from(session)
      .where(and(eq(session.userId, c.get("user")!.id), gt(session.expiresAt, new Date())))
      .orderBy(desc(session.createdAt))
      .all();
    return c.json(
      rows.map(
        (r): SessionDto => ({ id: r.id, ipAddress: r.ipAddress, userAgent: r.userAgent, createdAt: r.createdAt.toISOString() }),
      ),
    );
  })
  /** Signs out one device of the own account (its session ends at once). */
  .delete("/sessions/:id", (c) => {
    const deleted = c
      .get("db")
      .delete(session)
      .where(and(eq(session.id, c.req.param("id")), eq(session.userId, c.get("user")!.id)))
      .returning({ id: session.id })
      .all();
    return deleted.length ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  /** Last sign-in attempts of the own account (kept LOGIN_EVENT_DAYS). */
  .get("/logins", (c) => {
    const rows = c
      .get("db")
      .select()
      .from(loginEvent)
      .where(eq(loginEvent.userId, c.get("user")!.id))
      .orderBy(desc(loginEvent.createdAt), desc(loginEvent.id))
      .limit(100)
      .all();
    return c.json(
      rows.map(
        (r): LoginEventDto => ({
          id: r.id,
          method: r.method === "passkey" ? "passkey" : "password",
          success: r.success,
          ipAddress: r.ipAddress,
          userAgent: r.userAgent,
          createdAt: r.createdAt.toISOString(),
        }),
      ),
    );
  })
  .put("/body", zodValidator("json", profileSchema), async (c) => {
    const body = c.req.valid("json");
    const userId = c.get("user")!.id;
    c.get("db")
      .insert(userProfile)
      .values({ userId, ...body })
      .onConflictDoUpdate({ target: userProfile.userId, set: body })
      .run();
    return c.json(body);
  })
  .get("/photo", async (c) => {
    const row = c.get("db").select().from(userPhoto).where(eq(userPhoto.userId, c.get("user")!.id)).get();
    if (!row) return c.json({ error: "not_found" }, 404);
    // The URL carries a version (?v=…), so the browser may keep it.
    return c.body(new Uint8Array(row.data), 200, {
      "content-type": row.contentType,
      "cache-control": "private, max-age=31536000, immutable",
    });
  })
  // Body: the image itself (Content-Type image/webp, image/jpeg or image/png).
  .put("/photo", async (c) => {
    const contentType = c.req.header("content-type")?.split(";")[0]?.trim() ?? "";
    if (!PHOTO_TYPES.includes(contentType)) return c.json({ error: "invalid_image" }, 400);
    const data = Buffer.from(await c.req.arrayBuffer());
    if (data.length === 0) return c.json({ error: "invalid_image" }, 400);
    if (data.length > MAX_PHOTO_BYTES) return c.json({ error: "image_too_large" }, 413);

    const db = c.get("db");
    const userId = c.get("user")!.id;
    const image = `/api/profile/photo?v=${Date.now()}`;
    db.transaction((tx) => {
      tx.insert(userPhoto)
        .values({ userId, contentType, data })
        .onConflictDoUpdate({ target: userPhoto.userId, set: { contentType, data } })
        .run();
      tx.update(user).set({ image, updatedAt: new Date() }).where(eq(user.id, userId)).run();
    });
    return c.json({ image });
  })
  .delete("/photo", async (c) => {
    const db = c.get("db");
    const userId = c.get("user")!.id;
    db.transaction((tx) => {
      tx.delete(userPhoto).where(eq(userPhoto.userId, userId)).run();
      tx.update(user).set({ image: null, updatedAt: new Date() }).where(eq(user.id, userId)).run();
    });
    return c.body(null, 204);
  });
