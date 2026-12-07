import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { addDays, balanceMismatch, contactName, contactSortKey, formatExerciseStart, type OccurrenceDto } from "@trackalizer/shared";
import { Summary } from "../../components/nutrition/DiaryView.tsx";
import { UpdateBanner } from "../../components/UpdateBanner.tsx";
import { Button, Card, ErrorText, Icon, Muted } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { AREA_META, useAreas } from "../../lib/areas.ts";
import { formatFixed, mealNow, today } from "../../lib/format.ts";
import { formatMeasurement, MEASUREMENTS_QUERY } from "../../lib/measurements.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";
import { DAILY_QUERY, EXERCISES_QUERY, todayValue, useSportName } from "./activity.tsx";
import { SHOPPING_QUERY } from "./shopping.tsx";
import { INSIGHTS_QUERY } from "./insights.tsx";
import { CONTACTS_QUERY } from "./contacts.tsx";
import { BalanceText, LEDGERS_QUERY } from "../../components/ledgers/BalanceText.tsx";
import { VEHICLES_QUERY, kmText, reminderText } from "../../components/vehicles/format.ts";
import { INVENTORY_QUERY, SOON_COLOR, coverText, taskText } from "../../components/inventory/format.ts";
import { inventoryActive } from "@trackalizer/shared";
import { BUDGET_QUERY, money, thisMonth } from "../../components/budget/categories.ts";
import { CALENDAR_QUERY, colorHex, occurrenceIcon, occurrenceShortTitle, occurrenceTitle, occurrenceWhen, openOccurrence } from "../../lib/calendar.ts";

/** Start page: one tile per enabled area; a tap opens the area. */
export default function OverviewScreen() {
  const { enabled } = useAreas();
  const { t } = useI18n();
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
      <UpdateBanner />
      {enabled.length === 0 && <Muted>{t.overview.noAreas}</Muted>}
      {enabled.map((a) => {
        const Tile = { nutrition: NutritionTile, body: BodyTile, activity: ActivityTile, calendar: CalendarTile, contacts: ContactsTile, ledgers: LedgersTile, shopping: ShoppingTile, vehicles: VehiclesTile, inventory: InventoryTile, budget: BudgetTile, insights: InsightsTile }[a.area];
        return <Tile key={a.area} />;
      })}
    </ScrollView>
  );
}

function TileHeader({ area, title }: { area: keyof typeof AREA_META; title: string }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Icon name={AREA_META[area].icon} size={20} color={c.brand} />
      <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }}>{title}</Text>
      <Icon name="chevron-right" size={22} color={c.muted} />
    </View>
  );
}

function NutritionTile() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const date = today();
  const day = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });
  const open = () => router.navigate({ pathname: "/nutrition", params: { tab: "diary", date } });
  return (
    <View style={{ gap: 8 }}>
      <Pressable onPress={open} accessibilityRole="button">
        <TileHeader area="nutrition" title={t.areas.names.nutrition} />
      </Pressable>
      {day.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : day.error ? (
        <ErrorText>{errorText(t, day.error)}</ErrorText>
      ) : (
        <Summary day={day.data} onPress={open} />
      )}
      <Button title={t.overview.logFood} icon="add" variant="secondary" onPress={() => router.push({ pathname: "/add", params: { date, meal: mealNow() } })} />
    </View>
  );
}

function BodyTile() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: [...MEASUREMENTS_QUERY, "weighings"], queryFn: () => api.measurements(200, undefined, undefined, false) });
  const weights = (list.data ?? []).filter((m) => m.metric === "body.weight");
  const [last, previous] = weights;
  const fat = (list.data ?? []).find((m) => m.metric === "body.fat_percentage");
  const delta = last && previous ? last.value - previous.value : null;
  return (
    <Pressable onPress={() => router.navigate("/body")} accessibilityRole="button" style={({ pressed }) => [{ gap: 8 }, pressed && { opacity: 0.7 }]}>
      <TileHeader area="body" title={t.areas.names.body} />
      <Card style={{ gap: 6 }}>
        {list.isPending ? (
          <ActivityIndicator color={c.brand} />
        ) : !last ? (
          <Muted>{t.bodyTab.empty}</Muted>
        ) : (
          <>
            <Text style={{ color: c.text, fontSize: 24, fontWeight: "700" }}>
              {formatMeasurement(locale, last)}
              {delta !== null && delta !== 0 && (
                <Text style={{ fontSize: 14, fontWeight: "400", color: c.muted }}>
                  {"  "}
                  {delta > 0 ? "+" : "−"}
                  {formatFixed(locale, Math.abs(delta), 1)} kg
                </Text>
              )}
            </Text>
            <Muted>
              {[fat && `${t.metrics["body.fat_percentage"]} ${formatMeasurement(locale, fat)}`, new Date(last.measuredAt).toLocaleDateString(locale, { dateStyle: "medium" })]
                .filter(Boolean)
                .join(" · ")}
            </Muted>
          </>
        )}
      </Card>
    </Pressable>
  );
}

