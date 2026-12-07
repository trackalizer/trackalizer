import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { addLocalMinutes, CALENDAR_COLORS, isValidDay, wasteIcon, type AiDatesDto, type CalendarColor, type CalendarIcon } from "@trackalizer/shared";
import { useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api, timeZone } from "../lib/api.ts";
import { calendarName, dayDate } from "../lib/calendar.ts";
import { imageForAi, pdfForAi } from "../lib/image.ts";
import { ReminderPicker } from "./EventDialog.tsx";
import { Icon } from "./Icon.tsx";
import { IconPicker } from "./IconPicker.tsx";
import { Modal } from "./Modal.tsx";

interface Row {
  on: boolean;
  date: string;
  time: string;
  title: string;
}

const NEW = "__new__";

/** The title most items share, as name for a new calendar ("Blaue Tonne"). */
function commonTitle(rows: Row[]): string {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.title, (counts.get(r.title) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/**
 * Dates from an image or PDF (e.g. the blue bin's collection days from a letter): the AI reads
 * them, the user checks and corrects the list, then they go into an own calendar – an existing one
 * or a new one with its colour and reminders.
 */
export function DatesImport({ onClose }: { onClose: () => void }) {
  const { t, lang, locale } = useI18n();
  const c = t.calendar;
  const d = t.datesImport;
  const queryClient = useQueryClient();
  const { data: calendars = [] } = useQuery({ queryKey: ["calendar", "calendars"], queryFn: api.calendars });
  const own = calendars.filter((x) => x.kind === "local");
  const [file, setFile] = useState<File | null>(null);
  const [hint, setHint] = useState("");
  const [year, setYear] = useState(String(new Date().getMonth() >= 10 ? new Date().getFullYear() + 1 : new Date().getFullYear()));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState("");
  const [target, setTarget] = useState(NEW);
  const [name, setName] = useState("");
  const [color, setColor] = useState<CalendarColor>("blue");
  const [reminders, setReminders] = useState<number[]>([300]);
  const [icon, setIcon] = useState<CalendarIcon | null>(null);

  const read = useMutation({
    mutationFn: async (): Promise<AiDatesDto> => {
      const payload = file!.type === "application/pdf" ? await pdfForAi(file!) : await imageForAi(file!, 2400);
      return api.aiDates({ file: payload, text: hint.trim() || undefined, year: Number(year) || new Date().getFullYear(), lang });
    },
    onSuccess: (result) => {
      const list = result.items.map((i) => ({ on: true, date: i.date, time: i.time ?? "", title: i.title }));
      setRows(list);
      setNote(result.note);
      const title = commonTitle(list);
      setName(title);
      // Waste collections get the icon of their type ("Blaue Tonne" → paper)
      setIcon(/tonne|müll|abfall|sack|papier|bio|glas|wertstoff|bin|waste|recycl/i.test(title) ? wasteIcon(title) : null);
    },
  });

  const chosen = (rows ?? []).filter((r) => r.on && r.title.trim() && isValidDay(r.date));
  const allDay = chosen.every((r) => !r.time);
  const save = useMutation({
    mutationFn: async () => {
      let calendarId = target;
      if (target === NEW) {
        calendarId = (await api.createCalendar({ kind: "local", name: name.trim(), color, icon, reminders, timeZone: timeZone() })).id;
      }
      const tz = timeZone();
      return api.createEvents(
        chosen.map((r) => {
          const start = r.time ? `${r.date}T${r.time}` : r.date;
          return { calendarId, title: r.title.trim(), allDay: !r.time, start, end: r.time ? addLocalMinutes(start, 60) : r.date, timeZone: tz };
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["calendar"] });
      onClose();
    },
  });

  const update = (i: number, patch: Partial<Row>) => setRows((list) => list!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Modal title={d.title} onClose={onClose}>
      {!rows ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (file) read.mutate();
          }}
        >
          <p className="text-sm text-stone-500">{d.intro}</p>
          <label className="btn-secondary w-fit cursor-pointer">
            <Icon name="upload_file" className="size-4" />
            {file ? d.otherFile : d.chooseFile}
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {file && <p className="text-sm break-all text-stone-500">{file.name}</p>}
          <div>
            <label className="label" htmlFor="dates-hint">{d.hint}</label>
            <input id="dates-hint" className="input" placeholder={d.hintPlaceholder} value={hint} maxLength={500} onChange={(e) => setHint(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="dates-year">{d.year}</label>
            <input id="dates-year" className="input w-28" inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} />
            <p className="mt-1 text-xs text-stone-500">{d.yearHint}</p>
          </div>
          {read.error && <p className="text-sm text-red-600">{errorText(t, read.error)}</p>}
          {read.error && (read.error as { code?: string }).code === "ai_not_configured" && (
            <Link to="/profile/ai" className="text-sm text-brand-700 underline dark:text-brand-500">{d.setupAi}</Link>
          )}
          <button className="btn-primary" disabled={!file || read.isPending}>
            <Icon name="wand_stars" className="size-4" />
            {read.isPending ? d.reading : d.read}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          {note && <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-600 dark:bg-stone-900 dark:text-stone-400">{note}</p>}
          <p className="text-sm text-stone-500">{d.check(rows.length)}</p>
          <ul className="max-h-[40vh] space-y-1 overflow-y-auto">
            {rows.map((r, i) => (
              <li key={i} className="flex items-center gap-2">
                <input type="checkbox" checked={r.on} aria-label={d.take} onChange={(e) => update(i, { on: e.target.checked })} />
                <input type="date" className="input w-40" value={r.date} aria-label={d.date} onChange={(e) => update(i, { date: e.target.value })} />
                <span className="hidden w-16 text-xs text-stone-500 sm:inline">
                  {isValidDay(r.date) ? dayDate(r.date).toLocaleDateString(locale, { weekday: "short" }) : ""}
                </span>
                <input type="time" className="input w-28" value={r.time} aria-label={c.time} onChange={(e) => update(i, { time: e.target.value })} />
                <input className="input" value={r.title} maxLength={200} aria-label={c.eventTitle} onChange={(e) => update(i, { title: e.target.value })} />
              </li>
            ))}
          </ul>
          <div className="space-y-3 rounded-lg bg-stone-50 p-3 dark:bg-stone-900">
            <div>
              <label className="label" htmlFor="dates-target">{d.into}</label>
              <select id="dates-target" className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value={NEW}>{d.newCalendar}</option>
                {own.map((x) => (
                  <option key={x.id} value={x.id}>{calendarName(t, x)}</option>
                ))}
              </select>
            </div>
            {target === NEW && (
              <>
                <div>
                  <label className="label" htmlFor="dates-name">{c.name}</label>
                  <input id="dates-name" className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
                </div>
                <div>
                  <span className="label">{c.color}</span>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(CALENDAR_COLORS) as CalendarColor[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-label={k}
                        aria-pressed={color === k}
                        className={`size-7 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-stone-900 ${color === k ? "ring-2 ring-stone-900 dark:ring-stone-100" : ""}`}
                        style={{ background: CALENDAR_COLORS[k] }}
                        onClick={() => setColor(k)}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <span className="label">{c.icon}</span>
                  <IconPicker value={icon} onChange={setIcon} color={CALENDAR_COLORS[color]} />
                </div>
                <div className="space-y-2">
                  <span className="label">{c.defaultReminders}</span>
                  <ReminderPicker value={reminders} onChange={setReminders} allDay={allDay} />
                </div>
              </>
            )}
          </div>
          {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={save.isPending || chosen.length === 0 || (target === NEW && !name.trim())} onClick={() => save.mutate()}>
              <Icon name="check" className="size-4" />
              {d.save(chosen.length)}
            </button>
            <button className="btn-secondary" onClick={() => setRows(null)}>
              {d.again}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
