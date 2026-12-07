import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { addDays, contactName, contactSortKey, formatExerciseStart, getMetric, metricSeries, rangeStart, type Area, type OccurrenceDto } from "@trackalizer/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { Columns } from "../components/Columns.tsx";
import { FoodPicker } from "../components/FoodPicker.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { LineChart } from "../components/LineChart.tsx";
import { Modal } from "../components/Modal.tsx";
import { NutrientSummary } from "../components/NutrientSummary.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { AREA_LINKS } from "../lib/areas.ts";
import { mealNow, parseDecimal, today } from "../lib/nutrition.ts";
import { useSportName } from "../components/PolarCards.tsx";
import { todayValue } from "./ActivityPage.tsx";
import { EventDialog } from "../components/EventDialog.tsx";
import { BalanceText } from "./LedgersPage.tsx";
import { SHOPPING_QUERY } from "./ShoppingPage.tsx";
import { VehiclesTile } from "./VehiclesPage.tsx";
import { InventoryTile } from "./InventoryPage.tsx";
import { BudgetTile } from "./BudgetPage.tsx";
import { InsightsTile } from "./InsightsPage.tsx";
import { colorHex, dayDate, occurrenceIcon, occurrenceShortTitle, occurrenceTitle, timeOf } from "../lib/calendar.ts";

const AREA_TILES: Record<Area, () => ReactNode> = {
  nutrition: NutritionTile,
  body: BodyTile,
  activity: ActivityTile,
  calendar: CalendarTile,
  contacts: ContactsTile,
  ledgers: LedgersTile,
  shopping: ShoppingTile,
  vehicles: VehiclesTile,
  inventory: InventoryTile,
  budget: BudgetTile,
  insights: InsightsTile,
};

/** Start page: one tile per enabled area in the user's order (as in the app's overview). */
export function DashboardPage() {
  const { t } = useI18n();
  const { data: areas, isLoading } = useQuery({ queryKey: ["areas"], queryFn: api.areas });
  const enabled = (areas ?? []).filter((a) => a.enabled);

  if (isLoading) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  if (enabled.length === 0)
    return (
      <Link to="/profile/areas" className="card block text-sm text-stone-500 hover:underline">
        {t.overview.noAreas}
      </Link>
    );
  return (
    <Columns>
      {enabled.map(({ area }) => {
        const { icon, to } = AREA_LINKS[area];
        const Tile = AREA_TILES[area];
        return (
          <section key={area} className="card space-y-4">
            <Link to={to} className="group flex items-center gap-2">
              <Icon name={icon} className="size-5 text-brand-700 dark:text-brand-500" />
              <h2 className="flex-1 font-semibold">{t.overview.areas[area]}</h2>
              <Icon name="chevron_right" className="size-5 text-stone-400 group-hover:text-stone-900 dark:group-hover:text-stone-100" />
            </Link>
            <Tile />
          </section>
        );
      })}
    </Columns>
  );
}

/** Today's calories and macros against the targets; "log food" for the meal of the time of day. */
function NutritionTile() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const date = today();
  const [adding, setAdding] = useState(false);
  const meal = mealNow();
  const { data: day } = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });

  return (
    <>
      <NutrientSummary nutrients={day?.totals ?? null} targets={day?.targets.status === "ok" ? day.targets.targets : null} />
      {day?.targets.status === "missing" && <p className="text-sm text-stone-500">{t.goals.missing[day.targets.reason]}</p>}
      <button className="btn-secondary w-full" onClick={() => setAdding(true)}>
        <Icon name="add" className="size-4" />
        {t.nutrition.addTo(t.nutrition.meals[meal])}
      </button>
      {adding && (
        <Modal title={t.nutrition.addTo(t.nutrition.meals[meal])} onClose={() => setAdding(false)}>
          <FoodPicker
            date={date}
            meal={meal}
            onAdded={() => void queryClient.invalidateQueries({ queryKey: ["diary", date] })}
            onClose={() => setAdding(false)}
          />
        </Modal>
      )}
    </>
  );
}

