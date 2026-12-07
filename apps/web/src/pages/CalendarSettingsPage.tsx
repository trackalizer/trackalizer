import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CALENDAR_COLORS,
  HOLIDAY_COUNTRIES,
  HOLIDAY_COUNTRY_NAMES,
  HOLIDAY_REGION_NAMES,
  HOLIDAY_REGIONS,
  holidayPlace,
  type CalendarColor,
  type CalendarIcon,
  type CalendarDto,
  type CalendarKind,
  type HolidayConfig,
  type WasteConfig,
  type WasteNextDto,
  type WastePathEntry,
  type WasteProviderDto,
} from "@trackalizer/shared";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { DatesImport } from "../components/DatesImport.tsx";
import { ReminderPicker } from "../components/EventDialog.tsx";
import { Icon } from "../components/Icon.tsx";
import { IconPicker } from "../components/IconPicker.tsx";
import { Modal } from "../components/Modal.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api, timeZone } from "../lib/api.ts";
import { CALENDAR_ICON_NAMES, calendarName, colorHex, reminderText } from "../lib/calendar.ts";

const COLORS = Object.keys(CALENDAR_COLORS) as CalendarColor[];

type NewKind = "local" | "subscription" | "waste" | "holidays";
type Editing = { kind: "edit"; calendar: CalendarDto } | { kind: "new"; type: NewKind };

