import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import {
  LATE_DAYS,
  TRIP_KINDS,
  VEHICLE_COST_KINDS,
  VEHICLE_FUELS,
  VEHICLE_REMINDER_KINDS,
  formatMoney,
  moneyInputValue,
  parseMoney,
  type TripDto,
  type TripFields,
  type TripInput,
  type TripKind,
  type VehicleCostDto,
  type VehicleCostInput,
  type VehicleCostKind,
  type VehicleDetailDto,
  type VehicleDto,
  type VehicleFuel,
  type VehicleInput,
  type VehicleReadingDto,
  type VehicleReadingInput,
  type VehicleReminderDto,
  type VehicleReminderInput,
  type VehicleReminderKind,
} from "@trackalizer/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import type { Messages } from "../i18n/de.ts";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";
import { parseDecimal, today } from "../lib/nutrition.ts";

export const VEHICLES_QUERY = ["vehicles"] as const;
const vehicleQuery = (id: string) => [...VEHICLES_QUERY, id] as const;

const TABS = ["overview", "logbook", "costs", "reminders", "settings"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICONS: Record<Tab, IconName> = { overview: "monitoring", logbook: "menu_book", costs: "payments", reminders: "notifications", settings: "settings" };
const COST_ICONS: Partial<Record<VehicleCostKind, IconName>> = { fuel: "local_gas_station", charging: "ev_station", service: "build", repair: "build", tyres: "directions_car", inspection: "task_alt" };

const kmText = (locale: string, km: number) => `${new Intl.NumberFormat(locale).format(km)} km`;
const dateText = (locale: string, day: string) => dayDate(day).toLocaleDateString(locale);
const dec = (locale: string, n: number, digits = 2) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
const intOrNull = (s: string) => (s.trim() && /^\d+$/.test(s.trim().replace(/[.\s]/g, "")) ? Number(s.trim().replace(/[.\s]/g, "")) : null);

/** Vehicles: one card per vehicle with its odometer and what is due next. */
export function VehiclesPage() {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const navigate = useNavigate();
  const { data = [], isLoading, error } = useQuery({ queryKey: VEHICLES_QUERY, queryFn: api.vehicles });
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const active = data.filter((v) => !v.archived);
  const archived = data.filter((v) => v.archived);

  const card = (v: VehicleDto) => (
    <Link key={v.id} to="/vehicles/$id" params={{ id: v.id }} className="card block space-y-1 hover:border-brand-500">
      <div className="flex items-center gap-2">
        <Icon name="directions_car" className="size-5 text-brand-700 dark:text-brand-500" />
        <h2 className="flex-1 truncate font-semibold">{v.name}</h2>
        {v.mode === "tax" && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{k.taxBadge}</span>}
      </div>
      {(v.plate || v.model) && <p className="text-sm text-stone-500">{[v.plate, v.model].filter(Boolean).join(" · ")}</p>}
      <p className="text-sm">{v.km !== null ? k.kmOn(kmText(locale, v.km), dateText(locale, v.kmDate!)) : k.noKm}</p>
      {v.value && <p className="text-sm text-stone-500">{k.valueOn(formatMoney(v.value.amount, "EUR", locale), dateText(locale, v.value.date))}</p>}
      {v.reminders[0] && <ReminderLine r={v.reminders[0]} />}
      {v.gaps > 0 && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">{k.gapsShort(v.gaps)}</p>}
    </Link>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}>
          <Icon name="add" className="size-4" />
          {k.add}
        </button>
      </div>
      {isLoading ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{errorText(t, error)}</p>
      ) : data.length === 0 ? (
        <p className="card text-sm text-stone-500">{k.empty}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">{active.map(card)}</div>
      )}
      {archived.length > 0 && (
        <button className="inline-flex items-center gap-1 text-sm font-medium text-stone-500" onClick={() => setShowArchived(!showArchived)}>
          <Icon name={showArchived ? "expand_less" : "expand_more"} className="size-4" />
          {k.archived(archived.length)}
        </button>
      )}
      {showArchived && <div className="grid gap-4 sm:grid-cols-2">{archived.map(card)}</div>}
      {creating && (
        <Modal title={k.add} onClose={() => setCreating(false)}>
          <VehicleForm onSaved={(v) => void navigate({ to: "/vehicles/$id", params: { id: v.id } })} />
        </Modal>
      )}
    </div>
  );
}

