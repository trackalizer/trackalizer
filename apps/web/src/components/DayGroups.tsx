import type { ReactNode } from "react";
import { useI18n } from "../i18n/index.tsx";
import { Icon } from "./Icon.tsx";

/** Local "YYYY-MM-DD" of an instant. */
const localDay = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

/**
 * Log entries (newest first) grouped by local day: the newest day open, older days collapsed.
 * The heading counts the entries and the failed ones, so errors stay visible when collapsed.
 */
export function DayGroups<T>({
  entries,
  at,
  failed,
  children,
}: {
  entries: T[];
  /** ISO time of an entry. */
  at: (entry: T) => string;
  /** Whether an entry counts as failed. */
  failed: (entry: T) => boolean;
  /** One day's list. */
  children: (entries: T[]) => ReactNode;
}) {
  const { t, locale } = useI18n();
  const g = t.common.logDay;
  const groups: { day: string; entries: T[] }[] = [];
  for (const e of entries) {
    const day = localDay(new Date(at(e)));
    if (groups.at(-1)?.day === day) groups.at(-1)!.entries.push(e);
    else groups.push({ day, entries: [e] });
  }
  const today = localDay(new Date());
  const yesterday = localDay(new Date(Date.now() - 86_400_000));
  const label = (day: string) =>
    day === today
      ? g.today
      : day === yesterday
        ? g.yesterday
        : new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  return (
    <div className="space-y-2">
      {groups.map((group, i) => {
        const errors = group.entries.filter(failed).length;
        return (
          <details key={group.day} open={i === 0} className="group rounded-lg border border-stone-200 dark:border-stone-800">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm select-none [&::-webkit-details-marker]:hidden">
              <Icon name="chevron_right" className="size-4 text-stone-400 transition-transform group-open:rotate-90" />
              <span className="font-medium">{label(group.day)}</span>
              <span className="text-stone-500">· {g.entries(group.entries.length)}</span>
              {errors > 0 && <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-400">{g.failed(errors)}</span>}
            </summary>
            <div className="border-t border-stone-200 px-3 dark:border-stone-800">{children(group.entries)}</div>
          </details>
        );
      })}
    </div>
  );
}