/** Calendar management: own calendars, subscriptions, waste dates, holidays, the feed for the phone. */
export function CalendarSettingsPage() {
  const { t, locale, lang } = useI18n();
  const c = t.calendar;
  const { data: calendars = [], isLoading } = useQuery({ queryKey: ["calendar", "calendars"], queryFn: api.calendars });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [importing, setImporting] = useState(false);
  const queryClient = useQueryClient();
  const sync = useMutation({
    mutationFn: api.syncCalendar,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["calendar"] }),
  });

  const date = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link to="/calendar" className="btn-secondary px-2" aria-label={c.backToCalendar}>
          <Icon name="arrow_back" className="size-5" />
        </Link>
        <h1 className="text-2xl font-semibold">{c.manage}</h1>
      </div>

      <section className="card space-y-3">
        <h2 className="font-semibold">{c.calendars}</h2>
        {isLoading ? (
          <p className="text-sm text-stone-500">{t.common.loading}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {calendars.map((cal) => (
              <li key={cal.id} className="flex flex-wrap items-center gap-3 py-3">
                {cal.icon || cal.kind === "waste" || cal.kind === "birthdays" ? (
                  <span style={{ color: colorHex(cal.color) }}>
                    <Icon name={cal.icon ? CALENDAR_ICON_NAMES[cal.icon] : cal.kind === "waste" ? "recycling" : "cake"} className="size-5" />
                  </span>
                ) : (
                  <span className="size-4 shrink-0 rounded-full" style={{ background: colorHex(cal.color) }} />
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">
                    {calendarName(t, cal)}
                    {!cal.visible && <span className="font-normal text-stone-500"> · {c.hidden}</span>}
                  </p>
                  <p className="text-stone-500">
                    {c.kinds[cal.kind]}
                    {cal.kind === "waste" && cal.waste && ` · ${cal.waste.address}`}
                    {cal.kind === "holidays" && cal.holidays && ` · ${holidayPlace(cal.holidays, lang)}`}
                    {cal.kind === "subscription" && cal.url && ` · ${new URL(cal.url).host}`}
                    {cal.reminders.length > 0 && ` · ${cal.reminders.map((m) => reminderText(t, m, cal.allDay)).join(", ")}`}
                  </p>
                  {(cal.kind === "subscription" || cal.kind === "waste") && (
                    <p className={cal.syncError ? "text-red-600" : "text-stone-500"}>
                      {cal.syncError ? c.errors[cal.syncError as keyof typeof c.errors] ?? c.errors.calendar_unreachable : cal.lastSyncAt ? c.lastSync(date(cal.lastSyncAt), cal.events) : ""}
                    </p>
                  )}
                </div>
                {(cal.kind === "subscription" || cal.kind === "waste") && (
                  <button className="btn-secondary" disabled={sync.isPending} onClick={() => sync.mutate(cal.id)}>
                    <Icon name="sync" className="size-4" />
                    <span className="hidden sm:inline">{c.syncNow}</span>
                  </button>
                )}
                <button className="btn-secondary" onClick={() => setEditing({ kind: "edit", calendar: cal })}>
                  <Icon name="edit" className="size-4" />
                  <span className="hidden sm:inline">{c.edit}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 border-t border-stone-200 pt-3 dark:border-stone-800">
          <button className="btn-secondary" onClick={() => setEditing({ kind: "new", type: "local" })}>
            <Icon name="add" className="size-4" />
            {c.addLocal}
          </button>
          <button className="btn-secondary" onClick={() => setEditing({ kind: "new", type: "subscription" })}>
            <Icon name="link" className="size-4" />
            {c.addSubscription}
          </button>
          <button className="btn-secondary" onClick={() => setEditing({ kind: "new", type: "waste" })}>
            <Icon name="recycling" className="size-4" />
            {c.addWaste}
          </button>
          <button className="btn-secondary" onClick={() => setEditing({ kind: "new", type: "holidays" })}>
            <Icon name="celebration" className="size-4" />
            {c.addHolidays}
          </button>
          <button className="btn-secondary" onClick={() => setImporting(true)}>
            <Icon name="document_scanner" className="size-4" />
            {t.datesImport.button}
          </button>
        </div>
      </section>

      <FeedCard />

      {editing && <CalendarForm editing={editing} onClose={() => setEditing(null)} />}
      {importing && <DatesImport onClose={() => setImporting(false)} />}
    </div>
  );
}

function CalendarForm({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { t, lang } = useI18n();
  const c = t.calendar;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const existing = editing.kind === "edit" ? editing.calendar : null;
  const type: CalendarKind = existing?.kind ?? (editing.kind === "new" ? editing.type : "local");
  const [holidays, setHolidays] = useState<HolidayConfig>({ country: "DE", region: "BW" });
  const holidaysName = (h: HolidayConfig) => `${c.holidaysCalendar} ${h.region ? HOLIDAY_REGION_NAMES[h.region]![lang] : HOLIDAY_COUNTRY_NAMES[h.country][lang]}`;
  const [name, setName] = useState(existing?.name ?? (type === "waste" ? c.wasteDefaultName : type === "holidays" ? holidaysName(holidays) : ""));
  const [color, setColor] = useState<CalendarColor>(existing?.color ?? (type === "waste" ? "brown" : type === "subscription" ? "blue" : type === "holidays" ? "green" : "violet"));
  const [reminders, setReminders] = useState<number[]>(existing?.reminders ?? (type === "waste" ? [300] : []));
  const [icon, setIcon] = useState<CalendarIcon | null>(existing?.icon ?? (type === "holidays" ? "party" : null));
  const [visible, setVisible] = useState(existing?.visible ?? true);
  const [inFeed, setInFeed] = useState(existing?.inFeed ?? type !== "subscription");
  const [url, setUrl] = useState("");
  const [waste, setWaste] = useState<WasteConfig | null>(null);
  const builtin = type === "birthdays" || type === "vehicles" || type === "inventory" || (existing?.kind === "local" && !existing.name);
  const allDay = existing?.allDay ?? (type === "birthdays" || type === "waste" || type === "vehicles" || type === "inventory" || type === "holidays");

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["calendar"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const base = { name: name.trim(), color, icon, reminders, visible, inFeed };
      if (existing) return api.updateCalendar(existing.id, base);
      return api.createCalendar({
        ...base,
        kind: type as NewKind,
        timeZone: timeZone(),
        url: type === "subscription" ? url.trim().replace(/^webcal:/i, "https:") : null,
        waste: type === "waste" ? waste : null,
        holidays: type === "holidays" ? holidays : null,
      });
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteCalendar(existing!.id), onSuccess: done });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const title = existing ? calendarName(t, existing) : type === "waste" ? c.addWaste : type === "subscription" ? c.addSubscription : type === "holidays" ? c.addHolidays : c.addLocal;
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        {type === "subscription" && !existing && (
          <div>
            <label className="label" htmlFor="cal-url">{c.url}</label>
            <input id="cal-url" className="input" type="url" placeholder="https://…/calendar.ics" value={url} onChange={(e) => setUrl(e.target.value)} required />
            <p className="mt-1 text-xs text-stone-500">{c.urlHint}</p>
          </div>
        )}
        {type === "waste" && !existing && <WastePicker onChange={setWaste} />}
        {type === "holidays" && !existing && (
          <HolidayPicker
            value={holidays}
            onChange={(h) => {
              // The suggested name follows the place until it is changed by hand
              if (name === holidaysName(holidays)) setName(holidaysName(h));
              setHolidays(h);
            }}
          />
        )}
        <div>
          <label className="label" htmlFor="cal-name">{c.name}</label>
          <input
            id="cal-name"
            className="input"
            value={name}
            placeholder={builtin ? calendarName(t, { kind: type, name: "" }) : undefined}
            onChange={(e) => setName(e.target.value)}
            required={!builtin}
            maxLength={100}
          />
        </div>
        <div>
          <span className="label">{c.color}</span>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((k) => (
              <button
                key={k}
                type="button"
                aria-label={k}
                aria-pressed={color === k}
                className={`size-8 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-stone-900 ${color === k ? "ring-2 ring-stone-900 dark:ring-stone-100" : ""}`}
                style={{ background: CALENDAR_COLORS[k] }}
                onClick={() => setColor(k)}
              />
            ))}
          </div>
        </div>
        {type !== "birthdays" && (
          <div>
            <span className="label">{c.icon}</span>
            <IconPicker value={icon} onChange={setIcon} color={CALENDAR_COLORS[color]} noneLabel={type === "waste" ? c.iconByWaste : undefined} />
            {type === "waste" && !icon && <p className="mt-1 text-xs text-stone-500">{c.iconByWaste}</p>}
          </div>
        )}
        <div className="space-y-2">
          <span className="label">{c.defaultReminders}</span>
          <ReminderPicker value={reminders} onChange={setReminders} allDay={allDay} />
          {reminders.length === 0 && <p className="text-xs text-stone-500">{c.noDefaultReminders}</p>}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          {c.visible}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={inFeed} onChange={(e) => setInFeed(e.target.checked)} />
          {c.inFeed}
        </label>
        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending || (type === "waste" && !existing && !waste)}>
            {save.isPending && !existing && (type === "subscription" || type === "waste") ? c.fetching : t.common.save}
          </button>
          {existing && existing.kind !== "birthdays" && existing.kind !== "vehicles" && existing.kind !== "inventory" && (
            <button
              type="button"
              className="btn-secondary text-red-700 dark:text-red-400"
              disabled={remove.isPending}
              onClick={async () => (await confirm(c.confirmDeleteCalendar(calendarName(t, existing), existing.events))) && remove.mutate()}
            >
              <Icon name="delete" className="size-4" />
              {t.common.delete}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Country and (for Germany) state of a holiday calendar. */
function HolidayPicker({ value, onChange }: { value: HolidayConfig; onChange: (v: HolidayConfig) => void }) {
  const { t, lang } = useI18n();
  const c = t.calendar;
  const regions = HOLIDAY_REGIONS[value.country];
  return (
    <div className="space-y-3 rounded-lg bg-stone-50 p-3 dark:bg-stone-900">
      <div>
        <label className="label" htmlFor="holiday-country">{c.holidayCountry}</label>
        <select
          id="holiday-country"
          className="input"
          value={value.country}
          onChange={(e) => {
            const country = e.target.value as HolidayConfig["country"];
            onChange({ country, region: HOLIDAY_REGIONS[country][0] ?? null });
          }}
        >
          {HOLIDAY_COUNTRIES.map((k) => (
            <option key={k} value={k}>{HOLIDAY_COUNTRY_NAMES[k][lang]}</option>
          ))}
        </select>
      </div>
      {regions.length > 0 && (
        <div>
          <label className="label" htmlFor="holiday-region">{c.holidayRegion}</label>
          <select id="holiday-region" className="input" value={value.region ?? ""} onChange={(e) => onChange({ ...value, region: e.target.value })}>
            {[...regions]
              .sort((a, b) => HOLIDAY_REGION_NAMES[a]![lang].localeCompare(HOLIDAY_REGION_NAMES[b]![lang], lang))
              .map((k) => (
                <option key={k} value={k}>{HOLIDAY_REGION_NAMES[k]![lang]}</option>
              ))}
          </select>
        </div>
      )}
      <p className="text-xs text-stone-500">{c.holidaysHint}</p>
    </div>
  );
}

/** Address as shown: street and house number, then district and place. */
function wasteAddress(entries: { kind: string; name: string }[]): string {
  const of = (k: string) => entries.find((e) => e.kind === k)?.name ?? "";
  const street = `${of("street")} ${of("houseNumber")}`.trim();
  const rest = entries.filter((e) => !["street", "houseNumber"].includes(e.kind)).map((e) => e.name);
  return [street, ...rest.reverse()].filter(Boolean).join(", ");
}

/** Waste provider (searchable), then its directory step by step: place → street → house number … */
function WastePicker({ onChange }: { onChange: (v: WasteConfig | null) => void }) {
  const { t } = useI18n();
  const c = t.calendar;
  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState<WasteProviderDto | null>(null);
  const [path, setPath] = useState<WastePathEntry[]>([]);
  const [text, setText] = useState("");
  const providers = useQuery({ queryKey: ["waste", "providers"], queryFn: api.wasteProviders, staleTime: Infinity });
  const matches = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return (providers.data ?? []).filter((p) => words.every((w) => p.name.toLowerCase().includes(w))).slice(0, 8);
  }, [search, providers.data]);

  // One directory request per step reached; none after a step that completes the address
  const ids = path.map((p) => p.id);
  const steps = useQueries({
    queries: Array.from({ length: path.length + 1 }, (_, i) => ({
      queryKey: ["waste", provider?.id, ...ids.slice(0, i)],
      queryFn: () => api.wasteNext(provider!.id, ids.slice(0, i)),
      enabled: !!provider,
      staleTime: Infinity,
    })),
  });
  const data = steps.map((q) => q.data as WasteNextDto | undefined);
  const lastPicked = path.length ? data[path.length - 1] : undefined;
  const current = data[path.length];
  const complete = path.length > 0 && (!!lastPicked?.step?.final || !!current?.complete);
  const error = steps.find((q) => q.error)?.error;

  useEffect(() => {
    if (!provider || !complete) return onChange(null);
    const named = path.map((p, i) => ({ kind: data[i]?.step?.kind ?? "place", name: p.name }));
    onChange({ provider: provider.id, path, address: wasteAddress(named) });
  }, [provider, complete, path]);

  // A step with a single entry needs no choice
  const only = current?.step?.options?.length === 1 && !lastPicked?.step?.final ? current.step.options[0] : null;
  useEffect(() => {
    if (only) setPath((p) => [...p, only]);
  }, [only]);

  const pick = (i: number, entry: WastePathEntry | null) => {
    setText("");
    setPath((p) => [...p.slice(0, i), ...(entry ? [entry] : [])]);
  };

  if (!provider) {
    return (
      <div className="space-y-2 rounded-lg bg-stone-50 p-3 dark:bg-stone-900">
        <label className="label" htmlFor="waste-search">{c.wasteProvider}</label>
        <input id="waste-search" className="input" placeholder={c.wasteSearch} value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
        {providers.error && <p className="text-sm text-red-600">{errorText(t, providers.error)}</p>}
        {matches.length > 0 && (
          <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white dark:divide-stone-700 dark:border-stone-700 dark:bg-stone-950">
            {matches.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800"
                  onClick={() => {
                    setProvider(p);
                    setPath([]);
                  }}
                >
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {search.trim().length >= 3 && providers.data && matches.length === 0 && <p className="text-xs text-stone-500">{c.wasteNoMatch}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg bg-stone-50 p-3 dark:bg-stone-900">
      <div>
        <span className="label">{c.wasteProvider}</span>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{provider.name}</span>
          <button type="button" className="text-sm text-brand-700 hover:underline dark:text-brand-500" onClick={() => setProvider(null)}>
            {c.wasteChange}
          </button>
        </div>
      </div>
      {data.map((d, i) => {
        const step = d?.step;
        if (!step || (i === path.length && lastPicked?.step?.final)) return null;
        const id = `waste-step-${i}`;
        const value = path[i];
        return (
          <div key={i}>
            <label className="label" htmlFor={id}>{c.wasteSteps[step.kind]}</label>
            {step.options ? (
              <select
                id={id}
                className="input"
                value={value?.id ?? ""}
                onChange={(e) => pick(i, step.options!.find((o) => o.id === e.target.value) ?? null)}
              >
                <option value="">–</option>
                {step.options.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            ) : step.final ? (
              <input
                id={id}
                className="input w-32"
                maxLength={20}
                value={value?.name ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  setPath((p) => [...p.slice(0, i), ...(v.trim() ? [{ id: v.trim(), name: v.trim() }] : [])]);
                }}
              />
            ) : value ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm">{value.name}</span>
                <button type="button" className="text-sm text-brand-700 hover:underline dark:text-brand-500" onClick={() => pick(i, null)}>
                  {c.wasteChange}
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input id={id} className="input" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />
                <button type="button" className="btn-secondary" disabled={!text.trim()} onClick={() => pick(i, { id: text.trim(), name: text.trim() })}>
                  {c.wasteNext}
                </button>
              </div>
            )}
          </div>
        );
      })}
      {steps.some((q) => q.isLoading) && <p className="text-sm text-stone-500">{t.common.loading}</p>}
      {error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}
      {complete && <p className="text-xs text-stone-500">{c.wasteComplete}</p>}
    </div>
  );
}

/** Secret ICS address for the phone's calendar app. */
function FeedCard() {
  const { t, lang } = useI18n();
  const c = t.calendar;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const { data } = useQuery({ queryKey: ["calendar", "feed"], queryFn: api.calendarFeed });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["calendar", "feed"] });
  const create = useMutation({ mutationFn: api.createCalendarFeed, onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.deleteCalendarFeed, onSuccess: refresh });
  const url = data?.url ? `${data.url}?lang=${lang}` : null;

  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 font-semibold">
        <Icon name="calendar_month" className="size-5 text-brand-700 dark:text-brand-500" />
        {c.feedTitle}
      </h2>
      <p className="text-sm text-stone-500">{c.feedIntro}</p>
      {url ? (
        <>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={url} onFocus={(e) => e.target.select()} aria-label={c.feedTitle} />
            <button
              className="btn-secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              <Icon name={copied ? "check" : "content_copy"} className="size-4" />
            </button>
          </div>
          <p className="text-xs text-stone-500">{c.feedHint}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={async () => (await confirm(c.feedRenewConfirm, { confirmLabel: c.feedRenew, danger: false })) && create.mutate()}>
              {c.feedRenew}
            </button>
            <button className="btn-secondary text-red-700 dark:text-red-400" onClick={async () => (await confirm(c.feedOffConfirm, { confirmLabel: c.feedOff })) && remove.mutate()}>
              {c.feedOff}
            </button>
          </div>
        </>
      ) : (
        <button className="btn-primary" disabled={create.isPending} onClick={() => create.mutate()}>
          {c.feedCreate}
        </button>
      )}
    </section>
  );
}
