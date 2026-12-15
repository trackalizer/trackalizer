import { securityDataSettingsSchema } from "@trackalizer/shared";
import { Hono } from "hono";
import { requireAdmin, requireUser } from "../middleware.ts";
import { depotTransactions, ownPortfolios } from "../portfolios.ts";
import type { PriceService } from "../prices.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** Automatic price fetching: status (the user's own securities only) and a run on demand. */
export const priceFetchRoutes = (prices: PriceService) =>
  new Hono<AppEnv>()
    .use(requireUser)
    .get("/", (c) => {
      const db = c.get("db");
      const own = new Set(depotTransactions(db, ownPortfolios(db, c.get("user")!.id)).flatMap((t) => (t.isin ? [t.isin] : [])));
      const status = prices.status(c.get("user")!.id);
      return c.json({ ...status, securities: status.securities.filter((s) => own.has(s.isin)) });
    })
    .post("/", async (c) => {
      const result = await prices.sync();
      return c.json(result);
    })
    // Instance setting (System → Prices & dividends; changing it: admins)
    .get("/settings", (c) => c.json(prices.settings()))
    .put("/settings", requireAdmin, zodValidator("json", securityDataSettingsSchema), (c) => c.json(prices.saveSettings(c.req.valid("json"))));
