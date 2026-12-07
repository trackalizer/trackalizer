import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  addDays,
  addLocalMinutes,
  localMinutesBetween,
  WEEKDAYS,
  weekdayIndex,
  monthlyPositions,
  type EventDto,
  type EventInput,
  type OccurrenceDto,
  type Recurrence,
  type RecurrenceFreq,
} from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api, timeZone } from "../lib/api.ts";
import { calendarName, colorHex, dayDate, occurrenceTitle, REMINDER_PRESETS, reminderText, timeOf } from "../lib/calendar.ts";
import { useDialogs } from "./Confirm.tsx";
import { Icon } from "./Icon.tsx";
import { Modal } from "./Modal.tsx";

/** Reminders as removable chips plus a choice to add one. */
export function ReminderPicker({ value, onChange, allDay }: { value: number[]; onChange: (v: number[]) => void; allDay: boolean }) {
  const { t } = useI18n();
  const presets = (allDay ? REMINDER_PRESETS.allDay : REMINDER_PRESETS.timed).filter((m) => !value.includes(m));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((m) => (
        <span key={m} className="inline-flex items-center gap-1 rounded-full bg-stone-100 py-1 pr-1 pl-3 text-sm dark:bg-stone-800">
          {reminderText(t, m, allDay)}
          <button
            type="button"
            className="rounded-full p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
            aria-label={t.common.remove}
            onClick={() => onChange(value.filter((x) => x !== m))}
          >
            <Icon name="close" className="size-4" />
          </button>
        </span>
      ))}
      {value.length < 5 && presets.length > 0 && (
        <select
          className="input w-auto py-1 text-sm"
          value=""
          aria-label={t.calendar.addReminder}
          onChange={(e) => e.target.value && onChange([...value, Number(e.target.value)].sort((a, b) => b - a))}
        >
          <option value="">{t.calendar.addReminder} …</option>
          {presets.map((m) => (
            <option key={m} value={m}>
              {reminderText(t, m, allDay)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** What the dialog edits: a new event (with suggested start) or an occurrence. */
export type EventTarget = { kind: "new"; start: string; allDay: boolean } | { kind: "occurrence"; occurrence: OccurrenceDto };

/** Opens an event for editing, or shows a read-only occurrence (subscriptions, waste, birthdays). */
export function EventDialog({ target, onClose }: { target: EventTarget; onClose: () => void }) {
  const occurrence = target.kind === "occurrence" ? target.occurrence : null;
  const { data: event, isLoading } = useQuery({
    queryKey: ["calendar", "event", occurrence?.eventId],
    queryFn: () => api.event(occurrence!.eventId!),
    enabled: !!occurrence?.eventId,
  });
  const { t } = useI18n();

  if (occurrence && (occurrence.readOnly || !occurrence.eventId)) {
    return <OccurrenceView occurrence={occurrence} event={event ?? null} onClose={onClose} />;
  }
  if (occurrence && (isLoading || !event)) {
    return (
      <Modal title={occurrence.title} onClose={onClose}>
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      </Modal>
    );
  }
  return <EventForm target={target} event={event ?? null} onClose={onClose} />;
}

function useCalendarRefresh() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: ["calendar"] });
}

function OccurrenceView({ occurrence: o, event, onClose }: { occurrence: OccurrenceDto; event: EventDto | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { data: calendars = [] } = useQuery({ queryKey: ["calendar", "calendars"], queryFn: api.calendars });
  const cal = calendars.find((c) => c.id === o.calendarId);
  return (
    <Modal title={occurrenceTitle(t, o)} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>{formatSpan(o, locale, t.calendar.allDay)}</p>
        {cal && (
          <p className="flex items-center gap-2 text-stone-500">
            <span className="size-3 rounded-full" style={{ background: colorHex(cal.color) }} />
            {calendarName(t, cal)}
            {cal.kind === "waste" && cal.waste && ` · ${cal.waste.address}`}
          </p>
        )}
        {o.location && (
          <p className="flex items-center gap-2">
            <Icon name="location_on" className="size-4 text-stone-400" />
            {o.location}
          </p>
        )}
        {event?.notes && <p className="whitespace-pre-wrap text-stone-600 dark:text-stone-400">{event.notes}</p>}
        {o.vehicleId && (
          <Link to="/vehicles/$id" params={{ id: o.vehicleId }} search={{ tab: "reminders" }} className="btn-secondary w-fit">
            <Icon name="directions_car" className="size-4" />
            {t.calendar.openVehicle}
          </Link>
        )}
        {o.inventoryId && (
          <Link to="/inventory/$id" params={{ id: o.inventoryId }} className="btn-secondary w-fit">
            <Icon name="inventory_2" className="size-4" />
            {t.calendar.openInventory}
          </Link>
        )}
        {o.contactId && (
          <Link to="/contacts" search={{ id: o.contactId }} className="btn-secondary w-fit">
            <Icon name="person" className="size-4" />
            {t.calendar.openContact}
          </Link>
        )}
        {o.readOnly && o.kind === "event" && <p className="text-xs text-stone-500">{t.calendar.readOnly}</p>}
      </div>
    </Modal>
  );
}

/** "Mon, 10 Nov 2026, 09:00–10:00" etc. */
export function formatSpan(o: { allDay: boolean; start: string; end: string }, locale: string, allDayText: string): string {
  const date = (d: string) => dayDate(d).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const sameDay = o.start.slice(0, 10) === o.end.slice(0, 10);
  if (o.allDay) return sameDay ? `${date(o.start)} · ${allDayText}` : `${date(o.start)} – ${date(o.end)}`;
  return sameDay ? `${date(o.start)}, ${timeOf(o.start)}–${timeOf(o.end)}` : `${date(o.start)}, ${timeOf(o.start)} – ${date(o.end)}, ${timeOf(o.end)}`;
}

type EndMode = "never" | "until" | "count";

function EventForm({ target, event, onClose }: { target: EventTarget; event: EventDto | null; onClose: () => void }) {
  const { t } = useI18n();
  const c = t.calendar;
  const { confirm } = useDialogs();
  const refresh = useCalendarRefresh();
  const { data: calendars = [] } = useQuery({ queryKey: ["calendar", "calendars"], queryFn: api.calendars });
  const own = calendars.filter((x) => x.kind === "local");
  const occurrence = target.kind === "occurrence" ? target.occurrence : null;

  // An occurrence of a series starts at its own date; the length stays the series' length
  const initialStart = occurrence?.start ?? (target.kind === "new" ? target.start : "");
  const initialAllDay = event?.allDay ?? (target.kind === "new" ? target.allDay : false);
  const initialEnd = event ? addLocalMinutes(initialStart, localMinutesBetween(event.start, event.end)) : initialAllDay ? initialStart : addLocalMinutes(initialStart, 60);

  const [title, setTitle] = useState(event?.title ?? "");
  const [calendarId, setCalendarId] = useState(event?.calendarId ?? "");
  const [allDay, setAllDay] = useState(initialAllDay);
  const [startDay, setStartDay] = useState(initialStart.slice(0, 10));
  const [startTime, setStartTime] = useState(initialAllDay ? "09:00" : timeOf(initialStart));
  const [endDay, setEndDay] = useState(initialEnd.slice(0, 10));
  const [endTime, setEndTime] = useState(initialAllDay ? "10:00" : timeOf(initialEnd));
  const [location, setLocation] = useState(event?.location ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [freq, setFreq] = useState<RecurrenceFreq | "none">(event?.recurrence?.freq ?? "none");
  const [interval, setInterval] = useState(String(event?.recurrence?.interval ?? 1));
  const [byDay, setByDay] = useState<Recurrence["byDay"]>(event?.recurrence?.byDay ?? []);
  // Monthly: by day of the month (null) or on the start's weekday in a week of the month
  const [setPos, setSetPos] = useState<number | null>(event?.recurrence?.setPos ?? null);
  const [endMode, setEndMode] = useState<EndMode>(event?.recurrence?.count ? "count" : event?.recurrence?.until ? "until" : "never");
  const [until, setUntil] = useState(event?.recurrence?.until ?? addDays(initialStart.slice(0, 10), 90));
  const [count, setCount] = useState(String(event?.recurrence?.count ?? 10));
  const [useDefault, setUseDefault] = useState(event ? event.reminders === null : true);
  const [reminders, setReminders] = useState<number[]>(event?.reminders ?? []);
  // Saving or deleting an occurrence of a series asks: only this one or all?
  const [scope, setScope] = useState<"save" | "delete" | null>(null);

  const calId = calendarId || own[0]?.id || "";
  const cal = calendars.find((x) => x.id === calId);
  const isSeriesOccurrence = !!occurrence && !!event?.recurrence;

  const input = (only: boolean): EventInput => {
    const start = allDay ? startDay : `${startDay}T${startTime}`;
    let end = allDay ? endDay : `${endDay}T${endTime}`;
    if (end < start) end = allDay ? start : addLocalMinutes(start, 60);
    return {
      calendarId: calId,
      title,
      location,
      notes,
      allDay,
      start,
      end,
      timeZone: event?.timeZone ?? timeZone(),
      recurrence:
        freq === "none" || only
          ? null
          : {
              freq,
              interval: Math.max(1, Number(interval) || 1),
              byDay: freq === "weekly" ? byDay : [],
              ...(freq === "monthly" && setPos ? { setPos } : {}),
              until: endMode === "until" ? until : null,
              count: endMode === "count" ? Math.max(1, Number(count) || 1) : null,
            },
      reminders: useDefault ? null : reminders,
      ...(only && occurrence ? { occurrence: occurrence.start } : {}),
    };
  };

  const save = useMutation({
    mutationFn: (only: boolean) => {
      if (!event) return api.createEvent(input(false));
      // Changing the whole series: the series keeps its first date, moved by as many days as this
      // occurrence was moved, with the new time and length
      if (!only && occurrence && event.recurrence) {
        const i = input(false);
        const days = localMinutesBetween(occurrence.start.slice(0, 10), i.start.slice(0, 10)) / 1440;
        const day = addDays(event.start.slice(0, 10), days);
        const start = i.allDay ? day : `${day}T${i.start.slice(11)}`;
        return api.updateEvent(event.id, { ...i, start, end: addLocalMinutes(start, localMinutesBetween(i.start, i.end)) });
      }
      return api.updateEvent(event.id, input(only));
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const remove = useMutation({
    mutationFn: (only: boolean) => api.deleteEvent(event!.id, only ? occurrence!.start : undefined),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSeriesOccurrence) setScope("save");
    else save.mutate(false);
  }

  const toggleDay = (d: (typeof WEEKDAYS)[number]) => setByDay((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]));
  const weekdayNames = c.weekdaysShort;

  return (
    <Modal title={event ? c.editEvent : c.newEvent} onClose={onClose}>
      {scope ? (
        <div className="space-y-4">
          <p className="text-sm">{scope === "save" ? c.scopeSave : c.scopeDelete}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => (scope === "save" ? save.mutate(true) : remove.mutate(true))}>
              {c.onlyThis}
            </button>
            <button className="btn-secondary" onClick={() => (scope === "save" ? save.mutate(false) : remove.mutate(false))}>
              {c.wholeSeries}
            </button>
            <button className="btn-secondary" onClick={() => setScope(null)}>
              {t.common.cancel}
            </button>
          </div>
          {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="label" htmlFor="event-title">{c.eventTitle}</label>
            <input id="event-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} autoFocus={!event} />
          </div>
          {own.length > 1 && (
            <div>
              <label className="label" htmlFor="event-calendar">{c.calendar}</label>
              <select id="event-calendar" className="input" value={calId} onChange={(e) => setCalendarId(e.target.value)}>
                {own.map((x) => (
                  <option key={x.id} value={x.id}>{calendarName(t, x)}</option>
                ))}
              </select>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
            {c.allDay}
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2">
            <div>
              <label className="label" htmlFor="event-start">{c.start}</label>
              <input
                id="event-start"
                type="date"
                className="input"
                value={startDay}
                required
                onChange={(e) => {
                  // The end moves along with the start
                  const diff = localMinutesBetween(startDay, e.target.value);
                  setStartDay(e.target.value);
                  if (e.target.value) setEndDay(addDays(endDay, Math.round(diff / 1440)));
                }}
              />
            </div>
            {!allDay ? (
              <div>
                <label className="label" htmlFor="event-start-time">{c.time}</label>
                <input id="event-start-time" type="time" className="input" value={startTime} required onChange={(e) => setStartTime(e.target.value)} />
              </div>
            ) : (
              <div />
            )}
            <div>
              <label className="label" htmlFor="event-end">{c.end}</label>
              <input id="event-end" type="date" className="input" value={endDay} min={startDay} required onChange={(e) => setEndDay(e.target.value)} />
            </div>
            {!allDay ? (
              <div>
                <label className="label" htmlFor="event-end-time">{c.time}</label>
                <input id="event-end-time" type="time" className="input" value={endTime} required onChange={(e) => setEndTime(e.target.value)} />
              </div>
            ) : (
              <div />
            )}
          </div>

          <div className="space-y-2">
            <label className="label" htmlFor="event-repeat">{c.repeat}</label>
            <div className="flex flex-wrap items-center gap-2">
              <select
                id="event-repeat"
                className="input w-auto"
                value={freq}
                onChange={(e) => {
                  const f = e.target.value as RecurrenceFreq | "none";
                  setFreq(f);
                  if (f === "weekly" && byDay.length === 0) setByDay([WEEKDAYS[weekdayIndex(startDay)]!]);
                }}
              >
                <option value="none">{c.freq.none}</option>
                <option value="daily">{c.freq.daily}</option>
                <option value="weekly">{c.freq.weekly}</option>
                <option value="monthly">{c.freq.monthly}</option>
                <option value="yearly">{c.freq.yearly}</option>
              </select>
              {freq !== "none" && (
                <label className="flex items-center gap-2 text-sm">
                  {c.every}
                  <input className="input w-16" inputMode="numeric" value={interval} onChange={(e) => setInterval(e.target.value.replace(/\D/g, ""))} />
                  {c.unit[freq](Number(interval) || 1)}
                </label>
              )}
            </div>
            {freq === "weekly" && (
              <div className="flex flex-wrap gap-1">
                {WEEKDAYS.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={byDay.includes(d)}
                    className={`rounded-full px-3 py-1 text-sm ${byDay.includes(d) ? "bg-brand-600 text-white" : "bg-stone-100 dark:bg-stone-800"}`}
                    onClick={() => toggleDay(d)}
                  >
                    {weekdayNames[i]}
                  </button>
                ))}
              </div>
            )}
            {freq === "monthly" && (
              <MonthlyBy startDay={startDay} setPos={setPos} onChange={setSetPos} />
            )}
            {freq !== "none" && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <select className="input w-auto" value={endMode} onChange={(e) => setEndMode(e.target.value as EndMode)} aria-label={c.repeatEnd}>
                  <option value="never">{c.endNever}</option>
                  <option value="until">{c.endUntil}</option>
                  <option value="count">{c.endCount}</option>
                </select>
                {endMode === "until" && <input type="date" className="input w-auto" value={until} min={startDay} onChange={(e) => setUntil(e.target.value)} aria-label={c.endUntil} />}
                {endMode === "count" && (
                  <>
                    <input className="input w-20" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} aria-label={c.endCount} />
                    {c.times}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <span className="label">{c.reminders}</span>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={useDefault}
                onChange={(e) => {
                  setUseDefault(e.target.checked);
                  if (!e.target.checked && reminders.length === 0) setReminders(cal?.reminders ?? []);
                }}
              />
              {c.calendarDefault(cal ? cal.reminders.map((m) => reminderText(t, m, allDay)).join(", ") || c.none : c.none)}
            </label>
            {!useDefault && <ReminderPicker value={reminders} onChange={setReminders} allDay={allDay} />}
          </div>

          <div>
            <label className="label" htmlFor="event-location">{c.location}</label>
            <input id="event-location" className="input" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={300} />
          </div>
          <div>
            <label className="label" htmlFor="event-notes">{c.notes}</label>
            <textarea id="event-notes" className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
          </div>

          {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={save.isPending || !calId}>{t.common.save}</button>
            {event && (
              <button
                type="button"
                className="btn-secondary text-red-700 dark:text-red-400"
                disabled={remove.isPending}
                onClick={async () => {
                  if (isSeriesOccurrence) setScope("delete");
                  else if (await confirm(c.confirmDelete(event.title))) remove.mutate(false);
                }}
              >
                <Icon name="delete" className="size-4" />
                {t.common.delete}
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}

/**
 * Monthly repetition: on the start's day of the month, on its weekday in that week of the month
 * (e.g. the first Sunday), or – when the start is in the month's last week – on the last one.
 */
function MonthlyBy({ startDay, setPos, onChange }: { startDay: string; setPos: number | null; onChange: (pos: number | null) => void }) {
  const { t } = useI18n();
  const c = t.calendar;
  const weekday = weekdayIndex(startDay);
  const options = monthlyPositions(startDay, setPos);
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      {c.monthlyOn}
      <select className="input w-auto" value={setPos ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        {options.map((o) => (
          <option key={o ?? "day"} value={o ?? ""}>
            {o === null ? c.monthlyDay(+startDay.slice(8, 10)) : c.monthlyPos(o, weekday)}
          </option>
        ))}
      </select>
    </label>
  );
}
