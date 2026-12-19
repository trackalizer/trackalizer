import { contract, pensionClaim, pensionValue } from "@trackalizer/db";
import { PENSION_VALUE_KEYS, parsePensionCsv, pensionClaimInputSchema, pensionDeductionsSchema, pensionImportSchema, pensionValueInputSchema } from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import { claimDtos, importPensions, ownClaim, pensionsOverview, savePensionDeductions } from "../pensions.ts";
import { serverToday } from "./goals.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

/** Pension entitlements (mounted at /budget/pensions): list, CSV import of the Digitale Rentenübersicht, entry by hand. */
export const pensionRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(pensionsOverview(c.get("db"), c.get("user")!.id, serverToday())))
  .post("/import", zodValidator("json", pensionImportSchema), (c) => {
    const { csv, dryRun } = c.req.valid("json");
    const parsed = parsePensionCsv(csv);
    if (!parsed) return c.json({ error: "pension_csv_unknown" }, 400);
    return c.json(importPensions(c.get("db"), c.get("user")!.id, parsed.rows, parsed.skipped, dryRun));
  })
  // The deductions in retirement (a setting; before "/:id")
  .put("/deductions", zodValidator("json", pensionDeductionsSchema), (c) => {
    const value = c.req.valid("json");
    savePensionDeductions(c.get("db"), c.get("user")!.id, value);
    return c.json(value);
  })
  .post("/", zodValidator("json", pensionClaimInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (input.contractId && !ownsContract(db, me, input.contractId)) return c.json({ error: "not_found" }, 404);
    const row = db.insert(pensionClaim).values({ ...input, userId: me }).returning().get();
    return c.json(claimDtos(db, me, [row])[0], 201);
  })
  .put("/:id", zodValidator("json", pensionClaimInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const input = c.req.valid("json");
    if (!ownClaim(db, me, c.req.param("id")) || (input.contractId && !ownsContract(db, me, input.contractId))) return c.json({ error: "not_found" }, 404);
    const row = db.update(pensionClaim).set(input).where(eq(pensionClaim.id, c.req.param("id"))).returning().get()!;
    return c.json(claimDtos(db, me, [row])[0]);
  })
  .delete("/:id", (c) => {
    const res = c.get("db").delete(pensionClaim).where(and(eq(pensionClaim.id, c.req.param("id")), eq(pensionClaim.userId, c.get("user")!.id))).run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })
  // A value set per reference date: the same date again replaces it
  .post("/:id/values", zodValidator("json", pensionValueInputSchema), (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const claim = ownClaim(db, me, c.req.param("id"));
    if (!claim) return c.json({ error: "not_found" }, 404);
    const { asOf, ...values } = c.req.valid("json");
    const set = { ...Object.fromEntries(PENSION_VALUE_KEYS.map((k) => [k, values[k]])), currentCapital: values.currentCapital };
    db.insert(pensionValue)
      .values({ claimId: claim.id, asOf, ...set })
      .onConflictDoUpdate({ target: [pensionValue.claimId, pensionValue.asOf], set })
      .run();
    return c.json(claimDtos(db, me, [claim])[0], 201);
  })
  .delete("/:id/values/:valueId", (c) => {
    const db = c.get("db");
    const me = c.get("user")!.id;
    const claim = ownClaim(db, me, c.req.param("id"));
    if (!claim) return c.json({ error: "not_found" }, 404);
    const res = db.delete(pensionValue).where(and(eq(pensionValue.id, c.req.param("valueId")), eq(pensionValue.claimId, claim.id))).run();
    return res.changes ? c.json(claimDtos(db, me, [claim])[0]) : c.json({ error: "not_found" }, 404);
  });

const ownsContract = (db: Parameters<typeof ownClaim>[0], me: string, id: string) => !!db.select({ id: contract.id }).from(contract).where(and(eq(contract.id, id), eq(contract.userId, me))).get();
