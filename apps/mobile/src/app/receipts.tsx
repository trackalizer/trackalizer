import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney, type ReceiptSummaryDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { pickPhoto, type Photo } from "../lib/photo.ts";
import { takeSharedPhoto } from "../lib/sharedPhoto.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

export const RECEIPTS_QUERY = ["receipts"] as const;

/** Receipts: photograph one (or share it to the app), open ones to work through, finished ones; `embedded` in the shopping area's switch (no title, no prices button). */
export function ReceiptsView({ embedded = false }: { embedded?: boolean }) {
  const { t, lang } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ shared?: string }>();
  const settings = useQuery({ queryKey: ["ai", "settings"], queryFn: api.aiSettings, staleTime: 60_000 });
  const aiReady = !!settings.data?.enabled && settings.data.hasKey;
  const open = useQuery({ queryKey: [...RECEIPTS_QUERY, "open"], queryFn: () => api.receipts("open") });
  const [showDone, setShowDone] = useState(false);
  const done = useQuery({ queryKey: [...RECEIPTS_QUERY, "done"], queryFn: () => api.receipts("done"), enabled: showDone });

  const scan = useMutation({
    mutationFn: async (source: "camera" | "gallery" | Photo) => {
      // Receipts are long with small print: the larger limit of screenshots
      const photo = typeof source === "string" ? await pickPhoto(source, "screenshot") : source;
      if (!photo) return null;
      return api.scanReceipt({ file: { mediaType: "image/jpeg", data: photo.data }, lang, today: today() });
    },
    onSuccess: (receipt) => {
      if (!receipt) return;
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY });
      router.push({ pathname: "/receipt", params: { id: receipt.id } });
    },
  });

  // "Send to" → Trackalizer → receipt: read the shared image right away
  useEffect(() => {
    if (params.shared !== "receipt") return;
    const photo = takeSharedPhoto();
    if (photo) scan.mutate(photo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.shared]);

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}
      refreshControl={<RefreshControl refreshing={open.isRefetching} onRefresh={() => void open.refetch()} />}
    >
      {!embedded && <Stack.Screen options={{ title: k.title }} />}
      <Muted>{k.intro}</Muted>
      {aiReady ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title={scan.isPending ? k.scanning : k.scan} icon="document-scanner" onPress={() => scan.mutate("camera")} busy={scan.isPending} style={{ flex: 1 }} />
          <Button title={k.fromGallery} icon="photo-library" variant="secondary" iconOnly onPress={() => scan.mutate("gallery")} disabled={scan.isPending} />
        </View>
      ) : (
        settings.data && <Muted>{k.needsAi}</Muted>
      )}
      {scan.error && <ErrorText>{errorText(t, scan.error)}</ErrorText>}

      <Card style={{ gap: 0, paddingVertical: 4 }}>
        {open.isPending ? (
          <ActivityIndicator color={c.brand} />
        ) : open.error ? (
          <ErrorText>{errorText(t, open.error)}</ErrorText>
        ) : open.data.length ? (
          open.data.map((r) => <ReceiptRow key={r.id} receipt={r} />)
        ) : (
          <Muted style={{ paddingVertical: 8 }}>{k.noOpen}</Muted>
        )}
      </Card>

      <Pressable onPress={() => setShowDone(!showDone)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 }}>
        <Icon name={showDone ? "expand-less" : "expand-more"} color={c.muted} />
        <Muted style={{ fontWeight: "600" }}>{k.doneTitle}</Muted>
      </Pressable>
      {showDone && (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {done.isPending ? (
            <ActivityIndicator color={c.brand} />
          ) : done.data?.length ? (
            done.data.map((r) => <ReceiptRow key={r.id} receipt={r} />)
          ) : (
            <Muted style={{ paddingVertical: 8 }}>{k.noDone}</Muted>
          )}
        </Card>
      )}
      {!embedded && <Button title={k.pricesTitle} icon="sell" variant="secondary" onPress={() => router.push("/prices")} />}
    </ScrollView>
  );
}

function ReceiptRow({ receipt: r }: { receipt: ReceiptSummaryDto }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/receipt", params: { id: r.id } })}
      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      <Icon name={r.done ? "task-alt" : "receipt-long"} color={r.done ? c.brand : c.muted} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={1}>{r.shopName || k.unknownShop}</Text>
        <Text style={{ color: c.muted, fontSize: 12 }}>
          {new Date(`${r.date}T12:00:00`).toLocaleDateString(locale)} · {k.lineCount(r.lines)}
          {!r.done && r.openLines > 0 ? <Text style={{ color: "#b45309" }}>{` · ${k.openCount(r.openLines)}`}</Text> : null}
        </Text>
      </View>
      <Text style={{ color: c.text }}>{formatMoney(r.total, "EUR", locale)}</Text>
    </Pressable>
  );
}

/** Receipts as a screen of their own (shared photos, links). */
export default function ReceiptsScreen() {
  return <ReceiptsView />;
}
