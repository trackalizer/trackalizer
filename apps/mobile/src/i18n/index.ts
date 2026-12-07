import { ApiError } from "../lib/api.ts";
import { de, type Messages } from "./de.ts";
import { en } from "./en.ts";

export type Lang = "de" | "en";

/** Device language; German or English (everything else gets English). */
const deviceLocale = Intl.DateTimeFormat().resolvedOptions().locale;
const lang: Lang = deviceLocale.toLowerCase().startsWith("de") ? "de" : "en";
const messages = { de, en }[lang];
const locale = lang === "de" ? "de-DE" : "en-GB";

export function useI18n(): { t: Messages; lang: Lang; locale: string } {
  return { t: messages, lang, locale };
}

/** Text for an error from the API (codes as in the web app). */
export function errorText(t: Messages, err: unknown): string {
  if (err instanceof ApiError && err.code in t.errors) return t.errors[err.code as keyof Messages["errors"]];
  return t.errors.generic;
}
