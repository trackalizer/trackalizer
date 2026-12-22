import { securityDataSettingsSchema } from "@trackalizer/shared";
import { Hono } from "hono";
import { requireAdmin, requireUser } from "../middleware.ts";
import type { PriceService } from "../prices.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** A run on demand fetches for the whole instance: at most one per this time, from any account. */
const MANUAL_INTERVAL_MS = 5 * 60_000;

/** Automatic price fetching: status (the user's own securities only) and a run on demand. */
export const priceFetchRoutes = (prices: PriceService) => {
  let lastManual = -Infinity;
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/", (c) => c.json(prices.status(c.get("user")!.id)))
    .post("/", async (c) => {
      if (Date.now() - lastManual < MANUAL_INTERVAL_MS) return c.json({ error: "price_fetch_too_soon" }, 429);
      lastManual = Date.now();
      const result = await prices.sync();
      return c.json(result);
    })
    // Instance setting (System → Prices & dividends; changing it: admins)
    .get("/settings", (c) => c.json(prices.settings()))
    .put("/settings", requireAdmin, zodValidator("json", securityDataSettingsSchema), (c) => c.json(prices.saveSettings(c.req.valid("json"))));
};
