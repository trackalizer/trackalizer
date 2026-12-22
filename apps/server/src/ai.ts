import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { userSetting, type Db } from "@trackalizer/db";
import {
  AI_FEATURES,
  AI_MODELS,
  BODY_IMAGE_METRICS,
  getMetric,
  aiFeatureSettingsSchema,
  aiSettingsInputSchema,
  DEFAULT_AI_FEATURES,
  DEFAULT_AI_SETTINGS,
  NUTRIENT_KEYS,
  isValidDay,
  type AiBodyDto,
  type AiOdometerDto,
  type AiPumpDto,
  type AiDateItemDto,
  type AiDatesDto,
  type AiFile,
  type AiEstimateDto,
  type AiFeature,
  type AiFeatureSettings,
  type AiImage,
  type AiLabelDto,
  type AiReceiptDto,
  type AiSettingsDto,
  type AiTestResultDto,
  type BodyImageMetric,
  type Nutrients,
} from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { SecretBox } from "./secrets.ts";

const KEY = "ai";

type Settings = Omit<z.output<typeof aiSettingsInputSchema>, "apiKey"> & {
  features: Record<AiFeature, AiFeatureSettings>;
};
interface Stored extends Settings {
  /** Encrypted API key (SecretBox). */
  apiKey?: string;
}

/** Stored per-function settings; missing or invalid ones fall back to the defaults. */
function featuresFrom(value: unknown): Record<AiFeature, AiFeatureSettings> {
  const stored = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(
    AI_FEATURES.map((f) => {
      const parsed = aiFeatureSettingsSchema.safeParse(stored[f]);
      return [f, parsed.success ? parsed.data : DEFAULT_AI_FEATURES[f]];
    }),
  ) as Record<AiFeature, AiFeatureSettings>;
}

/** Error codes of the AI endpoints; the UI translates them. */
export type AiErrorCode =
  | "ai_not_configured"
  | "ai_refused"
  | "ai_unreadable"
  | "ai_invalid_key"
  | "ai_model_not_found"
  | "ai_rate_limited"
  | "ai_unreachable"
  | "ai_failed";

export class AiError extends Error {
  code: AiErrorCode;
  constructor(code: AiErrorCode) {
    super(code);
    this.code = code;
  }
}

// --- Answer formats (structured output) --------------------------------------------------------

const g = (what: string) => z.number().describe(`${what} in grams`);

/** Nutrients for the model to fill, in the order of the EU nutrition table. */
const estimatedNutrients = {
  energyKcal: z.number().describe("Energy in kcal"),
  fat: g("Fat"),
  saturatedFat: g("Saturated fat"),
  carbs: g("Carbohydrates"),
  sugar: g("Sugars"),
  fiber: g("Fibre"),
  protein: g("Protein"),
  salt: g("Salt"),
};

const estimateFormat = z.object({
  items: z
    .array(
      z.object({
        name: z.string().describe("Short name of the component, e.g. 'Spaghetti, cooked'"),
        grams: z.number().describe("Estimated eaten amount in grams"),
        ...estimatedNutrients,
      }),
    )
    .describe("One entry per recognisable component; values are totals for the estimated amount"),
  note: z.string().describe("One or two sentences on assumptions or uncertainty; empty if none"),
});

const nullableG = (what: string) => z.number().nullable().describe(`${what} in grams per 100 g/ml, null if not printed`);

const labelFormat = z.object({
  readable: z.boolean().describe("False if the image shows no legible nutrition table"),
  name: z.string().nullable().describe("Product name if visible, else null"),
  brand: z.string().nullable().describe("Brand if visible, else null"),
  unit: z.string().describe('"g" or "ml": whether the table refers to 100 g or 100 ml'),
  energyKcal: z.number().nullable().describe("Energy in kcal per 100 g/ml (convert from kJ only if kcal is missing)"),
  fat: nullableG("Fat"),
  saturatedFat: nullableG("Saturated fat"),
  carbs: nullableG("Carbohydrates"),
  sugar: nullableG("Sugars"),
  fiber: nullableG("Fibre"),
  protein: nullableG("Protein"),
  salt: nullableG("Salt"),
  servingLabel: z.string().nullable().describe("Name of the printed portion, e.g. '1 Riegel', else null"),
  servingAmount: z.number().nullable().describe("Size of that portion in g/ml, else null"),
});