/** Latest weight with the change, body fat, a 3-month weight chart and quick weight entry. */
function BodyTile() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const weight = getMetric("body.weight")!;
  const number = (v: number, digits = weight.precision) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  const [value, setValue] = useState("");

  const weights = useQuery({ queryKey: ["measurements", "series", "body.weight"], queryFn: () => api.listMeasurements("body.weight", 5000) });
  const fat = useQuery({
    queryKey: ["measurements", "latest", "body.fat_percentage"],
    queryFn: () => api.listMeasurements("body.fat_percentage", 1),
  });
  const create = useMutation({
    mutationFn: api.createMeasurement,
    onSuccess: () => {
      setValue("");
      void queryClient.invalidateQueries({ queryKey: ["measurements"] });
    },
  });

  const [latest, previous] = weights.data ?? [];
  const delta = latest && previous ? latest.value - previous.value : null;
  const latestFat = fat.data?.[0];
  const points = metricSeries(weights.data ?? [], "body.weight", rangeStart("3m"));
  const parsed = parseDecimal(value);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (parsed !== null) create.mutate({ metric: "body.weight", value: parsed });
  }

  if (weights.isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  return (
    <>
      {latest ? (
        <div>
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-3xl font-semibold tabular-nums">
              {number(latest.value)} {weight.unit}
            </span>
            {delta !== null && delta !== 0 && (
              <span className="text-sm text-stone-500 tabular-nums">
                {t.dashboard.sinceLast(`${delta > 0 ? "+" : "−"}${number(Math.abs(delta))} ${weight.unit}`)}
              </span>
            )}
          </p>
          <p className="text-sm text-stone-500">
            {[
              latestFat && `${t.metrics["body.fat_percentage"]} ${number(latestFat.value, 1)} %`,
              new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(latest.measuredAt)),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      ) : (
        <p className="text-sm text-stone-500">{t.dashboard.empty}</p>
      )}
      {points.length > 1 && <LineChart points={points} unit={weight.unit} precision={weight.precision} locale={locale} height={140} readout="hover" />}
      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          className="input"
          inputMode="decimal"
          aria-label={t.dashboard.record(weight.unit)}
          placeholder={t.dashboard.record(weight.unit)}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="btn-primary shrink-0" disabled={create.isPending || parsed === null}>
          {t.common.save}
        </button>
      </form>
      {create.error && <p className="text-sm text-red-600">{errorText(t, create.error)}</p>}
    </>
  );
}

/** Today's steps and active calories, the latest training session. */
function ActivityTile() {
  const { t, locale } = useI18n();
  const a = t.activity;
  const sportName = useSportName();
  const daily = useQuery({ queryKey: ["measurements", "daily"], queryFn: () => api.listMeasurements(undefined, 400, undefined, true) });
  const exercises = useQuery({ queryKey: ["exercises"], queryFn: () => api.exercises(20) });
  const n = new Intl.NumberFormat(locale);
  const rows = daily.data ?? [];
  const steps = todayValue(rows, "activity.steps");
  const active = todayValue(rows, "activity.active_energy");
  const last = exercises.data?.[0];

  if (daily.isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  if (rows.length === 0 && !last) return <p className="text-sm text-stone-500">{a.empty}</p>;
  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        {[
          { label: a.steps, value: steps === null ? "–" : n.format(steps) },
          { label: a.activeKcal, value: active === null ? "–" : `${n.format(active)} kcal` },
        ].map((x) => (
          <div key={x.label}>
            <dt className="text-sm text-stone-500">
              {x.label} · {a.today}
            </dt>
            <dd className="text-2xl font-semibold tabular-nums">{x.value}</dd>
          </div>
        ))}
      </dl>
      {last && (
        <p className="text-sm text-stone-500">
          {a.lastTraining(sportName(last), formatExerciseStart(last, locale, { time: false }))}
        </p>
      )}
    </>
  );
}

/** Upcoming occurrences of the next days, as a short list (tap opens them). */
function UpcomingList({ items, empty }: { items: OccurrenceDto[]; empty: string }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState<OccurrenceDto | null>(null);
  const now = today();
  const when = (o: OccurrenceDto) => {
    const day = o.start.slice(0, 10) < now ? now : o.start.slice(0, 10);
    const label =
      day === now ? t.calendar.today : day === addDays(now, 1) ? t.calendar.tomorrow : dayDate(day).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
    return o.allDay ? label : `${label}, ${timeOf(o.start)}`;
  };
  if (items.length === 0) return <p className="text-sm text-stone-500">{empty}</p>;
  return (
    <>
      <ul className="space-y-1">
        {items.map((o) => (
          <li key={o.key}>
            <button type="button" onClick={() => setOpen(o)} className="flex w-full items-center gap-2 rounded p-1 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-900">
              {occurrenceIcon(o) ? (
                <span className="shrink-0" style={{ color: colorHex(o.color) }}>
                  <Icon name={occurrenceIcon(o)!} className="size-4" />
                </span>
              ) : (
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorHex(o.color) }} />
              )}
              <span className="min-w-0 flex-1 truncate" title={occurrenceTitle(t, o)}>
                {occurrenceShortTitle(t, o)}
              </span>
              <span className="shrink-0 text-xs text-stone-500">{when(o)}</span>
            </button>
          </li>
        ))}
      </ul>
      {open && <EventDialog target={{ kind: "occurrence", occurrence: open }} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The next week's dates (timed events that already ended today are left out). */
function CalendarTile() {
  const { t } = useI18n();
  const from = today();
  const to = addDays(from, 6);
  const { data = [] } = useQuery({ queryKey: ["calendar", "occurrences", from, to], queryFn: () => api.occurrences(from, to) });
  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const items = data.filter((o) => o.allDay || o.end >= nowLocal).slice(0, 6);
  return <UpcomingList items={items} empty={t.calendar.nothingThisWeek} />;
}

/** Favourite contacts with call and mail links, then the next birthday or anniversary (30 days). */
function ContactsTile() {
  const { t } = useI18n();
  const from = today();
  const to = addDays(from, 29);
  const { data: contacts } = useQuery({ queryKey: ["contacts"], queryFn: () => api.contacts() });
  const { data = [] } = useQuery({ queryKey: ["calendar", "occurrences", from, to], queryFn: () => api.occurrences(from, to) });
  const favorites = (contacts ?? []).filter((c) => c.favorite).sort((a, b) => contactSortKey(a).localeCompare(contactSortKey(b)));
  const next = data.find((o) => o.kind === "birthday" || o.kind === "anniversary");
  const iconLink = "shrink-0 rounded p-1 text-brand-700 hover:bg-stone-100 dark:text-brand-500 dark:hover:bg-stone-800";
  return (
    <>
      {contacts && favorites.length === 0 && <p className="text-sm text-stone-500">{t.contacts.noFavorites}</p>}
      {favorites.length > 0 && (
        <ul className="space-y-1">
          {favorites.slice(0, 6).map((c) => (
            <li key={c.id} className="flex items-center gap-1">
              <Link to="/contacts" search={{ id: c.id }} className="min-w-0 flex-1 truncate rounded p-1 text-sm hover:bg-stone-50 dark:hover:bg-stone-900">
                {contactName(c)}
              </Link>
              {c.phones[0] && (
                <a href={`tel:${c.phones[0].value.replace(/\s/g, "")}`} className={iconLink} title={t.contacts.call} aria-label={`${t.contacts.call}: ${contactName(c)}`}>
                  <Icon name="call" className="size-4" />
                </a>
              )}
              {c.emails[0] && (
                <a href={`mailto:${c.emails[0].value}`} className={iconLink} title={t.contacts.mail} aria-label={`${t.contacts.mail}: ${contactName(c)}`}>
                  <Icon name="mail" className="size-4" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {next && (
        <div className="space-y-1">
          <p className="text-xs text-stone-500">{next.kind === "birthday" ? t.contacts.nextBirthday : t.contacts.nextAnniversary}</p>
          <UpcomingList items={[next]} empty="" />
        </div>
      )}
      {contacts && <p className="text-xs text-stone-500">{t.contacts.count(contacts.length)}</p>}
    </>
  );
}

/** Balance of each active account. */
function LedgersTile() {
  const { t } = useI18n();
  const { data = [] } = useQuery({ queryKey: ["ledgers"], queryFn: api.ledgers });
  const active = data.filter((l) => !l.archived);
  if (active.length === 0) return <p className="text-sm text-stone-500">{t.ledgers.empty}</p>;
  return (
    <ul className="space-y-1">
      {active.slice(0, 6).map((l) => (
        <li key={l.id}>
          <Link to="/ledgers" search={{ id: l.id }} className="block hover:underline">
            <BalanceText ledger={l} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Open items of the shopping list (first few names). */
function ShoppingTile() {
  const { t } = useI18n();
  const { data } = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping });
  const open = (data?.items ?? []).filter((i) => !i.checkedAt);
  if (!data) return null;
  if (open.length === 0) return <p className="text-sm text-stone-500">{t.shopping.empty}</p>;
  return (
    <div className="space-y-1">
      <p className="text-sm">{open.slice(0, 8).map((i) => i.name).join(", ")}{open.length > 8 ? " …" : ""}</p>
      <p className="text-xs text-stone-500">{t.shopping.open(open.length)}</p>
    </div>
  );
}