/** Today's steps and active calories, the latest training session. */
function ActivityTile() {
  const { t, locale } = useI18n();
  const a = t.activityTab;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const sportName = useSportName();
  const daily = useQuery({ queryKey: DAILY_QUERY, queryFn: () => api.measurements(400, undefined, undefined, true) });
  const exercises = useQuery({ queryKey: EXERCISES_QUERY, queryFn: () => api.exercises(20) });
  const rows = daily.data ?? [];
  const n = new Intl.NumberFormat(locale);
  const steps = todayValue(rows, "activity.steps");
  const active = todayValue(rows, "activity.active_energy");
  const last = exercises.data?.[0];
  return (
    <Pressable onPress={() => router.navigate("/activity")} accessibilityRole="button" style={({ pressed }) => [{ gap: 8 }, pressed && { opacity: 0.7 }]}>
      <TileHeader area="activity" title={t.areas.names.activity} />
      <Card style={{ gap: 6 }}>
        {daily.isPending ? (
          <ActivityIndicator color={c.brand} />
        ) : rows.length === 0 && !last ? (
          <Muted>{a.empty}</Muted>
        ) : (
          <>
            <View style={{ flexDirection: "row", gap: 12 }}>
              {[
                { label: a.steps, value: steps === null ? "–" : n.format(steps) },
                { label: a.activeKcal, value: active === null ? "–" : `${n.format(active)} kcal` },
              ].map((x) => (
                <View key={x.label} style={{ flex: 1 }}>
                  <Muted>
                    {x.label} · {a.today}
                  </Muted>
                  <Text style={{ color: c.text, fontSize: 22, fontWeight: "700" }}>{x.value}</Text>
                </View>
              ))}
            </View>
            {last && (
              <Muted>
                {a.lastTraining(
                  sportName(last),
                  formatExerciseStart(last, locale, { time: false }),
                )}
              </Muted>
            )}
          </>
        )}
      </Card>
    </Pressable>
  );
}

function Upcoming({ items, empty }: { items: OccurrenceDto[]; empty: string }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const now = today();
  if (items.length === 0) return <Muted>{empty}</Muted>;
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      {items.map((o) => (
        <Pressable
          key={o.key}
          onPress={() => openOccurrence(o)}
          style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 }, pressed && { opacity: 0.6 }]}
        >
          {occurrenceIcon(o) ? (
            <Icon name={occurrenceIcon(o)!} size={17} color={colorHex(o.color)} />
          ) : (
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colorHex(o.color), marginHorizontal: 4 }} />
          )}
          <Text style={{ color: c.text, flex: 1 }} numberOfLines={1} accessibilityLabel={occurrenceTitle(t, o)}>
            {occurrenceShortTitle(t, o)}
          </Text>
          <Muted style={{ fontSize: 12 }}>{occurrenceWhen(t, locale, o, now)}</Muted>
        </Pressable>
      ))}
    </Card>
  );
}

