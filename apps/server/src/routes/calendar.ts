import { randomBytes } from "node:crypto";
import { calendar, calendarEvent, userSetting, type Db } from "@trackalizer/db";
import {
  calendarInputSchema,
  createCalendarSchema,
  eventBatchSchema,
  eventInputSchema,
  isValidTimeZone,
  occurrencesQuerySchema,
  remindersQuerySchema,
  wasteNextSchema,
  type CalendarFeedDto,
} from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import {
  buildFeed,
  eventCounts,
  FEED_KEY,
  feedUser,
  isSynced,
  listCalendars,
  listOccurrences,
  listReminders,
  toCalendarDto,
  toEventDto,
  type CalendarService,
} from "../calendar.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { WasteError } from "../waste.ts";

const SERVER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Zone the client sends (`?timeZone=`), else the server's. */
function zoneOf(c: { req: { query(key: string): string | undefined } }): string {
  const tz = c.req.query("timeZone");
  return tz && isValidTimeZone(tz) ? tz : SERVER_ZONE;
}

function ownCalendar(db: Db, userId: string, id: string) {
  return db.select().from(calendar).where(and(eq(calendar.id, id), eq(calendar.userId, userId))).get();
}

function ownEvent(db: Db, userId: string, id: string) {
  return db
    .select({ e: calendarEvent, kind: calendar.kind })
    .from(calendarEvent)
    .innerJoin(calendar, eq(calendar.id, calendarEvent.calendarId))
    .where(and(eq(calendarEvent.id, id), eq(calendarEvent.userId, userId)))
    .get();
}

/** Public: the ICS feed for phone calendar apps, addressed by its secret token. */
export const calendarFeedRoutes = new Hono<AppEnv>().get("/:file", (c) => {
  const token = c.req.param("file").replace(/\.ics$/, "");
  const userId = feedUser(c.get("db"), token);
  if (!userId) return c.json({ error: "not_found" }, 404);
  const lang = c.req.query("lang") === "en" ? "en" : "de";
  return c.body(buildFeed(c.get("db"), userId, lang), 200, {
    "content-type": "text/calendar; charset=utf-8",
    "cache-control": "no-store",
  });
});

