import { sql } from "drizzle-orm";
import { blob, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth.ts";
import { dataSource } from "./tracking.ts";

const id = () => text().primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamp = () =>
  integer({ mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/** One column per nutrient (see NUTRIENTS in @trackalizer/shared); null = unknown. */
const nutrientColumns = () => ({
  energyKcal: real(),
  fat: real(),
  saturatedFat: real(),
  carbs: real(),
  sugar: real(),
  fiber: real(),
  protein: real(),
  salt: real(),
});

/**
 * A food with nutrients per 100 g or 100 ml. Products from Open Food Facts are cached here
 * (`source` "off", `externalId` = barcode, no owner, shared by all accounts of the instance);
 * own foods belong to a user.
 */
export const food = sqliteTable(
  "food",
  {
    id: id(),
    /** Owner of an own food; null for cached products. */
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    /** "off" or "own"; recipes and imports follow. */
    source: text().notNull(),
    externalId: text(),
    name: text().notNull(),
    brand: text(),
    barcode: text(),
    /** "g" or "ml" – the unit of amounts and of the per-100 base. */
    unit: text().notNull().default("g"),
    ...nutrientColumns(),
    servings: text({ mode: "json" })
      .$type<{ label: string | null; amount: number }[]>()
      .notNull()
      .default(sql`'[]'`),
    /** Size of one package as bought, in `unit` (receipts: price per 100 g/ml); null = unknown. */
    packageAmount: real(),
    createdAt: timestamp(),
    /** Last refresh from the external source. */
    updatedAt: timestamp(),
  },
  (t) => [
    uniqueIndex("food_source_external_idx").on(t.source, t.externalId),
    index("food_barcode_idx").on(t.barcode),
    index("food_user_idx").on(t.userId),
  ],
);

/**
 * What was eaten: a food in an amount on a day and meal. Name and nutrient totals are copied
 * at entry time, so the history stays as it was even when the food changes or is deleted.
 */
export const foodEntry = sqliteTable(
  "food_entry",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Calendar day in the user's time zone, "YYYY-MM-DD". */
    date: text().notNull(),
    /** "breakfast" | "lunch" | "dinner" | "snacks" | "drinks" */
    meal: text().notNull(),
    /**
     * "food" = a food in an amount, "quick" = nutrients entered directly (no food),
     * "estimate" = like quick, values estimated by AI and reviewed by the user.
     */
    kind: text().notNull().default("food"),
    foodId: text().references(() => food.id, { onDelete: "set null" }),
    name: text().notNull(),
    brand: text(),
    amount: real().notNull(),
    unit: text().notNull(),
    servingLabel: text(),
    servingCount: real(),
    /**
     * Entries logged together as a dish share a group (shown under the dish name, deletable as a
     * whole); `groupName` is the dish name at that time.
     */
    groupId: text(),
    groupName: text(),
    /**
     * Price paid in cents (e.g. a döner bought, from the dish's price spread over its parts by kcal);
     * null = priced from the receipts, if at all.
     */
    price: real(),
    /** Totals for `amount`. */
    ...nutrientColumns(),
    sourceId: text().references(() => dataSource.id, { onDelete: "set null" }),
    /** ID of the record in the external system (e.g. an import), to avoid duplicates. */
    externalId: text(),
    createdAt: timestamp(),
  },
  (t) => [
    index("food_entry_user_date_idx").on(t.userId, t.date),
    index("food_entry_food_idx").on(t.foodId),
    uniqueIndex("food_entry_source_external_idx").on(t.sourceId, t.externalId),
  ],
);

/**
 * Nutrition goal settings, valid from a day on until the next row. Past days are measured
 * against the settings valid then; automatic targets are computed per day from them.
 */
export const nutritionGoal = sqliteTable(
  "nutrition_goal",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    validFrom: text().notNull(),
    /** GoalSettings from @trackalizer/shared ("auto" or "manual"). */
    settings: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp(),
  },
  (t) => [uniqueIndex("nutrition_goal_user_valid_idx").on(t.userId, t.validFrom)],
);

/** Foods a user marked as favourite (own foods, cached products, recipes). */
export const foodFavorite = sqliteTable(
  "food_favorite",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    foodId: text()
      .notNull()
      .references(() => food.id, { onDelete: "cascade" }),
    createdAt: timestamp(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.foodId] })],
);

