import { useQuery } from "@tanstack/react-query";
import { inventoryActive, inventoryIncomplete, type InventoryItemDto } from "@trackalizer/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { coverText, INVENTORY_QUERY, makeModel, SOON_COLOR, taskText } from "../../components/inventory/format.ts";
import { Button, Card, ErrorText, Icon, Input, Label, Muted } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { today } from "../../lib/format.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/**
 * Inventory: the things one owns, grouped by category, with what matters at a glance (where it is,
 * cover ending soon, next task). Search across name, manufacturer, model and serial number; sold
 * and disposed items are folded away.
 */
export default function InventoryScreen() {
  const { t, locale } = useI18n();
  const k = t.inventory;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: INVENTORY_QUERY, queryFn: api.inventory });
  const [search, setSearch] = useState("");
  const [showFolded, setShowFolded] = useState(false);
  const day = today();

  const q = search.trim().toLowerCase();
  const items = (list.data ?? []).filter((i) => !q || [i.name, i.manufacturer, i.model, i.serialNumber].some((s) => s.toLowerCase().includes(q)));
  const active = items.filter((i) => inventoryActive(i.status));
  const folded = items.filter((i) => !inventoryActive(i.status));
  // Groups in the server's order (by category, then name); categories compared ignoring case
  const groups: { label: string; items: InventoryItemDto[] }[] = [];
  for (const i of active) {
    const key = i.category.trim().toLowerCase();
    const group = groups.find((g) => g.label.trim().toLowerCase() === key);
    if (group) group.items.push(i);
    else groups.push({ label: i.category.trim(), items: [i] });
  }

  const row = (i: InventoryItemDto) => {
    const cover = coverText(t, locale, i, day);
    const sub = [makeModel(i), i.location].filter(Boolean).join(" · ");
    const struck = !inventoryActive(i.status);
    return (
      <Pressable
        key={i.id}
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/inventory-item", params: { id: i.id } })}
        style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }, pressed && { opacity: 0.6 }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: struck ? c.muted : c.text, fontWeight: "600" }} numberOfLines={1}>
            {i.name}
            {i.status !== "in_use" ? ` · ${k.statuses[i.status]}` : ""}
          </Text>
          {sub ? (
            <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
          {cover && !struck && <Text style={{ color: i.coverEndsSoon ? SOON_COLOR : c.muted, fontSize: 12, fontWeight: i.coverEndsSoon ? "600" : "400" }}>{cover}</Text>}
          {i.nextTask && !struck && <Text style={{ color: i.nextTask.overdue ? c.danger : c.muted, fontSize: 12 }}>{taskText(t, locale, i.nextTask)}</Text>}
          {!struck && inventoryIncomplete(i) && (
            <Text style={{ color: c.muted, fontSize: 12, fontStyle: "italic" }}>
              {[!i.hasInvoice && !i.noInvoiceNeeded && k.noInvoice, !i.bookingId && !i.noBookingNeeded && k.noBooking].filter(Boolean).join(" · ")}
            </Text>
          )}
        </View>
        <Icon name="chevron-right" size={22} color={c.muted} />
      </Pressable>
    );
  };

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, gap: 12 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
    >
      <Button title={k.add} icon="add" onPress={() => router.push("/inventory-edit")} />
      {(list.data ?? []).length > 0 && <Input value={search} onChangeText={setSearch} placeholder={k.search} accessibilityLabel={k.search} clearButtonMode="while-editing" />}
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : (list.data ?? []).length === 0 ? (
        <Muted>{k.empty}</Muted>
      ) : items.length === 0 ? (
        <Muted>{k.noMatch}</Muted>
      ) : (
        <>
          {groups.map((g) => (
            <Card key={g.label.toLowerCase() || "-"} style={{ gap: 0 }}>
              <Label>{g.label || k.noCategory}</Label>
              {g.items.map(row)}
            </Card>
          ))}
          {folded.length > 0 && (
            <Pressable onPress={() => setShowFolded(!showFolded)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name={showFolded || q ? "expand-less" : "expand-more"} color={c.muted} />
              <Muted style={{ fontWeight: "600" }}>{k.folded(folded.length)}</Muted>
            </Pressable>
          )}
          {/* A search shows matching sold/disposed items right away */}
          {folded.length > 0 && (showFolded || q) && <Card style={{ gap: 0 }}>{folded.map(row)}</Card>}
        </>
      )}
    </ScrollView>
  );
}
