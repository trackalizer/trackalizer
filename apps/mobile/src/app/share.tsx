import { useMutation } from "@tanstack/react-query";
import { Stack, useRouter, type Href } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Card, ErrorText, Icon, Muted, type IconName } from "../components/ui.tsx";
import { useI18n } from "../i18n/index.ts";
import { useAreas } from "../lib/areas.ts";
import { mealNow, today } from "../lib/format.ts";
import { preparePhoto, type PhotoKind } from "../lib/photo.ts";
import { setSharedFile, setSharedPhoto, sharedFileNow } from "../lib/sharedPhoto.ts";
import { useTheme } from "../lib/theme.ts";

type Target = "measure" | "estimate" | "label" | "dates" | "receipt" | "odometer" | "pump";

const LAST_KEY = "share.lastTarget";

/** What a shared image can be, the area it belongs to and where it goes. */
const TARGETS: { id: Target; area: "body" | "nutrition" | "calendar" | "shopping" | "vehicles"; icon: IconName; kind: PhotoKind; href: () => Href }[] = [
  { id: "measure", area: "body", icon: "monitor-weight", kind: "screenshot", href: () => "/measure" },
  {
    id: "estimate",
    area: "nutrition",
    icon: "auto-awesome",
    kind: "photo",
    href: () => ({ pathname: "/add", params: { date: today(), meal: mealNow(), shared: "estimate" } }),
  },
  { id: "label", area: "nutrition", icon: "document-scanner", kind: "photo", href: () => ({ pathname: "/food", params: { shared: "label" } }) },
  { id: "dates", area: "calendar", icon: "event", kind: "screenshot", href: () => "/dates" },
  // Receipts are long with small print: the larger limit of screenshots
  { id: "receipt", area: "shopping", icon: "receipt-long", kind: "screenshot", href: () => ({ pathname: "/receipts", params: { shared: "receipt" } }) },
  { id: "odometer", area: "vehicles", icon: "speed", kind: "photo", href: () => ({ pathname: "/vehicle-photo", params: { kind: "odometer" } }) },
  { id: "pump", area: "vehicles", icon: "local-gas-station", kind: "photo", href: () => ({ pathname: "/vehicle-photo", params: { kind: "pump" } }) },
];

/**
 * "Send to" → Trackalizer with an image: asks what it is (the choice of last time first) and hands the
 * prepared image to that screen. Only targets of enabled areas are offered.
 */
export default function ShareScreen() {
  const { t } = useI18n();
  const c = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { enabled } = useAreas();
  // Only the share handler sets the file; links cannot pass one
  const [file] = useState(sharedFileNow);
  const [last, setLast] = useState<Target | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(LAST_KEY)
      .then((v) => setLast(TARGETS.some((x) => x.id === v) ? (v as Target) : null))
      .catch(() => setLast(null));
  }, []);

  const open = useMutation({
    mutationFn: async (target: (typeof TARGETS)[number]) => {
      const photo = await preparePhoto(file!.uri, target.kind, file!.width || undefined, file!.height || undefined);
      setSharedPhoto(photo);
      setSharedFile(null);
      await SecureStore.setItemAsync(LAST_KEY, target.id).catch(() => undefined);
      router.replace(target.href());
    },
  });

  const offered = TARGETS.filter((x) => enabled.some((a) => a.area === x.area)).sort((a, b) => Number(b.id === last) - Number(a.id === last));

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen options={{ title: t.share.title }} />
      {file ? (
        <Image source={{ uri: file.uri }} style={{ width: "100%", height: 220, borderRadius: 10, backgroundColor: c.card }} resizeMode="contain" />
      ) : (
        <ErrorText>{t.errors.generic}</ErrorText>
      )}
      <Muted>{t.share.question}</Muted>
      {offered.length === 0 && <Muted>{t.share.noTargets}</Muted>}
      {offered.map((x) => (
        <Pressable key={x.id} disabled={open.isPending || !file} onPress={() => open.mutate(x)} style={({ pressed }) => pressed && { opacity: 0.6 }}>
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 12, ...(x.id === last ? { borderColor: c.brand, borderWidth: 2 } : {}) }}>
            <Icon name={x.icon} size={26} color={c.brand} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{t.share.targets[x.id]}</Text>
              <Muted style={{ fontSize: 12 }}>{x.id === last ? t.share.lastUsed : t.share.hints[x.id]}</Muted>
            </View>
            <Icon name="chevron-right" size={22} color={c.muted} />
          </Card>
        </Pressable>
      ))}
      <ErrorText>{open.error ? t.errors.generic : null}</ErrorText>
    </ScrollView>
  );
}
