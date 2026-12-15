import { user, userSetting, type Db } from "@trackalizer/db";
import type { PaperlessDocumentDto, PaperlessDocumentsDto, PaperlessSettingsDto, PaperlessTestDto, paperlessQuerySchema, paperlessSettingsInputSchema } from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { OutboundError, safeFetch } from "./network.ts";
import type { SecretBox } from "./secrets.ts";

const KEY = "paperless";
const TIMEOUT_MS = 20_000;
/** Upper limit for an API answer (JSON). */
const MAX_JSON_BYTES = 50 * 1024 * 1024;

type Fetch = typeof fetch;
type Stored = { url: string | null; token?: string; tag: string | null };

export type PaperlessErrorCode =
  | "paperless_not_configured"
  | "paperless_invalid_token"
  | "paperless_unreachable"
  | "paperless_tag_not_found"
  | "paperless_address_not_allowed"
  | "paperless_token_required"
  | "not_found";

export class PaperlessError extends Error {
  code: PaperlessErrorCode;
  constructor(code: PaperlessErrorCode) {
    super(code);
    this.code = code;
  }
}

/** The fields of a Paperless document we read (API v5 and later; `created` is a date or a date-time). */
interface RawDocument {
  id: number;
  title: string;
  content?: string;
  created: string;
  added?: string | null;
  correspondent: number | null;
  document_type: number | null;
  tags: number[];
  original_file_name?: string | null;
}

type Names = { correspondents: Map<number, string>; types: Map<number, string>; tags: Map<number, string> };

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * Read access to the user's Paperless-ngx: address, API token (encrypted) and an optional release
 * tag per user – with a tag, only documents carrying it are read –,
 * a connection test, document search with their OCR text, and one document.
 */
export class PaperlessService {
  #db: Db;
  #secrets: SecretBox;
  /** Injected in tests; otherwise a connection pinned to the checked address. */
  #fetch: Fetch | undefined;

  constructor(db: Db, secrets: SecretBox, fetchImpl?: Fetch) {
    this.#db = db;
    this.#secrets = secrets;
    this.#fetch = fetchImpl;
  }

