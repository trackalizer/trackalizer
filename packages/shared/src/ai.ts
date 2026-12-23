import { z } from "zod";
import type { MetricKey } from "./metrics.ts";
import type { FoodUnit, Nutrients } from "./nutrition.ts";

/** AI providers; more can follow behind the same settings. */
export const AI_PROVIDERS = ["anthropic"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/**
 * Models offered per provider, newest first within a line (default: DEFAULT_AI_SETTINGS). Labels are product names, not UI texts.
 * `fallback`: the provider can answer a declined request with another model.
 */
export const AI_MODELS = {
  anthropic: [
    { id: "claude-opus-5-6", label: "Claude Opus 5.6", fallback: true },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", fallback: true },
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", fallback: true },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", fallback: true },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", fallback: false },
  ],
} as const satisfies Record<AiProvider, readonly { id: string; label: string; fallback: boolean }[]>;

/** Functions that call the AI; each can use its own model. */
export const AI_FEATURES = ["estimate", "label", "body", "dates", "receipt", "vehicle", "statement"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const AI_EFFORTS = ["low", "medium", "high"] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];

/** Settings of one AI function; null values use the general settings. */
export const aiFeatureSettingsSchema = z.object({
  model: z.string().min(1).max(100).nullable(),
  effort: z.enum(AI_EFFORTS).nullable(),
});

export type AiFeatureSettings = z.infer<typeof aiFeatureSettingsSchema>;

/** Reading a label is copying, so a small model at low effort is the default; estimates use the general settings. */
export const DEFAULT_AI_FEATURES: Record<AiFeature, AiFeatureSettings> = {
  estimate: { model: null, effort: null },
  label: { model: "claude-haiku-5-5", effort: "low" },
  body: { model: "claude-haiku-5-5", effort: "low" },
  // Calendar grids with colour legends are easy to misread; a mid-size model reads them reliably
  dates: { model: "claude-sonnet-5-6", effort: "low" },
  // Receipts are dense, abbreviated and need discounts and deposit attached to the right line
  receipt: { model: "claude-sonnet-5-6", effort: "medium" },
  // A few numbers off a dashboard or a fuel pump: a small model is enough
  vehicle: { model: "claude-haiku-5-5", effort: "low" },
  // Bank statements: long, multi-page, columns often torn apart; every booking and both balances must be right
  statement: { model: "claude-sonnet-5-6", effort: "medium" },
};

export const aiSettingsInputSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(AI_PROVIDERS),
  model: z.string().min(1).max(100),
  /** Thoroughness vs. cost of the answers. */
  effort: z.enum(AI_EFFORTS),
  /** Cache the fixed start of the prompts (only pays off for long prompts). */
  promptCaching: z.boolean(),
  /** If the model declines a request, let the provider answer it with a fallback model. */
  refusalFallback: z.boolean(),
  /** New key; undefined keeps the stored one, null removes it. */
  apiKey: z.string().trim().min(10).max(500).nullable().optional(),
});

export type AiSettingsInput = z.input<typeof aiSettingsInputSchema>;

export const DEFAULT_AI_SETTINGS = {
  enabled: false,
  provider: "anthropic",
  // Opus 5.6 is opt-in: the provider keeps its requests for 30 days and rejects accounts without data retention
  model: "claude-sonnet-5-6",
  effort: "medium",
  promptCaching: true,
  refusalFallback: true,
} as const satisfies Omit<z.output<typeof aiSettingsInputSchema>, "apiKey">;

export interface AiSettingsDto {
  enabled: boolean;
  provider: AiProvider;
  model: string;
  /** Per function; null values use the general settings above. */
  features: Record<AiFeature, AiFeatureSettings>;
  effort: AiEffort;
  promptCaching: boolean;
  refusalFallback: boolean;
  /** A key is stored; it is never sent back, only its last characters. */
  hasKey: boolean;
  keyHint: string | null;
}

/** Result of "test connection"; `error` is a code the UI translates. */
export interface AiTestResultDto {
  ok: boolean;
  model?: string;
  error?: "no_key" | "invalid_key" | "model_not_found" | "rate_limited" | "unreachable" | "unknown";
}

/** Image formats accepted for AI requests (the web app sends JPEG). */
export const AI_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Base64 length limit, about 3.75 MB of image data (the provider allows 5 MB). */
export const AI_IMAGE_MAX_BASE64 = 5_000_000;

export const aiImageSchema = z.object({
  mediaType: z.enum(AI_IMAGE_TYPES),
  data: z.string().min(1).max(AI_IMAGE_MAX_BASE64, "image_too_large").regex(/^[A-Za-z0-9+/]+=*$/, "invalid_image"),
});

export type AiImage = z.infer<typeof aiImageSchema>;

/** Estimate a meal from a photo, a description or both. */
export const aiEstimateInputSchema = z
  .object({
    image: aiImageSchema.optional(),
    text: z.string().trim().max(1000).optional(),
    /** Language for the item names. */
    lang: z.enum(["de", "en"]).default("de"),
  })
  .refine((v) => v.image || v.text, { message: "invalid_input" });