const nullable = (what: string) => z.number().nullable().describe(`${what}; null if the image does not show it`);

/** Answer fields per metric; plain names, as the model fills them. */
const BODY_FIELDS = {
  weight: ["body.weight", nullable("Body weight in kg")],
  fatPercentage: ["body.fat_percentage", nullable("Body fat in %")],
  skeletalMuscleMass: ["body.skeletal_muscle_mass", nullable("Skeletal muscle mass in kg (labelled skeletal muscle)")],
  muscleMass: ["body.muscle_mass", nullable("Total muscle mass in kg, only if labelled as muscle mass without 'skeletal'")],
  fatFreeMass: ["body.lean_mass", nullable("Fat-free mass / lean body mass in kg")],
  waterPercentage: ["body.water_percentage", nullable("Body water in % (not the amount in kg)")],
  proteinPercentage: ["body.protein_percentage", nullable("Protein in % (not the amount in kg)")],
  boneMass: ["body.bone_mass", nullable("Bone mass / bone mineral content in kg")],
  visceralFat: ["body.visceral_fat", nullable("Visceral fat level or rating")],
  bmr: ["body.bmr", nullable("Basal metabolic rate in kcal per day")],
  heartRate: ["vitals.heart_rate", nullable("Heart rate in bpm")],
} as const satisfies Record<string, readonly [BodyImageMetric, z.ZodType]>;

const bodyFormat = z.object({
  readable: z.boolean().describe("False if the image shows no body measurement result"),
  date: z.string().nullable().describe("Date of the measurement as YYYY-MM-DD, null if not shown"),
  time: z.string().nullable().describe("Local time of the measurement as HH:MM (24 h), null if not shown"),
  ...(Object.fromEntries(Object.entries(BODY_FIELDS).map(([name, [, schema]]) => [name, schema])) as {
    [K in keyof typeof BODY_FIELDS]: (typeof BODY_FIELDS)[K][1];
  }),
});

const odometerFormat = z.object({
  readable: z.boolean().describe("False if the photo shows no legible total odometer"),
  value: z.number().nullable().describe("Total distance as shown, without separators"),
  unit: z.enum(["km", "mi"]).describe("Unit of the total distance as shown"),
});

const pumpFormat = z.object({
  readable: z.boolean().describe("False if the photo shows no pump display, charger display or fuel receipt"),
  amount: z.number().nullable().describe("Amount paid, in the currency shown"),
  quantity: z.number().nullable().describe("Litres, or kWh at a charger"),
  unitPrice: z.number().nullable().describe("Price per litre or kWh as shown, e.g. 1.799"),
  unit: z.enum(["l", "kWh"]),
  product: z.string().nullable().describe("Fuel product as shown, e.g. Super E10; null if not shown"),
});

const datesFormat = z.object({
  readable: z.boolean().describe("False if the document shows no dated entries"),
  items: z.array(
    z.object({
      date: z.string().describe("YYYY-MM-DD"),
      time: z.string().nullable().describe("Start time HH:MM (24 h) if given, else null"),
      title: z.string().describe("What happens on that date, as written (e.g. the waste type 'Blaue Tonne')"),
    }),
  ),
  note: z.string().describe("Short remark (assumed year, unclear entries), may be empty"),
});

