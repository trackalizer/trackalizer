import { validator } from "hono/validator";
import type { z } from "zod";

/** Validates the request part with a zod schema; answers 400 with the issues otherwise. */
export function zodValidator<T extends z.ZodType>(target: "json" | "query", schema: T) {
  return validator(target, (value, c) => {
    const result = schema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_input", issues: result.error.issues }, 400);
    return result.data as z.infer<T>;
  });
}
