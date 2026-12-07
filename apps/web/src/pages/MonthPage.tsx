import { PeriodView, STATUS_COLORS } from "../components/PeriodView.tsx";
import { useI18n } from "../i18n/index.tsx";
import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek, toLocalDate, today } from "../lib/nutrition.ts";

/** Calendar of the month; each day coloured by its rating, with the kcal eaten. */
export function MonthPage() {
  const { t, locale } = useI18n();
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const weekdayShort = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  // Monday to Sunday of any week, for the column headers.
  const monday = startOfWeek("2026-01-05");
  const headers = Array.from({ length: 7 }, (_, i) => weekdayShort.format(toLocalDate(addDays(monday, i))));

  return (
    <PeriodView
      range={(date) => ({ from: startOfMonth(date), to: endOfMonth(date) })}
      shift={(date, dir) => addMonths(date, dir)}
      label={(from) => monthLabel.format(toLocalDate(from))}
    >
      {(summary, openDay) => {
        const leading = (toLocalDate(summary.from).getDay() + 6) % 7;
        return (
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {headers.map((h) => (
              <span key={h} className="pb-1 text-center text-xs text-stone-500">{h}</span>
            ))}
            {Array.from({ length: leading }, (_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {summary.days.map((d) => {
              const logged = d.status !== "none";
              const isToday = d.date === today();
              const future = d.date > today();
              return (
                <button
                  key={d.date}
                  className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg text-sm sm:aspect-[4/3] ${
                    logged ? STATUS_COLORS[d.status].cell : "border border-stone-200 dark:border-stone-800"
                  } ${isToday ? "ring-2 ring-brand-600" : ""} ${future ? "opacity-40" : "hover:ring-2 hover:ring-stone-300 dark:hover:ring-stone-600"}`}
                  onClick={() => openDay(d.date)}
                  aria-label={`${d.date}: ${logged ? `${n(d.totals.energyKcal)} kcal, ${t.period.status[d.status]}` : t.period.status.none}`}
                >
                  <span className={`tabular-nums ${isToday ? "font-semibold" : ""}`}>{toLocalDate(d.date).getDate()}</span>
                  {logged && (
                    <span className="hidden items-center gap-1 text-[11px] text-stone-600 tabular-nums sm:inline-flex dark:text-stone-300">
                      <span className={`size-1.5 rounded-full ${STATUS_COLORS[d.status].dot}`} />
                      {n(d.totals.energyKcal)}
                    </span>
                  )}
                  {logged && <span className={`size-1.5 rounded-full sm:hidden ${STATUS_COLORS[d.status].dot}`} />}
                </button>
              );
            })}
          </div>
        );
      }}
    </PeriodView>
  );
}
