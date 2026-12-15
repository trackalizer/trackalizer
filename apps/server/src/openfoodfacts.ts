import type { FoodUnit, Nutrients, Serving } from "@trackalizer/shared";
import { limitBody } from "./network.ts";

/** A product from Open Food Facts, reduced to what Trackalizer stores. */
export interface OffProduct {
  code: string;
  name: string;
  brand: string | null;
  unit: FoodUnit;
  /** False when nothing told the unit ("g" is a guess): a cached unit should stay. */
  unitKnown: boolean;
  nutrients: Nutrients;
  servings: Serving[];
  /** Package size in `unit`, null if unknown. */
  packageAmount: number | null;
}

export class OffUnavailableError extends Error {}

export const OFF_READ_FIELDS = [
  "code",
  "product_name",
  "product_name_de",
  "product_name_en",
  "brands",
  "nutriments",
  "serving_size",
  "serving_quantity",
  "product_quantity",
  "product_quantity_unit",
  "quantity",
  "nutrition_data_per",
].join(",");

// Open Food Facts asks every client to identify itself.
export const OFF_USER_AGENT = "Trackalizer/0.1 (self-hosted personal tracker; https://trackalizer.de)";
const TIMEOUT_MS = 8000;

type Fetch = typeof fetch;

interface RawProduct {
  code?: unknown;
  product_name?: unknown;
  product_name_de?: unknown;
  product_name_en?: unknown;
  brands?: unknown;
  nutriments?: Record<string, unknown>;
  serving_size?: unknown;
  serving_quantity?: unknown;
  product_quantity?: unknown;
  product_quantity_unit?: unknown;
  /** Free text such as "500 ml", "1,25 l", "6 x 0,33 l" – the search API has only this one. */
  quantity?: unknown;
  /** What the nutrients refer to: "100g" or "100ml" (the `_100g` keys hold either). */
  nutrition_data_per?: unknown;
}

const VOLUME: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000 };
const MASS: Record<string, number> = { g: 1, kg: 1000 };

/** Unit and pack amount from a quantity text ("1,25 l" → 1250 ml); no amount for multipacks ("6 x 0,33 l"). */
export function parseQuantity(text: string | null): { amount: number | null; unit: "g" | "ml" } | null {
  const m = text && /(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|l|kg|g)\b/i.exec(text);
  if (!m) return null;
  const value = Number(m[1]!.replace(",", "."));
  const u = m[2]!.toLowerCase();
  const multipack = /\d\s*[x×*]\s*\d/i.test(text);
  return u in VOLUME ? { amount: multipack ? null : value * VOLUME[u]!, unit: "ml" } : { amount: multipack ? null : value * MASS[u]!, unit: "g" };
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}

const round = (v: number | null, digits: number) => (v === null ? null : Number(v.toFixed(digits)));

