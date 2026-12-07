import type { OffField, OffPhotoKind, OffValues } from "@trackalizer/shared";
import { mapProduct, OFF_READ_FIELDS, OFF_USER_AGENT } from "./openfoodfacts.ts";

/*
 * Writes to Open Food Facts with the user's account (API v2, the stable path): sign-in check
 * (`cgi/auth.pl`), product fields (`cgi/product_jqm2.pl`, flat `nutriment_*` fields; fields left
 * out stay), images (`cgi/product_image_upload.pl`; a typed field such as `front_de` selects the
 * upload). Production world.openfoodfacts.org; the staging server world.openfoodfacts.net sits
 * behind HTTP basic auth "off:off" and has its own accounts. OFF plans to replace password
 * sign-in by Keycloak tokens.
 */

export interface OffCredentials {
  username: string;
  password: string;
  /** "https://world.openfoodfacts.org" or the staging server. */
  host: string;
  staging: boolean;
}

export type OffWriteErrorCode = "off_invalid_login" | "off_unavailable" | "off_rejected";

export class OffWriteError extends Error {
  code: OffWriteErrorCode;
  constructor(code: OffWriteErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

const TIMEOUT_MS = 30_000;
const STAGING_AUTH = `Basic ${Buffer.from("off:off").toString("base64")}`;

/** Our nutrients → OFF nutriment names (per 100 g / 100 ml). */
const NUTRIMENTS: Partial<Record<OffField, { name: string; unit: string }>> = {
  energyKcal: { name: "energy-kcal", unit: "kcal" },
  fat: { name: "fat", unit: "g" },
  saturatedFat: { name: "saturated-fat", unit: "g" },
  carbs: { name: "carbohydrates", unit: "g" },
  sugar: { name: "sugars", unit: "g" },
  fiber: { name: "fiber", unit: "g" },
  protein: { name: "proteins", unit: "g" },
  salt: { name: "salt", unit: "g" },
};

const fmt = (n: number) => String(Number(n.toFixed(3)));

/** Form fields for the chosen fields of a product. */
export function productFields(values: OffValues, fields: OffField[], lang: "de" | "en"): Record<string, string> {
  const out: Record<string, string> = {};
  const unit = values.unit;
  const chosen = new Set(fields);
  if (chosen.has("name")) out[`product_name_${lang}`] = values.name.trim();
  if (chosen.has("brand") && values.brand) out.brands = values.brand.trim();
  if (chosen.has("packageAmount") && values.packageAmount !== null) out.quantity = `${fmt(values.packageAmount)} ${unit}`;
  const serving = values.servings[0];
  if (chosen.has("serving") && serving) out.serving_size = `${fmt(serving.amount)} ${unit}`;
  const nutrients = fields.filter((f) => NUTRIMENTS[f]);
  // Values are per 100 g or 100 ml; the unit goes with every nutrient set and with a unit change
  if (nutrients.length || chosen.has("unit")) out.nutrition_data_per = unit === "ml" ? "100ml" : "100g";
  for (const f of nutrients) {
    const v = values.nutrients[f as keyof OffValues["nutrients"]];
    if (v === null || v === undefined) continue;
    const n = NUTRIMENTS[f]!;
    out[`nutriment_${n.name}`] = fmt(v);
    out[`nutriment_${n.name}_unit`] = n.unit;
  }
  return out;
}

export class OffWriter {
  #fetch: typeof fetch;
  constructor(fetchImpl: typeof fetch = fetch) {
    this.#fetch = fetchImpl;
  }

  async #request(url: string, init: RequestInit, staging: boolean): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("user-agent", OFF_USER_AGENT);
    headers.set("accept", "application/json");
    if (staging) headers.set("authorization", STAGING_AUTH);
    try {
      return await this.#fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw new OffWriteError("off_unavailable", (e as Error).message);
    }
  }

  async #json(res: Response): Promise<Record<string, unknown>> {
    if (res.status === 401 || res.status === 403) throw new OffWriteError("off_invalid_login");
    if (res.status >= 500 || res.status === 429) throw new OffWriteError("off_unavailable", `http_${res.status}`);
    try {
      return (await res.json()) as Record<string, unknown>;
    } catch {
      throw new OffWriteError("off_unavailable", "no json");
    }
  }