export type AiEstimateInput = z.input<typeof aiEstimateInputSchema>;

/** Read the nutrition table of a product from a photo. */
export const aiLabelInputSchema = z.object({
  image: aiImageSchema,
  lang: z.enum(["de", "en"]).default("de"),
});

export type AiLabelInput = z.input<typeof aiLabelInputSchema>;

export interface AiEstimateItemDto {
  name: string;
  /** Estimated amount in grams. */
  grams: number;
  /** Totals for `grams`. */
  nutrients: Nutrients;
}

export interface AiEstimateDto {
  items: AiEstimateItemDto[];
  /** Short remark from the model (assumptions, uncertainty), may be empty. */
  note: string;
}

export interface AiLabelDto {
  name: string | null;
  brand: string | null;
  unit: FoodUnit;
  /** Per 100 g/ml as printed; null where the label has no value. */
  nutrients: Nutrients;
  serving: { label: string | null; amount: number } | null;
}

/**
 * Measurements the AI reads from a scale app's result image, in the order of the review form.
 * Body composition amounts in kg (water, protein, fat) are left out: they follow from the percentages.
 */
export const BODY_IMAGE_METRICS = [
  "body.weight",
  "body.fat_percentage",
  "body.skeletal_muscle_mass",
  "body.muscle_mass",
  "body.lean_mass",
  "body.water_percentage",
  "body.protein_percentage",
  "body.bone_mass",
  "body.visceral_fat",
  "body.bmr",
  "vitals.heart_rate",
] as const satisfies readonly MetricKey[];

export type BodyImageMetric = (typeof BODY_IMAGE_METRICS)[number];

/** Read the measurement result from a screenshot or shared image of a scale app. */
export const aiBodyInputSchema = z.object({ image: aiImageSchema });

export type AiBodyInput = z.input<typeof aiBodyInputSchema>;

export interface AiBodyDto {
  /** Date and local time of the measurement as shown (YYYY-MM-DD, HH:MM); null if not shown. */
  date: string | null;
  time: string | null;
  /** Values shown in the image; metrics the image does not show are missing. */
  values: Partial<Record<BodyImageMetric, number>>;
}

/** Read the total odometer from a photo of a dashboard. */
export const aiOdometerInputSchema = z.object({ image: aiImageSchema });
export type AiOdometerInput = z.input<typeof aiOdometerInputSchema>;

export interface AiOdometerDto {
  /** Total distance in whole km (converted when the display shows miles). */
  km: number;
  /** The number as shown and its unit. */
  shown: number;
  unit: "km" | "mi";
}

/** Read a fuel stop from a photo of the pump display or the fuel receipt. */
export const aiPumpInputSchema = z.object({ image: aiImageSchema });
export type AiPumpInput = z.input<typeof aiPumpInputSchema>;

export interface AiPumpDto {
  /** Amount paid in cents. */
  amount: number | null;
  /** Litres (or kWh at a charger). */
  quantity: number | null;
  /** Price per litre/kWh in tenths of a cent as shown (1,799 €/l = 1799); null if not shown. */
  unitPrice: number | null;
  unit: "l" | "kWh";
  /** Fuel or product as shown ("Super E10", "Diesel"); null if not shown. */
  product: string | null;
}

/** PDF size limit (base64), about 7.5 MB – a yearly calendar sheet is far smaller. */
export const AI_PDF_MAX_BASE64 = 10_000_000;

/** An image or a PDF (dates from a letter or a calendar sheet). */
export const aiFileSchema = z.union([
  aiImageSchema,
  z.object({
    mediaType: z.literal("application/pdf"),
    data: z.string().min(1).max(AI_PDF_MAX_BASE64, "image_too_large").regex(/^[A-Za-z0-9+/]+=*$/, "invalid_image"),
  }),
]);

export type AiFile = z.infer<typeof aiFileSchema>;

/** Read dates (waste collection, appointments) from an image or PDF. */
export const aiDatesInputSchema = z.object({
  file: aiFileSchema,
  /** Optional hint, e.g. "only the blue bin". */
  text: z.string().trim().max(500).optional(),
  /** Year to assume where the document shows none. */
  year: z.number().int().min(2000).max(2100),
  lang: z.enum(["de", "en"]).default("de"),
});

export type AiDatesInput = z.input<typeof aiDatesInputSchema>;

export interface AiDateItemDto {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM if the document gives a time, else null (all-day). */
  time: string | null;
  /** What happens, as written, e.g. "Blaue Tonne". */
  title: string;
}

export interface AiDatesDto {
  items: AiDateItemDto[];
  note: string;
}

/** What the AI reads from a receipt (stored as an open receipt, see receipts.ts). */
export interface AiReceiptDto {
  shopName: string;
  date: string | null;
  time: string | null;
  /** Cents. */
  total: number | null;
  lines: {
    text: string;
    name: string;
    quantity: number;
    weighed: boolean;
    price: number;
    deposit: number;
    /** Deposit return, coupon, bag, …: no article. */
    other: boolean;
    /** Index into the shopping items given with the request, or null. */
    shoppingItem: number | null;
  }[];
}
