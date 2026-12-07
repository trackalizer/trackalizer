import { contact } from "@trackalizer/db";
import { contactInputSchema, contactMatches, contactSortKey, inGroup, type ContactDto } from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../middleware.ts";
import type { AppEnv } from "../types.ts";
import { zodValidator } from "../validation.ts";

type ContactRow = typeof contact.$inferSelect;

export function toContactDto(row: ContactRow): ContactDto {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    nickname: row.nickname,
    company: row.company,
    phones: row.phones,
    emails: row.emails,
    addresses: row.addresses,
    birthday: row.birthday,
    dates: row.dates,
    notes: row.notes,
    favorite: row.favorite,
    groups: row.groups,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The user's address book (a few hundred entries at most, so filtered and sorted in memory). */
export const contactRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", (c) => {
    const q = c.req.query("q") ?? "";
    const group = c.req.query("group");
    const rows = c.get("db").select().from(contact).where(eq(contact.userId, c.get("user")!.id)).all();
    const list = rows
      .map(toContactDto)
      .filter((x) => contactMatches(x, q) && (!group || inGroup(x, group)))
      .sort((a, b) => contactSortKey(a).localeCompare(contactSortKey(b)));
    return c.json(list);
  })
  .get("/:id", (c) => {
    const row = c
      .get("db")
      .select()
      .from(contact)
      .where(and(eq(contact.id, c.req.param("id")), eq(contact.userId, c.get("user")!.id)))
      .get();
    return row ? c.json(toContactDto(row)) : c.json({ error: "not_found" }, 404);
  })
  .post("/", zodValidator("json", contactInputSchema), (c) => {
    const row = c
      .get("db")
      .insert(contact)
      .values({ ...c.req.valid("json"), userId: c.get("user")!.id })
      .returning()
      .get();
    return c.json(toContactDto(row), 201);
  })
  .put("/:id", zodValidator("json", contactInputSchema), (c) => {
    const row = c
      .get("db")
      .update(contact)
      .set(c.req.valid("json"))
      .where(and(eq(contact.id, c.req.param("id")), eq(contact.userId, c.get("user")!.id)))
      .returning()
      .get();
    return row ? c.json(toContactDto(row)) : c.json({ error: "not_found" }, 404);
  })
  .delete("/:id", (c) => {
    const res = c
      .get("db")
      .delete(contact)
      .where(and(eq(contact.id, c.req.param("id")), eq(contact.userId, c.get("user")!.id)))
      .run();
    return res.changes ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  });
