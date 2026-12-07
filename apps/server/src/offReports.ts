import { food, foodPhoto, offContribution, userSetting, type Db } from "@trackalizer/db";
import {
  OFF_PHOTO_KINDS,
  offCompare,
  offDiffs,
  offPhotoNeeds,
  offReportable,
  offValuesHash,
  offValuesSame,
  type OffCaseDto,
  type OffCaseStatus,
  type OffField,
  type OffPhotoKind,
  type OffServer,
  type OffSettingsDto,
  type OffSettingsInput,
  type OffValues,
} from "@trackalizer/shared";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { outcomeOf, writeJobRun } from "./jobLog.ts";
import { nutrientsOf } from "./routes/foods.ts";
import type { SecretBox } from "./secrets.ts";
import { OffWriteError, type OffCredentials, type OffWriter } from "./offWriter.ts";

const KEY = "openFoodFacts";
type Stored = { username: string | null; password?: string; server: OffServer };
type FoodRow = typeof food.$inferSelect;

export const OFF_HOSTS: Record<OffServer, string> = {
  production: "https://world.openfoodfacts.org",
  staging: "https://world.openfoodfacts.net",
};

/** Sent products are looked up at OFF again after this long (checked hourly, a few per run). */
const RECHECK_AGE_MS = 30 * 86_400_000;
const CHECK_INTERVAL_MS = 3600_000;
const PER_RUN = 20;
/** Pause between lookups (OFF allows 15 product reads a minute per address). */
const LOOKUP_GAP_MS = 5000;

export class OffReportError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const valuesOf = (row: FoodRow): OffValues => ({
  name: row.name,
  brand: row.brand,
  unit: row.unit as OffValues["unit"],
  nutrients: nutrientsOf(row),
  servings: row.servings,
  packageAmount: row.packageAmount,
});

/**
 * Reporting own foods to Open Food Facts: the cases (derived from own foods with a barcode and
 * the cached OFF products), the photos kept for them, the user's OFF account, checks and sends.
 */
export class OffReportService {
  #db: Db;
  #secrets: SecretBox;
  #writer: OffWriter;

  #timer: ReturnType<typeof setInterval> | null = null;
  #running = false;
  #gapMs: number;

  constructor(db: Db, secrets: SecretBox, writer: OffWriter, gapMs = LOOKUP_GAP_MS) {
    this.#db = db;
    this.#secrets = secrets;
    this.#writer = writer;
    this.#gapMs = gapMs;
  }

