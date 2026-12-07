import { LANGUAGES, useI18n } from "../i18n/index.tsx";

export function LanguageToggle() {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t.language.label} className="segmented">
      {LANGUAGES.map((l) => (
        <button
          key={l.value}
          role="radio"
          aria-checked={lang === l.value}
          title={l.label}
          lang={l.value}
          onClick={() => setLang(l.value)}
          className="segmented-item px-2 py-1 text-xs font-semibold uppercase"
        >
          {l.value}
        </button>
      ))}
    </div>
  );
}
