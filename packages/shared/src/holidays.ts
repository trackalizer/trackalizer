import { z } from "zod";

/*
 * Public holidays, computed from fixed dates and Easter – no outside source. Germany with its
 * states (state-wide holidays only; ones of single towns or catholic communities – Augsburg's
 * Friedensfest, Assumption in parts of Bavaria, Corpus Christi in parts of Saxony and Thuringia –
 * are left out) and Austria (nationwide holidays).
 *
 * Holiday and state names are proper names, kept here in German and English so web, app and
 * the feed share one list.
 */

export const HOLIDAY_COUNTRIES = ["DE", "AT"] as const;
export type HolidayCountry = (typeof HOLIDAY_COUNTRIES)[number];

export const DE_STATES = ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"] as const;
export type DeState = (typeof DE_STATES)[number];

/** Regions per country; empty = holidays are the same everywhere. */
export const HOLIDAY_REGIONS: Record<HolidayCountry, readonly string[]> = { DE: DE_STATES, AT: [] };

type Names = { de: string; en: string };

export const HOLIDAY_COUNTRY_NAMES: Record<HolidayCountry, Names> = {
  DE: { de: "Deutschland", en: "Germany" },
  AT: { de: "Österreich", en: "Austria" },
};

export const HOLIDAY_REGION_NAMES: Record<string, Names> = {
  BW: { de: "Baden-Württemberg", en: "Baden-Württemberg" },
  BY: { de: "Bayern", en: "Bavaria" },
  BE: { de: "Berlin", en: "Berlin" },
  BB: { de: "Brandenburg", en: "Brandenburg" },
  HB: { de: "Bremen", en: "Bremen" },
  HH: { de: "Hamburg", en: "Hamburg" },
  HE: { de: "Hessen", en: "Hesse" },
  MV: { de: "Mecklenburg-Vorpommern", en: "Mecklenburg-Western Pomerania" },
  NI: { de: "Niedersachsen", en: "Lower Saxony" },
  NW: { de: "Nordrhein-Westfalen", en: "North Rhine-Westphalia" },
  RP: { de: "Rheinland-Pfalz", en: "Rhineland-Palatinate" },
  SL: { de: "Saarland", en: "Saarland" },
  SN: { de: "Sachsen", en: "Saxony" },
  ST: { de: "Sachsen-Anhalt", en: "Saxony-Anhalt" },
  SH: { de: "Schleswig-Holstein", en: "Schleswig-Holstein" },
  TH: { de: "Thüringen", en: "Thuringia" },
};

export const HOLIDAY_NAMES = {
  newYear: { de: "Neujahr", en: "New Year's Day" },
  epiphany: { de: "Heilige Drei Könige", en: "Epiphany" },
  womensDay: { de: "Internationaler Frauentag", en: "International Women's Day" },
  goodFriday: { de: "Karfreitag", en: "Good Friday" },
  easterSunday: { de: "Ostersonntag", en: "Easter Sunday" },
  easterMonday: { de: "Ostermontag", en: "Easter Monday" },
  labourDay: { de: "Tag der Arbeit", en: "Labour Day" },
  stateDay: { de: "Staatsfeiertag", en: "National Holiday" },
  ascension: { de: "Christi Himmelfahrt", en: "Ascension Day" },
  whitSunday: { de: "Pfingstsonntag", en: "Whit Sunday" },
  whitMonday: { de: "Pfingstmontag", en: "Whit Monday" },
  corpusChristi: { de: "Fronleichnam", en: "Corpus Christi" },
  assumption: { de: "Mariä Himmelfahrt", en: "Assumption Day" },
  childrensDay: { de: "Weltkindertag", en: "World Children's Day" },
  germanUnity: { de: "Tag der Deutschen Einheit", en: "German Unity Day" },
  nationalDay: { de: "Nationalfeiertag", en: "National Day" },
  reformation: { de: "Reformationstag", en: "Reformation Day" },
  allSaints: { de: "Allerheiligen", en: "All Saints' Day" },
  repentance: { de: "Buß- und Bettag", en: "Day of Repentance and Prayer" },
  immaculateConception: { de: "Mariä Empfängnis", en: "Immaculate Conception" },
  christmasDay: { de: "1. Weihnachtstag", en: "Christmas Day" },
  boxingDay: { de: "2. Weihnachtstag", en: "Boxing Day" },
  christmasDayAt: { de: "Christtag", en: "Christmas Day" },
  stStephensDay: { de: "Stefanitag", en: "St. Stephen's Day" },
} as const satisfies Record<string, Names>;
export type HolidayKey = keyof typeof HOLIDAY_NAMES;

// Day helpers (kept here so calendar.ts can import this file without a cycle)
const dayNumber = (day: string) => Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000);
const dayFromNumber = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const addDays = (day: string, days: number) => dayFromNumber(dayNumber(day) + days);

export const holidayConfigSchema = z
  .object({
    country: z.enum(HOLIDAY_COUNTRIES),
    /** State code for countries with regional holidays (DE), else null. */
    region: z.string().max(10).nullable().default(null),
  })
  .refine((c) => (HOLIDAY_REGIONS[c.country].length ? HOLIDAY_REGIONS[c.country].includes(c.region ?? "") : c.region === null), {
    path: ["region"],
    message: "invalid_input",
  });