  /** Refreshes the shared cache row of a product (same rules as a barcode lookup). */
  #cache(p: OffValues & { code: string; unitKnown: boolean }): void {
    const values = { name: p.name, brand: p.brand, barcode: p.code, ...p.nutrients, servings: p.servings, updatedAt: new Date() };
    this.#db
      .insert(food)
      .values({ source: "off", externalId: p.code, ...values, unit: p.unit, packageAmount: p.packageAmount })
      .onConflictDoUpdate({
        target: [food.source, food.externalId],
        set: { ...values, unit: p.unitKnown ? p.unit : sql`${food.unit}`, packageAmount: p.packageAmount ?? sql`${food.packageAmount}` },
      })
      .run();
  }

  // ---- account

  #load(userId: string): Stored {
    const row = this.#db.select().from(userSetting).where(and(eq(userSetting.userId, userId), eq(userSetting.key, KEY))).get();
    const raw = row?.value as { username?: unknown; password?: unknown; server?: unknown } | undefined;
    return {
      username: typeof raw?.username === "string" ? raw.username : null,
      password: typeof raw?.password === "string" ? raw.password : undefined,
      server: raw?.server === "staging" ? "staging" : "production",
    };
  }

  settings(userId: string): OffSettingsDto {
    const s = this.#load(userId);
    return { username: s.username, hasPassword: !!s.password && this.#secrets.decrypt(s.password) !== null, server: s.server };
  }

  save(userId: string, input: Required<Pick<OffSettingsInput, "username" | "server">> & Pick<OffSettingsInput, "password">): OffSettingsDto {
    const previous = this.#load(userId);
    const value: Stored = {
      username: input.username,
      password: input.username === null || input.password === null ? undefined : input.password === undefined ? previous.password : this.#secrets.encrypt(input.password),
      server: input.server,
    };
    this.#db
      .insert(userSetting)
      .values({ userId, key: KEY, value })
      .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
      .run();
    return this.settings(userId);
  }

  #credentials(userId: string): OffCredentials {
    const s = this.#load(userId);
    const password = s.password ? this.#secrets.decrypt(s.password) : null;
    if (!s.username || !password) throw new OffReportError("off_not_configured");
    return { username: s.username, password, host: OFF_HOSTS[s.server], staging: s.server === "staging" };
  }

  async test(userId: string): Promise<{ ok: true }> {
    await this.#wrap(() => this.#writer.checkLogin(this.#credentials(userId)));
    return { ok: true };
  }

  async #wrap<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof OffWriteError) throw new OffReportError(e.code);
      throw e;
    }
  }

  // ---- cases

  /** Own foods of the user with a barcode, optionally one. */
  #ownFoods(userId: string, foodId?: string): FoodRow[] {
    return this.#db
      .select()
      .from(food)
      .where(and(eq(food.userId, userId), eq(food.source, "own"), isNotNull(food.barcode), foodId ? eq(food.id, foodId) : undefined))
      .all()
      .filter((f) => /^\d{8,14}$/.test(f.barcode!));
  }

  /** The cases of the user (all states), or of one food; null when the food is no case. */
  cases(userId: string, foodId?: string): OffCaseDto[] {
    const own = this.#ownFoods(userId, foodId);
    if (!own.length) return [];
    const barcodes = [...new Set(own.map((f) => f.barcode!))];
    const offRows = new Map(
      this.#db
        .select()
        .from(food)
        .where(and(eq(food.source, "off"), inArray(food.externalId, barcodes)))
        .all()
        .map((r) => [r.externalId!, r]),
    );
    const ids = own.map((f) => f.id);
    const contributions = new Map(this.#db.select().from(offContribution).where(inArray(offContribution.foodId, ids)).all().map((r) => [r.foodId, r]));
    const photos = new Map<string, Set<string>>();
    for (const p of this.#db.select({ foodId: foodPhoto.foodId, kind: foodPhoto.kind }).from(foodPhoto).where(inArray(foodPhoto.foodId, ids)).all()) {
      if (!photos.has(p.foodId)) photos.set(p.foodId, new Set());
      photos.get(p.foodId)!.add(p.kind);
    }
    const host = OFF_HOSTS[this.#load(userId).server];

    const out: OffCaseDto[] = [];
    for (const f of own) {
      const offRow = offRows.get(f.barcode!);
      const c = contributions.get(f.id);
      const values = valuesOf(f);
      // Checked and unknown at OFF counts as new even if an old cache row exists
      const kind = offRow && c?.knownAtOff !== false ? "correction" : "new";
      const fields = offCompare(values, kind === "correction" ? valuesOf(offRow!) : null);
      const diffs = fields.filter((d) => d.differs);
      let status: OffCaseStatus = (c?.status as OffCaseStatus | undefined) ?? "open";
      // A change after sending or dismissing reopens the case
      if (status !== "open" && c?.valuesHash && !offValuesSame(c.valuesHash, values)) status = "open";
      // A correction needs more than a different serving (often just one's own portion)
      if (status === "open" && kind === "correction" && !offReportable(diffs)) continue;
      const needs = offPhotoNeeds(kind, diffs);
      const ours = photos.get(f.id) ?? new Set();
      const atOff = new Set(c?.offImages ?? []);
      const photoStates = OFF_PHOTO_KINDS.map((k) => ({ kind: k, need: needs[k], ours: ours.has(k), atOff: atOff.has(k) }));
      const checked = !!c?.checkedAt;
      out.push({
        foodId: f.id,
        name: f.name,
        brand: f.brand,
        barcode: f.barcode!,
        unit: f.unit as OffCaseDto["unit"],
        kind,
        status,
        checkedAt: c?.checkedAt?.toISOString() ?? null,
        diffs,
        fields,
        photos: photoStates,
        ready: status === "open" && (kind === "correction" ? offReportable(diffs) : diffs.length > 0 && checked) && photoStates.every((p) => p.need !== "required" || p.ours || p.atOff),
        sentAt: c?.sentAt?.toISOString() ?? null,
        changedAtOff: c?.changedAtOff?.toISOString() ?? null,
        sent: c?.sent ?? null,
        error: c?.error ?? null,
        offUrl: `${host}/product/${f.barcode}`,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "de"));
  }

  case(userId: string, foodId: string): OffCaseDto {
    const found = this.cases(userId, foodId)[0];
    if (!found) throw new OffReportError("not_found");
    return found;
  }

  /** The own food (any of the user's own foods with a barcode); throws not_found. */
  #food(userId: string, foodId: string): FoodRow {
    const row = this.#ownFoods(userId, foodId)[0];
    if (!row) throw new OffReportError("not_found");
    return row;
  }

  #upsert(userId: string, foodId: string, set: Partial<typeof offContribution.$inferInsert>): void {
    this.#db
      .insert(offContribution)
      .values({ foodId, userId, ...set })
      .onConflictDoUpdate({ target: offContribution.foodId, set })
      .run();
  }

  /**
   * Looks the barcode up at OFF (the configured server; no account needed): whether OFF knows
   * it, its values (cached, production only) and which images it has.
   */
  async check(userId: string, foodId: string, lang: "de" | "en"): Promise<OffCaseDto> {
    await this.#lookup(userId, foodId, lang);
    return this.case(userId, foodId);
  }

  /** The check itself; returns OFF's values (null = unknown or unusable). */
  async #lookup(userId: string, foodId: string, lang: "de" | "en"): Promise<OffValues | null> {
    const f = this.#food(userId, foodId);
    const s = this.#load(userId);
    const result = await this.#wrap(() => this.#writer.product(OFF_HOSTS[s.server], f.barcode!, lang));
    // Only production values go into the shared cache
    if (result?.values && s.server === "production") this.#cache({ ...result.values, code: f.barcode!, unitKnown: result.unitKnown });
    this.#upsert(userId, foodId, { checkedAt: new Date(), knownAtOff: !!result, offImages: result?.images ?? [] });
    return result?.values ?? null;
  }

  // ---- photos

  savePhoto(userId: string, foodId: string, kind: OffPhotoKind, image: { mediaType: string; data: string }): OffCaseDto {
    this.#food(userId, foodId);
    const data = Buffer.from(image.data, "base64");
    this.#db
      .insert(foodPhoto)
      .values({ foodId, kind, contentType: image.mediaType, data })
      .onConflictDoUpdate({ target: [foodPhoto.foodId, foodPhoto.kind], set: { contentType: image.mediaType, data, createdAt: new Date() } })
      .run();
    return this.case(userId, foodId);
  }

  photo(userId: string, foodId: string, kind: OffPhotoKind): { contentType: string; data: Buffer } {
    this.#food(userId, foodId);
    const row = this.#db.select().from(foodPhoto).where(and(eq(foodPhoto.foodId, foodId), eq(foodPhoto.kind, kind))).get();
    if (!row) throw new OffReportError("not_found");
    return { contentType: row.contentType, data: row.data };
  }

  deletePhoto(userId: string, foodId: string, kind: OffPhotoKind): OffCaseDto {
    this.#food(userId, foodId);
    this.#db.delete(foodPhoto).where(and(eq(foodPhoto.foodId, foodId), eq(foodPhoto.kind, kind))).run();
    return this.case(userId, foodId);
  }

  // ---- send, dismiss

  dismiss(userId: string, foodId: string): OffCaseDto {
    const f = this.#food(userId, foodId);
    this.#db.delete(foodPhoto).where(eq(foodPhoto.foodId, foodId)).run();
    this.#upsert(userId, foodId, { status: "dismissed", valuesHash: offValuesHash(valuesOf(f)) });
    return this.case(userId, foodId);
  }

  reopen(userId: string, foodId: string): OffCaseDto {
    this.#food(userId, foodId);
    this.#upsert(userId, foodId, { status: "open", valuesHash: null });
    return this.case(userId, foodId);
  }

  /** Sends the chosen fields and our photos; afterwards checks again and drops the photos. */
  async send(
    userId: string,
    foodId: string,
    input: { fields: OffField[]; photos: OffPhotoKind[]; lang: "de" | "en" },
  ): Promise<{ case: OffCaseDto | null; fields: string[]; photos: string[]; matches: boolean }> {
    const current = this.case(userId, foodId);
    if (current.status !== "open") throw new OffReportError("off_not_open");
    if (current.kind === "new" && !current.checkedAt) throw new OffReportError("off_not_checked");
    const creds = this.#credentials(userId);
    const f = this.#food(userId, foodId);
    const differing = new Set(current.diffs.map((d) => d.field));
    // A new product always gets its name; only differing fields go out
    const fields = input.fields.filter((k) => differing.has(k));
    if (current.kind === "new" && differing.has("name") && !fields.includes("name")) fields.unshift("name");
    const photoRows = input.photos.length
      ? this.#db.select().from(foodPhoto).where(and(eq(foodPhoto.foodId, foodId), inArray(foodPhoto.kind, input.photos))).all()
      : [];
    if (!fields.length && !photoRows.length) throw new OffReportError("off_nothing_to_send");
    const sentPhotos: string[] = [];
    try {
      await this.#wrap(async () => {
        if (fields.length) await this.#writer.writeProduct(creds, f.barcode!, valuesOf(f), fields, input.lang, current.kind === "new");
        for (const p of photoRows) {
          await this.#writer.uploadImage(creds, f.barcode!, p.kind as OffPhotoKind, input.lang, p.data, p.contentType);
          sentPhotos.push(p.kind);
        }
      });
    } catch (e) {
      if (e instanceof OffReportError) this.#upsert(userId, foodId, { error: e.code });
      throw e;
    }
    this.#db.delete(foodPhoto).where(eq(foodPhoto.foodId, foodId)).run();
    this.#upsert(userId, foodId, {
      status: "sent",
      sentAt: new Date(),
      sent: { fields, photos: sentPhotos },
      valuesHash: offValuesHash(valuesOf(f)),
      error: null,
      offValuesHash: null,
      changedAtOff: null,
    });
    // Read back what OFF has now (best effort)
    let matches = false;
    try {
      const after = await this.#lookup(userId, foodId, input.lang);
      matches = !!after && !offReportable(offDiffs(valuesOf(f), after));
      // What OFF shows now is the reference for the monthly lookup
      if (after) this.#upsert(userId, foodId, { offValuesHash: offValuesHash(after) });
    } catch {
      // The send went through; the check can be repeated later
    }
    return { case: this.cases(userId, foodId)[0] ?? null, fields, photos: sentPhotos, matches };
  }

  // ---- monthly lookup of sent products

  /**
   * Looks sent products up at OFF again once their last check is a month old; when OFF's values
   * changed since the send, the case opens again ("changed at OFF").
   */
  async recheckDue(now = new Date()): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    const startedAt = new Date();
    try {
      const due = this.#db
        .select()
        .from(offContribution)
        .where(and(eq(offContribution.status, "sent"), lt(offContribution.checkedAt, new Date(now.getTime() - RECHECK_AGE_MS))))
        .orderBy(offContribution.checkedAt)
        .limit(PER_RUN)
        .all();
      if (!due.length) return;
      let changed = 0;
      const failed: { barcode: string; error: string }[] = [];
      for (const [i, row] of due.entries()) {
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, this.#gapMs));
        const f = this.#ownFoods(row.userId, row.foodId)[0];
        if (!f) continue;
        try {
          const after = await this.#lookup(row.userId, row.foodId, "de");
          const hash = after ? offValuesHash(after) : null;
          // Products sent before this check existed get today's values as reference
          if (hash && !row.offValuesHash) this.#upsert(row.userId, row.foodId, { offValuesHash: hash });
          else if (after && row.offValuesHash && !offValuesSame(row.offValuesHash, after)) {
            changed++;
            this.#upsert(row.userId, row.foodId, { status: "open", changedAtOff: now, offValuesHash: hash });
          }
        } catch (e) {
          failed.push({ barcode: f.barcode!, error: e instanceof OffReportError ? e.code : (e as Error).message });
        }
      }
      writeJobRun(this.#db, {
        job: "off",
        startedAt,
        outcome: outcomeOf(due.length, failed.length),
        message: `${due.length} product(s) looked up, ${changed} changed at Open Food Facts${failed.length ? `; failed: ${failed.map((x) => `${x.barcode}: ${x.error}`).join("; ")}` : ""}`,
        details: { checked: due.length, changed, failed },
      });
    } finally {
      this.#running = false;
    }
  }

  start(): void {
    this.stop();
    void this.recheckDue();
    this.#timer = setInterval(() => void this.recheckDue(), CHECK_INTERVAL_MS);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}
