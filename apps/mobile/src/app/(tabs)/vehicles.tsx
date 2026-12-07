import { useQuery } from "@tanstack/react-query";
import type { VehicleDto } from "@trackalizer/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Card, ErrorText, Icon, Muted } from "../../components/ui.tsx";
import { VEHICLES_QUERY, dateText, kmText, reminderText } from "../../components/vehicles/format.ts";
import { errorText, useI18n } from "../../i18n/index.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/** Vehicles: one card per vehicle with odometer and what is due next; vehicles are created on the web. */
export default function VehiclesScreen() {
  const { t, locale } = useI18n();
  const k = t.vehicles;
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: VEHICLES_QUERY, queryFn: api.vehicles });
  const [showArchived, setShowArchived] = useState(false);
  const active = (list.data ?? []).filter((v) => !v.archived);
  const archived = (list.data ?? []).filter((v) => v.archived);

  const card = (v: VehicleDto) => (
    <Pressable key={v.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/vehicle", params: { id: v.id } })} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <Card style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="directions-car" color={c.brand} />
          <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }} numberOfLines={1}>
            {v.name}
          </Text>
          <Icon name="chevron-right" size={22} color={c.muted} />
        </View>
        {(v.plate || v.model) && <Muted>{[v.plate, v.model].filter(Boolean).join(" · ")}</Muted>}
        <Text style={{ color: c.text }}>{v.km !== null ? k.kmOn(kmText(locale, v.km), dateText(locale, v.kmDate!)) : k.noKm}</Text>
        {v.mode === "tax" && <Muted style={{ fontSize: 12 }}>{k.taxBadge}</Muted>}
        {v.reminders[0] && <Text style={{ color: v.reminders[0].overdue ? c.danger : c.text, fontSize: 13 }}>{reminderText(t, locale, v.reminders[0])}</Text>}
        {v.gaps > 0 && <Text style={{ color: "#b45309", fontSize: 13, fontWeight: "600" }}>{k.gapsShort(v.gaps)}</Text>}
      </Card>
    </Pressable>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}>
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : (list.data ?? []).length === 0 ? (
        <Muted>{k.empty}</Muted>
      ) : (
        <>
          {active.map(card)}
          {archived.length > 0 && (
            <Pressable onPress={() => setShowArchived(!showArchived)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name={showArchived ? "expand-less" : "expand-more"} color={c.muted} />
              <Muted style={{ fontWeight: "600" }}>{k.archived(archived.length)}</Muted>
            </Pressable>
          )}
          {showArchived && archived.map(card)}
        </>
      )}
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/vehicles`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand }}>{(list.data ?? []).length ? k.manageInBrowser : k.add}</Text>
      </Pressable>
    </ScrollView>
  );
}
