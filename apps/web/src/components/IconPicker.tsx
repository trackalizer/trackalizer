import { CALENDAR_ICONS, type CalendarIcon } from "@trackalizer/shared";
import { useI18n } from "../i18n/index.tsx";
import { CALENDAR_ICON_NAMES } from "../lib/calendar.ts";
import { Icon } from "./Icon.tsx";

/** Icon of a calendar, shown next to its events; "none" first. */
export function IconPicker({ value, onChange, color, noneLabel }: { value: CalendarIcon | null; onChange: (v: CalendarIcon | null) => void; color: string; noneLabel?: string }) {
  const { t } = useI18n();
  const button = (selected: boolean) =>
    `flex size-9 items-center justify-center rounded-lg border ${selected ? "border-stone-900 dark:border-stone-100" : "border-stone-200 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"}`;
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.calendar.icon}>
      <button type="button" role="radio" aria-checked={value === null} title={noneLabel ?? t.calendar.iconNone} className={`${button(value === null)} text-xs text-stone-500`} onClick={() => onChange(null)}>
        –
      </button>
      {CALENDAR_ICONS.map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} aria-label={t.calendar.icons[k]} title={t.calendar.icons[k]} className={button(value === k)} style={{ color }} onClick={() => onChange(k)}>
          <Icon name={CALENDAR_ICON_NAMES[k]} className="size-5" />
        </button>
      ))}
    </div>
  );
}
