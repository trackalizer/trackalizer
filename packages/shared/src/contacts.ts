import { z } from "zod";
import { isValidContactDate } from "./calendar.ts";

const text = (max: number) => z.string().trim().max(max).default("");
const contactDate = z.string().refine(isValidContactDate, { message: "invalid_date" });

/** Phone number or email with an optional label ("mobile", "work" … – free text). */
const labeled = (max: number) => z.object({ label: text(50), value: z.string().trim().min(1).max(max) });

export const addressSchema = z.object({
  label: text(50),
  street: text(200),
  postalCode: text(20),
  city: text(100),
  country: text(100),
});
export type Address = z.infer<typeof addressSchema>;

export const contactInputSchema = z
  .object({
    firstName: text(100),
    lastName: text(100),
    nickname: text(100),
    company: text(200),
    phones: z.array(labeled(50)).max(20).default([]),
    emails: z.array(labeled(200)).max(20).default([]),
    addresses: z.array(addressSchema).max(10).default([]),
    /** "YYYY-MM-DD", or "--MM-DD" when the year is unknown. */
    birthday: contactDate.nullable().default(null),
    /** Further yearly dates (wedding day …). */
    dates: z.array(z.object({ label: z.string().trim().min(1).max(50), date: contactDate })).max(10).default([]),
    notes: z.string().max(5000).default(""),
    favorite: z.boolean().default(false),
    /** Groups ("Familie" …); duplicates (ignoring case) are dropped. */
    groups: z
      .array(z.string().trim().min(1).max(50))
      .max(20)
      .default([])
      .transform((g) => g.filter((x, i) => g.findIndex((y) => y.toLocaleLowerCase() === x.toLocaleLowerCase()) === i)),
  })
  .refine((c) => c.firstName || c.lastName || c.nickname || c.company, { path: ["firstName"], message: "required" });
export type ContactInput = z.input<typeof contactInputSchema>;

export interface ContactDto {
  id: string;
  firstName: string;
  lastName: string;
  nickname: string;
  company: string;
  phones: { label: string; value: string }[];
  emails: { label: string; value: string }[];
  addresses: Address[];
  birthday: string | null;
  dates: { label: string; date: string }[];
  notes: string;
  favorite: boolean;
  groups: string[];
  updatedAt: string;
}

/** Name to show: first and last name, else nickname, else company. */
export function contactName(c: Pick<ContactDto, "firstName" | "lastName" | "nickname" | "company">): string {
  return [c.firstName, c.lastName].filter(Boolean).join(" ") || c.nickname || c.company;
}

/** Sort key: last name first, so lists read like an address book. */
export function contactSortKey(c: Pick<ContactDto, "firstName" | "lastName" | "nickname" | "company">): string {
  return (c.lastName ? `${c.lastName} ${c.firstName}` : contactName(c)).toLocaleLowerCase();
}

/** Address on one line, for maps links and lists. */
export function addressLine(a: Address): string {
  return [a.street, [a.postalCode, a.city].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
}

/** Whether a contact matches a search text (name, company, phone, email). */
export function contactMatches(c: ContactDto, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  const digits = q.replace(/[^\d+]/g, "");
  return (
    [c.firstName, c.lastName, c.nickname, c.company, ...c.emails.map((e) => e.value), ...c.groups].some((s) => s.toLocaleLowerCase().includes(q)) ||
    (digits.length >= 3 && c.phones.some((p) => p.value.replace(/[^\d+]/g, "").includes(digits)))
  );
}

/** All group names of a contact list, sorted, each once (case as first seen). */
export function contactGroups(contacts: Pick<ContactDto, "groups">[]): string[] {
  const seen = new Map<string, string>();
  for (const c of contacts) for (const g of c.groups) if (!seen.has(g.toLocaleLowerCase())) seen.set(g.toLocaleLowerCase(), g);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Whether a contact is in a group (ignoring case). */
export function inGroup(c: Pick<ContactDto, "groups">, group: string): boolean {
  const g = group.toLocaleLowerCase();
  return c.groups.some((x) => x.toLocaleLowerCase() === g);
}