function ReminderLine({ r }: { r: VehicleReminderDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  if (!r.due) return <p className="text-sm text-stone-500">{k.dueUnknown(r.title, r.dueKm !== null ? kmText(locale, r.dueKm) : "")}</p>;
  return (
    <p className={`text-sm ${r.overdue ? "font-medium text-red-600" : "text-stone-600 dark:text-stone-300"}`}>
      {r.overdue ? k.overdue(r.title) : k.dueOn(r.title, dateText(locale, r.due))}
      {r.dueKm !== null && <span className="text-stone-500"> · {kmText(locale, r.dueKm)}</span>}
    </p>
  );
}

/** Name, plate, model, fuel and notes; creates a vehicle or saves one. */
function VehicleForm({ vehicle, onSaved }: { vehicle?: VehicleDetailDto; onSaved?: (v: VehicleDetailDto) => void }) {
  const { t } = useI18n();
  const k = t.vehicles;
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: vehicle?.name ?? "", plate: vehicle?.plate ?? "", model: vehicle?.model ?? "", fuel: vehicle?.fuel ?? ("petrol" as VehicleFuel), notes: vehicle?.notes ?? "" });
  const save = useMutation({
    mutationFn: () => {
      const input: VehicleInput = { ...form, archived: vehicle?.archived ?? false };
      return vehicle ? api.updateVehicle(vehicle.id, input) : api.createVehicle(input);
    },
    onSuccess: (v) => {
      void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY });
      onSaved?.(v);
    },
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.name.trim()) save.mutate();
      }}
    >
      <div>
        <label className="label" htmlFor="v-name">{k.name}</label>
        <input id="v-name" className="input" required maxLength={100} value={form.name} placeholder={k.namePlaceholder} onChange={set("name")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="v-plate">{k.plate}</label>
          <input id="v-plate" className="input" maxLength={20} value={form.plate} onChange={set("plate")} />
        </div>
        <div>
          <label className="label" htmlFor="v-fuel">{k.fuel}</label>
          <select id="v-fuel" className="input" value={form.fuel} onChange={set("fuel")}>
            {VEHICLE_FUELS.map((f) => (
              <option key={f} value={f}>{k.fuels[f]}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="v-model">{k.model}</label>
        <input id="v-model" className="input" maxLength={100} value={form.model} placeholder={k.modelPlaceholder} onChange={set("model")} />
      </div>
      <div>
        <label className="label" htmlFor="v-notes">{k.notes}</label>
        <textarea id="v-notes" className="input" rows={2} maxLength={2000} value={form.notes} onChange={set("notes")} />
      </div>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      {save.isSuccess && vehicle && <p className="text-sm text-brand-700 dark:text-brand-500">{t.common.saved}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

/** One vehicle with tabs: overview, logbook (trips or readings), costs, reminders, settings. */
export function VehiclePage() {
  const { id } = useParams({ from: "/app/vehicles/$id" });
  const search = useSearch({ from: "/app/vehicles/$id" });
  const tab: Tab = (TABS as readonly string[]).includes(search.tab ?? "") ? (search.tab as Tab) : "overview";
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const { data: v, error } = useQuery({ queryKey: vehicleQuery(id), queryFn: () => api.vehicle(id) });
  if (error) return <p className="text-sm text-red-600">{errorText(t, error)}</p>;
  if (!v) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  return (
    <div className="space-y-4">
      <Link to="/vehicles" className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
        <Icon name="arrow_back" className="size-4" />
        {k.title}
      </Link>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <h1 className="text-2xl font-semibold">{v.name}</h1>
        {(v.plate || v.model) && <p className="text-stone-500">{[v.plate, v.model].filter(Boolean).join(" · ")}</p>}
        <p className="ml-auto text-lg tabular-nums">{v.km !== null ? kmText(locale, v.km) : k.noKm}</p>
      </div>
      {v.value && (
        <Link to="/finance/assets" className="block text-sm text-stone-500 hover:underline">
          {k.valueOn(formatMoney(v.value.amount, "EUR", locale), dateText(locale, v.value.date))}
        </Link>
      )}
      {v.mode === "tax" && (
        <p className="text-sm text-stone-500">
          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{k.taxBadge}</span> {k.taxSince(dateText(locale, v.logbookStart!), kmText(locale, v.logbookStartKm!))}
        </p>
      )}
      <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-stone-200 dark:border-stone-800">
        {TABS.map((key) => (
          <Link
            key={key}
            to="/vehicles/$id"
            params={{ id }}
            search={key === "overview" ? {} : { tab: key }}
            className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${tab === key ? "border-brand-600 font-semibold text-brand-700 dark:text-brand-500" : "border-transparent text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"}`}
          >
            <Icon name={TAB_ICONS[key]} className="size-4" />
            {key === "logbook" && v.mode === "private" ? k.tabs.readings : k.tabs[key]}
          </Link>
        ))}
      </nav>
      {tab === "overview" && <Overview v={v} />}
      {tab === "logbook" && (v.mode === "tax" ? <Logbook v={v} /> : <Readings v={v} />)}
      {tab === "costs" && <Costs v={v} />}
      {tab === "reminders" && <Reminders v={v} />}
      {tab === "settings" && <Settings v={v} />}
    </div>
  );
}

/** Keeps the vehicle's cached detail and list in step with a mutation's answer. */
function useVehicleUpdate(id: string) {
  const queryClient = useQueryClient();
  return (v: VehicleDetailDto) => {
    queryClient.setQueryData(vehicleQuery(id), v);
    void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY, exact: true });
    void queryClient.invalidateQueries({ queryKey: ["calendar"] });
  };
}

// ---------------------------------------------------------------------------------------------
// Overview

function Overview({ v }: { v: VehicleDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  return (
    <div className="space-y-4">
      {v.gaps > 0 && (
        <Link to="/vehicles/$id" params={{ id: v.id }} search={{ tab: "logbook" }} className="card block border-amber-300 text-sm text-amber-800 dark:border-amber-700 dark:text-amber-300">
          {k.gapsShort(v.gaps)}
        </Link>
      )}
      <section className="card space-y-2">
        <h2 className="font-semibold">{k.nextDue}</h2>
        {v.reminders.length === 0 ? (
          <p className="text-sm text-stone-500">
            {k.noReminders}{" "}
            <Link to="/vehicles/$id" params={{ id: v.id }} search={{ tab: "reminders" }} className="underline">{k.tabs.reminders}</Link>
          </p>
        ) : (
          v.reminders.map((r) => <ReminderLine key={r.id} r={r} />)
        )}
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">{k.statistics}</h2>
        {v.years.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noStatistics}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-stone-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">{k.year}</th>
                  <th className="py-1 pr-3 text-right font-medium">{k.distance}</th>
                  <th className="py-1 pr-3 text-right font-medium">{k.costs}</th>
                  <th className="py-1 pr-3 text-right font-medium">{k.costPerKm}</th>
                  <th className="py-1 pr-3 text-right font-medium">{k.consumption(v.fuel === "electric" ? "kWh" : "l")}</th>
                  {v.mode === "tax" && <th className="py-1 text-right font-medium">{k.businessShare}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 tabular-nums dark:divide-stone-800">
                {v.years.map((y) => {
                  const tripTotal = y.tripKm ? y.tripKm.business + y.tripKm.commute + y.tripKm.private : 0;
                  return (
                    <tr key={y.year}>
                      <td className="py-1.5 pr-3">{y.year}</td>
                      <td className="py-1.5 pr-3 text-right">{y.km !== null ? kmText(locale, y.km) : "–"}</td>
                      <td className="py-1.5 pr-3 text-right">{formatMoney(y.costs, "EUR", locale)}</td>
                      <td className="py-1.5 pr-3 text-right">{y.costPerKm !== null ? `${dec(locale, y.costPerKm, 1)} ct` : "–"}</td>
                      <td className="py-1.5 pr-3 text-right">{y.consumption !== null ? dec(locale, y.consumption) : "–"}</td>
                      {v.mode === "tax" && (
                        <td className="py-1.5 text-right" title={y.tripKm ? TRIP_KINDS.map((kind) => `${k.tripKinds[kind]}: ${kmText(locale, y.tripKm![kind])}`).join(", ") : ""}>
                          {tripTotal ? `${dec(locale, (y.tripKm!.business / tripTotal) * 100, 1)} %` : "–"}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-stone-500">{k.statisticsHint}</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Private mode: odometer readings

function Readings({ v }: { v: VehicleDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const { confirm } = useDialogs();
  const updated = useVehicleUpdate(v.id);
  const [editing, setEditing] = useState<VehicleReadingDto | null>(null);
  const [date, setDate] = useState(today());
  const [km, setKm] = useState("");
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: (input: VehicleReadingInput) => api.vehicleItem(v.id, "readings", editing?.id ?? null, input),
    onSuccess: (d) => {
      updated(d);
      setEditing(null);
      setKm("");
      setNote("");
      setDate(today());
    },
  });
  const remove = useMutation({ mutationFn: (rid: string) => api.vehicleItem(v.id, "readings", rid, null), onSuccess: updated });
  const edit = (r: VehicleReadingDto) => {
    setEditing(r);
    setDate(r.date);
    setKm(String(r.km));
    setNote(r.note);
  };
  return (
    <div className="space-y-4">
      <form
        className="card grid gap-3 sm:grid-cols-[10rem_10rem_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const n = intOrNull(km);
          if (n !== null) save.mutate({ date, km: n, note });
        }}
      >
        <div>
          <label className="label" htmlFor="r-date">{k.date}</label>
          <input id="r-date" className="input" type="date" required value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="r-km">{k.odometer}</label>
          <input id="r-km" className="input" inputMode="numeric" required value={km} placeholder={v.km !== null ? String(v.km) : ""} onChange={(e) => setKm(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="r-note">{k.note}</label>
          <input id="r-note" className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={save.isPending}>{editing ? t.common.save : k.addReading}</button>
          {editing && (
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t.common.cancel}</button>
          )}
        </div>
        {save.error && <p className="text-sm text-red-600 sm:col-span-4">{errorText(t, save.error)}</p>}
      </form>
      <p className="text-sm text-stone-500">{k.readingsHint}</p>
      <section className="card">
        {v.readings.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noReadings}</p>
        ) : (
          <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
            {v.readings.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-1.5">
                <span className="w-24 shrink-0 text-stone-500">{dateText(locale, r.date)}</span>
                <span className="w-28 shrink-0 text-right tabular-nums">{kmText(locale, r.km)}</span>
                <span className="min-w-0 flex-1 truncate text-stone-500">{r.note}</span>
                <IconButton icon="edit" label={k.edit} onClick={() => edit(r)} />
                <IconButton icon="delete" label={t.common.delete} onClick={async () => (await confirm(k.confirmDeleteReading)) && remove.mutate(r.id)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function IconButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-stone-100" aria-label={label} title={label} onClick={onClick}>
      <Icon name={icon} className="size-4" />
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Tax mode: logbook

const emptyTrip = (startKm: number | null): Record<keyof TripFields, string> => ({
  date: today(),
  startKm: startKm !== null ? String(startKm) : "",
  endKm: "",
  kind: "business",
  destination: "",
  purpose: "",
  partner: "",
  note: "",
});

function Logbook({ v }: { v: VehicleDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const { prompt } = useDialogs();
  const updated = useVehicleUpdate(v.id);
  const [editing, setEditing] = useState<TripDto | null>(null);
  const years = [...new Set(v.trips.map((tr) => tr.date.slice(0, 4)))].sort().reverse();
  const [year, setYear] = useState(years[0] ?? today().slice(0, 4));
  const [history, setHistory] = useState<TripDto | null>(null);
  const cancel = useMutation({ mutationFn: ({ tid, reason }: { tid: string; reason: string }) => api.cancelTrip(v.id, tid, { reason }), onSuccess: updated });
  const shown = v.trips.filter((tr) => tr.date.startsWith(year));
  // The next trip starts where the chain ends (highest end km of the trips not cancelled)
  const nextStart = v.trips.filter((tr) => !tr.cancelledAt).reduce((m, tr) => Math.max(m, tr.endKm), v.logbookStartKm ?? 0);

  return (
    <div className="space-y-4">
      <TripForm key={editing?.id ?? `new-${v.trips.length}`} v={v} trip={editing} nextStart={nextStart} onDone={() => setEditing(null)} />
      {v.tripGaps.length > 0 && (
        <section className="card space-y-1 border-amber-300 text-sm dark:border-amber-700">
          <h2 className="font-semibold text-amber-800 dark:text-amber-300">{k.gapsTitle}</h2>
          {v.tripGaps.map((g) => (
            <p key={g.fromKm}>{k.gap(kmText(locale, g.fromKm), kmText(locale, g.toKm), kmText(locale, g.toKm - g.fromKm))}</p>
          ))}
          <p className="text-stone-500">{k.gapsHint}</p>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={year} onChange={(e) => setYear(e.target.value)} aria-label={k.year}>
          {(years.length ? years : [year]).map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <span className="mr-auto text-sm text-stone-500">{k.tripsCount(shown.filter((tr) => !tr.cancelledAt).length)}</span>
        <button className="btn-secondary" disabled={!shown.length} onClick={() => downloadCsv(t, locale, v, shown, year)}>
          <Icon name="download" className="size-4" />
          {k.exportCsv}
        </button>
        <button className="btn-secondary" disabled={!shown.length} onClick={() => printLogbook(t, locale, v, shown, year)}>
          <Icon name="print" className="size-4" />
          {k.print}
        </button>
      </div>
      <section className="card overflow-x-auto">
        {shown.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noTrips}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-stone-500">
              <tr>
                <th className="py-1 pr-3 font-medium">{k.date}</th>
                <th className="py-1 pr-3 text-right font-medium">{k.kmRange}</th>
                <th className="py-1 pr-3 text-right font-medium">{k.distance}</th>
                <th className="py-1 pr-3 font-medium">{k.kind}</th>
                <th className="py-1 pr-3 font-medium">{k.details}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 align-top dark:divide-stone-800">
              {shown.map((tr) => (
                <tr key={tr.id} className={tr.cancelledAt ? "text-stone-400 line-through decoration-stone-400" : ""}>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{dateText(locale, tr.date)}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">
                    {new Intl.NumberFormat(locale).format(tr.startKm)}–{new Intl.NumberFormat(locale).format(tr.endKm)}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{tr.endKm - tr.startKm}</td>
                  <td className="py-1.5 pr-3">{k.tripKinds[tr.kind]}</td>
                  <td className="py-1.5 pr-3">
                    {tr.kind === "business" && (
                      <>
                        <span className="block">{tr.destination}</span>
                        <span className="block text-stone-500">
                          {tr.purpose}
                          {tr.partner && ` · ${tr.partner}`}
                        </span>
                      </>
                    )}
                    {tr.note && <span className="block text-xs text-stone-500">{tr.note}</span>}
                    <span className="block text-xs text-stone-500 no-underline">
                      {[
                        tr.late && <span key="late" className="text-amber-700 dark:text-amber-400">{k.late(LATE_DAYS)}</span>,
                        tr.cancelledAt && <span key="cancelled">{k.cancelled(tr.cancelReason ?? "")}</span>,
                        tr.revisions.length > 0 && (
                          <button key="changed" className="underline" onClick={() => setHistory(tr)}>
                            {k.changed(tr.revisions.length)}
                          </button>
                        ),
                      ]
                        .filter(Boolean)
                        .flatMap((el, i) => (i ? [" · ", el] : [el]))}
                    </span>
                  </td>
                  <td className="py-1.5 whitespace-nowrap">
                    {!tr.cancelledAt && (
                      <>
                        <IconButton icon="edit" label={k.edit} onClick={() => setEditing(tr)} />
                        <IconButton
                          icon="block"
                          label={k.cancel}
                          onClick={async () => {
                            const reason = await prompt(k.cancelTitle, { label: k.reason, maxLength: 300 });
                            if (reason && reason.length >= 3) cancel.mutate({ tid: tr.id, reason });
                          }}
                        />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {cancel.error && <p className="text-sm text-red-600">{errorText(t, cancel.error)}</p>}
      </section>
      <p className="text-xs text-stone-500">{k.logbookHint(LATE_DAYS)}</p>
      {history && <HistoryDialog trip={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

/** New trip, or a change of one (with its reason); start km of a new trip follows the chain. */
function TripForm({ v, trip, nextStart, onDone }: { v: VehicleDetailDto; trip: TripDto | null; nextStart: number; onDone: () => void }) {
  const { t } = useI18n();
  const k = t.vehicles;
  const updated = useVehicleUpdate(v.id);
  const [f, setF] = useState<Record<keyof TripFields, string>>(
    trip ? { ...trip, startKm: String(trip.startKm), endKm: String(trip.endKm) } : emptyTrip(nextStart),
  );
  const [distance, setDistance] = useState("");
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: TripInput) => (trip ? api.updateTrip(v.id, trip.id, { trip: input, reason }) : api.createTrip(v.id, input)),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  const set = (key: keyof TripFields) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value });
  const business = f.kind === "business";

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const startKm = intOrNull(f.startKm);
    // End km, or the distance driven
    const endKm = intOrNull(f.endKm) ?? (startKm !== null && intOrNull(distance) !== null ? startKm + intOrNull(distance)! : null);
    const ok =
      startKm !== null && endKm !== null && endKm > startKm && (!business || (f.destination.trim() && f.purpose.trim())) && (!trip || reason.trim().length >= 3);
    setInvalid(!ok);
    if (ok) save.mutate({ ...f, kind: f.kind as TripKind, startKm: startKm!, endKm: endKm! });
  }

  return (
    <form className="card space-y-3" onSubmit={onSubmit}>
      <h2 className="font-semibold">{trip ? k.editTrip : k.addTrip}</h2>
      <div className="flex flex-wrap gap-2">
        {TRIP_KINDS.map((kind) => (
          <button
            type="button"
            key={kind}
            className={`rounded-full border px-3 py-1 text-sm ${f.kind === kind ? "border-brand-600 bg-brand-50 text-stone-900 dark:bg-brand-700/15 dark:text-stone-100" : "border-stone-300 dark:border-stone-700"}`}
            onClick={() => setF({ ...f, kind })}
          >
            {k.tripKinds[kind]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className="label" htmlFor="t-date">{k.date}</label>
          <input id="t-date" className="input" type="date" required max={today()} min={v.logbookStart ?? undefined} value={f.date} onChange={set("date")} />
        </div>
        <div>
          <label className="label" htmlFor="t-start">{k.startKm}</label>
          <input id="t-start" className="input" inputMode="numeric" required value={f.startKm} onChange={set("startKm")} />
        </div>
        <div>
          <label className="label" htmlFor="t-end">{k.endKm}</label>
          <input id="t-end" className="input" inputMode="numeric" value={f.endKm} onChange={set("endKm")} />
        </div>
        {!trip && (
          <div>
            <label className="label" htmlFor="t-dist">{k.orDistance}</label>
            <input id="t-dist" className="input" inputMode="numeric" value={distance} disabled={!!f.endKm.trim()} onChange={(e) => setDistance(e.target.value)} />
          </div>
        )}
      </div>
      {business && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="t-dest">{k.destination}</label>
            <input id="t-dest" className="input" required maxLength={300} value={f.destination} placeholder={k.destinationPlaceholder} onChange={set("destination")} />
          </div>
          <div>
            <label className="label" htmlFor="t-purpose">{k.purpose}</label>
            <input id="t-purpose" className="input" required maxLength={300} value={f.purpose} onChange={set("purpose")} />
          </div>
          <div>
            <label className="label" htmlFor="t-partner">{k.partner}</label>
            <input id="t-partner" className="input" maxLength={200} value={f.partner} onChange={set("partner")} />
          </div>
        </div>
      )}
      <div>
        <label className="label" htmlFor="t-note">{k.tripNote}</label>
        <input id="t-note" className="input" maxLength={500} value={f.note} placeholder={business ? k.tripNotePlaceholder : ""} onChange={set("note")} />
      </div>
      {trip && (
        <div>
          <label className="label" htmlFor="t-reason">{k.reason}</label>
          <input id="t-reason" className="input" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="mt-1 text-xs text-stone-500">{k.reasonHint}</p>
        </div>
      )}
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={save.isPending}>{trip ? t.common.save : k.addTrip}</button>
        {trip && (
          <button type="button" className="btn-secondary" onClick={onDone}>{t.common.cancel}</button>
        )}
      </div>
    </form>
  );
}

function HistoryDialog({ trip, onClose }: { trip: TripDto; onClose: () => void }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <Modal title={k.historyTitle} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-stone-500">{k.enteredAt(when(trip.createdAt))}</p>
        {trip.revisions.map((r) => (
          <div key={r.id} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700">
            <p className="font-medium">{k.changedAt(when(r.changedAt), r.reason)}</p>
            <p className="text-stone-500">{k.before}: {tripSummary(t, locale, r.before)}</p>
          </div>
        ))}
        <p>
          {k.now}: {tripSummary(t, locale, trip)}
        </p>
      </div>
    </Modal>
  );
}

function tripSummary(t: Messages, locale: string, f: TripFields): string {
  const k = t.vehicles;
  const nf = new Intl.NumberFormat(locale);
  return [dateText(locale, f.date), `${nf.format(f.startKm)}–${nf.format(f.endKm)} km`, k.tripKinds[f.kind], f.destination, f.purpose, f.partner, f.note].filter(Boolean).join(" · ");
}

/** Rows of the logbook export, oldest first: one per trip, cancellations and changes marked. */
function logbookRows(t: Messages, locale: string, trips: TripDto[]): string[][] {
  const k = t.vehicles;
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  return [...trips]
    .sort((a, b) => a.startKm - b.startKm)
    .map((tr) => [
      dateText(locale, tr.date),
      String(tr.startKm),
      String(tr.endKm),
      String(tr.endKm - tr.startKm),
      k.tripKinds[tr.kind],
      tr.destination,
      tr.purpose,
      tr.partner,
      tr.note,
      when(tr.createdAt),
      [
        tr.cancelledAt ? `${k.cancelled(tr.cancelReason ?? "")} (${when(tr.cancelledAt)})` : "",
        ...tr.revisions.map((r) => `${k.changedAt(when(r.changedAt), r.reason)} – ${k.before}: ${tripSummary(t, locale, r.before)}`),
      ]
        .filter(Boolean)
        .join(" | "),
    ]);
}

const logbookHeader = (t: Messages) => {
  const k = t.vehicles;
  return [k.date, k.startKm, k.endKm, k.distance, k.kind, k.destination, k.purpose, k.partner, k.tripNote, k.entered, k.changes];
};

function downloadCsv(t: Messages, locale: string, v: VehicleDetailDto, trips: TripDto[], year: string) {
  const cell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [logbookHeader(t), ...logbookRows(t, locale, trips)].map((r) => r.map(cell).join(";"));
  // BOM so spreadsheet apps read the umlauts
  const blob = new Blob([`﻿${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${t.vehicles.fileName}-${(v.plate || v.name).replace(/[^\p{L}\p{N}-]+/gu, "_")}-${year}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Opens a print view of the year's logbook (the browser can save it as PDF). */
function printLogbook(t: Messages, locale: string, v: VehicleDetailDto, trips: TripDto[], year: string) {
  const k = t.vehicles;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const active = trips.filter((tr) => !tr.cancelledAt);
  const sum = (kind: TripKind) => active.filter((tr) => tr.kind === kind).reduce((a, tr) => a + tr.endKm - tr.startKm, 0);
  const totals = TRIP_KINDS.map((kind) => `${esc(k.tripKinds[kind])}: ${esc(kmText(locale, sum(kind)))}`).join(" · ");
  const rows = logbookRows(t, locale, trips)
    .map((r, i) => `<tr class="${[...trips].sort((a, b) => a.startKm - b.startKm)[i]!.cancelledAt ? "x" : ""}">${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
    .join("");
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${esc(`${k.fileName} ${v.name} ${year}`)}</title>
<style>body{font:11px system-ui,sans-serif;margin:16px}h1{font-size:16px;margin:0 0 4px}p{margin:0 0 8px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:3px 4px;text-align:left;vertical-align:top}th{background:#eee}tr.x td{color:#888;text-decoration:line-through}@page{size:landscape;margin:12mm}</style>
</head><body><h1>${esc(`${k.printTitle} ${year}`)}</h1><p>${esc([v.name, v.plate, v.model].filter(Boolean).join(" · "))}</p><p>${totals}</p>
<table><thead><tr>${logbookHeader(t).map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
${v.tripGaps.length ? `<p style="margin-top:8px;color:#b45309">${esc(k.gapsTitle)}: ${v.tripGaps.map((g) => `${g.fromKm}–${g.toKm} km`).join(", ")}</p>` : ""}
<script>window.onload=()=>window.print()</script></body></html>`;
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(html);
  w.document.close();
}

// ---------------------------------------------------------------------------------------------
// Costs

function Costs({ v }: { v: VehicleDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const { confirm } = useDialogs();
  const updated = useVehicleUpdate(v.id);
  const [editing, setEditing] = useState<VehicleCostDto | "new" | null>(null);
  const remove = useMutation({ mutationFn: (cid: string) => api.vehicleItem(v.id, "costs", cid, null), onSuccess: updated });
  const unit = v.fuel === "electric" ? "kWh" : "l";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => setEditing("new")}>
          <Icon name={v.fuel === "electric" ? "ev_station" : "local_gas_station"} className="size-4" />
          {k.addCost}
        </button>
      </div>
      <section className="card">
        {v.costs.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noCosts}</p>
        ) : (
          <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
            {v.costs.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-1.5">
                <span className="w-24 shrink-0 text-stone-500">{dateText(locale, c.date)}</span>
                <Icon name={COST_ICONS[c.kind] ?? "payments"} className="size-4 shrink-0 text-stone-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{c.note || k.costKinds[c.kind]}</span>
                  <span className="block text-xs text-stone-500">
                    {[
                      c.note ? k.costKinds[c.kind] : "",
                      c.bookingId ? k.fromBudget : "",
                      c.payment ? k.paidWith(c.payment.accountName, dateText(locale, c.payment.date)) : "",
                      c.quantity !== null ? `${dec(locale, c.quantity)} ${unit}` : "",
                      c.quantity ? `${formatMoney(Math.round(c.amount / c.quantity), "EUR", locale)}/${unit}` : "",
                      c.km !== null ? kmText(locale, c.km) : "",
                      (c.kind === "fuel" || c.kind === "charging") && !c.fullTank ? k.partial : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{formatMoney(c.amount, "EUR", locale)}</span>
                {c.bookingId ? (
                  <Link to="/finance/bookings" search={{ month: c.date.slice(0, 7) }} className="shrink-0 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200" title={k.fromBudgetHint} aria-label={k.fromBudgetHint}>
                    <Icon name="account_balance" className="size-5" />
                  </Link>
                ) : (
                  <>
                    <IconButton icon="edit" label={k.edit} onClick={() => setEditing(c)} />
                    <IconButton icon="delete" label={t.common.delete} onClick={async () => (await confirm(k.confirmDeleteCost)) && remove.mutate(c.id)} />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing && (
        <Modal title={editing === "new" ? k.addCost : k.editCost} onClose={() => setEditing(null)}>
          <CostForm v={v} cost={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
}

function CostForm({ v, cost, onDone }: { v: VehicleDetailDto; cost: VehicleCostDto | null; onDone: () => void }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const updated = useVehicleUpdate(v.id);
  const [kind, setKind] = useState<VehicleCostKind>(cost?.kind ?? (v.fuel === "electric" ? "charging" : "fuel"));
  const [date, setDate] = useState(cost?.date ?? today());
  const [amount, setAmount] = useState(cost ? moneyInputValue(cost.amount, locale) : "");
  const [km, setKm] = useState(cost?.km !== null && cost?.km !== undefined ? String(cost.km) : "");
  const [quantity, setQuantity] = useState(cost?.quantity != null ? dec(locale, cost.quantity) : "");
  const [fullTank, setFullTank] = useState(cost?.fullTank ?? true);
  const [note, setNote] = useState(cost?.note ?? "");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: VehicleCostInput) => api.vehicleItem(v.id, "costs", cost?.id ?? null, input),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  const refuel = kind === "fuel" || kind === "charging";
  const unit = kind === "charging" ? "kWh" : "l";
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(amount);
    const q = quantity.trim() ? parseDecimal(quantity) : null;
    const n = km.trim() ? intOrNull(km) : null;
    const ok = cents !== null && cents >= 0 && (!quantity.trim() || (q !== null && q > 0)) && (!km.trim() || n !== null);
    setInvalid(!ok);
    if (ok) save.mutate({ date, kind, amount: cents!, km: n, quantity: refuel ? q : null, fullTank: refuel ? fullTank : true, note });
  }
  return (
    <form className="space-y-3" onSubmit={onSubmit}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="c-kind">{k.kind}</label>
          <select id="c-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as VehicleCostKind)}>
            {VEHICLE_COST_KINDS.map((c) => (
              <option key={c} value={c}>{k.costKinds[c]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="c-date">{k.date}</label>
          <input id="c-date" className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="c-amount">{k.amount}</label>
          <input id="c-amount" className="input" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="c-km">{k.odometer}</label>
          <input id="c-km" className="input" inputMode="numeric" value={km} placeholder={v.km !== null ? String(v.km) : ""} onChange={(e) => setKm(e.target.value)} />
        </div>
        {refuel && (
          <>
            <div>
              <label className="label" htmlFor="c-qty">{k.quantity(unit)}</label>
              <input id="c-qty" className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={fullTank} onChange={(e) => setFullTank(e.target.checked)} />
              {kind === "charging" ? k.fullCharge : k.fullTank}
            </label>
          </>
        )}
      </div>
      <div>
        <label className="label" htmlFor="c-note">{k.note}</label>
        <input id="c-note" className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {refuel && <p className="text-xs text-stone-500">{k.fuelHint}</p>}
      {cost && (cost.kind === "fuel" || cost.kind === "charging") && <CostPayment v={v} costId={cost.id} />}
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

/** The bank booking that paid a fuel stop, or the bookings that may have. */
function CostPayment({ v, costId }: { v: VehicleDetailDto; costId: string }) {
  const { t, locale } = useI18n();
  const p = t.vehicles.payment;
  const queryClient = useQueryClient();
  const updated = useVehicleUpdate(v.id);
  const payment = v.costs.find((c) => c.id === costId)?.payment ?? null;
  const candidates = useQuery({ queryKey: [...vehicleQuery(v.id), "cost-bookings", costId], queryFn: () => api.costBookingCandidates(v.id, costId), enabled: !payment });
  const link = useMutation({
    mutationFn: (bookingId: string | null) => api.linkCostBooking(v.id, costId, bookingId),
    onSuccess: (d) => {
      updated(d);
      void queryClient.invalidateQueries({ queryKey: ["budget"] });
      void queryClient.invalidateQueries({ queryKey: [...vehicleQuery(v.id), "cost-bookings", costId] });
    },
  });
  return (
    <div className="space-y-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800">
      <p className="font-medium">{p.title}</p>
      {payment ? (
        <div className="flex items-center gap-2">
          <Icon name="account_balance" className="size-4 text-brand-600" />
          <span className="min-w-0 flex-1 truncate">
            {payment.accountName} · {dateText(locale, payment.date)} · {formatMoney(payment.amount, "EUR", locale)}
            {payment.counterparty && <span className="text-stone-500"> · {payment.counterparty}</span>}
          </span>
          <button type="button" className="btn-secondary px-2 py-1" disabled={link.isPending} onClick={() => link.mutate(null)}>
            {p.unlink}
          </button>
        </div>
      ) : (
        <>
          <p className="text-xs text-stone-500">{p.none}</p>
          {!!candidates.data?.length && (
            <ul className="space-y-1">
              {candidates.data.map((x) => (
                <li key={x.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    {x.counterparty || x.purpose} · {x.accountName} · {dateText(locale, x.date)} ·{" "}
                    <span className={x.strength === "sure" ? "text-brand-700 dark:text-brand-500" : "text-stone-500"}>{x.strength === "sure" ? p.sure : p.likely}</span>
                  </span>
                  <button type="button" className="btn-secondary px-2 py-1" disabled={link.isPending} onClick={() => link.mutate(x.id)}>
                    {p.link}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {link.error && <p className="text-red-600">{errorText(t, link.error)}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Reminders

function Reminders({ v }: { v: VehicleDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const { confirm } = useDialogs();
  const updated = useVehicleUpdate(v.id);
  const [editing, setEditing] = useState<VehicleReminderDto | "new" | null>(null);
  const [done, setDone] = useState<VehicleReminderDto | null>(null);
  const remove = useMutation({ mutationFn: (rid: string) => api.vehicleItem(v.id, "reminders", rid, null), onSuccess: updated });
  const repeat = (r: VehicleReminderDto) =>
    [r.intervalMonths !== null ? k.everyMonths(r.intervalMonths) : "", r.intervalKm !== null ? k.everyKm(kmText(locale, r.intervalKm)) : ""].filter(Boolean).join(" / ");
  return (
    <div className="space-y-4">
      <button className="btn-primary" onClick={() => setEditing("new")}>
        <Icon name="add" className="size-4" />
        {k.addReminder}
      </button>
      <section className="card">
        {v.reminders.length === 0 ? (
          <p className="text-sm text-stone-500">{k.noReminders}</p>
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {v.reminders.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <ReminderLine r={r} />
                  {(repeat(r) || r.notes) && <p className="text-xs text-stone-500">{[repeat(r), r.notes].filter(Boolean).join(" · ")}</p>}
                </div>
                <button className="btn-secondary px-2.5 py-1 text-sm" onClick={() => setDone(r)}>
                  <Icon name="check" className="size-4" />
                  {k.done}
                </button>
                <IconButton icon="edit" label={k.edit} onClick={() => setEditing(r)} />
                <IconButton icon="delete" label={t.common.delete} onClick={async () => (await confirm(k.confirmDeleteReminder(r.title))) && remove.mutate(r.id)} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-xs text-stone-500">{k.remindersHint}</p>
      {v.doneReminders.length > 0 && (
        <section className="card space-y-1">
          <h2 className="text-sm font-semibold text-stone-500">{k.doneTitle}</h2>
          <ul className="text-sm">
            {v.doneReminders.map((r) => (
              <li key={r.id} className="flex gap-3 py-0.5">
                <span className="w-24 shrink-0 text-stone-500">{dateText(locale, r.doneAt!)}</span>
                <span className="flex-1">{r.title}</span>
                {r.doneKm !== null && <span className="tabular-nums text-stone-500">{kmText(locale, r.doneKm)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && (
        <Modal title={editing === "new" ? k.addReminder : k.editReminder} onClose={() => setEditing(null)}>
          <ReminderForm v={v} reminder={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
      {done && (
        <Modal title={k.doneDialog(done.title)} onClose={() => setDone(null)}>
          <DoneForm v={v} reminder={done} onDone={() => setDone(null)} />
        </Modal>
      )}
    </div>
  );
}

/** Usual intervals per kind (German rules: HU every 24 months for cars). */
const REMINDER_DEFAULTS: Record<VehicleReminderKind, { months: string; km: string }> = {
  hu: { months: "24", km: "" },
  service: { months: "12", km: "15000" },
  tyres: { months: "6", km: "" },
  other: { months: "", km: "" },
};

function ReminderForm({ v, reminder, onDone }: { v: VehicleDetailDto; reminder: VehicleReminderDto | null; onDone: () => void }) {
  const { t } = useI18n();
  const k = t.vehicles;
  const updated = useVehicleUpdate(v.id);
  const [kind, setKind] = useState<VehicleReminderKind>(reminder?.kind ?? "hu");
  const [title, setTitle] = useState(reminder?.title ?? k.reminderKinds.hu);
  const [dueDate, setDueDate] = useState(reminder?.dueDate ?? "");
  const [dueKm, setDueKm] = useState(reminder?.dueKm != null ? String(reminder.dueKm) : "");
  const [months, setMonths] = useState(reminder ? (reminder.intervalMonths?.toString() ?? "") : REMINDER_DEFAULTS.hu.months);
  const [everyKm, setEveryKm] = useState(reminder ? (reminder.intervalKm?.toString() ?? "") : REMINDER_DEFAULTS.hu.km);
  const [notes, setNotes] = useState(reminder?.notes ?? "");
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (input: VehicleReminderInput) => api.vehicleItem(v.id, "reminders", reminder?.id ?? null, input),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  const pickKind = (next: VehicleReminderKind) => {
    // A new reminder takes the kind's name and usual interval; a title typed by hand stays
    if (!reminder) {
      if (!title.trim() || Object.values(k.reminderKinds).includes(title)) setTitle(next === "other" ? "" : k.reminderKinds[next]);
      setMonths(REMINDER_DEFAULTS[next].months);
      setEveryKm(REMINDER_DEFAULTS[next].km);
    }
    setKind(next);
  };
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const km = dueKm.trim() ? intOrNull(dueKm) : null;
    const m = months.trim() ? intOrNull(months) : null;
    const ik = everyKm.trim() ? intOrNull(everyKm) : null;
    const ok = title.trim() && (dueDate || km !== null) && (!dueKm.trim() || km !== null) && (!months.trim() || (m !== null && m >= 1 && m <= 120)) && (!everyKm.trim() || (ik !== null && ik >= 100));
    setInvalid(!ok);
    if (ok) save.mutate({ kind, title, dueDate: dueDate || null, dueKm: km, intervalMonths: m, intervalKm: ik, notes });
  }
  return (
    <form className="space-y-3" onSubmit={onSubmit}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="m-kind">{k.kind}</label>
          <select id="m-kind" className="input" value={kind} onChange={(e) => pickKind(e.target.value as VehicleReminderKind)}>
            {VEHICLE_REMINDER_KINDS.map((r) => (
              <option key={r} value={r}>{k.reminderKinds[r]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="m-title">{k.reminderTitle}</label>
          <input id="m-title" className="input" required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="m-date">{k.dueDate}</label>
          <input id="m-date" className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="m-km">{k.dueKm}</label>
          <input id="m-km" className="input" inputMode="numeric" value={dueKm} onChange={(e) => setDueKm(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="m-months">{k.intervalMonths}</label>
          <input id="m-months" className="input" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="m-everykm">{k.intervalKm}</label>
          <input id="m-everykm" className="input" inputMode="numeric" value={everyKm} onChange={(e) => setEveryKm(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="m-notes">{k.notes}</label>
        <input id="m-notes" className="input" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <p className="text-xs text-stone-500">{k.reminderHint}</p>
      {invalid && <p className="text-sm text-red-600">{t.errors.invalidInput}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
    </form>
  );
}

function DoneForm({ v, reminder, onDone }: { v: VehicleDetailDto; reminder: VehicleReminderDto; onDone: () => void }) {
  const { t } = useI18n();
  const k = t.vehicles;
  const updated = useVehicleUpdate(v.id);
  const [date, setDate] = useState(today());
  const [km, setKm] = useState(v.km !== null ? String(v.km) : "");
  const save = useMutation({
    mutationFn: () => api.reminderDone(v.id, reminder.id, { date, km: km.trim() ? intOrNull(km) : null }),
    onSuccess: (d) => {
      updated(d);
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="d-date">{k.doneOn}</label>
          <input id="d-date" className="input" type="date" required max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="d-km">{k.odometer}</label>
          <input id="d-km" className="input" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />
        </div>
      </div>
      {(reminder.intervalMonths !== null || reminder.intervalKm !== null) && <p className="text-xs text-stone-500">{k.doneNext}</p>}
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}
      <button className="btn-primary" disabled={save.isPending}>{k.done}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Settings

function Settings({ v }: { v: VehicleDetailDto }) {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const { confirm } = useDialogs();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updated = useVehicleUpdate(v.id);
  const [start, setStart] = useState(today());
  const [startKm, setStartKm] = useState(v.km !== null ? String(v.km) : "");
  const mode = useMutation({ mutationFn: (input: Parameters<typeof api.vehicleMode>[1]) => api.vehicleMode(v.id, input), onSuccess: updated });
  const archive = useMutation({
    mutationFn: () => api.updateVehicle(v.id, { name: v.name, plate: v.plate, model: v.model, fuel: v.fuel, notes: v.notes, archived: !v.archived }),
    onSuccess: updated,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteVehicle(v.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: VEHICLES_QUERY });
      void navigate({ to: "/vehicles" });
    },
  });
  return (
    <div className="space-y-4">
      <section className="card">
        <VehicleForm key={v.id} vehicle={v} onSaved={updated} />
      </section>
      <Section title={k.modeTitle}>
        {v.mode === "private" ? (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const n = intOrNull(startKm);
              if (n !== null && (await confirm(k.toTaxConfirm))) mode.mutate({ mode: "tax", start, startKm: n });
            }}
          >
            <p className="text-sm">{k.privateExplained}</p>
            <p className="text-sm text-stone-500">{k.taxExplained(LATE_DAYS)}</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="s-start">{k.logbookStart}</label>
                <input id="s-start" className="input" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="s-km">{k.logbookStartKm}</label>
                <input id="s-km" className="input" inputMode="numeric" required value={startKm} onChange={(e) => setStartKm(e.target.value)} />
              </div>
            </div>
            <button className="btn-primary" disabled={mode.isPending}>{k.toTax}</button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">{k.taxSince(dateText(locale, v.logbookStart!), kmText(locale, v.logbookStartKm!))}</p>
            <p className="text-sm text-stone-500">{k.taxExplained(LATE_DAYS)}</p>
            {v.trips.length === 0 ? (
              <button className="btn-secondary" onClick={() => mode.mutate({ mode: "private" })}>{k.toPrivate}</button>
            ) : (
              <p className="text-sm text-stone-500">{k.toPrivateBlocked}</p>
            )}
          </div>
        )}
        {mode.error && <p className="text-sm text-red-600">{errorText(t, mode.error)}</p>}
      </Section>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={() => archive.mutate()}>
          <Icon name={v.archived ? "unarchive" : "archive"} className="size-4" />
          {v.archived ? k.unarchive : k.archive}
        </button>
        {v.trips.length === 0 && (
          <button className="btn-secondary text-red-700 dark:text-red-400" onClick={async () => (await confirm(k.confirmDelete(v.name))) && remove.mutate()}>
            <Icon name="delete" className="size-4" />
            {k.delete}
          </button>
        )}
      </div>
      {v.trips.length > 0 && <p className="text-xs text-stone-500">{k.deleteBlocked}</p>}
      {(archive.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, archive.error ?? remove.error)}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Next due vehicle reminders for the dashboard tile. */
export function VehiclesTile() {
  const { t, locale } = useI18n();
  const { data = [] } = useQuery({ queryKey: VEHICLES_QUERY, queryFn: api.vehicles });
  const active = data.filter((v) => !v.archived);
  if (active.length === 0) return <p className="text-sm text-stone-500">{t.vehicles.empty}</p>;
  return (
    <ul className="space-y-2">
      {active.slice(0, 4).map((v) => (
        <li key={v.id}>
          <Link to="/vehicles/$id" params={{ id: v.id }} className="block hover:underline">
            <span className="font-medium">{v.name}</span>
            {v.km !== null && <span className="text-sm text-stone-500"> · {kmText(locale, v.km)}</span>}
          </Link>
          {v.reminders[0] && <ReminderLine r={v.reminders[0]} />}
          {v.gaps > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{t.vehicles.gapsShort(v.gaps)}</p>}
        </li>
      ))}
    </ul>
  );
}