export function calendarRoutes(service: CalendarService, publicUrl: string) {
  const feedUrl = (token: string) => `${publicUrl.replace(/\/$/, "")}/api/calendar/feed/${token}.ics`;

  return (
    new Hono<AppEnv>()
      .use(requireUser)
      .get("/calendars", (c) => {
        const userId = c.get("user")!.id;
        const counts = eventCounts(c.get("db"), userId);
        return c.json(listCalendars(c.get("db"), userId, zoneOf(c)).map((r) => toCalendarDto(r, counts.get(r.id))));
      })
      .post("/calendars", zodValidator("json", createCalendarSchema), async (c) => {
        const input = c.req.valid("json");
        const userId = c.get("user")!.id;
        const row = c
          .get("db")
          .insert(calendar)
          .values({
            userId,
            kind: input.kind,
            name: input.name,
            color: input.color,
            icon: input.icon,
            reminders: input.reminders,
            visible: input.visible,
            inFeed: input.inFeed,
            timeZone: input.timeZone,
            url: input.kind === "subscription" ? input.url : null,
            config: input.kind === "waste" ? input.waste : input.kind === "holidays" ? input.holidays : null,
          })
          .returning()
          .get();
        const synced = isSynced(row.kind) ? await service.sync(row.id) : row;
        return c.json(toCalendarDto(synced, eventCounts(c.get("db"), userId).get(row.id)), 201);
      })
      .put("/calendars/:id", zodValidator("json", calendarInputSchema), (c) => {
        const userId = c.get("user")!.id;
        const row = ownCalendar(c.get("db"), userId, c.req.param("id"));
        if (!row) return c.json({ error: "not_found" }, 404);
        const input = c.req.valid("json");
        const updated = c
          .get("db")
          .update(calendar)
          .set({ name: input.name, color: input.color, icon: input.icon, reminders: input.reminders, visible: input.visible, inFeed: input.inFeed })
          .where(eq(calendar.id, row.id))
          .returning()
          .get()!;
        return c.json(toCalendarDto(updated, eventCounts(c.get("db"), userId).get(row.id)));
      })
      .delete("/calendars/:id", (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const row = ownCalendar(db, userId, c.req.param("id"));
        if (!row) return c.json({ error: "not_found" }, 404);
        if (row.kind === "birthdays" || row.kind === "vehicles" || row.kind === "inventory") return c.json({ error: "calendar_builtin" }, 409);
        if (row.kind === "local") {
          const locals = db.select({ id: calendar.id }).from(calendar).where(and(eq(calendar.userId, userId), eq(calendar.kind, "local"))).all();
          if (locals.length <= 1) return c.json({ error: "calendar_last_local" }, 409);
        }
        db.delete(calendar).where(eq(calendar.id, row.id)).run();
        return c.body(null, 204);
      })
      .post("/calendars/:id/sync", async (c) => {
        const userId = c.get("user")!.id;
        const row = ownCalendar(c.get("db"), userId, c.req.param("id"));
        if (!row || !isSynced(row.kind)) return c.json({ error: "not_found" }, 404);
        const synced = await service.sync(row.id);
        return c.json(toCalendarDto(synced, eventCounts(c.get("db"), userId).get(row.id)));
      })
      .get("/occurrences", zodValidator("query", occurrencesQuerySchema), (c) => {
        const { from, to } = c.req.valid("query");
        const userId = c.get("user")!.id;
        const calendars = listCalendars(c.get("db"), userId, zoneOf(c));
        return c.json(listOccurrences(c.get("db"), userId, from, to, calendars));
      })
      .get("/reminders", zodValidator("query", remindersQuerySchema), (c) => {
        const q = c.req.valid("query");
        const from = new Date(q.from);
        const to = new Date(q.to);
        if (to <= from || to.getTime() - from.getTime() > 62 * 86_400_000) return c.json({ error: "invalid_range" }, 400);
        const userId = c.get("user")!.id;
        const calendars = listCalendars(c.get("db"), userId, zoneOf(c));
        return c.json(listReminders(c.get("db"), userId, from, to, calendars));
      })
      .get("/events/:id", (c) => {
        const found = ownEvent(c.get("db"), c.get("user")!.id, c.req.param("id"));
        if (!found) return c.json({ error: "not_found" }, 404);
        return c.json(toEventDto(found.e, found.kind));
      })
      .post("/events", zodValidator("json", eventInputSchema), (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const { occurrence: _, ...input } = c.req.valid("json");
        const cal = ownCalendar(db, userId, input.calendarId);
        if (!cal || cal.kind !== "local") return c.json({ error: "calendar_read_only" }, 400);
        const row = db.insert(calendarEvent).values({ ...input, userId }).returning().get();
        return c.json(toEventDto(row, cal.kind), 201);
      })
      .post("/events/batch", zodValidator("json", eventBatchSchema), (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const events = c.req.valid("json").map(({ occurrence: _, ...e }) => e);
        for (const id of new Set(events.map((e) => e.calendarId))) {
          if (ownCalendar(db, userId, id)?.kind !== "local") return c.json({ error: "calendar_read_only" }, 400);
        }
        const rows = db.transaction((tx) => events.map((e) => tx.insert(calendarEvent).values({ ...e, userId }).returning().get()));
        return c.json(rows.map((r) => toEventDto(r, "local")), 201);
      })
      // With `occurrence`: only that occurrence changes – cut out of the series, saved on its own
      .put("/events/:id", zodValidator("json", eventInputSchema), (c) => {
        const db = c.get("db");
        const userId = c.get("user")!.id;
        const found = ownEvent(db, userId, c.req.param("id"));
        if (!found) return c.json({ error: "not_found" }, 404);
        const { occurrence, ...input } = c.req.valid("json");
        const cal = ownCalendar(db, userId, input.calendarId);
        if (found.kind !== "local" || !cal || cal.kind !== "local") return c.json({ error: "calendar_read_only" }, 400);
        if (occurrence && found.e.recurrence) {
          const row = db.transaction((tx) => {
            tx.update(calendarEvent)
              .set({ exdates: [...new Set([...found.e.exdates, occurrence])] })
              .where(eq(calendarEvent.id, found.e.id))
              .run();
            return tx.insert(calendarEvent).values({ ...input, recurrence: null, userId }).returning().get();
          });
          return c.json(toEventDto(row, cal.kind), 201);
        }
        const row = db.update(calendarEvent).set(input).where(eq(calendarEvent.id, found.e.id)).returning().get()!;
        return c.json(toEventDto(row, cal.kind));
      })
      // ?occurrence=<start>: leave out only that occurrence of a series
      .delete("/events/:id", (c) => {
        const db = c.get("db");
        const found = ownEvent(db, c.get("user")!.id, c.req.param("id"));
        if (!found) return c.json({ error: "not_found" }, 404);
        if (found.kind !== "local") return c.json({ error: "calendar_read_only" }, 400);
        const occurrence = c.req.query("occurrence");
        if (occurrence && found.e.recurrence) {
          db.update(calendarEvent)
            .set({ exdates: [...new Set([...found.e.exdates, occurrence])] })
            .where(eq(calendarEvent.id, found.e.id))
            .run();
        } else {
          db.delete(calendarEvent).where(eq(calendarEvent.id, found.e.id)).run();
        }
        return c.body(null, 204);
      })
      .get("/feed", (c) => {
        const saved = c
          .get("db")
          .select({ value: userSetting.value })
          .from(userSetting)
          .where(and(eq(userSetting.userId, c.get("user")!.id), eq(userSetting.key, FEED_KEY)))
          .get()?.value as { token?: string } | undefined;
        return c.json({ url: saved?.token ? feedUrl(saved.token) : null } satisfies CalendarFeedDto);
      })
      // Creates the feed address, or replaces it (the old one stops working)
      .post("/feed", (c) => {
        const token = randomBytes(24).toString("base64url");
        const value = { token };
        c.get("db")
          .insert(userSetting)
          .values({ userId: c.get("user")!.id, key: FEED_KEY, value })
          .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
          .run();
        return c.json({ url: feedUrl(token) } satisfies CalendarFeedDto);
      })
      .delete("/feed", (c) => {
        c.get("db")
          .delete(userSetting)
          .where(and(eq(userSetting.userId, c.get("user")!.id), eq(userSetting.key, FEED_KEY)))
          .run();
        return c.body(null, 204);
      })
      // Waste providers and their directories, for picking the address
      .get("/waste/providers", (c) => c.json(service.waste.providers()))
      .post("/waste/next", zodValidator("json", wasteNextSchema), async (c) => {
        const { provider, path } = c.req.valid("json");
        try {
          return c.json(await service.waste.next(provider, path));
        } catch (e) {
          if (e instanceof WasteError) return c.json({ error: e.message }, e.message === "waste_provider_unknown" ? 404 : 502);
          throw e;
        }
      })
  );
}