const receiptFormat = z.object({
  readable: z.boolean().describe("False if the document is not a shop receipt"),
  shop: z.string().describe("Shop name as printed at the top, short (e.g. 'REWE', 'dm-drogerie markt'); empty if none"),
  date: z.string().nullable().describe("Date of purchase YYYY-MM-DD, null if not printed"),
  time: z.string().nullable().describe("Time of purchase HH:MM (24 h), null if not printed"),
  total: z.number().nullable().describe("Total to pay (SUMME/ZU ZAHLEN) in the currency, e.g. 23.47; null if not printed"),
  lines: z.array(
    z.object({
      text: z.string().describe("The article text exactly as printed"),
      name: z.string().describe("Readable product name without abbreviations, e.g. 'H-Milch 3,5 %' for 'JA H-MILCH 3,5%'"),
      quantity: z.number().describe("Number of packs (1 if not printed), or the weight in kg for goods sold by weight"),
      weighed: z.boolean().describe("True if sold by weight (quantity in kg)"),
      price: z.number().describe("Line total after any discounts that belong to it, without deposit; negative for returns and coupons"),
      deposit: z.number().describe("Deposit (Pfand) charged with this article, 0 if none"),
      other: z.boolean().describe("True for lines that are no article: deposit returns (Leergut), coupons, bags, rounding"),
      shoppingItem: z.number().nullable().describe("Number of the matching item from the user's list, null if none"),
    }),
  ),
});

const statementFormat = z.object({
  readable: z.boolean().describe("False if the document is not a bank account statement"),
  iban: z.string().describe("IBAN of the account the statement is for, without spaces; empty if not printed"),
  openingBalance: z.number().describe("Balance before the first booking (old balance), negative if overdrawn"),
  closingBalance: z.number().describe("Balance after the last booking (new balance), negative if overdrawn"),
  bookings: z.array(
    z.object({
      date: z.string().describe("Booking day YYYY-MM-DD (not the value date)"),
      amount: z.number().describe("Amount, positive for credits, negative for debits"),
      counterparty: z.string().describe("Payer or payee name; empty if none"),
      counterpartyIban: z.string().describe("Payer's or payee's IBAN if printed with the booking, without spaces; else empty"),
      purpose: z.string().describe("Booking type and purpose text as printed, lines joined with spaces"),
    }),
  ),
});

const LANGUAGES = { de: "German", en: "English" } as const;

const ESTIMATE_SYSTEM = `You estimate the nutritional content of meals for a personal food diary.
The user gives a photo of a dish, a short description, or both. Split the meal into its recognisable
components (e.g. pasta, sauce, cheese, side salad, drink) and estimate for each the eaten amount in grams
and the nutrients for that amount, using typical recipes and portion sizes. Use visual cues such as plate
size and cutlery to judge amounts. If the description names amounts, use them. Prefer realistic values
over cautious ones; do not inflate or deflate. If the photo shows no food, return an empty list and say so
in the note. Write names and the note in the language the request asks for.`;

const LABEL_SYSTEM = `You read nutrition tables from photos of food packaging for a personal food diary.
Copy the values per 100 g or 100 ml exactly as printed; do not estimate missing values, use null instead.
Use the "per 100 g/ml" column, never the per-portion column, for the nutrient fields. If the package also
names a portion size, return it separately. Read the product name and brand only if they are visible.
If there is no legible nutrition table, set readable to false. Write the portion name in the language the
request asks for when you have to translate it; keep product names as printed.`;

const BODY_SYSTEM = `You read body measurement results from screenshots or shared images of scale and health apps
for a personal tracker. Copy the values exactly as shown, converting only the decimal comma and units (lb to kg,
kJ to kcal). Do not estimate or derive values that are not shown; use null instead. Read the date and time of the
measurement if shown (not the time a screenshot was taken, e.g. in a status bar). If the image shows no
measurement result, set readable to false.`;

const ODOMETER_SYSTEM = `You read the total odometer (total distance, "ODO", "Gesamt-km", "Kilometerstand") from photos of
vehicle dashboards and instrument clusters for a personal vehicle logbook. Return the total distance exactly as shown,
digits only, and its unit (km or miles). Never return the trip meter ("TRIP", "Tageskilometer", "A"/"B"), the range
("Reichweite"), the speed, the time, the outside temperature or a service interval. If the total distance is not shown
or not legible, set readable to false.`;

