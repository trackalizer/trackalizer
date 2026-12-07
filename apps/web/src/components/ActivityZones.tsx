import { ACTIVITY_ZONES, ZONE_COLORS, zoneDays, type MeasurementDto } from "@trackalizer/shared";
import { useState } from "react";
import { useI18n } from "../i18n/index.tsx";

const DAY_MINUTES = 1440;

/**
 * Polar's activity zones of the last days: one bar per day over 24 h, stacked from rest to high
 * activity (the unfilled rest of the day: watch not worn or no data yet). A click on a day shows
 * its minutes per zone in the legend.
 */
export function ActivityZonesCard({ rows }: { rows: MeasurementDto[] }) {
  const { t, locale } = useI18n();
  const a = t.activity;
  const days = zoneDays(rows, 7);
  const [selected, setSelected] = useState<string | null>(null);
  if (days.length === 0) return null;

  const day = days.find((d) => d.date === selected) ?? days[0]!;
  const dayName = new Intl.DateTimeFormat(locale, { weekday: "short", day: "2-digit", month: "2-digit" });
  const label = (date: string) => dayName.format(new Date(`${date}T12:00:00`));
  const duration = (min: number) => t.exercises.duration(Math.floor(min / 60), min % 60);

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="font-semibold">{a.zones}</h2>
        <p className="mt-1 text-sm text-stone-500">{a.zonesIntro}</p>
      </div>
      <ul className="space-y-1.5">
        {days.map((d) => (
          <li key={d.date}>
            <button
              type="button"
              onClick={() => setSelected(d.date)}
              aria-pressed={d.date === day.date}
              className={`flex w-full items-center gap-3 rounded-md px-1 py-0.5 text-left text-xs ${
                d.date === day.date ? "bg-stone-100 dark:bg-stone-800" : "hover:bg-stone-50 dark:hover:bg-stone-800/50"
              }`}
            >
              <span className="w-20 shrink-0 text-stone-500 tabular-nums">{label(d.date)}</span>
              <span className="flex h-4 flex-1 gap-0.5 overflow-hidden rounded bg-stone-100 dark:bg-stone-800">
                {ACTIVITY_ZONES.map(({ metric }) =>
                  d.minutes[metric] > 0 ? (
                    <span
                      key={metric}
                      title={`${t.metrics[metric]}: ${duration(d.minutes[metric])}`}
                      style={{ width: `${(d.minutes[metric] / DAY_MINUTES) * 100}%`, background: ZONE_COLORS[metric] }}
                      className="h-full first:rounded-l last:rounded-r"
                    />
                  ) : null,
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div>
        <p className="mb-2 text-sm font-medium">{label(day.date)}</p>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
          {ACTIVITY_ZONES.map(({ metric }) => (
            <li key={metric} className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-sm ring-1 ring-stone-300 dark:ring-stone-700" style={{ background: ZONE_COLORS[metric] }} />
              <span className="min-w-0 flex-1 truncate">{t.metrics[metric]}</span>
              <span className="text-stone-500 tabular-nums">{duration(day.minutes[metric])}</span>
            </li>
          ))}
          {day.total < DAY_MINUTES - 5 && (
            <li className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-sm bg-stone-100 ring-1 ring-stone-300 dark:bg-stone-800 dark:ring-stone-700" />
              <span className="min-w-0 flex-1 truncate">{a.zonesNoData}</span>
              <span className="text-stone-500 tabular-nums">{duration(DAY_MINUTES - day.total)}</span>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}
