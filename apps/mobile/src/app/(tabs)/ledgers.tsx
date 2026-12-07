import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { BalanceText, LEDGERS_QUERY } from "../../components/ledgers/BalanceText.tsx";
import { Card, ErrorText, Icon, Muted } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { dayDate } from "../../lib/calendar.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";
import type { LedgerDto } from "@trackalizer/shared";

/** Open items: one card per account with its balance; a tap opens the account. */
export default function LedgersScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const list = useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers });
  const [showArchived, setShowArchived] = useState(false);
  const active = (list.data ?? []).filter((l) => !l.archived);
  const archived = (list.data ?? []).filter((l) => l.archived);

  const card = (l: LedgerDto) => (
    <Pressable key={l.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/ledger", params: { id: l.id } })} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <Card style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="account-balance-wallet" color={c.brand} />
          <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }} numberOfLines={1}>
            {l.name}
          </Text>
          <Icon name="chevron-right" size={22} color={c.muted} />
        </View>
        <BalanceText ledger={l} />
        {l.nextDue && <Muted style={{ fontSize: 12 }}>{t.ledgers.nextDue(dayDate(l.nextDue).toLocaleDateString(locale, { day: "numeric", month: "short" }))}</Muted>}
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
        <Muted>{t.ledgers.empty}</Muted>
      ) : (
        <>
          {active.map(card)}
          {archived.length > 0 && (
            <Pressable onPress={() => setShowArchived(!showArchived)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name={showArchived ? "expand-less" : "expand-more"} color={c.muted} />
              <Muted style={{ fontWeight: "600" }}>{t.ledgers.archived(archived.length)}</Muted>
            </Pressable>
          )}
          {showArchived && archived.map(card)}
        </>
      )}
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/ledgers`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand }}>{t.ledgers.manageInBrowser}</Text>
      </Pressable>
    </ScrollView>
  );
}