const PUMP_SYSTEM = `You read fuel stops from photos of a fuel pump display, an EV charger display or a fuel receipt for a
personal vehicle logbook. Return the amount paid (total price, "Betrag", "EUR"), the quantity (litres, "Liter", or kWh at a
charger), the price per litre or kWh as shown, and the fuel product if shown ("Super E10", "Diesel", "AdBlue" is not fuel).
Numbers with a decimal point; the price per unit exactly as shown including the third decimal (1.799). On a receipt use the
fuel line only, not shop articles. If the photo shows no fuel stop, set readable to false.`;

const DATES_SYSTEM = `You read dates from letters, notices, schedules and calendar sheets (e.g. waste collection
plans) for a personal calendar. Return one item per date and kind of event, exactly as the document gives them;
never invent or extrapolate dates (e.g. do not continue a "every 4 weeks" rule beyond the listed dates unless
the document lists them). In calendar grids, use the legend to map colours or symbols to the kind of event.
Shifted dates (holidays) count as shown. Take the year from the document; where none is given, use the year the
request names. Titles: short, as written (e.g. "Blaue Tonne", "Papier", "Gelber Sack"); if the user asks for
only some entries, return only those. Write the note in the language the request asks for.`;

const RECEIPT_SYSTEM = `You read shop receipts (supermarket, drugstore, DIY store) for a personal household tracker.
Return every article line once, in printed order, with the amount actually paid for it. Fold lines that only modify the
article above into it: discounts, price reductions and "Rabatt" lines lower its price; deposit (Pfand) lines go into its
deposit field; quantity lines such as "2 x 1,29" give the quantity (the price is the line total). Without a quantity line,
a single-use deposit (Einwegpfand, 0,25 each) that is a multiple of 0,25 tells the number of bottles or cans: a drinks line
with 1,50 deposit is a 6-pack, quantity 6. For goods sold by weight
("0,532 kg x 2,99 EUR/kg") set weighed and the weight in kg as quantity. Deposit returns (Leergut), coupons not tied to an
article, bags and similar are lines of their own marked as other. Do not return subtotals, totals, payment, tax or loyalty
lines. Prices are numbers in the receipt's currency with a decimal point. The sum of price plus deposit over all lines
should equal the total. The user may list items bought for another person: give a line the number of the item it is,
only when it clearly is that item. Write readable names in the language the request asks for, keeping brands.`;

/** Output room for a statement: thinking plus every booking with its full purpose (long statements ran out at 16,000). */
const STATEMENT_MAX_TOKENS = 64_000;

const STATEMENT_SYSTEM = `You read bank account statements (German banks: Kontoauszug) for a personal household tracker.
Return every booking once, in printed order, with its booking day, its signed amount (credits positive, debits
negative), the payer or payee and the purpose: the booking type ("Lastschrift", "Gutschrift", "Wertpapierabrechnung" …)
followed by the purpose lines, joined with spaces, exactly as printed (keep reference numbers, depot numbers, ISINs,
prices and share counts). Booking days without a year belong to the statement's period. Leave out balance lines, page
headers and footers, totals, interest rate notes and settlement lines that book 0,00. A booking's text may continue
after a page break (under the repeated column headings on the next page): keep it with its booking. Where the PDF runs
words together ("Depot 0512345678Wertp.Abrechn.", "Gesch.ArtKV", "EURStück"), put the missing space between them, but do
not change any other character. Read the old balance before the
first booking and the new balance after the last one. The old balance plus all amounts must equal the new balance – if
it does not, look again for a missed or misread booking before answering. Amounts are numbers with a decimal point.`;

const round = (v: number, digits: number) => Number(v.toFixed(digits));

function nutrientsFrom(values: Record<string, number | null>): Nutrients {
  const out = {} as Nutrients;
  for (const key of NUTRIENT_KEYS) {
    const v = values[key];
    out[key] = typeof v === "number" && Number.isFinite(v) && v >= 0 ? round(v, key === "energyKcal" ? 0 : 2) : null;
  }
  return out;
}

/** Creates the API client; replaced in tests. */
export interface AiBankStatement {
  iban: string;
  openingBalance: number;
  closingBalance: number;
  bookings: { date: string; amount: number; counterparty: string; counterpartyIban: string | null; purpose: string }[];
}

