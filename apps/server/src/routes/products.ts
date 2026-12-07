import { product, type Db } from "@trackalizer/db";
import { productInputSchema, type ProductDto, type ProductUnit } from "@trackalizer/shared";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";
import { categoryExists } from "./budget.ts";

type ProductRow = typeof product.$inferSelect;

const toDto = (r: ProductRow): ProductDto => ({ id: r.id, name: r.name, brand: r.brand, unit: r.unit as ProductUnit, packageAmount: r.packageAmount, budgetCategoryId: r.budgetCategoryId });

export function listProducts(db: Db, me: string): ProductDto[] {
  return db.select().from(product).where(eq(product.userId, me)).orderBy(asc(product.name)).all().map(toDto);
}

/** Things bought that are not food, one row per concrete article; owned by the account. */
export const productRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => c.json(listProducts(c.get("db"), c.get("user")!.id)))
  .post("/", zodValidator("json", productInputSchema), (c) => {
    if (!categoryExists(c.get("db"), c.req.valid("json").budgetCategoryId)) return c.json({ error: "not_found" }, 404);
    const row = c.get("db").insert(product).values({ ...c.req.valid("json"), userId: c.get("user")!.id }).returning().get();
    return c.json(toDto(row), 201);
  })
  .put("/:id", zodValidator("json", productInputSchema), (c) => {
    if (!categoryExists(c.get("db"), c.req.valid("json").budgetCategoryId)) return c.json({ error: "not_found" }, 404);
    const row = c
      .get("db")
      .update(product)
      .set(c.req.valid("json"))
      .where(and(eq(product.id, c.req.param("id")), eq(product.userId, c.get("user")!.id)))
      .returning()
      .get();
    return row ? c.json(toDto(row)) : c.json({ error: "not_found" }, 404);
  })
  // Receipt lines keep their price but lose the product (and count as open again in open receipts)
  .delete("/:id", (c) => {
    const res = c
      .get("db")
      .delete(product)
      .where(and(eq(product.id, c.req.param("id")), eq(product.userId, c.get("user")!.id)))
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