/**
 * Recipe details of a food with `source` "recipe". The food row holds the computed nutrients
 * per 100 g and one serving; this row holds what they are computed from.
 */
export const recipe = sqliteTable("recipe", {
  foodId: text()
    .primaryKey()
    .references(() => food.id, { onDelete: "cascade" }),
  /** Number of servings the recipe makes. */
  servings: real().notNull().default(1),
  /** Weight after cooking in g; null = sum of the ingredients. */
  cookedWeight: real(),
});

/** Ingredient of a recipe; amount in the ingredient's unit (g or ml, ml counted as g). */
export const recipeIngredient = sqliteTable(
  "recipe_ingredient",
  {
    id: id(),
    recipeId: text()
      .notNull()
      .references(() => recipe.foodId, { onDelete: "cascade" }),
    /** Own foods used here cannot be deleted while the recipe exists. */
    foodId: text()
      .notNull()
      .references(() => food.id, { onDelete: "restrict" }),
    amount: real().notNull(),
    position: integer().notNull(),
  },
  (t) => [index("recipe_ingredient_recipe_idx").on(t.recipeId), index("recipe_ingredient_food_idx").on(t.foodId)],
);

/**
 * A saved set of diary entries ("dish", e.g. döner or yoghurt with fruit). Logging it copies the
 * parts back as single entries, scaled by a factor.
 */
export const dish = sqliteTable(
  "dish",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Price paid for the dish as saved (factor 1), in cents; null = none. */
    price: integer(),
    createdAt: timestamp(),
  },
  (t) => [index("dish_user_idx").on(t.userId)],
);

/** Part of a dish: a copy of a diary entry (kind, food link, name, amount, totals). */
export const dishItem = sqliteTable(
  "dish_item",
  {
    id: id(),
    dishId: text()
      .notNull()
      .references(() => dish.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    kind: text().notNull(),
    foodId: text().references(() => food.id, { onDelete: "set null" }),
    name: text().notNull(),
    brand: text(),
    amount: real().notNull(),
    unit: text().notNull(),
    servingLabel: text(),
    servingCount: real(),
    /** Totals for `amount`. */
    ...nutrientColumns(),
  },
  (t) => [index("dish_item_dish_idx").on(t.dishId)],
);

/**
 * Photos of an own food kept only for reporting it to Open Food Facts (front, nutrition table,
 * ingredients); deleted after the upload or when the user does not report it.
 */
export const foodPhoto = sqliteTable(
  "food_photo",
  {
    foodId: text()
      .notNull()
      .references(() => food.id, { onDelete: "cascade" }),
    /** "front" | "nutrition" | "ingredients" */
    kind: text().notNull(),
    contentType: text().notNull(),
    data: blob({ mode: "buffer" }).notNull(),
    createdAt: timestamp(),
  },
  (t) => [primaryKey({ columns: [t.foodId, t.kind] })],
);

/**
 * Reporting an own food to Open Food Facts: one row per food once it was checked, sent or
 * dismissed (open cases without a row are derived from the foods).
 */
export const offContribution = sqliteTable("off_contribution", {
  foodId: text()
    .primaryKey()
    .references(() => food.id, { onDelete: "cascade" }),
  userId: text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  /** "open" | "sent" | "dismissed" */
  status: text().notNull().default("open"),
  /** Last lookup of the barcode at Open Food Facts (null = never checked). */
  checkedAt: integer({ mode: "timestamp_ms" }),
  /** Whether OFF knew the product at the last check. */
  knownAtOff: integer({ mode: "boolean" }),
  /** Image kinds OFF had selected at the last check. */
  offImages: text({ mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  /** Hash of the own values when sent or dismissed; a change reopens the case. */
  valuesHash: text(),
  sentAt: integer({ mode: "timestamp_ms" }),
  /** Field keys and photo kinds of the last send. */
  sent: text({ mode: "json" }).$type<{ fields: string[]; photos: string[] }>(),
  /** Error code of the last failed send. */
  error: text(),
  /** Hash of OFF's values read back after the send; the monthly lookup reopens the case when they change. */
  offValuesHash: text(),
  /** When the monthly lookup found OFF's values changed since the send (case reopened). */
  changedAtOff: integer({ mode: "timestamp_ms" }),
  updatedAt: timestamp().$onUpdate(() => new Date()),
});
