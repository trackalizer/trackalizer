import { useQuery } from "@tanstack/react-query";
import { contactGroups, contactMatches, contactName, contactSortKey, inGroup, type ContactDto } from "@trackalizer/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Button, Card, Chip, ErrorText, Icon, Input, Muted } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

export const CONTACTS_QUERY = ["contacts"] as const;

export function initials(c: ContactDto): string {
  const parts = (c.firstName || c.lastName ? [c.firstName, c.lastName] : [contactName(c)]).filter(Boolean);
  return parts.map((p) => p[0]!.toUpperCase()).join("").slice(0, 2);
}

/** Contacts area: search, favourites first; call or open a contact. */
export default function ContactsScreen() {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const list = useQuery({ queryKey: CONTACTS_QUERY, queryFn: api.contacts });
  const [group, setGroup] = useState<string | null>(null);
  const groups = contactGroups(list.data ?? []);
  const activeGroup = group && groups.some((g) => g.toLocaleLowerCase() === group.toLocaleLowerCase()) ? group : null;
  const contacts = (list.data ?? [])
    .filter((x) => contactMatches(x, query) && (!activeGroup || inGroup(x, activeGroup)))
    .sort((a, b) => contactSortKey(a).localeCompare(contactSortKey(b)));
  const favorites = query || activeGroup ? [] : contacts.filter((x) => x.favorite);

  const row = (x: ContactDto) => (
    <View key={x.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/contact", params: { id: x.id } })}
        style={({ pressed }) => [{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }, pressed && { opacity: 0.6 }]}
      >
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.brand, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: "#ffffff", fontWeight: "600" }}>{initials(x)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={1}>
            {contactName(x)}
          </Text>
          {(x.phones[0] || (x.company && (x.firstName || x.lastName))) && (
            <Muted style={{ fontSize: 12 }}>{[x.firstName || x.lastName ? x.company : "", x.phones[0]?.value].filter(Boolean).join(" · ")}</Muted>
          )}
        </View>
      </Pressable>
      {x.phones[0] && (
        <Pressable hitSlop={10} accessibilityLabel={t.contacts.call} onPress={() => void Linking.openURL(`tel:${x.phones[0]!.value.replace(/\s/g, "")}`)}>
          <Icon name="call" color={c.brand} />
        </Pressable>
      )}
    </View>
  );

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, gap: 12 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
    >
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Input value={query} onChangeText={setQuery} placeholder={t.contacts.search} style={{ flex: 1 }} accessibilityLabel={t.contacts.search} />
        <Button title={t.contacts.add} iconOnly icon="person-add" onPress={() => router.push("/contact")} />
      </View>
      {groups.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Chip label={t.contacts.allGroups} selected={!activeGroup} onPress={() => setGroup(null)} />
          {groups.map((g) => (
            <Chip key={g} label={g} selected={activeGroup?.toLocaleLowerCase() === g.toLocaleLowerCase()} onPress={() => setGroup(g)} />
          ))}
        </View>
      )}
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : (list.data ?? []).length === 0 ? (
        <Muted>{t.contacts.empty}</Muted>
      ) : contacts.length === 0 ? (
        <Muted>{t.contacts.noMatch}</Muted>
      ) : (
        <>
          {favorites.length > 0 && (
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              <Muted style={{ fontWeight: "600", paddingTop: 6 }}>{t.contacts.favorites}</Muted>
              {favorites.map(row)}
            </Card>
          )}
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {favorites.length > 0 && <Muted style={{ fontWeight: "600", paddingTop: 6 }}>{t.contacts.all}</Muted>}
            {contacts.map(row)}
          </Card>
        </>
      )}
    </ScrollView>
  );
}
