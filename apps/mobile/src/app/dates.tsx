import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addLocalMinutes, CALENDAR_COLORS, isValidDay, wasteIcon, type AiDatesDto } from "@trackalizer/shared";
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, Chip, ErrorText, Icon, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { timeZone } from "../lib/api.ts";
import { CALENDAR_QUERY, calendarName, colorHex, dayDate } from "../lib/calendar.ts";
import { pickPhoto, type Photo } from "../lib/photo.ts";
import { takeSharedPhoto } from "../lib/sharedPhoto.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

interface Row {
  on: boolean;
  date: string;
  time: string | null;
  title: string;
}

const NEW = "__new__";

/**
 * Dates from an image (e.g. the blue bin's collection days from a letter): pick or share the image →
 * the AI reads the dates → check and correct → added to an own calendar (an existing or a new one).
 */
export default function DatesScreen() {
  const { t, lang, locale } = useI18n();
  const d = t.datesImport;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const settings = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings });
  const calendars = useQuery({ queryKey: [...CALENDAR_QUERY, "calendars"], queryFn: api.calendars });
  const own = (calendars.data ?? []).filter((x) => x.kind === "local");
  const now = new Date();
  const [year, setYear] = useState(String(now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear()));
  const [hint, setHint] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState("");
  const [target, setTarget] = useState(NEW);
  const [name, setName] = useState("");
  const [evening, setEvening] = useState(true);

  const read = useMutation({
    mutationFn: async (p: Photo): Promise<AiDatesDto> => {
      setPhoto(p);
      setRows(null);
      return api.aiDates({ file: { mediaType: "image/jpeg", data: p.data }, text: hint.trim() || undefined, year: Number(year) || now.getFullYear(), lang });
    },
    onSuccess: (r) => {
      const list = r.items.map((i) => ({ on: true, date: i.date, time: i.time, title: i.title }));
      setRows(list);
      setNote(r.note);
      // The title most dates share names a new calendar ("Blaue Tonne")
      const counts = new Map<string, number>();
      for (const x of list) counts.set(x.title, (counts.get(x.title) ?? 0) + 1);
      setName([...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "");
    },
  });

  // Opened from "Send to" → Trackalizer: read the shared image right away
  useEffect(() => {
    const shared = takeSharedPhoto();
    if (shared) read.mutate(shared);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on open
  }, []);

  const chosen = (rows ?? []).filter((r) => r.on && r.title.trim() && isValidDay(r.date));
  const save = useMutation({
    mutationFn: async () => {
      let calendarId = target;
      if (target === NEW) {
        const allDay = chosen.every((r) => !r.time);
                // Waste collections get the icon of their type ("Blaue Tonne" → paper)
        const icon = /tonne|müll|abfall|sack|papier|bio|glas|wertstoff|bin|waste|recycl/i.test(name) ? wasteIcon(name) : null;
        calendarId = (await api.createCalendar({ kind: "local", name: name.trim(), color: "blue", icon, reminders: evening ? [allDay ? 300 : 60] : [], timeZone: timeZone() })).id;
      }
      const tz = timeZone();
      return api.createEvents(
        chosen.map((r) => {
          const start = r.time ? `${r.date}T${r.time}` : r.date;
          return { calendarId, title: r.title.trim(), allDay: !r.time, start, end: r.time ? addLocalMinutes(start, 60) : r.date, timeZone: tz };
        }),
      );
    },
    onSuccess: (events) => {
      void queryClient.invalidateQueries({ queryKey: CALENDAR_QUERY });
      Alert.alert(d.saved(events.length));
      router.back();
    },
  });

  const pick = async (source: "gallery" | "camera") => {
    const p = await pickPhoto(source, "screenshot");
    if (p) read.mutate(p);
  };
  const unavailable = settings.data && !(settings.data.enabled && settings.data.hasKey);

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: d.title }} />
      {!rows && (
        <Card style={{ gap: 8 }}>
          <Muted>{d.intro}</Muted>
          {unavailable && <ErrorText>{d.aiMissing}</ErrorText>}
          <Label>{d.hint}</Label>
          <Input value={hint} onChangeText={setHint} placeholder={d.hintPlaceholder} maxLength={500} />
          <Label>{d.year}</Label>
          <Input value={year} onChangeText={(v) => setYear(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={4} style={{ width: 90 }} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title={d.gallery} icon="photo-library" variant="secondary" style={{ flex: 1 }} onPress={() => void pick("gallery")} disabled={read.isPending || !!unavailable} />
            <Button title={d.camera} icon="photo-camera" variant="secondary" style={{ flex: 1 }} onPress={() => void pick("camera")} disabled={read.isPending || !!unavailable} />
          </View>
        </Card>
      )}
      {photo && <Image source={{ uri: photo.uri }} style={{ width: "100%", height: 180, borderRadius: 10, backgroundColor: c.card }} resizeMode="contain" />}
      {read.isPending && (
        <View style={{ alignItems: "center", gap: 6 }}>
          <ActivityIndicator color={c.brand} />
          <Muted>{d.reading}</Muted>
        </View>
      )}
      <ErrorText>{read.error ? errorText(t, read.error) : null}</ErrorText>

      {rows && (
        <>
          {note ? <Muted>{note}</Muted> : null}
          <Muted>{d.check(rows.length)}</Muted>
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {rows.map((r, i) => (
              <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, opacity: r.on ? 1 : 0.45 }}>
                <Pressable hitSlop={8} onPress={() => setRows((l) => l!.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} accessibilityRole="checkbox" accessibilityState={{ checked: r.on }}>
                  <Icon name={r.on ? "check-box" : "check-box-outline-blank"} color={r.on ? c.brand : c.muted} />
                </Pressable>
                <View style={{ width: 150 }}>
                  <DateTimeField mode="date" label={t.calendar.start} value={r.date} onChange={(v) => setRows((l) => l!.map((x, j) => (j === i ? { ...x, date: v } : x)))} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input value={r.title} onChangeText={(v) => setRows((l) => l!.map((x, j) => (j === i ? { ...x, title: v } : x)))} maxLength={200} />
                  {r.time ? <Muted style={{ fontSize: 11 }}>{r.time}</Muted> : null}
                </View>
              </View>
            ))}
          </Card>
          <Card style={{ gap: 8 }}>
            <Label>{d.into}</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Chip label={d.newCalendar} selected={target === NEW} color={CALENDAR_COLORS.blue} onPress={() => setTarget(NEW)} />
              {own.map((x) => (
                <Chip key={x.id} label={calendarName(t, x)} selected={target === x.id} color={colorHex(x.color)} onPress={() => setTarget(x.id)} />
              ))}
            </View>
            {target === NEW && (
              <>
                <Label>{d.name}</Label>
                <Input value={name} onChangeText={setName} maxLength={100} />
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Text style={{ color: c.text, flex: 1 }}>{d.remindEvening}</Text>
                  <Switch value={evening} onValueChange={setEvening} />
                </View>
              </>
            )}
          </Card>
          {chosen.length > 0 && (
            <Muted style={{ fontSize: 12 }}>
              {dayDate(chosen[0]!.date).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })} –{" "}
              {dayDate(chosen.at(-1)!.date).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}
            </Muted>
          )}
          <ErrorText>{save.error ? errorText(t, save.error) : null}</ErrorText>
          <Button title={d.save(chosen.length)} icon="check" onPress={() => save.mutate()} busy={save.isPending} disabled={chosen.length === 0 || (target === NEW && !name.trim())} />
        </>
      )}
    </ScrollView>
  );
}
