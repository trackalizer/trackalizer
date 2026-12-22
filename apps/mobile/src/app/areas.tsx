import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MAX_PINNED_AREAS, type AreaSetting } from "@trackalizer/shared";
import { Stack } from "expo-router";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Card, ErrorText, Icon, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { AREA_META, AREAS_QUERY, useAreas } from "../lib/areas.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Switch areas on/off, pin up to MAX_PINNED_AREAS to the tab bar and order them; saved at once. */
export default function AreasScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const { all } = useAreas();

  const save = useMutation({
    mutationFn: api.saveAreas,
    // Optimistic: the tab bar follows immediately, the server answer confirms it
    onMutate: (next) => queryClient.setQueryData(AREAS_QUERY, next),
    onSuccess: (saved) => queryClient.setQueryData(AREAS_QUERY, saved),
    onError: () => void queryClient.invalidateQueries({ queryKey: AREAS_QUERY }),
  });

  const pinnedCount = all.filter((a) => a.enabled && a.pinned).length;
  const update = (i: number, patch: Partial<AreaSetting>) => save.mutate(all.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...all];
    [next[i], next[i + dir]] = [next[i + dir]!, next[i]!];
    save.mutate(next);
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen options={{ title: t.areas.title }} />
      <Muted>{t.areas.hint(MAX_PINNED_AREAS)}</Muted>
      {all.map((a, i) => {
        const canPin = a.pinned || pinnedCount < MAX_PINNED_AREAS;
        return (
          <Card key={a.area} style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name={AREA_META[a.area].icon} size={22} color={a.enabled ? c.brand : c.muted} />
              <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }}>{t.areas.names[a.area]}</Text>
              <Pressable hitSlop={8} disabled={i === 0} onPress={() => move(i, -1)} accessibilityLabel={t.areas.up}>
                <Icon name="arrow-upward" color={i === 0 ? c.border : c.muted} />
              </Pressable>
              <Pressable hitSlop={8} disabled={i === all.length - 1} onPress={() => move(i, 1)} accessibilityLabel={t.areas.down}>
                <Icon name="arrow-downward" color={i === all.length - 1 ? c.border : c.muted} />
              </Pressable>
            </View>
            <Row label={t.areas.enabled} value={a.enabled} onChange={(v) => update(i, { enabled: v, pinned: v && a.pinned })} />
            <Row
              label={t.areas.pinned}
              value={a.enabled && a.pinned}
              disabled={!a.enabled || !canPin}
              hint={a.enabled && !canPin ? t.areas.full(MAX_PINNED_AREAS) : undefined}
              onChange={(v) => update(i, { pinned: v })}
            />
          </Card>
        );
      })}
      <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
    </ScrollView>
  );
}

function Row({ label, value, onChange, disabled, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: disabled ? c.muted : c.text }}>{label}</Text>
        {hint && <Muted style={{ fontSize: 12 }}>{hint}</Muted>}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.brand }} />
    </View>
  );
}
