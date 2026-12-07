import { useQuery } from "@tanstack/react-query";
import { addDays, type OccurrenceDto } from "@trackalizer/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Button, Card, ErrorText, Icon, Muted, Segmented } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { CALENDAR_QUERY, colorHex, occurrenceIcon, occurrenceShortTitle, openOccurrence, dayDate, monthGrid, monthStart, occurrenceTitle, onDay, relativeDay, shiftMonth, timeOf } from "../../lib/calendar.ts";
import { today } from "../../lib/format.ts";
import { NOTIFICATION_PERMISSION_QUERY, notificationPermission } from "../../lib/reminders.tsx";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

type View_ = "list" | "month";

/** Calendar area: the next 60 days as a list, or a month with the chosen day below. */
export default function CalendarScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const [view, setView] = useState<View_>("list");
  const [month, setMonth] = useState(today());
  const [selected, setSelected] = useState(today());

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 10, flexDirection: "row", gap: 8, alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Segmented
            stretch
            value={view}
            options={[
              { value: "list", label: t.calendar.list },
              { value: "month", label: t.calendar.month },
            ]}
            onChange={setView}
          />
        </View>
        <Button title={t.datesImport.button} iconOnly icon="document-scanner" variant="secondary" onPress={() => router.push("/dates")} />
        <Button
          title={t.calendar.newEvent}
          iconOnly
          icon="add"
          onPress={() => router.push({ pathname: "/event", params: { date: view === "month" ? selected : today() } })}
        />
      </View>
      {view === "list" ? (
        <ListView />
      ) : (
        <MonthView month={month} setMonth={setMonth} selected={selected} setSelected={setSelected} />
      )}
    </View>
  );
}

function NotificationHint() {
  const { t } = useI18n();
  const permission = useQuery({ queryKey: NOTIFICATION_PERMISSION_QUERY, queryFn: () => notificationPermission(false), staleTime: 60_000 });
  if (permission.data !== "denied" && permission.data !== "undetermined") return null;
  return (
    <Card style={{ gap: 8 }}>
      <Muted>{t.calendar.notificationsOff}</Muted>
      <Button
        variant="secondary"
        icon="notifications"
        title={permission.data === "denied" ? t.calendar.notificationsSettings : t.calendar.notificationsAllow}
        onPress={async () => {
          if (permission.data === "denied") void Linking.openSettings();
          else {
            await notificationPermission(true);
            void permission.refetch();
          }
        }}
      />
    </Card>
  );
}

function OccurrenceRow({ o, reference }: { o: OccurrenceDto; reference?: string }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const time = o.allDay
    ? o.start === o.end
      ? t.calendar.allDay
      : `${dayDate(o.start).toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${dayDate(o.end).toLocaleDateString(locale, { day: "numeric", month: "short" })}`
    : `${timeOf(o.start)}–${timeOf(o.end)}`;
  return (
    <Pressable
      onPress={() => openOccurrence(o)}
      accessibilityRole="button"
      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }, pressed && { opacity: 0.6 }]}
    >
      {occurrenceIcon(o) ? (
        <Icon name={occurrenceIcon(o)!} size={18} color={colorHex(o.color)} />
      ) : (
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colorHex(o.color), marginHorizontal: 4 }} />
      )}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ color: c.text, fontSize: 15, flexShrink: 1 }} accessibilityLabel={occurrenceTitle(t, o)}>
            {occurrenceShortTitle(t, o)}
          </Text>
        </View>
        <Muted style={{ fontSize: 12 }}>
          {reference ? relativeDay(t, locale, o.start.slice(0, 10), reference) + " · " : ""}
          {time}
          {o.location ? ` · ${o.location}` : ""}
        </Muted>
      </View>
      {o.recurring && <Icon name="repeat" size={16} color={c.muted} />}
    </Pressable>
  );
}

