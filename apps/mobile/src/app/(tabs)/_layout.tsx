import { AREAS } from "@trackalizer/shared";
import { Tabs, useRouter } from "expo-router";
import { Pressable } from "react-native";
import { Icon, type IconName } from "../../components/ui.tsx";
import { useI18n } from "../../i18n/index.ts";
import { AREA_META, useAreas } from "../../lib/areas.ts";
import { useTheme } from "../../lib/theme.ts";

/**
 * Main navigation at the bottom: overview, the pinned areas in the user's order, "more". Areas that are
 * not pinned stay registered without a button, so the overview and "more" can still open them. The
 * gear at the top right of every tab opens the settings (areas).
 * Dialogs (add, edit, copy …) open above it from the root stack.
 */
export default function TabsLayout() {
  const { t } = useI18n();
  const c = useTheme();
  const { pinned } = useAreas();
  const router = useRouter();
  // Pinned areas first, in their order; the others follow hidden
  const areas = [...pinned, ...AREAS.filter((a) => !pinned.includes(a))];
  const icon =
    (name: IconName) =>
    ({ color, size }: { color: unknown; size: number }) => <Icon name={name} size={size} color={String(color)} />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.card },
        headerTintColor: c.text,
        sceneStyle: { backgroundColor: c.bg },
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.border },
        tabBarActiveTintColor: c.brand,
        tabBarInactiveTintColor: c.muted,
        headerRight: () => (
          <Pressable hitSlop={10} onPress={() => router.push("/areas")} accessibilityRole="button" accessibilityLabel={t.tabs.settings} style={{ marginRight: 16 }}>
            <Icon name="settings" size={22} color={c.muted} />
          </Pressable>
        ),
      }}
    >
      <Tabs.Screen name="index" options={{ title: t.tabs.overview, tabBarIcon: icon("dashboard") }} />
      {areas.map((area) => (
        <Tabs.Screen
          key={area}
          name={area}
          options={{
            title: t.areas.names[area],
            tabBarIcon: icon(AREA_META[area].icon),
            // Not pinned: no button in the bar, but still reachable (`href: null` would block navigation)
            ...(pinned.includes(area) ? {} : { tabBarButton: () => null, tabBarItemStyle: { display: "none" } }),
          }}
        />
      ))}
      <Tabs.Screen name="more" options={{ title: t.tabs.more, tabBarIcon: icon("menu") }} />
    </Tabs>
  );
}
