import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { addDays, localMinutesBetween, type OccurrenceDto } from "@trackalizer/shared";
import { useEffect, useRef, useState } from "react";
import { DatesImport } from "../components/DatesImport.tsx";
import { EventDialog, formatSpan, type EventTarget } from "../components/EventDialog.tsx";
import { Icon } from "../components/Icon.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { colorHex, dayDate, monthGrid, monthStart, occurrenceIcon, occurrenceShortTitle, occurrenceTitle, onDay, shift, timeOf, viewRange, weekStart, type CalendarView } from "../lib/calendar.ts";
import { today } from "../lib/nutrition.ts";

export const CALENDAR_VIEWS: CalendarView[] = ["month", "week", "agenda"];
const VIEW_KEY = "trackalizer.calendarView";

function savedView(): CalendarView {
  try {
    const v = localStorage.getItem(VIEW_KEY) as CalendarView | null;
    return v && CALENDAR_VIEWS.includes(v) ? v : "month";
  } catch {
    return "month";
  }
}

/** Calendar: month grid, week with time grid, or a list of the next 60 days. */
export function CalendarPage() {
  const { t, locale } = useI18n();
  const c = t.calendar;
  const search = useSearch({ from: "/app/calendar" });
  const navigate = useNavigate();
  const view = search.view ?? savedView();
  const cursor = search.date ?? today();
  const [target, setTarget] = useState<EventTarget | null>(null);
  const [importing, setImporting] = useState(false);
  const range = viewRange(cursor, view);
  const { data: occurrences = [], isLoading } = useQuery({
    queryKey: ["calendar", "occurrences", range.from, range.to],
    queryFn: () => api.occurrences(range.from, range.to),
  });

  const go = (next: { date?: string; view?: CalendarView }) => {
    if (next.view) {
      try {
        localStorage.setItem(VIEW_KEY, next.view);
      } catch {
        // per-viewer convenience only
      }
    }
    void navigate({ to: "/calendar", search: { date: next.date ?? cursor, view: next.view ?? view }, replace: true });
  };

  const title =
    view === "month"
      ? dayDate(monthStart(cursor)).toLocaleDateString(locale, { month: "long", year: "numeric" })
      : view === "week"
        ? `${dayDate(weekStart(cursor)).toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${dayDate(addDays(weekStart(cursor), 6)).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}`
        : c.from(dayDate(cursor).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }));

  const open = (o: OccurrenceDto) => setTarget({ kind: "occurrence", occurrence: o });
  const create = (start: string, allDay: boolean) => setTarget({ kind: "new", start, allDay });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{c.title}</h1>
        <button className="btn-secondary" onClick={() => setImporting(true)} title={t.datesImport.button}>
          <Icon name="document_scanner" className="size-4" />
          <span className="hidden sm:inline">{t.datesImport.button}</span>
        </button>
        <Link to="/calendar/settings" className="btn-secondary">
          <Icon name="settings" className="size-4" />
          <span className="hidden sm:inline">{c.manage}</span>
        </Link>
        <button className="btn-primary" onClick={() => create(view === "week" || cursor !== today() ? `${cursor}T09:00` : `${today()}T${nextHour()}`, false)}>
          <Icon name="add" className="size-4" />
          {c.newEvent}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button className="btn-secondary px-2" aria-label={c.previous} onClick={() => go({ date: shift(cursor, view, -1) })}>
            <Icon name="chevron_left" className="size-5" />
          </button>
          <button className="btn-secondary" onClick={() => go({ date: today() })}>
            {c.today}
          </button>
          <button className="btn-secondary px-2" aria-label={c.next} onClick={() => go({ date: shift(cursor, view, 1) })}>
            <Icon name="chevron_right" className="size-5" />
          </button>
        </div>
        <h2 className="mr-auto font-semibold capitalize">{title}</h2>
        <Segmented value={view} options={CALENDAR_VIEWS.map((v) => ({ value: v, label: c.views[v] }))} onChange={(v) => go({ view: v })} />
      </div>

      {isLoading ? (
        <div className="card text-sm text-stone-500">{t.common.loading}</div>
      ) : view === "month" ? (
        <MonthView cursor={cursor} occurrences={occurrences} onOpen={open} onCreate={(day) => create(day, true)} onDay={(day) => go({ date: day, view: "week" })} />
      ) : view === "week" ? (
        <WeekView cursor={cursor} occurrences={occurrences} onOpen={open} onCreate={create} />
      ) : (
        <AgendaView occurrences={occurrences} from={range.from} onOpen={open} />
      )}

      {target && <EventDialog target={target} onClose={() => setTarget(null)} />}
      {importing && <DatesImport onClose={() => setImporting(false)} />}
    </div>
  );
}

function nextHour(): string {
  return `${String(Math.min(23, new Date().getHours() + 1)).padStart(2, "0")}:00`;
}