/** The next week's dates (timed events that already ended are left out). */
function CalendarTile() {
  const { t } = useI18n();
  const { api } = useSession();
  const router = useRouter();
  const from = today();
  const to = addDays(from, 6);
  const list = useQuery({ queryKey: [...CALENDAR_QUERY, "occurrences", from, to], queryFn: () => api.occurrences(from, to) });
  const d = new Date();
  const nowLocal = `${from}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const items = (list.data ?? []).filter((o) => o.allDay || o.end >= nowLocal).slice(0, 5);
  return (
    <View style={{ gap: 8 }}>
      <Pressable onPress={() => router.navigate("/calendar")} accessibilityRole="button">
        <TileHeader area="calendar" title={t.areas.names.calendar} />
      </Pressable>
      {list.error ? <ErrorText>{errorText(t, list.error)}</ErrorText> : list.data && <Upcoming items={items} empty={t.calendar.nothingThisWeek} />}
    </View>
  );
}

/** Favourite contacts (call with one tap), then the next birthday or anniversary (30 days). */
function ContactsTile() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const from = today();
  const to = addDays(from, 29);
  const contacts = useQuery({ queryKey: CONTACTS_QUERY, queryFn: api.contacts });
  const list = useQuery({ queryKey: [...CALENDAR_QUERY, "occurrences", from, to], queryFn: () => api.occurrences(from, to) });
  const favorites = (contacts.data ?? []).filter((x) => x.favorite).sort((a, b) => contactSortKey(a).localeCompare(contactSortKey(b)));
  const next = (list.data ?? []).find((o) => o.kind === "birthday" || o.kind === "anniversary");
  return (
    <View style={{ gap: 8 }}>
      <Pressable onPress={() => router.navigate("/contacts")} accessibilityRole="button">
        <TileHeader area="contacts" title={t.areas.names.contacts} />
      </Pressable>
      {contacts.error ? (
        <ErrorText>{errorText(t, contacts.error)}</ErrorText>
      ) : (
        contacts.data &&
        (favorites.length === 0 ? (
          <Muted>{t.contacts.noFavorites}</Muted>
        ) : (
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {favorites.slice(0, 5).map((x) => (
              <View key={x.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 7 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: "/contact", params: { id: x.id } })}
                  style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.6 }]}
                >
                  <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={1}>
                    {contactName(x)}
                  </Text>
                </Pressable>
                {x.phones[0] && (
                  <Pressable hitSlop={10} accessibilityLabel={`${t.contacts.call}: ${contactName(x)}`} onPress={() => void Linking.openURL(`tel:${x.phones[0]!.value.replace(/\s/g, "")}`)}>
                    <Icon name="call" color={c.brand} />
                  </Pressable>
                )}
                {x.emails[0] && (
                  <Pressable hitSlop={10} accessibilityLabel={`${t.contacts.mail}: ${contactName(x)}`} onPress={() => void Linking.openURL(`mailto:${x.emails[0]!.value}`)}>
                    <Icon name="mail" color={c.brand} />
                  </Pressable>
                )}
              </View>
            ))}
          </Card>
        ))
      )}
      {next && (
        <>
          <Muted style={{ fontSize: 12 }}>{next.kind === "birthday" ? t.contacts.nextBirthday : t.contacts.nextAnniversary}</Muted>
          <Upcoming items={[next]} empty="" />
        </>
      )}
    </View>
  );
}

/** Balance of each active account. */
function LedgersTile() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers });
  const active = (list.data ?? []).filter((l) => !l.archived);
  return (
    <Card style={{ gap: 8 }}>
      <Pressable onPress={() => router.navigate("/ledgers")} accessibilityRole="button">
        <TileHeader area="ledgers" title={t.areas.names.ledgers} />
      </Pressable>
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : active.length === 0 ? (
        <Muted>{t.ledgers.empty}</Muted>
      ) : (
        active.slice(0, 6).map((l) => (
          <Pressable key={l.id} onPress={() => router.push({ pathname: "/ledger", params: { id: l.id } })}>
            <BalanceText ledger={l} />
          </Pressable>
        ))
      )}
    </Card>
  );
}

/** Open items of the shopping list. */
function ShoppingTile() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping });
  const open = (list.data?.items ?? []).filter((i) => !i.checkedAt);
  return (
    <Card style={{ gap: 8 }}>
      <Pressable onPress={() => router.navigate("/shopping")} accessibilityRole="button">
        <TileHeader area="shopping" title={t.areas.names.shopping} />
      </Pressable>
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : open.length === 0 ? (
        <Muted>{t.shopping.empty}</Muted>
      ) : (
        <Pressable onPress={() => router.navigate("/shopping")}>
          <Text style={{ color: c.text }}>{open.slice(0, 8).map((i) => i.name).join(", ")}{open.length > 8 ? " …" : ""}</Text>
          <Muted style={{ fontSize: 12 }}>{t.shopping.open(open.length)}</Muted>
        </Pressable>
      )}
    </Card>
  );
}

/** Vehicles with their odometer and what is due next. */
function VehiclesTile() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: VEHICLES_QUERY, queryFn: api.vehicles });
  const active = (list.data ?? []).filter((v) => !v.archived);
  return (
    <Card style={{ gap: 8 }}>
      <Pressable onPress={() => router.navigate("/vehicles")} accessibilityRole="button">
        <TileHeader area="vehicles" title={t.areas.names.vehicles} />
      </Pressable>
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : active.length === 0 ? (
        <Muted>{t.vehicles.empty}</Muted>
      ) : (
        active.slice(0, 4).map((v) => (
          <Pressable key={v.id} onPress={() => router.push({ pathname: "/vehicle", params: { id: v.id } })} style={{ gap: 2 }}>
            <Text style={{ color: c.text, fontWeight: "600" }}>{v.km !== null ? `${v.name} · ${kmText(locale, v.km)}` : v.name}</Text>
            {v.reminders[0] && <Text style={{ color: v.reminders[0].overdue ? c.danger : c.muted, fontSize: 13 }}>{reminderText(t, locale, v.reminders[0])}</Text>}
            {v.gaps > 0 && <Text style={{ color: "#b45309", fontSize: 13 }}>{t.vehicles.gapsShort(v.gaps)}</Text>}
          </Pressable>
        ))
      )}
    </Card>
  );
}

/** Inventory: how many items, then what needs attention – tasks by due day, cover ending soon. */
function InventoryTile() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: INVENTORY_QUERY, queryFn: api.inventory });
  const day = today();
  const active = (list.data ?? []).filter((i) => inventoryActive(i.status));
  const tasks = active.filter((i) => i.nextTask?.dueDate).sort((a, b) => a.nextTask!.dueDate!.localeCompare(b.nextTask!.dueDate!));
  const soon = active.filter((i) => i.coverEndsSoon).sort((a, b) => (a.coveredUntil ?? "").localeCompare(b.coveredUntil ?? ""));
  const open = (id: string) => router.push({ pathname: "/inventory-item", params: { id } });
  return (
    <Card style={{ gap: 8 }}>
      <Pressable onPress={() => router.navigate("/inventory")} accessibilityRole="button">
        <TileHeader area="inventory" title={t.areas.names.inventory} />
      </Pressable>
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : active.length === 0 ? (
        <Muted>{t.inventory.empty}</Muted>
      ) : (
        <>
          <Muted>{t.inventory.count(active.length)}</Muted>
          {tasks.slice(0, 3).map((i) => (
            <Pressable key={`t-${i.id}`} onPress={() => open(i.id)}>
              <Text style={{ color: i.nextTask!.overdue ? c.danger : c.text, fontSize: 13 }}>{`${taskText(t, locale, i.nextTask!)} · ${i.name}`}</Text>
            </Pressable>
          ))}
          {soon.slice(0, 3).map((i) => (
            <Pressable key={`c-${i.id}`} onPress={() => open(i.id)}>
              <Text style={{ color: SOON_COLOR, fontSize: 13 }}>{`${i.name}: ${coverText(t, locale, i, day) ?? ""}`}</Text>
            </Pressable>
          ))}
        </>
      )}
    </Card>
  );
}

function BudgetTile() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const month = thisMonth();
  const summary = useQuery({ queryKey: [...BUDGET_QUERY, "month", month], queryFn: () => api.budgetMonth(month) });
  const s = summary.data;
  return (
    <Card style={{ gap: 6 }}>
      <Pressable onPress={() => router.navigate("/budget")} accessibilityRole="button">
        <TileHeader area="budget" title={t.areas.names.budget} />
      </Pressable>
      {summary.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : summary.error ? (
        <ErrorText>{errorText(t, summary.error)}</ErrorText>
      ) : !s?.accounts.length ? (
        <Muted>{t.budget.noAccounts}</Muted>
      ) : (
        <>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Muted>{t.budget.income}</Muted>
            <Text style={{ color: c.brand, fontWeight: "600" }}>{money(locale, s.income)}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Muted>{t.budget.expenses}</Muted>
            <Text style={{ color: c.text, fontWeight: "600" }}>{money(locale, s.expenses)}</Text>
          </View>
          {s.uncategorised > 0 && <Text style={{ color: "#b45309", fontSize: 13 }}>{t.budget.uncategorised(s.uncategorised)}</Text>}
        </>
      )}
    </Card>
  );
}

function InsightsTile() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const query = useQuery({ queryKey: [...INSIGHTS_QUERY, 8], queryFn: () => api.insights(8) });
  const d = query.data;
  const n = new Intl.NumberFormat(locale);
  const kg = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
  return (
    <Card style={{ gap: 6 }}>
      <Pressable onPress={() => router.navigate("/insights")} accessibilityRole="button">
        <TileHeader area="insights" title={t.areas.names.insights} />
      </Pressable>
      {query.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : query.error ? (
        <ErrorText>{errorText(t, query.error)}</ErrorText>
      ) : d ? (
        <>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Muted>{t.insights.maintenance}</Muted>
            <Text style={{ color: c.text, fontWeight: "600" }}>{d.maintenance.status === "ok" ? `≈ ${n.format(d.maintenance.tdee)} kcal` : "–"}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Muted>{t.insights.tileWeight}</Muted>
            <Text style={{ color: c.text, fontWeight: "600" }}>{d.weight.change !== null ? `${kg.format(d.weight.change)} kg` : "–"}</Text>
          </View>
          {balanceMismatch(d.balance) && <Text style={{ color: "#b45309", fontSize: 13 }}>{t.insights.balanceOff}</Text>}
        </>
      ) : null}
    </Card>
  );
}