  #form(creds: OffCredentials, fields: Record<string, string>): URLSearchParams {
    return new URLSearchParams({ user_id: creds.username, password: creds.password, ...fields });
  }

  /** Checks the sign-in without changing anything. */
  async checkLogin(creds: OffCredentials): Promise<void> {
    // body=1: with it auth.pl answers JSON (status 1 = signed in), without only the status code
    const res = await this.#request(`${creds.host}/cgi/auth.pl`, { method: "POST", body: this.#form(creds, { body: "1" }) }, creds.staging);
    if (res.status === 401 || res.status === 403) throw new OffWriteError("off_invalid_login");
    if (!res.ok) throw new OffWriteError("off_unavailable", `http_${res.status}`);
    const body = (await res.json().catch(() => null)) as { status?: unknown } | null;
    if (body && body.status !== 1) throw new OffWriteError("off_invalid_login");
  }

  /** The product at a server: its values (null when unusable), whether the unit was told, its selected images; null = unknown. */
  async product(host: string, code: string, lang: "de" | "en"): Promise<{ values: OffValues | null; unitKnown: boolean; images: OffPhotoKind[] } | null> {
    const params = new URLSearchParams({ fields: `${OFF_READ_FIELDS},selected_images` });
    const res = await this.#request(`${host}/api/v2/product/${encodeURIComponent(code)}?${params}`, {}, host.endsWith(".net"));
    if (res.status === 404) return null;
    const body = await this.#json(res);
    const product = body.product as (Record<string, unknown> & { selected_images?: Record<string, unknown> }) | undefined;
    if (body.status !== 1 || !product) return null;
    const mapped = mapProduct({ ...product, code: (product.code as string | undefined) ?? code } as Parameters<typeof mapProduct>[0], lang);
    const selected = product.selected_images ?? {};
    const images = (["front", "nutrition", "ingredients"] as const).filter((k) => {
      const entry = selected[k] as { display?: Record<string, unknown> } | undefined;
      return !!entry?.display && Object.keys(entry.display).length > 0;
    });
    return {
      values: mapped ? { name: mapped.name, brand: mapped.brand, unit: mapped.unit, nutrients: mapped.nutrients, servings: mapped.servings, packageAmount: mapped.packageAmount } : null,
      unitKnown: mapped?.unitKnown ?? false,
      images,
    };
  }

  /** Writes the chosen fields of a product (creates it when new). */
  async writeProduct(creds: OffCredentials, code: string, values: OffValues, fields: OffField[], lang: "de" | "en", isNew: boolean): Promise<void> {
    // Name and images are kept per language at OFF; a new product gets it as its main language
    const form = this.#form(creds, { code, lc: lang, ...(isNew ? { lang } : {}), app_name: "Trackalizer", ...productFields(values, fields, lang) });
    const res = await this.#request(`${creds.host}/cgi/product_jqm2.pl`, { method: "POST", body: form }, creds.staging);
    const body = await this.#json(res);
    const verbose = String(body.status_verbose ?? "");
    // "not modified": OFF has these values already
    if (body.status === 1 || verbose === "not modified") return;
    throw new OffWriteError(/credentials|login|password|signed/i.test(verbose) ? "off_invalid_login" : "off_rejected", verbose);
  }

  /** Uploads one image as front / nutrition / ingredients picture in a language. */
  async uploadImage(creds: OffCredentials, code: string, kind: OffPhotoKind, lang: "de" | "en", data: Buffer, contentType: string): Promise<void> {
    const field = `${kind}_${lang}`;
    const form = new FormData();
    form.set("code", code);
    form.set("imagefield", field);
    form.set("user_id", creds.username);
    form.set("password", creds.password);
    form.set("lc", lang);
    form.set("app_name", "Trackalizer");
    form.set(`imgupload_${field}`, new Blob([new Uint8Array(data)], { type: contentType }), `${code}_${field}.jpg`);
    const res = await this.#request(`${creds.host}/cgi/product_image_upload.pl`, { method: "POST", body: form }, creds.staging);
    const body = await this.#json(res);
    const status = String(body.status ?? "");
    // The same picture sent twice counts as done
    if (status === "status ok" || /already/i.test(String(body.error ?? ""))) return;
    const error = String(body.error ?? status);
    throw new OffWriteError(/credentials|login|password|signed/i.test(error) ? "off_invalid_login" : "off_rejected", error);
  }
}
