import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Linking, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { timeZone } from "../lib/api.ts";
import { CALENDAR_QUERY, calendarName, colorHex, dayDate, occurrenceTitle, REMINDER_PRESETS, reminderText, timeOf } from "../lib/calendar.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/**
 * One event: `occurrence` (JSON of an OccurrenceDto) opens it – own events in the editor, others
 * read-only –, `date` starts a new event on that day.
 */
export default function EventScreen() {
  const params = useLocalSearchParams<{ occurrence?: string; date?: string }>();
  const occurrence = params.occurrence ? (JSON.parse(params.occurrence) as OccurrenceDto) : null;
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const event = useQuery({
    queryKey: [...CALENDAR_QUERY, "event", occurrence?.eventId],
    queryFn: () => api.event(occurrence!.eventId!),
    enabled: !!occurrence?.eventId,
  });

  if (occurrence && (occurrence.readOnly || !occurrence.eventId)) return <OccurrenceView occurrence={occurrence} event={event.data ?? null} />;
  if (occurrence && !event.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        <Stack.Screen options={{ title: occurrenceTitle(t, occurrence) }} />
        {event.error ? <ErrorText>{errorText(t, event.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  return <EventForm occurrence={occurrence} event={event.data ?? null} date={params.date ?? null} />;
}

function OccurrenceView({ occurrence: o, event }: { occurrence: OccurrenceDto; event: EventDto | null }) {
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const c = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const calendars = useQuery({ queryKey: [...CALENDAR_QUERY, "calendars"], queryFn: api.calendars });
  const cal = calendars.data?.find((x) => x.id === o.calendarId);
  const date = (d: string) => dayDate(d).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const when = o.allDay
    ? o.start === o.end
      ? `${date(o.start)} · ${t.calendar.allDay}`
      : `${date(o.start)} – ${date(o.end)}`
    : `${date(o.start)}, ${timeOf(o.start)}–${timeOf(o.end)}`;
  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen options={{ title: occurrenceTitle(t, o) }} />
      <Card style={{ gap: 8 }}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{occurrenceTitle(t, o)}</Text>
        <Text style={{ color: c.text }}>{when}</Text>
        {cal && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colorHex(cal.color) }} />
            <Muted>
              {calendarName(t, cal)}
              {cal.kind === "waste" && cal.waste ? ` · ${cal.waste.address}` : ""}
            </Muted>
          </View>
        )}
        {o.location ? (
          <Text style={{ color: c.brand }} onPress={() => void Linking.openURL(`geo:0,0?q=${encodeURIComponent(o.location)}`)}>
            {o.location}
          </Text>
        ) : null}
        {event?.notes ? <Text style={{ color: c.text }}>{event.notes}</Text> : null}
        {o.readOnly && o.kind === "event" && <Muted style={{ fontSize: 12 }}>{t.calendar.readOnly}</Muted>}
      </Card>
      {o.vehicleId && (
        <Button variant="secondary" icon="directions-car" title={t.calendar.openVehicle} onPress={() => router.replace({ pathname: "/vehicle", params: { id: o.vehicleId! } })} />
      )}
      {o.inventoryId && (
        <Button variant="secondary" icon="inventory-2" title={t.calendar.openInventory} onPress={() => router.replace({ pathname: "/inventory-item", params: { id: o.inventoryId! } })} />
      )}
      {o.contactId && (
        <Button variant="secondary" icon="person" title={t.calendar.openContact} onPress={() => router.replace({ pathname: "/contact", params: { id: o.contactId! } })} />
      )}
    </ScrollView>
  );
}

type EndMode = "never" | "until" | "count";