/** Maps a raw product; null when it is unusable for tracking (no name or no energy value). */
export function mapProduct(raw: RawProduct, lang: "de" | "en"): OffProduct | null {
  const code = str(raw.code);
  const name =
    (lang === "de" ? str(raw.product_name_de) : str(raw.product_name_en)) ??
    str(raw.product_name) ??
    str(raw.product_name_de) ??
    str(raw.product_name_en);
  const n = raw.nutriments ?? {};
  const kj = num(n["energy-kj_100g"]);
  const energyKcal = num(n["energy-kcal_100g"]) ?? (kj === null ? null : kj / 4.184);
  if (!code || !name || energyKcal === null) return null;

  // The search API returns brands as a list, the product API as a comma separated string.
  const brands = Array.isArray(raw.brands) ? raw.brands.filter((b) => typeof b === "string") : str(raw.brands)?.split(",");
  const brand = str(brands?.[0]);

  // The unit is the base of the nutrients: OFF's `nutrition_data_per` when given (a drink can be
  // recorded per 100 g), else the pack's unit, its quantity text or a serving given in ml
  const quantity = parseQuantity(str(raw.quantity));
  const unitRaw = str(raw.product_quantity_unit)?.toLowerCase();
  const servingMl = /\d\s*ml\b/i.test(str(raw.serving_size) ?? "");
  const packUnit: "g" | "ml" | null = unitRaw ? (unitRaw in VOLUME ? "ml" : "g") : (quantity?.unit ?? null);
  const per = str(raw.nutrition_data_per)?.toLowerCase();
  const perUnit: "g" | "ml" | null = per === "100g" || per === "1kg" ? "g" : per === "100ml" || per === "1l" ? "ml" : null;
  const unit: "g" | "ml" = perUnit ?? packUnit ?? (servingMl ? "ml" : "g");
  const unitKnown = !!perUnit || !!packUnit || servingMl;

  const servingAmount = num(raw.serving_quantity);
  const servings: Serving[] =
    servingAmount && servingAmount > 0
      ? [{ label: str(raw.serving_size)?.slice(0, 60) ?? null, amount: servingAmount }]
      : [];

  return {
    code,
    name: name.slice(0, 200),
    brand: brand?.slice(0, 200) ?? null,
    unit,
    unitKnown,
    nutrients: {
      energyKcal: round(energyKcal, 0),
      fat: round(num(n["fat_100g"]), 2),
      saturatedFat: round(num(n["saturated-fat_100g"]), 2),
      carbs: round(num(n["carbohydrates_100g"]), 2),
      sugar: round(num(n["sugars_100g"]), 2),
      fiber: round(num(n["fiber_100g"]), 2),
      protein: round(num(n["proteins_100g"]), 2),
      salt: round(num(n["salt_100g"]), 3),
    },
    servings,
    packageAmount: (() => {
      // Only in the unit of the nutrients (1 l of milk recorded per 100 g has no pack size in g)
      if (packUnit && packUnit !== unit) return null;
      const q = num(raw.product_quantity) ?? quantity?.amount ?? null;
      return q && q > 0 && q <= 1_000_000 ? round(q, 1) : null;
    })(),
  };
}

/** Client for the public Open Food Facts APIs (read only). */
/** Upper limit for an answer (a search page with its products). */
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

export class OpenFoodFacts {
  #fetch: Fetch;
  constructor(fetchImpl: Fetch = fetch) {
    this.#fetch = fetchImpl;
  }

  async #get(url: string): Promise<unknown> {
    let res: Response;
    try {
      res = await this.#fetch(url, {
        headers: { "user-agent": OFF_USER_AGENT, accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new OffUnavailableError(`Open Food Facts not reachable: ${(err as Error).message}`);
    }
    // The product API answers 404 for unknown barcodes, with a JSON body.
    if (!res.ok && res.status !== 404) throw new OffUnavailableError(`Open Food Facts answered ${res.status}`);
    try {
      return await limitBody(res, MAX_RESPONSE_BYTES).json();
    } catch {
      throw new OffUnavailableError("Open Food Facts sent no JSON");
    }
  }

  /** Full text search; products without name or energy are left out. */
  async search(query: string, lang: "de" | "en"): Promise<OffProduct[]> {
    const params = new URLSearchParams({ q: query, langs: `${lang},en`, page_size: "25", fields: OFF_READ_FIELDS });
    const body = (await this.#get(`https://search.openfoodfacts.org/search?${params}`)) as { hits?: RawProduct[] };
    return (body.hits ?? []).map((p) => mapProduct(p, lang)).filter((p): p is OffProduct => p !== null);
  }

  /** Product by barcode; null if unknown or without nutrition facts. */
  async product(barcode: string, lang: "de" | "en"): Promise<OffProduct | null> {
    const params = new URLSearchParams({ fields: OFF_READ_FIELDS });
    const body = (await this.#get(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}?${params}`,
    )) as { status?: number; product?: RawProduct };
    if (body.status !== 1 || !body.product) return null;
    return mapProduct({ ...body.product, code: body.product.code ?? barcode }, lang);
  }
}