  #load(userId: string): Stored {
    const row = this.#db.select().from(userSetting).where(and(eq(userSetting.userId, userId), eq(userSetting.key, KEY))).get();
    const raw = row?.value as { url?: unknown; token?: unknown; tag?: unknown } | undefined;
    return {
      url: typeof raw?.url === "string" ? raw.url : null,
      token: typeof raw?.token === "string" ? raw.token : undefined,
      tag: typeof raw?.tag === "string" && raw.tag ? raw.tag : null,
    };
  }

  settings(userId: string): PaperlessSettingsDto {
    const stored = this.#load(userId);
    const token = stored.token ? this.#secrets.decrypt(stored.token) : null;
    return { url: stored.url, hasToken: token !== null, tokenHint: token ? `…${token.slice(-4)}` : null, tag: stored.tag };
  }

  /** Saves the settings; a new host (origin) needs a new token – the stored one is only sent where it was entered for. */
  save(userId: string, input: z.output<typeof paperlessSettingsInputSchema>): PaperlessSettingsDto {
    const previous = this.#load(userId);
    const origin = (url: string | null) => (url ? new URL(url).origin : null);
    if (input.token === undefined && previous.token && input.url && origin(input.url) !== origin(previous.url)) throw new PaperlessError("paperless_token_required");
    const value: Stored = {
      url: input.url,
      token: input.token === undefined ? previous.token : input.token === null ? undefined : this.#secrets.encrypt(input.token),
      tag: input.tag === undefined ? previous.tag : input.tag || null,
    };
    this.#db
      .insert(userSetting)
      .values({ userId, key: KEY, value })
      .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
      .run();
    return this.settings(userId);
  }

  /** GET on the user's Paperless API; throws PaperlessError. */
  async #get<T>(userId: string, path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const res = await this.#request(userId, path, params);
    try {
      return (await res.json()) as T;
    } catch {
      throw new PaperlessError("paperless_unreachable");
    }
  }

  /**
   * GET on the user's Paperless; admins may use an address in the local network, other accounts
   * public addresses only (no probing of the home network).
   */
  async #request(userId: string, path: string, params: Record<string, string | number | undefined> = {}, maxBytes = MAX_JSON_BYTES): Promise<Response> {
    const stored = this.#load(userId);
    const token = stored.token ? this.#secrets.decrypt(stored.token) : null;
    if (!stored.url || !token) throw new PaperlessError("paperless_not_configured");
    const url = new URL(`${stored.url}/api${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    const admin = this.#db.select({ role: user.role }).from(user).where(eq(user.id, userId)).get()?.role === "admin";
    let res: Response;
    try {
      res = await safeFetch(
        url,
        { headers: { Authorization: `Token ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) },
        { allow: admin ? "local" : "public", maxBytes, fetch: this.#fetch },
      );
    } catch (err) {
      if (err instanceof OutboundError && err.code === "address_not_allowed") throw new PaperlessError("paperless_address_not_allowed");
      throw new PaperlessError("paperless_unreachable");
    }
    if (res.status === 401 || res.status === 403) throw new PaperlessError("paperless_invalid_token");
    if (res.status === 404) throw new PaperlessError("not_found");
    if (!res.ok) throw new PaperlessError("paperless_unreachable");
    return res;
  }

  /** The release tag's id (only documents with it are read), or null when none is set; throws when Paperless has no such tag. */
  async #tagId(userId: string): Promise<number | null> {
    const tag = this.#load(userId).tag;
    if (!tag) return null;
    const res = await this.#get<{ results: { id: number; name: string }[] }>(userId, "/tags/", { name__iexact: tag });
    const found = res.results.find((t) => t.name.toLowerCase() === tag.toLowerCase());
    if (!found) throw new PaperlessError("paperless_tag_not_found");
    return found.id;
  }

  /** Filter limiting a document query to the released documents. */
  async #scope(userId: string): Promise<Record<string, number>> {
    const id = await this.#tagId(userId);
    return id === null ? {} : { tags__id__all: id };
  }

  async test(userId: string): Promise<PaperlessTestDto> {
    const page = await this.#get<{ count: number }>(userId, "/documents/", { page_size: 1, fields: "id", ...(await this.#scope(userId)) });
    return { documents: page.count };
  }

  /** Names of correspondents, document types and tags by id. */
  async #names(userId: string): Promise<Names> {
    const list = (path: string) =>
      this.#get<{ results: { id: number; name: string }[] }>(userId, path, { page_size: 1000 }).then((r) => new Map(r.results.map((x) => [x.id, x.name])));
    const [correspondents, types, tags] = await Promise.all([list("/correspondents/"), list("/document_types/"), list("/tags/")]);
    return { correspondents, types, tags };
  }

  #dto(d: RawDocument, names: Names, chars: number): PaperlessDocumentDto {
    const content = d.content ?? "";
    return {
      id: d.id,
      title: d.title,
      created: d.created.slice(0, 10),
      added: d.added ?? null,
      correspondent: d.correspondent === null ? null : (names.correspondents.get(d.correspondent) ?? null),
      documentType: d.document_type === null ? null : (names.types.get(d.document_type) ?? null),
      tags: d.tags.flatMap((t) => names.tags.get(t) ?? []),
      originalFileName: d.original_file_name ?? null,
      content: content.slice(0, chars),
      truncated: content.length > chars,
    };
  }

  /** Documents, newest first: full-text search and filters by correspondent, type and creation day. */
  async documents(userId: string, q: z.output<typeof paperlessQuerySchema>): Promise<PaperlessDocumentsDto> {
    const scope = await this.#scope(userId);
    const [page, names] = await Promise.all([
      this.#get<{ count: number; results: RawDocument[] }>(userId, "/documents/", {
        ...scope,
        query: q.q,
        correspondent__name__icontains: q.correspondent,
        document_type__name__icontains: q.documentType,
        created__gte: q.from,
        created__lt: q.to ? nextDay(q.to) : undefined,
        ordering: q.q ? undefined : "-created",
        page: q.page,
        page_size: q.limit,
      }),
      this.#names(userId),
    ]);
    return { count: page.count, page: q.page, documents: page.results.map((d) => this.#dto(d, names, q.contentChars)) };
  }

  /** All documents matching Paperless filters (e.g. `title__icontains`), with their whole text, at most `max`. */
  async allDocuments(userId: string, filters: Record<string, string>, max = 2000): Promise<{ id: number; title: string; created: string; content: string }[]> {
    const out: { id: number; title: string; created: string; content: string }[] = [];
    const scope = await this.#scope(userId);
    for (let page = 1; out.length < max; page++) {
      const res = await this.#get<{ next: string | null; results: RawDocument[] }>(userId, "/documents/", { ...filters, ...scope, ordering: "created", page, page_size: 100 });
      out.push(...res.results.map((d) => ({ id: d.id, title: d.title, created: d.created.slice(0, 10), content: d.content ?? "" })));
      if (!res.next || !res.results.length) break;
    }
    return out.slice(0, max);
  }

  /**
   * A document's archived PDF (Paperless' searchable version) as base64, or null when it is no PDF or
   * larger than `maxBytes`; only a released document.
   */
  async pdf(userId: string, id: number, maxBytes = 15 * 1024 * 1024): Promise<string | null> {
    await this.document(userId, id);
    const res = await this.#request(userId, `/documents/${id}/download/`, {}, maxBytes);
    if (!/pdf/i.test(res.headers.get("content-type") ?? "")) return null;
    try {
      // The body ends once it passes maxBytes
      return Buffer.from(await res.arrayBuffer()).toString("base64");
    } catch (err) {
      if (err instanceof OutboundError && err.code === "too_large") return null;
      throw new PaperlessError("paperless_unreachable");
    }
  }

  /** One document with its whole OCR text. */
  async document(userId: string, id: number): Promise<PaperlessDocumentDto> {
    const [d, names, tag] = await Promise.all([this.#get<RawDocument>(userId, `/documents/${id}/`), this.#names(userId), this.#tagId(userId)]);
    // A document without the release tag stays hidden
    if (tag !== null && !d.tags.includes(tag)) throw new PaperlessError("not_found");
    return this.#dto(d, names, Number.MAX_SAFE_INTEGER);
  }
}