function ListView() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const from = today();
  const to = addDays(from, 59);
  const list = useQuery({ queryKey: [...CALENDAR_QUERY, "occurrences", from, to], queryFn: () => api.occurrences(from, to) });
  const byDay = new Map<string, OccurrenceDto[]>();
  for (const o of list.data ?? []) {
    const day = o.start.slice(0, 10) < from ? from : o.start.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), o]);
  }
  const days = [...byDay.keys()].sort();
  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, gap: 12 }}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
    >
      <NotificationHint />
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : days.length === 0 ? (
        <Muted>{t.calendar.empty}</Muted>
      ) : (
        days.map((day) => (
          <Card key={day} style={{ gap: 0, paddingVertical: 8 }}>
            <Text style={{ color: day === from ? c.brand : c.muted, fontSize: 13, fontWeight: "600" }}>
              {relativeDay(t, locale, day, from)}
              {day === from || day === addDays(from, 1) ? ` · ${dayDate(day).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}` : ""}
            </Text>
            {byDay.get(day)!.map((o) => (
              <OccurrenceRow key={o.key} o={o} />
            ))}
          </Card>
        ))
      )}
      <Muted style={{ fontSize: 12 }}>{t.calendar.manageInWeb}</Muted>
    </ScrollView>
  );
}

function MonthView({
  month,
  setMonth,
  selected,
  setSelected,
}: {
  month: string;
  setMonth: (d: string) => void;
  selected: string;
  setSelected: (d: string) => void;
}) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const grid = monthGrid(month);
  const from = grid[0]!;
  const to = grid[41]!;
  const list = useQuery({ queryKey: [...CALENDAR_QUERY, "occurrences", from, to], queryFn: () => api.occurrences(from, to) });
  const occurrences = list.data ?? [];
  const now = today();
  const dayItems = occurrences.filter((o) => onDay(o, selected));

  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable hitSlop={12} onPress={() => setMonth(shiftMonth(month, -1))} accessibilityLabel="‹">
            <Icon name="chevron-left" size={26} />
          </Pressable>
          <Text style={{ flex: 1, textAlign: "center", color: c.text, fontSize: 16, fontWeight: "600" }}>
            {dayDate(monthStart(month)).toLocaleDateString(locale, { month: "long", year: "numeric" })}
          </Text>
          <Pressable hitSlop={12} onPress={() => setMonth(shiftMonth(month, 1))} accessibilityLabel="›">
            <Icon name="chevron-right" size={26} />
          </Pressable>
        </View>
        <View style={{ flexDirection: "row" }}>
          {t.calendar.weekdaysShort.map((d) => (
            <Text key={d} style={{ flex: 1, textAlign: "center", color: c.muted, fontSize: 12 }}>
              {d}
            </Text>
          ))}
        </View>
        {Array.from({ length: 6 }, (_, w) => (
          <View key={w} style={{ flexDirection: "row" }}>
            {grid.slice(w * 7, w * 7 + 7).map((day) => {
              const items = occurrences.filter((o) => onDay(o, day));
              const outside = day.slice(0, 7) !== month.slice(0, 7);
              const isSelected = day === selected;
              return (
                <Pressable
                  key={day}
                  onPress={() => setSelected(day)}
                  style={{ flex: 1, alignItems: "center", paddingVertical: 4, borderRadius: 8, backgroundColor: isSelected ? c.bg : "transparent" }}
                >
                  <View
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 14,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: day === now ? c.brand : "transparent",
                    }}
                  >
                    <Text style={{ color: day === now ? "#ffffff" : outside ? c.muted : c.text, fontWeight: isSelected ? "700" : "400" }}>{+day.slice(8)}</Text>
                  </View>
                  <View style={{ flexDirection: "row", gap: 2, height: 6 }}>
                    {items.slice(0, 3).map((o) => (
                      <View key={o.key} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colorHex(o.color) }} />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </Card>
      <Card style={{ gap: 0, paddingVertical: 8 }}>
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: "600" }}>
          {dayDate(selected).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
        </Text>
        {list.isPending ? <ActivityIndicator color={c.brand} /> : dayItems.length === 0 ? <Muted>{t.calendar.emptyDay}</Muted> : dayItems.map((o) => <OccurrenceRow key={o.key} o={o} />)}
      </Card>
    </ScrollView>
  );
}
