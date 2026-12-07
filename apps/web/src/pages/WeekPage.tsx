import { PeriodView, STATUS_COLORS } from "../components/PeriodView.tsx";
import { useI18n } from "../i18n/index.tsx";
import { addDays, isoWeek, startOfWeek, toLocalDate, today } from "../lib/nutrition.ts";

/** Seven bars with kcal per day and a marker for each day's target. */
export function WeekPage() {
  const { t, locale } = useI18n();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);

  return (
    <PeriodView
      range={(date) => {
        const from = startOfWeek(date);
        return { from, to: addDays(from, 6) };
      }}
      shift={(date, dir) => addDays(date, dir * 7)}
      label={(from, to) =>
        `${t.period.week(isoWeek(from))} · ${dayMonth.format(toLocalDate(from))} – ${dayMonth.format(toLocalDate(to))}`
      }
    >
      {(summary, openDay) => {
        const max = Math.max(1, ...summary.days.map((d) => Math.max(d.totals.energyKcal, d.targets?.energyKcal ?? 0))) * 1.1;
        return (
          <div className="grid grid-cols-7 gap-1.5 sm:gap-3">
            {summary.days.map((d) => {
              const logged = d.status !== "none";
              const isToday = d.date === today();
              return (
                <button
                  key={d.date}
                  className="group flex flex-col items-stretch gap-1 rounded-lg p-1 text-center hover:bg-stone-100 dark:hover:bg-stone-800"
                  onClick={() => openDay(d.date)}
                  aria-label={`${weekday.format(toLocalDate(d.date))} ${dayMonth.format(toLocalDate(d.date))}: ${
                    logged ? `${n(d.totals.energyKcal)} kcal` : t.period.status.none
                  }`}
                >
                  <span className="h-4 truncate text-[11px] text-stone-500 tabular-nums">{logged ? n(d.totals.energyKcal) : ""}</span>
                  <span className="relative h-40 rounded-md bg-stone-100 dark:bg-stone-800/60">
                    {logged && (
                      <span
                        className={`absolute inset-x-1 bottom-0 rounded-t-md sm:inset-x-2 ${STATUS_COLORS[d.status].bar}`}
                        style={{ height: `${(d.totals.energyKcal / max) * 100}%` }}
                      />
                    )}
                    {d.targets && (
                      <span
                        className="absolute inset-x-0 border-t-2 border-dashed border-stone-500 dark:border-stone-400"
                        style={{ bottom: `${(d.targets.energyKcal / max) * 100}%` }}
                        title={`${t.goals.target}: ${n(d.targets.energyKcal)} kcal`}
                      />
                    )}
                  </span>
                  <span className={`text-xs ${isToday ? "font-semibold text-brand-700 dark:text-brand-500" : "text-stone-500"}`}>
                    {weekday.format(toLocalDate(d.date))}
                  </span>
                </button>
              );
            })}
          </div>
        );
      }}
    </PeriodView>
  );
}
