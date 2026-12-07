import {
  AI_FEATURES,
  aiBodyInputSchema,
  aiDatesInputSchema,
  aiOdometerInputSchema,
  aiPumpInputSchema,
  aiEstimateInputSchema,
  aiFeatureSettingsSchema,
  aiLabelInputSchema,
  aiSettingsInputSchema,
  type AiFeature,
} from "@trackalizer/shared";
import { Hono } from "hono";
import { AiError, isKnownModel, type AiErrorCode, type AiService } from "../ai.ts";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

const STATUS: Record<AiErrorCode, 409 | 422 | 429 | 502> = {
  ai_not_configured: 409,
  ai_refused: 422,
  ai_unreadable: 422,
  ai_invalid_key: 502,
  ai_model_not_found: 502,
  ai_rate_limited: 429,
  ai_unreachable: 502,
  ai_failed: 502,
};

/** HTTP status for an AI error code. */
export const aiErrorStatus = (code: AiErrorCode) => STATUS[code];

/** Runs an AI call; AI errors become `{ error }` with a matching status. */
async function answer<T>(run: () => Promise<T>): Promise<[T | { error: AiErrorCode }, 200 | (typeof STATUS)[AiErrorCode]]> {
  try {
    return [await run(), 200];
  } catch (err) {
    if (err instanceof AiError) return [{ error: err.code }, STATUS[err.code]];
    throw err;
  }
}

export function aiRoutes(ai: AiService) {
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/settings", (c) => c.json(ai.settings(c.get("user")!.id)))
    .put("/settings", zodValidator("json", aiSettingsInputSchema), (c) => {
      const input = c.req.valid("json");
      if (!isKnownModel(input.provider, input.model)) return c.json({ error: "invalid_input" }, 400);
      return c.json(ai.save(c.get("user")!.id, input));
    })
    .put("/features/:feature", zodValidator("json", aiFeatureSettingsSchema), (c) => {
      const feature = c.req.param("feature") as AiFeature;
      const input = c.req.valid("json");
      const userId = c.get("user")!.id;
      if (!AI_FEATURES.includes(feature)) return c.json({ error: "not_found" }, 404);
      if (input.model !== null && !isKnownModel(ai.settings(userId).provider, input.model)) {
        return c.json({ error: "invalid_input" }, 400);
      }
      return c.json(ai.saveFeature(userId, feature, input));
    })
    .post("/test", async (c) => c.json(await ai.test(c.get("user")!.id)))
    .post("/estimate", zodValidator("json", aiEstimateInputSchema), async (c) =>
      c.json(...(await answer(() => ai.estimate(c.get("user")!.id, c.req.valid("json"))))),
    )
    .post("/label", zodValidator("json", aiLabelInputSchema), async (c) =>
      c.json(...(await answer(() => ai.readLabel(c.get("user")!.id, c.req.valid("json"))))),
    )
    .post("/body", zodValidator("json", aiBodyInputSchema), async (c) =>
      c.json(...(await answer(() => ai.readBody(c.get("user")!.id, c.req.valid("json"))))),
    )
    .post("/odometer", zodValidator("json", aiOdometerInputSchema), async (c) =>
      c.json(...(await answer(() => ai.readOdometer(c.get("user")!.id, c.req.valid("json"))))),
    )
    .post("/pump", zodValidator("json", aiPumpInputSchema), async (c) =>
      c.json(...(await answer(() => ai.readPump(c.get("user")!.id, c.req.valid("json"))))),
    )
    .post("/dates", zodValidator("json", aiDatesInputSchema), async (c) =>
      c.json(...(await answer(() => ai.readDates(c.get("user")!.id, c.req.valid("json"))))),
    );
}