export type HolidayConfig = z.infer<typeof holidayConfigSchema>;

export interface Holiday {
  key: HolidayKey;
  day: string;
}

/** Easter Sunday of a Gregorian year (anonymous Gregorian algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

interface Rule {
  key: HolidayKey;
  /** Day in a year. */
  day: (year: number, easter: string) => string;
  /** Whether it is a holiday in that region and year (missing = everywhere, always). */
  applies?: (region: string | null, year: number) => boolean;
}

const fixed = (mmdd: string) => (year: number) => `${year}-${mmdd}`;
const easter = (offset: number) => (_: number, e: string) => addDays(e, offset);
const inStates = (states: string[], from = 0) => (region: string | null, year: number) => year >= from && states.includes(region ?? "");

const RULES: Record<HolidayCountry, Rule[]> = {
  DE: [
    { key: "newYear", day: fixed("01-01") },
    { key: "epiphany", day: fixed("01-06"), applies: inStates(["BW", "BY", "ST"]) },
    { key: "womensDay", day: fixed("03-08"), applies: (r, y) => inStates(["BE"], 2019)(r, y) || inStates(["MV"], 2023)(r, y) },
    { key: "goodFriday", day: easter(-2) },
    { key: "easterSunday", day: easter(0), applies: inStates(["BB"]) },
    { key: "easterMonday", day: easter(1) },
    { key: "labourDay", day: fixed("05-01") },
    { key: "ascension", day: easter(39) },
    { key: "whitSunday", day: easter(49), applies: inStates(["BB"]) },
    { key: "whitMonday", day: easter(50) },
    { key: "corpusChristi", day: easter(60), applies: inStates(["BW", "BY", "HE", "NW", "RP", "SL"]) },
    { key: "assumption", day: fixed("08-15"), applies: inStates(["SL"]) },
    { key: "childrensDay", day: fixed("09-20"), applies: inStates(["TH"], 2019) },
    { key: "germanUnity", day: fixed("10-03"), applies: (_, y) => y >= 1990 },
    {
      key: "reformation",
      day: fixed("10-31"),
      // Everywhere in 2017 (500 years); in the north since 2018
      applies: (r, y) => y === 2017 || inStates(["BB", "MV", "SN", "ST", "TH"])(r, y) || inStates(["HB", "HH", "NI", "SH"], 2018)(r, y),
    },
    { key: "allSaints", day: fixed("11-01"), applies: inStates(["BW", "BY", "NW", "RP", "SL"]) },
    // Wednesday before 23 November; everywhere until 1994
    { key: "repentance", day: (y) => repentanceDay(y), applies: (r, y) => y <= 1994 || inStates(["SN"])(r, y) },
    { key: "christmasDay", day: fixed("12-25") },
    { key: "boxingDay", day: fixed("12-26") },
  ],
  AT: [
    { key: "newYear", day: fixed("01-01") },
    { key: "epiphany", day: fixed("01-06") },
    { key: "easterMonday", day: easter(1) },
    { key: "stateDay", day: fixed("05-01") },
    { key: "ascension", day: easter(39) },
    { key: "whitMonday", day: easter(50) },
    { key: "corpusChristi", day: easter(60) },
    { key: "assumption", day: fixed("08-15") },
    { key: "nationalDay", day: fixed("10-26") },
    { key: "allSaints", day: fixed("11-01") },
    { key: "immaculateConception", day: fixed("12-08") },
    { key: "christmasDayAt", day: fixed("12-25") },
    { key: "stStephensDay", day: fixed("12-26") },
  ],
};

/** Wednesday between 16 and 22 November. */
function repentanceDay(year: number): string {
  const n = dayNumber(`${year}-11-22`);
  // 1970-01-01 (day 0) was a Thursday; Wednesday = 6 days later in the cycle
  return dayFromNumber(n - ((n + 1) % 7));
}

/** Holidays of one year, sorted by day. */
export function holidaysOfYear(config: HolidayConfig, year: number): Holiday[] {
  const e = easterSunday(year);
  return RULES[config.country]
    .filter((r) => !r.applies || r.applies(config.region, year))
    .map((r) => ({ key: r.key, day: r.day(year, e) }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** Holidays on the days `from`…`to` (inclusive). */
export function holidaysBetween(config: HolidayConfig, from: string, to: string): Holiday[] {
  const out: Holiday[] = [];
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    for (const h of holidaysOfYear(config, y)) if (h.day >= from && h.day <= to) out.push(h);
  }
  return out;
}

/** Name of a holiday in a language. */
export const holidayName = (key: HolidayKey, lang: "de" | "en") => HOLIDAY_NAMES[key][lang];

/** "Deutschland · Bayern" for a holiday calendar's settings. */
export function holidayPlace(config: HolidayConfig, lang: "de" | "en"): string {
  const country = HOLIDAY_COUNTRY_NAMES[config.country][lang];
  return config.region ? `${country} · ${HOLIDAY_REGION_NAMES[config.region]?.[lang] ?? config.region}` : country;
}