function Chip({ o, onOpen, compact }: { o: OccurrenceDto; onOpen: (o: OccurrenceDto) => void; compact?: boolean }) {
  const { t } = useI18n();
  const color = colorHex(o.color);
  const title = occurrenceTitle(t, o);
  const icon = occurrenceIcon(o);
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(o);
      }}
      className={`flex w-full items-center gap-1 truncate rounded px-1 text-left text-xs ${o.allDay ? "text-white" : "hover:bg-stone-100 dark:hover:bg-stone-800"}`}
      style={o.allDay ? { background: color } : undefined}
    >
      {!o.allDay && <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />}
      {!o.allDay && !compact && <span className="shrink-0 tabular-nums text-stone-500">{timeOf(o.start)}</span>}
      {icon && <Icon name={icon} className="size-3.5" />}
      <span className="truncate">{icon ? occurrenceShortTitle(t, o) : title}</span>
    </button>
  );
}

const MAX_PER_CELL = 3;

function MonthView({
  cursor,
  occurrences,
  onOpen,
  onCreate,
  onDay: openDay,
}: {
  cursor: string;
  occurrences: OccurrenceDto[];
  onOpen: (o: OccurrenceDto) => void;
  onCreate: (day: string) => void;
  onDay: (day: string) => void;
}) {
  const { t } = useI18n();
  const days = monthGrid(cursor);
  const month = cursor.slice(0, 7);
  const now = today();
  return (
    <div className="card overflow-hidden p-0">
      <div className="grid grid-cols-7 border-b border-stone-200 text-center text-xs text-stone-500 dark:border-stone-800">
        {t.calendar.weekdaysShort.map((d) => (
          <div key={d} className="py-2">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day, i) => {
          const items = occurrences.filter((o) => onDay(o, day));
          const outside = day.slice(0, 7) !== month;
          return (
            <div
              key={day}
              role="button"
              tabIndex={0}
              onClick={() => onCreate(day)}
              onKeyDown={(e) => e.key === "Enter" && onCreate(day)}
              className={`min-h-24 cursor-pointer space-y-0.5 border-stone-200 p-1 hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-900 ${i % 7 ? "border-l" : ""} ${i >= 7 ? "border-t" : ""} ${outside ? "bg-stone-50/60 text-stone-400 dark:bg-stone-950/40" : ""}`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openDay(day);
                }}
                className={`ml-auto flex size-6 items-center justify-center rounded-full text-xs ${day === now ? "bg-brand-600 font-semibold text-white" : "hover:bg-stone-200 dark:hover:bg-stone-700"}`}
              >
                {+day.slice(8)}
              </button>
              {items.slice(0, MAX_PER_CELL).map((o) => (
                <Chip key={o.key} o={o} onOpen={onOpen} compact />
              ))}
              {items.length > MAX_PER_CELL && (
                <button
                  type="button"
                  className="px-1 text-xs text-stone-500 hover:underline"
                  onClick={(e) => {
                    e.stopPropagation();
                    openDay(day);
                  }}
                >
                  {t.calendar.more(items.length - MAX_PER_CELL)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const HOUR_PX = 44;

/** Timed occurrences of one day with their lane (side by side when they overlap). */
function layoutDay(items: OccurrenceDto[], day: string) {
  const placed: { o: OccurrenceDto; top: number; height: number; lane: number; lanes: number }[] = [];
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start));
  let group: typeof placed = [];
  let groupEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...group.map((g) => g.lane + 1));
    for (const g of group) g.lanes = lanes;
    group = [];
  };
  for (const o of sorted) {
    // Clip to this day
    const from = o.start.slice(0, 10) < day ? 0 : localMinutesBetween(`${day}T00:00`, o.start);
    const to = o.end.slice(0, 10) > day ? 1440 : localMinutesBetween(`${day}T00:00`, o.end);
    const top = from;
    const height = Math.max(20, to - from);
    if (top >= groupEnd) flush();
    const used = new Set(group.filter((g) => g.top + g.height > top).map((g) => g.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    const entry = { o, top, height, lane, lanes: 1 };
    group.push(entry);
    placed.push(entry);
    groupEnd = Math.max(groupEnd, top + height);
  }
  flush();
  return placed;
}

function WeekView({
  cursor,
  occurrences,
  onOpen,
  onCreate,
}: {
  cursor: string;
  occurrences: OccurrenceDto[];
  onOpen: (o: OccurrenceDto) => void;
  onCreate: (start: string, allDay: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const first = weekStart(cursor);
  const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const now = today();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 7 * HOUR_PX });
  }, []);
  const allDay = occurrences.filter((o) => o.allDay);

  return (
    <div className="card overflow-hidden p-0">
      <div className="grid grid-cols-[3rem_repeat(7,minmax(0,1fr))] border-b border-stone-200 dark:border-stone-800">
        <div />
        {days.map((day, i) => (
          <div key={day} className={`border-l border-stone-200 py-1 text-center text-xs dark:border-stone-800 ${day === now ? "font-semibold text-brand-700 dark:text-brand-500" : "text-stone-500"}`}>
            {t.calendar.weekdaysShort[i]} {dayDate(day).toLocaleDateString(locale, { day: "numeric", month: "numeric" })}
          </div>
        ))}
        <div className="py-1 pr-1 text-right text-[10px] text-stone-400">{t.calendar.allDayShort}</div>
        {days.map((day) => (
          <div key={day} className="min-h-7 space-y-0.5 border-l border-stone-200 p-0.5 dark:border-stone-800" onClick={() => onCreate(day, true)}>
            {allDay.filter((o) => onDay(o, day)).map((o) => (
              <Chip key={o.key} o={o} onOpen={onOpen} compact />
            ))}
          </div>
        ))}
      </div>
      <div ref={scroller} className="max-h-[65vh] overflow-y-auto">
        <div className="relative grid grid-cols-[3rem_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HOUR_PX }}>
          <div>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="pr-1 text-right text-[10px] text-stone-400 tabular-nums" style={{ height: HOUR_PX }}>
                {h > 0 ? `${String(h).padStart(2, "0")}:00` : ""}
              </div>
            ))}
          </div>
          {days.map((day) => (
            <div key={day} className="relative border-l border-stone-200 dark:border-stone-800">
              {Array.from({ length: 24 }, (_, h) => (
                <div
                  key={h}
                  className="border-t border-stone-100 hover:bg-stone-50 dark:border-stone-800/60 dark:hover:bg-stone-900"
                  style={{ height: HOUR_PX }}
                  onClick={() => onCreate(`${day}T${String(h).padStart(2, "0")}:00`, false)}
                />
              ))}
              {layoutDay(occurrences.filter((o) => !o.allDay && onDay(o, day)), day).map(({ o, top, height, lane, lanes }) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => onOpen(o)}
                  className="absolute overflow-hidden rounded border-l-4 bg-white/95 px-1 text-left text-xs shadow-sm hover:z-10 dark:bg-stone-800/95"
                  style={{
                    top: (top / 60) * HOUR_PX,
                    height: (height / 60) * HOUR_PX - 2,
                    left: `calc(${(lane / lanes) * 100}% + 2px)`,
                    width: `calc(${100 / lanes}% - 4px)`,
                    borderLeftColor: colorHex(o.color),
                  }}
                >
                  <span className="block tabular-nums text-stone-500">{timeOf(o.start)}</span>
                  <span className="flex items-center gap-1 truncate font-medium" title={occurrenceTitle(t, o)}>
                    {occurrenceIcon(o) && <Icon name={occurrenceIcon(o)!} className="size-3.5 shrink-0" />}
                    <span className="truncate">{occurrenceShortTitle(t, o)}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AgendaView({ occurrences, from, onOpen }: { occurrences: OccurrenceDto[]; from: string; onOpen: (o: OccurrenceDto) => void }) {
  const { t, locale } = useI18n();
  // Each occurrence once, under its first day within the list
  const byDay = new Map<string, OccurrenceDto[]>();
  for (const o of occurrences) {
    const day = o.start.slice(0, 10) < from ? from : o.start.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), o]);
  }
  const days = [...byDay.keys()].sort();
  if (days.length === 0) return <div className="card text-sm text-stone-500">{t.calendar.empty}</div>;
  const now = today();
  return (
    <div className="card divide-y divide-stone-200 p-0 dark:divide-stone-800">
      {days.map((day) => (
        <div key={day} className="flex gap-4 px-4 py-3">
          <div className={`w-24 shrink-0 text-sm ${day === now ? "font-semibold text-brand-700 dark:text-brand-500" : ""}`}>
            <div>{dayDate(day).toLocaleDateString(locale, { weekday: "short" })}</div>
            <div className="text-stone-500">{dayDate(day).toLocaleDateString(locale, { day: "numeric", month: "short" })}</div>
          </div>
          <ul className="min-w-0 flex-1 space-y-1">
            {byDay.get(day)!.map((o) => (
              <li key={o.key}>
                <button type="button" onClick={() => onOpen(o)} className="flex w-full items-start gap-2 rounded p-1 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-900">
                  {occurrenceIcon(o) ? (
                    <span style={{ color: colorHex(o.color) }}>
                      <Icon name={occurrenceIcon(o)!} className="mt-0.5 size-4.5" />
                    </span>
                  ) : (
                    <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: colorHex(o.color) }} />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium" title={occurrenceTitle(t, o)}>
                      {occurrenceShortTitle(t, o)}
                    </span>
                    <span className="block text-xs text-stone-500">
                      {o.allDay && o.start === o.end ? t.calendar.allDay : formatSpan(o, locale, t.calendar.allDay)}
                      {o.location && ` · ${o.location}`}
                    </span>
                  </span>
                  {o.recurring && <Icon name="event_repeat" className="mt-0.5 size-4 text-stone-400" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
