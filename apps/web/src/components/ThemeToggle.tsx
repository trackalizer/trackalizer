import { useI18n } from "../i18n/index.tsx";
import { useTheme, type Theme } from "../lib/theme.ts";
import { Icon, type IconName } from "./Icon.tsx";

const icons: Record<Theme, IconName> = { light: "light_mode", system: "computer", dark: "dark_mode" };

export function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const { t } = useI18n();
  const options: Theme[] = ["light", "system", "dark"];

  return (
    <div role="radiogroup" aria-label={t.theme.label} className="segmented">
      {options.map((value) => (
        <button
          key={value}
          role="radio"
          aria-checked={theme === value}
          title={t.theme[value]}
          onClick={() => setTheme(value)}
          className="segmented-item p-1.5"
        >
          <Icon name={icons[value]} className="size-4" />
          <span className="sr-only">{t.theme[value]}</span>
        </button>
      ))}
    </div>
  );
}
