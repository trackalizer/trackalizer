import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BODY_IMAGE_METRICS, getMetric, type AiBodyDto, type BodyImageMetric } from "@trackalizer/shared";
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Image, KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Body, Button, Card, ErrorText, Input, Label, Muted, NutrientRow } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { ApiError } from "../lib/api.ts";
import { formatAmount, parseDecimal, toIsoDate } from "../lib/format.ts";
import { pickPhoto, type Photo } from "../lib/photo.ts";
import { takeSharedPhoto } from "../lib/sharedPhoto.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

const pad = (n: number) => String(n).padStart(2, "0");

/** "08.11.2026" (de) or "08/11/2026" (en) from YYYY-MM-DD. */
const showDate = (iso: string, lang: string) => {
  const [y, m, d] = iso.split("-");
  return lang === "de" ? `${d}.${m}.${y}` : `${d}/${m}/${y}`;
};

/** Local date and time from the inputs as a Date; null if invalid. */
function parseMoment(date: string, time: string): Date | null {
  const d = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(date.trim());
  const t = /^(\d{1,2})[:.](\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [day, month, year, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  const out = new Date(year, month - 1, day, hour, minute);
  // Rejects 31.02. and 25:00, which Date would roll over
  return out.getDate() === day && out.getMonth() === month - 1 && out.getHours() === hour && minute < 60 ? out : null;
}

interface Review {
  date: string;
  time: string;
  /** Shown in the image, i.e. the moment is not just "now". */
  dated: boolean;
  /** Text per metric that the image showed, in form order. */
  values: Partial<Record<BodyImageMetric, string>>;
}

/**
 * Body measurements from the result image a scale app shares (Huawei Health can only share a picture):
 * pick the image → AI reads the values → review → saved as one weighing.
 */
export default function MeasureScreen() {
  const { t, lang, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const settings = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings });
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [review, setReview] = useState<Review | null>(null);

  const read = useMutation({
    mutationFn: async (shared?: Photo) => {
      const p = shared ?? (await pickPhoto("gallery", "screenshot"));
      if (!p) return null;
      setPhoto(p);
      setReview(null);
      return api.aiBody({ image: { mediaType: "image/jpeg", data: p.data } });
    },
    onSuccess: (r: AiBodyDto | null) => {
      if (!r) return;
      const now = new Date();
      setReview({
        date: showDate(r.date ?? toIsoDate(now), lang),
        time: r.time ?? `${pad(now.getHours())}:${pad(now.getMinutes())}`,
        dated: !!(r.date && r.time),
        values: Object.fromEntries(
          Object.entries(r.values).map(([k, v]) => {
            // At least the metric's decimals ("29,0"), more if the image shows them
            const digits = getMetric(k)!.precision;
            const text = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2), useGrouping: false }).format(v);
            return [k, text];
          }),
        ),
      });
    },
  });

  // Opened from "Send to" → Trackalizer: read the shared image right away
  useEffect(() => {
    const shared = takeSharedPhoto();
    if (shared) read.mutate(shared);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on open
  }, []);

  const save = useMutation({
    mutationFn: (input: { measuredAt: Date; values: { metric: BodyImageMetric; value: number }[]; replace?: boolean }) =>
      api.createMeasurements({ measuredAt: input.measuredAt.toISOString(), values: input.values, replace: input.replace }),
    onError: (err, input) => {
      // Same weighing imported before: offer to replace the stored values
      if (!(err instanceof ApiError && err.code === "measurement_exists")) return;
      save.reset();
      const when = `${review?.date ?? ""} ${review?.time ?? ""}`.trim();
      Alert.alert(t.measure.exists(when), t.measure.existsHint, [
        { text: t.common.cancel, style: "cancel" },
        { text: t.measure.replace, style: "destructive", onPress: () => save.mutate({ ...input, replace: true }) },
      ]);
    },
    onSuccess: (rows) => {
      void queryClient.invalidateQueries({ queryKey: ["measurements"] });
      Alert.alert(t.measure.saved(rows.length));
      router.back();
    },
  });

  const unavailable = settings.data && !(settings.data.enabled && settings.data.hasKey);

  let form = null;
  if (review) {
    const metrics = BODY_IMAGE_METRICS.filter((m) => m in review.values);
    const parsed = metrics.map((metric) => {
      const text = review.values[metric] ?? "";
      const value = parseDecimal(text);
      const def = getMetric(metric)!;
      const range = value !== null && (value < def.min || value > def.max);
      return { metric, text, value, def, range };
    });
    const moment = parseMoment(review.date, review.time);
    const valid = parsed.flatMap((p) => (p.value !== null && !p.range ? [{ metric: p.metric, value: p.value }] : []));
    const blocked = !moment || parsed.some((p) => p.range || (p.text.trim() && p.value === null));
    const set = (patch: Partial<Review>) => setReview({ ...review, ...patch });

    form = (
      <>
        <Card style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Label>{t.measure.date}</Label>
              <Input value={review.date} onChangeText={(v) => set({ date: v })} keyboardType="numbers-and-punctuation" />
            </View>
            <View style={{ width: 96 }}>
              <Label>{t.measure.time}</Label>
              <Input value={review.time} onChangeText={(v) => set({ time: v })} keyboardType="numbers-and-punctuation" />
            </View>
          </View>
          {!moment ? <ErrorText>{t.measure.dateInvalid}</ErrorText> : !review.dated && <Muted>{t.measure.noTime}</Muted>}
        </Card>
        <Card style={{ gap: 8 }}>
          {parsed.map((p) => (
            <View key={p.metric} style={{ gap: 2 }}>
              <NutrientRow
                label={t.metrics[p.metric]}
                unit={p.def.unit}
                value={p.text}
                onChange={(v) => set({ values: { ...review.values, [p.metric]: v } })}
              />
              {p.range && (
                <ErrorText>{t.measure.outOfRange(formatAmount(locale, p.def.min), formatAmount(locale, p.def.max))}</ErrorText>
              )}
            </View>
          ))}
          <Muted style={{ fontSize: 12 }}>{t.measure.empty}</Muted>
        </Card>
        <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
        <Button
          title={t.measure.save(valid.length)}
          icon="check"
          disabled={blocked || valid.length === 0}
          busy={save.isPending}
          onPress={() => moment && save.mutate({ measuredAt: moment, values: valid })}
        />
      </>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t.measure.title }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 14 }} keyboardShouldPersistTaps="handled">
        {unavailable ? (
          <Body>{t.estimate.unavailable}</Body>
        ) : (
          <>
            {!review && <Muted>{t.measure.hint}</Muted>}
            {photo && (
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                <Image source={{ uri: photo.uri }} style={{ width: 56, height: 96, borderRadius: 6 }} resizeMode="cover" />
                {read.isPending && <Text style={{ color: c.muted, flex: 1 }}>{t.measure.reading}</Text>}
              </View>
            )}
            <ErrorText>{(read.error && errorText(t, read.error)) || null}</ErrorText>
            {form}
            <Button
              title={read.isPending ? t.measure.reading : review || photo ? t.measure.other : t.measure.pick}
              icon="photo-library"
              variant={review ? "secondary" : "primary"}
              busy={read.isPending}
              onPress={() => read.mutate(undefined)}
            />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
