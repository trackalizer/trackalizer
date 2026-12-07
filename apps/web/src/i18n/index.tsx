import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { de, type Messages } from "./de.ts";
import { en } from "./en.ts";

export type Lang = "de" | "en";

export const LANGUAGES: { value: Lang; label: string }[] = [
  { value: "de", label: "Deutsch" },
  { value: "en", label: "English" },
];

const messages: Record<Lang, Messages> = { de, en };
/** Locale for numbers and dates; en-GB for 24-hour times and day-month order. */
const locales: Record<Lang, string> = { de: "de-DE", en: "en-GB" };

function detectLang(): Lang {
  try {
    const stored = localStorage.getItem("lang");
    if (stored === "de" || stored === "en") return stored;
  } catch {
    // storage unavailable
  }
  return navigator.language.toLowerCase().startsWith("de") ? "de" : "en";
}

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Messages;
  locale: string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(detectLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem("lang", lang);
    } catch {
      // storage unavailable – the choice still applies for this session
    }
  }, [lang]);

  const value = useMemo(() => ({ lang, setLang, t: messages[lang], locale: locales[lang] }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