function EventForm({ occurrence, event, date }: { occurrence: OccurrenceDto | null; event: EventDto | null; date: string | null }) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const c = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const calendars = useQuery({ queryKey: [...CALENDAR_QUERY, "calendars"], queryFn: api.calendars });
  const own = (calendars.data ?? []).filter((x) => x.kind === "local");

  const initialStart = occurrence?.start ?? `${date ?? new Date().toISOString().slice(0, 10)}T09:00`;
  const initialAllDay = event?.allDay ?? false;
  const initialEnd = event ? addLocalMinutes(initialStart, localMinutesBetween(event.start, event.end)) : addLocalMinutes(initialStart, 60);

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
  const [setPos, setSetPos] = useState<number | null>(event?.recurrence?.setPos ?? null);
  const [endMode, setEndMode] = useState<EndMode>(event?.recurrence?.count ? "count" : event?.recurrence?.until ? "until" : "never");
  const [until, setUntil] = useState(event?.recurrence?.until ?? addDays(initialStart.slice(0, 10), 90));
  const [count, setCount] = useState(String(event?.recurrence?.count ?? 10));
  const [useDefault, setUseDefault] = useState(event ? event.reminders === null : true);
  const [reminders, setReminders] = useState<number[]>(event?.reminders ?? []);

  const calId = calendarId || own[0]?.id || "";
  const cal = calendars.data?.find((x) => x.id === calId);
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

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: CALENDAR_QUERY });
    router.back();
  };
  const save = useMutation({
    mutationFn: (only: boolean) => {
      if (!event) return api.createEvent(input(false));
      if (!only && occurrence && event.recurrence) {
        // Whole series: its first date moves by as many days as this occurrence moved
        const i = input(false);
        const days = localMinutesBetween(occurrence.start.slice(0, 10), i.start.slice(0, 10)) / 1440;
        const day = addDays(event.start.slice(0, 10), days);
        const start = i.allDay ? day : `${day}T${i.start.slice(11)}`;
        return api.updateEvent(event.id, { ...i, start, end: addLocalMinutes(start, localMinutesBetween(i.start, i.end)) });
      }
      return api.updateEvent(event.id, input(only));
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: (only: boolean) => api.deleteEvent(event!.id, only ? occurrence!.start : undefined), onSuccess: done });

  const askScope = (message: string, run: (only: boolean) => void) =>
    Alert.alert(message, undefined, [
      { text: t.common.cancel, style: "cancel" },
      { text: t.calendar.wholeSeries, onPress: () => run(false) },
      { text: t.calendar.onlyThis, onPress: () => run(true) },
    ]);

  const onSave = () => {
    if (isSeriesOccurrence) askScope(t.calendar.scopeSave, (only) => save.mutate(only));
    else save.mutate(false);
  };
  const onDelete = () => {
    if (isSeriesOccurrence) askScope(t.calendar.scopeDelete, (only) => remove.mutate(only));
    else
      Alert.alert(t.calendar.confirmDelete(event!.title), undefined, [
        { text: t.common.cancel, style: "cancel" },
        { text: t.calendar.delete, style: "destructive", onPress: () => remove.mutate(false) },
      ]);
  };

  const presets = allDay ? REMINDER_PRESETS.allDay : REMINDER_PRESETS.timed;
  const toggleReminder = (m: number) =>
    setReminders((r) => (r.includes(m) ? r.filter((x) => x !== m) : r.length < 5 ? [...r, m].sort((a, b) => b - a) : r));

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: event ? t.calendar.editEvent : t.calendar.newEvent }} />
      <Card style={{ gap: 8 }}>
        <Label>{t.calendar.title}</Label>
        <Input value={title} onChangeText={setTitle} maxLength={200} autoFocus={!event} accessibilityLabel={t.calendar.title} />
        {own.length > 1 && (
          <>
            <Label>{t.calendar.calendar}</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {own.map((x) => (
                <Chip key={x.id} label={calendarName(t, x)} selected={x.id === calId} color={colorHex(x.color)} onPress={() => setCalendarId(x.id)} />
              ))}
            </View>
          </>
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ color: c.text, flex: 1, fontSize: 15 }}>{t.calendar.allDay}</Text>
          <Switch value={allDay} onValueChange={setAllDay} />
        </View>
        <Label>{t.calendar.start}</Label>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <DateTimeField
              mode="date"
              label={t.calendar.start}
              value={startDay}
              onChange={(v) => {
                setEndDay(addDays(endDay, localMinutesBetween(startDay, v) / 1440));
                setStartDay(v);
              }}
            />
          </View>
          {!allDay && (
            <View style={{ width: 96 }}>
              <DateTimeField
                mode="time"
                label={t.calendar.start}
                value={startTime}
                onChange={(v) => {
                  // The end keeps the length
                  const length = localMinutesBetween(`${startDay}T${startTime}`, `${endDay}T${endTime}`);
                  const end = addLocalMinutes(`${startDay}T${v}`, length);
                  setStartTime(v);
                  setEndDay(end.slice(0, 10));
                  setEndTime(end.slice(11));
                }}
              />
            </View>
          )}
        </View>
        <Label>{t.calendar.end}</Label>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <DateTimeField mode="date" label={t.calendar.end} value={endDay} onChange={setEndDay} />
          </View>
          {!allDay && (
            <View style={{ width: 96 }}>
              <DateTimeField mode="time" label={t.calendar.end} value={endTime} onChange={setEndTime} />
            </View>
          )}
        </View>
      </Card>

      <Card style={{ gap: 8 }}>
        <Label>{t.calendar.repeat}</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {(["none", "daily", "weekly", "monthly", "yearly"] as const).map((f) => (
            <Chip
              key={f}
              label={t.calendar.freq[f]}
              selected={freq === f}
              onPress={() => {
                setFreq(f);
                if (f === "weekly" && byDay.length === 0) setByDay([WEEKDAYS[weekdayIndex(startDay)]!]);
              }}
            />
          ))}
        </View>
        {freq !== "none" && (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: c.text }}>{t.calendar.every}</Text>
              <Input value={interval} onChangeText={(v) => setInterval(v.replace(/\D/g, ""))} keyboardType="number-pad" style={{ width: 60, textAlign: "center" }} />
              <Text style={{ color: c.text }}>{t.calendar.unit[freq](Number(interval) || 1)}</Text>
            </View>
            {freq === "weekly" && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {WEEKDAYS.map((d, i) => (
                  <Chip key={d} label={t.calendar.weekdaysShort[i]!} selected={byDay.includes(d)} onPress={() => setByDay((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d]))} />
                ))}
              </View>
            )}
            {freq === "monthly" && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {monthlyPositions(startDay, setPos).map((o) => (
                  <Chip
                    key={o ?? "day"}
                    label={o === null ? t.calendar.monthlyDay(+startDay.slice(8, 10)) : t.calendar.monthlyPos(o, weekdayIndex(startDay))}
                    selected={setPos === o}
                    onPress={() => setSetPos(o)}
                  />
                ))}
              </View>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {(["never", "until", "count"] as const).map((m) => (
                <Chip key={m} label={m === "never" ? t.calendar.endNever : m === "until" ? t.calendar.endUntil : t.calendar.endCount} selected={endMode === m} onPress={() => setEndMode(m)} />
              ))}
            </View>
            {endMode === "until" && <DateTimeField mode="date" label={t.calendar.endUntil} value={until} onChange={setUntil} />}
            {endMode === "count" && (
              <Input value={count} onChangeText={(v) => setCount(v.replace(/\D/g, ""))} keyboardType="number-pad" style={{ width: 80 }} accessibilityLabel={t.calendar.endCount} />
            )}
          </>
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <Label>{t.calendar.reminders}</Label>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ color: c.text, flex: 1 }}>
            {t.calendar.calendarDefault(cal ? cal.reminders.map((m) => reminderText(t, m, allDay)).join(", ") || t.calendar.none : t.calendar.none)}
          </Text>
          <Switch
            value={useDefault}
            onValueChange={(v) => {
              setUseDefault(v);
              if (!v && reminders.length === 0) setReminders(cal?.reminders ?? []);
            }}
          />
        </View>
        {!useDefault && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {presets.map((m) => (
              <Chip key={m} label={reminderText(t, m, allDay)} selected={reminders.includes(m)} onPress={() => toggleReminder(m)} />
            ))}
          </View>
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <Label>{t.calendar.location}</Label>
        <Input value={location} onChangeText={setLocation} maxLength={300} accessibilityLabel={t.calendar.location} />
        <Label>{t.calendar.notes}</Label>
        <Input value={notes} onChangeText={setNotes} maxLength={5000} multiline style={{ minHeight: 80, textAlignVertical: "top" }} accessibilityLabel={t.calendar.notes} />
      </Card>

      <ErrorText>{save.error || remove.error ? errorText(t, save.error ?? remove.error) : null}</ErrorText>
      <Button title={t.common.save} icon="check" onPress={onSave} busy={save.isPending} disabled={!title.trim() || !calId} />
      {event && <Button title={t.calendar.delete} icon="delete-outline" variant="ghost" onPress={onDelete} busy={remove.isPending} />}
      {!event && <Muted style={{ fontSize: 12, textAlign: "center" }}>{t.calendar.manageInWeb}</Muted>}
    </ScrollView>
  );
}

