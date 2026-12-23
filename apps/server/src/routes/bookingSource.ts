import { bookingSourceFetchInputSchema, bookingSourceSettingsInputSchema } from "@trackalizer/shared";
import { Hono } from "hono";
import { BookingSourceError, type BookingSourceService } from "../bookingSource.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

async function answer<T>(run: () => T | Promise<T>): Promise<[T | { error: string }, 200 | BookingSourceError["status"]]> {
  try {
    return [await run(), 200];
  } catch (err) {
    if (err instanceof BookingSourceError) return [{ error: err.code }, err.status];
    throw err;
  }
}

/** The user's external booking source: settings (token write-only), banks, fetches (PIN passed on, never stored). */
export function bookingSourceRoutes(source: BookingSourceService) {
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/settings", (c) => c.json(source.settings(c.get("user")!.id)))
    .put("/settings", zodValidator("json", bookingSourceSettingsInputSchema), async (c) => {
      const [body, status] = await answer(() => source.save(c.get("user")!.id, c.req.valid("json")));
      return c.json(body, status);
    })
    .get("/banks", async (c) => {
      const [body, status] = await answer(() => source.banks(c.get("user")!.id));
      return c.json(body, status);
    })
    .post("/fetches", zodValidator("json", bookingSourceFetchInputSchema), async (c) => {
      const { bank, secret } = c.req.valid("json");
      const [body, status] = await answer(() => source.start(c.get("user")!.id, bank, secret));
      return c.json(body, status === 200 ? 202 : status);
    })
    .get("/fetches/:id", async (c) => {
      const [body, status] = await answer(() => source.state(c.get("user")!.id, c.req.param("id")));
      return c.json(body, status);
    })
    .post("/fetches/:id/import", async (c) => {
      const [body, status] = await answer(() => source.take(c.get("user")!.id, c.req.param("id")));
      return c.json(body, status);
    })
    .delete("/fetches/:id", async (c) => {
      const [body, status] = await answer(() => source.cancel(c.get("user")!.id, c.req.param("id")));
      return body && status !== 200 ? c.json(body, status) : c.body(null, 204);
    });
}