export type AnthropicFactory = (apiKey: string) => Pick<Anthropic, "models" | "messages" | "beta">;

export const defaultAnthropicFactory: AnthropicFactory = (apiKey) => new Anthropic({ apiKey });

/** AI settings per user and access to the configured provider. */
export class AiService {
  #db: Db;
  #secrets: SecretBox;
  #factory: AnthropicFactory;

  constructor(db: Db, secrets: SecretBox, factory: AnthropicFactory = defaultAnthropicFactory) {
    this.#db = db;
    this.#secrets = secrets;
    this.#factory = factory;
  }

  #load(userId: string): Stored {
    const row = this.#db
      .select()
      .from(userSetting)
      .where(and(eq(userSetting.userId, userId), eq(userSetting.key, KEY)))
      .get();
    const parsed = aiSettingsInputSchema.omit({ apiKey: true }).safeParse(row?.value);
    const raw = row?.value as { apiKey?: unknown; features?: unknown } | undefined;
    return {
      ...(parsed.success ? parsed.data : DEFAULT_AI_SETTINGS),
      features: featuresFrom(raw?.features),
      apiKey: typeof raw?.apiKey === "string" ? raw.apiKey : undefined,
    };
  }

  #store(userId: string, value: Stored) {
    this.#db
      .insert(userSetting)
      .values({ userId, key: KEY, value })
      .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
      .run();
  }

  #key(stored: Stored): string | null {
    return stored.apiKey ? this.#secrets.decrypt(stored.apiKey) : null;
  }

  settings(userId: string): AiSettingsDto {
    const { apiKey: _encrypted, ...stored } = this.#load(userId);
    const key = this.#key(this.#load(userId));
    return { ...stored, hasKey: key !== null, keyHint: key ? `…${key.slice(-4)}` : null };
  }

  save(userId: string, input: z.output<typeof aiSettingsInputSchema>): AiSettingsDto {
    const { apiKey, ...settings } = input;
    const previous = this.#load(userId);
    this.#store(userId, {
      ...settings,
      features: previous.features,
      apiKey: apiKey === undefined ? previous.apiKey : apiKey === null ? undefined : this.#secrets.encrypt(apiKey),
    });
    return this.settings(userId);
  }

  /** Model and effort of one function; the general settings and the key stay as they are. */
  saveFeature(userId: string, feature: AiFeature, input: AiFeatureSettings): AiSettingsDto {
    const previous = this.#load(userId);
    this.#store(userId, { ...previous, features: { ...previous.features, [feature]: input } });
    return this.settings(userId);
  }

  /** Client and settings for a request, or null when AI is off or has no usable key. */
  client(userId: string): { client: ReturnType<AnthropicFactory>; settings: Settings } | null {
    const stored = this.#load(userId);
    const key = this.#key(stored);
    if (!stored.enabled || !key) return null;
    const { apiKey: _encrypted, ...settings } = stored;
    return { client: this.#factory(key), settings };
  }

  /**
   * One request with a structured answer; throws AiError. `maxTokens` above the default (long
   * answers such as a statement's bookings) comes with a longer timeout to match.
   */
  async #ask<T extends z.ZodType>(
    userId: string,
    feature: AiFeature,
    system: string,
    content: Anthropic.Beta.BetaContentBlockParam[],
    format: T,
    maxTokens = 16000,
  ): Promise<z.infer<T>> {
    const ctx = this.client(userId);
    if (!ctx) throw new AiError("ai_not_configured");
    const { client, settings } = ctx;
    const model = settings.features[feature].model ?? settings.model;
    const effort = settings.features[feature].effort ?? settings.effort;
    const fallback = AI_MODELS[settings.provider].find((m) => m.id === model)?.fallback ?? false;
    try {
      const response = await client.beta.messages.parse({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content }],
        output_config: { effort, format: betaZodOutputFormat(format) },
        ...(settings.promptCaching ? { cache_control: { type: "ephemeral" as const } } : {}),
        ...(settings.refusalFallback && fallback
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      }, maxTokens > 16000 ? { timeout: 15 * 60_000 } : undefined);
      if (response.stop_reason === "refusal") throw new AiError("ai_refused");
      // The 5.6 models can stop with an answer that does not match the schema; the SDK's types do not list that reason yet
      const stopReason: string | null = response.stop_reason;
      if (stopReason === "max_tokens" || stopReason === "schema_enforcement_failed" || !response.parsed_output) {
        throw new AiError("ai_failed");
      }
      return response.parsed_output as z.infer<T>;
    } catch (err) {
      if (err instanceof AiError) throw err;
      const code = errorCode(err);
      throw new AiError(code === "unknown" || code === "no_key" ? "ai_failed" : `ai_${code}`);
    }
  }

  /** Estimates a meal from a photo and/or a description. */
  async estimate(userId: string, input: { image?: AiImage; text?: string; lang: "de" | "en" }): Promise<AiEstimateDto> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (input.image) content.push(imageBlock(input.image));
    content.push({
      type: "text",
      text: [
        input.text ? `Description: ${input.text}` : "No description, use the photo.",
        `Language for names and note: ${LANGUAGES[input.lang]}.`,
      ].join("\n"),
    });
    const answer = await this.#ask(userId, "estimate", ESTIMATE_SYSTEM, content, estimateFormat);
    return {
      items: answer.items
        .filter((i) => i.name.trim() && i.grams > 0)
        .map(({ name, grams, ...values }) => ({
          name: name.trim().slice(0, 200),
          grams: Math.round(grams),
          nutrients: nutrientsFrom(values),
        })),
      note: answer.note.trim(),
    };
  }

  /** Reads the nutrition table from a photo of a package. */
  async readLabel(userId: string, input: { image: AiImage; lang: "de" | "en" }): Promise<AiLabelDto> {
    const answer = await this.#ask(
      userId,
      "label",
      LABEL_SYSTEM,
      [imageBlock(input.image), { type: "text", text: `Language: ${LANGUAGES[input.lang]}.` }],
      labelFormat,
    );
    if (!answer.readable || answer.energyKcal === null) throw new AiError("ai_unreadable");
    const { readable: _r, name, brand, unit, servingLabel, servingAmount, ...values } = answer;
    return {
      name: name?.trim().slice(0, 200) || null,
      brand: brand?.trim().slice(0, 200) || null,
      unit: unit.trim().toLowerCase() === "ml" ? "ml" : "g",
      nutrients: nutrientsFrom(values),
      serving:
        servingAmount && servingAmount > 0
          ? { label: servingLabel?.trim().slice(0, 60) || null, amount: round(servingAmount, 1) }
          : null,
    };
  }

  /** Reads the measurement result from an image of a scale app. */
  async readBody(userId: string, input: { image: AiImage }): Promise<AiBodyDto> {
    const answer = await this.#ask(
      userId,
      "body",
      BODY_SYSTEM,
      [imageBlock(input.image), { type: "text", text: "Read the measurement result." }],
      bodyFormat,
    );
    const values: AiBodyDto["values"] = {};
    for (const [name, [metric]] of Object.entries(BODY_FIELDS)) {
      const v = answer[name as keyof typeof BODY_FIELDS];
      const def = getMetric(metric)!;
      // Values outside the plausible range are misreadings; the user enters them by hand if needed.
      if (typeof v === "number" && Number.isFinite(v) && v >= def.min && v <= def.max) {
        values[metric] = round(v, Math.max(def.precision, 2));
      }
    }
    if (!answer.readable || Object.keys(values).length === 0) throw new AiError("ai_unreadable");
    return {
      date: answer.date && /^\d{4}-\d{2}-\d{2}$/.test(answer.date) ? answer.date : null,
      time: answer.time && /^\d{2}:\d{2}$/.test(answer.time) ? answer.time : null,
      values: Object.fromEntries(BODY_IMAGE_METRICS.filter((m) => m in values).map((m) => [m, values[m]])),
    };
  }

  /** Reads the total odometer from a dashboard photo; miles are converted to km. */
  async readOdometer(userId: string, input: { image: AiImage }): Promise<AiOdometerDto> {
    const answer = await this.#ask(
      userId,
      "vehicle",
      ODOMETER_SYSTEM,
      [imageBlock(input.image), { type: "text", text: "Read the total odometer." }],
      odometerFormat,
    );
    const shown = answer.value;
    if (!answer.readable || typeof shown !== "number" || !Number.isFinite(shown) || shown < 0 || shown > 9_999_999) throw new AiError("ai_unreadable");
    const value = Math.round(shown);
    return { km: answer.unit === "mi" ? Math.round(value * 1.609344) : value, shown: value, unit: answer.unit };
  }

  /** Reads a fuel stop (amount, quantity, unit price) from a pump display, charger or fuel receipt. */
  async readPump(userId: string, input: { image: AiImage }): Promise<AiPumpDto> {
    const a = await this.#ask(userId, "vehicle", PUMP_SYSTEM, [imageBlock(input.image), { type: "text", text: "Read the fuel stop." }], pumpFormat);
    const ok = (v: number | null, max: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? v : null);
    let amount = ok(a.amount, 10_000);
    let quantity = ok(a.quantity, 2000);
    const unitPrice = ok(a.unitPrice, 20);
    // Two of three give the third
    if (amount === null && quantity !== null && unitPrice !== null) amount = quantity * unitPrice;
    if (quantity === null && amount !== null && unitPrice !== null) quantity = amount / unitPrice;
    if (!a.readable || (amount === null && quantity === null)) throw new AiError("ai_unreadable");
    return {
      amount: amount !== null ? Math.round(amount * 100) : null,
      quantity: quantity !== null ? round(quantity, 2) : null,
      unitPrice: unitPrice !== null ? Math.round(unitPrice * 1000) : null,
      unit: a.unit,
      product: a.product?.trim().slice(0, 60) || null,
    };
  }

  /** Reads dated entries (waste collection, appointments) from an image or PDF. */
  async readDates(userId: string, input: { file: AiFile; text?: string; year: number; lang: "de" | "en" }): Promise<AiDatesDto> {
    const block: Anthropic.Beta.BetaContentBlockParam =
      input.file.mediaType === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.file.data } }
        : imageBlock(input.file);
    const answer = await this.#ask(
      userId,
      "dates",
      DATES_SYSTEM,
      [
        block,
        {
          type: "text",
          text: [
            input.text ? `Request: ${input.text}` : "Read all dated entries.",
            `Year where none is shown: ${input.year}.`,
            `Language for the note: ${LANGUAGES[input.lang]}.`,
          ].join("\n"),
        },
      ],
      datesFormat,
    );
    const seen = new Set<string>();
    const items: AiDateItemDto[] = [];
    for (const i of answer.items) {
      const title = i.title.trim().slice(0, 200);
      const time = i.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(i.time) ? i.time : null;
      if (!title || !isValidDay(i.date) || seen.has(`${i.date}|${title}`)) continue;
      seen.add(`${i.date}|${title}`);
      items.push({ date: i.date, time, title });
    }
    if (!answer.readable || items.length === 0) throw new AiError("ai_unreadable");
    items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    return { items, note: answer.note.trim() };
  }

  /**
   * Reads the bookings and balances of a bank account statement (the PDF, or its text when there is
   * none); money in cents.
   */
  async readBankStatement(userId: string, input: { pdf?: string; text?: string }): Promise<AiBankStatement> {
    const block: Anthropic.Beta.BetaContentBlockParam = input.pdf
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdf } }
      : { type: "text", text: `Statement text (OCR, columns may be torn apart):\n\n${input.text ?? ""}` };
    // A statement of several pages with long purposes needs more room than the default answer
    const answer = await this.#ask(userId, "statement", STATEMENT_SYSTEM, [block, { type: "text", text: "Read the statement." }], statementFormat, STATEMENT_MAX_TOKENS);
    if (!answer.readable) throw new AiError("ai_unreadable");
    const cents = (v: number) => Math.round(v * 100);
    return {
      iban: answer.iban.replace(/\s/g, "").toUpperCase(),
      openingBalance: cents(answer.openingBalance),
      closingBalance: cents(answer.closingBalance),
      bookings: answer.bookings
        .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(b.amount) && b.amount !== 0)
        .map((b) => ({
          date: b.date,
          amount: cents(b.amount),
          counterparty: b.counterparty.trim().slice(0, 200),
          counterpartyIban: /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(b.counterpartyIban.replace(/\s/g, "").toUpperCase()) ? b.counterpartyIban.replace(/\s/g, "").toUpperCase() : null,
          purpose: b.purpose.trim().replace(/\s+/g, " ").slice(0, 1000),
        })),
    };
  }

  /** Reads shop, date, total and the article lines of a receipt (image or PDF). */
  async readReceipt(userId: string, input: { file: AiFile; lang: "de" | "en"; items: string[] }): Promise<AiReceiptDto> {
    const block: Anthropic.Beta.BetaContentBlockParam =
      input.file.mediaType === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.file.data } }
        : imageBlock(input.file);
    const answer = await this.#ask(
      userId,
      "receipt",
      RECEIPT_SYSTEM,
      [
        block,
        {
          type: "text",
          text: [
            input.items.length
              ? `Items bought for another person:\n${input.items.map((name, i) => `${i + 1}. ${name}`).join("\n")}`
              : "No items bought for another person.",
            `Language for readable names: ${LANGUAGES[input.lang]}.`,
          ].join("\n"),
        },
      ],
      receiptFormat,
    );
    const toCents = (v: number) => Math.round(v * 100);
    const lines = answer.lines
      .filter((l) => l.text.trim() && Number.isFinite(l.price) && Number.isFinite(l.quantity))
      .map((l) => {
        const index = l.shoppingItem === null ? null : Math.round(l.shoppingItem) - 1;
        return {
          text: l.text.trim().slice(0, 200),
          name: (l.name.trim() || l.text.trim()).slice(0, 200),
          quantity: l.quantity > 0 ? round(Math.min(l.quantity, 10_000), 3) : 1,
          weighed: l.weighed && l.quantity > 0,
          price: toCents(l.price),
          deposit: Number.isFinite(l.deposit) ? toCents(l.deposit) : 0,
          other: l.other,
          shoppingItem: index !== null && index >= 0 && index < input.items.length ? index : null,
        };
      });
    if (!answer.readable || lines.length === 0) throw new AiError("ai_unreadable");
    return {
      shopName: answer.shop.trim().slice(0, 100),
      date: answer.date && isValidDay(answer.date) ? answer.date : null,
      time: answer.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(answer.time) ? answer.time : null,
      total: answer.total !== null && Number.isFinite(answer.total) ? toCents(answer.total) : null,
      lines,
    };
  }

  /** Checks key and model with a cheap call (model lookup, no tokens). */
  async test(userId: string): Promise<AiTestResultDto> {
    const stored = this.#load(userId);
    const key = this.#key(stored);
    if (!key) return { ok: false, error: "no_key" };
    try {
      const model = await this.#factory(key).models.retrieve(stored.model);
      return { ok: true, model: model.display_name };
    } catch (err) {
      return { ok: false, error: errorCode(err) };
    }
  }
}

export function errorCode(err: unknown): NonNullable<AiTestResultDto["error"]> {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return "invalid_key";
  if (err instanceof Anthropic.NotFoundError) return "model_not_found";
  if (err instanceof Anthropic.RateLimitError) return "rate_limited";
  if (err instanceof Anthropic.APIConnectionError) return "unreachable";
  return "unknown";
}

function imageBlock(image: AiImage): Anthropic.Beta.BetaContentBlockParam {
  return { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } };
}

/** Whether `model` is one of the models offered for the provider. */
export const isKnownModel = (provider: keyof typeof AI_MODELS, model: string) =>
  AI_MODELS[provider].some((m) => m.id === model);
