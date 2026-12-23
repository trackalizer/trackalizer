import { bankStatementImportSchema, paperlessQuerySchema, paperlessSettingsInputSchema } from "@trackalizer/shared";
import { AiError, type AiService } from "../ai.ts";
import { importBankStatement, listBankStatements, readBankStatement, StatementError } from "../bankStatements.ts";
import { aiErrorStatus } from "./ai.ts";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { DepotOrderService } from "../depotOrders.ts";
import { syncStatements } from "../portfolios.ts";
import { PaperlessError, type PaperlessErrorCode, type PaperlessService } from "../paperless.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

const STATUS: Record<PaperlessErrorCode, 400 | 404 | 409 | 422 | 502> = {
  paperless_not_configured: 409,
  paperless_token_required: 400,
  paperless_address_not_allowed: 422,
  paperless_invalid_token: 502,
  paperless_unreachable: 502,
  paperless_tag_not_found: 409,
  not_found: 404,
};

/** Runs a Paperless (or AI) call; their errors become `{ error }` with a matching status. */
async function answer<T>(run: () => Promise<T>): Promise<[T | { error: string }, 200 | 400 | 404 | 409 | 422 | 429 | 502]> {
  try {
    return [await run(), 200];
  } catch (err) {
    if (err instanceof PaperlessError) return [{ error: err.code }, STATUS[err.code]];
    if (err instanceof StatementError) return [{ error: err.code }, err.code === "not_found" ? 404 : 422];
    if (err instanceof AiError) return [{ error: err.code }, aiErrorStatus(err.code)];
    throw err;
  }
}

/** The user's Paperless-ngx: settings (token write-only), connection test, documents (read only). */
export function paperlessRoutes(paperless: PaperlessService, ai: AiService, orders: DepotOrderService) {
  return new Hono<AppEnv>()
    .use(requireUser)
    .get("/settings", (c) => c.json(paperless.settings(c.get("user")!.id)))
    .put("/settings", zodValidator("json", paperlessSettingsInputSchema), async (c) => {
      const [body, status] = await answer(async () => paperless.save(c.get("user")!.id, c.req.valid("json")));
      return c.json(body, status);
    })
    .post("/test", async (c) => {
      const [body, status] = await answer(() => paperless.test(c.get("user")!.id));
      return c.json(body, status);
    })
    .get("/documents", zodValidator("query", paperlessQuerySchema), async (c) => {
      const [body, status] = await answer(() => paperless.documents(c.get("user")!.id, c.req.valid("query")));
      return c.json(body, status);
    })
    // DKB income statements → the depots' statements (taxes withheld, advance lump sums, allowance left)
    .post("/statements/sync", async (c) => {
      const [body, status] = await answer(() => syncStatements(c.get("db"), paperless, c.get("user")!.id));
      return c.json(body, status);
    })
    // Purchase statements → price and shares of orders fetched without them
    .post("/orders/sync", async (c) => {
      const [body, status] = await answer(() => orders.sync(c.get("user")!.id));
      return c.json(body, status);
    })
    // Bank statements of an account: list (by its account number), read one (AI), import what was read
    .get("/bank-statements/:accountId", async (c) => {
      const [body, status] = await answer(() => listBankStatements(c.get("db"), paperless, c.get("user")!.id, c.req.param("accountId")));
      return c.json(body, status);
    })
    .post("/bank-statements/:accountId/:documentId/read", async (c) => {
      const id = Number(c.req.param("documentId"));
      if (!Number.isInteger(id) || id < 1) return c.json({ error: "invalid_input" }, 400);
      const [body, status] = await answer(() => readBankStatement(c.get("db"), paperless, ai, c.get("user")!.id, c.req.param("accountId"), id));
      return c.json(body, status);
    })
    .post("/bank-statements/:accountId/import", zodValidator("json", bankStatementImportSchema), async (c) => {
      const input = c.req.valid("json");
      const [body, status] = await answer(async () => {
        const doc = await paperless.document(c.get("user")!.id, input.documentId);
        return importBankStatement(c.get("db"), c.get("user")!.id, c.req.param("accountId"), input, doc.title);
      });
      return c.json(body, status === 200 ? 201 : status);
    })
    .get("/documents/:id", async (c) => {
      const id = Number(c.req.param("id"));
      if (!Number.isInteger(id) || id < 1) return c.json({ error: "invalid_input" }, 400);
      const [body, status] = await answer(() => paperless.document(c.get("user")!.id, id));
      return c.json(body, status);
    });
}
