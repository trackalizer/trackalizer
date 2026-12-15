import { useQueryClient } from "@tanstack/react-query";
import * as Application from "expo-application";
import { useRouter, type Href } from "expo-router";
import * as Updates from "expo-updates";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { Card, Icon, Muted, type IconName } from "../../components/ui.tsx";
import { useI18n } from "../../i18n/index.ts";
import { AREA_META, useAreas } from "../../lib/areas.ts";
import { cancelReminders } from "../../lib/reminders.tsx";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/**
 * "More" tab: areas that are not in the tab bar (customising them sits behind the gear at the top), account, goals, settings in
 * the browser (rarely used ones stay web-only), sign out and the running version.
 */
export default function MoreScreen() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { auth, user, serverUrl } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { enabled } = useAreas();
  const others = enabled.filter((a) => !a.pinned);

  const Item = ({ icon, title, hint, onPress, danger }: { icon: IconName; title: string; hint?: string; onPress: () => void; danger?: boolean }) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} size={22} color={danger ? c.danger : c.brand} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: danger ? c.danger : c.text, fontSize: 15 }}>{title}</Text>
        {hint && <Muted style={{ fontSize: 12 }}>{hint}</Muted>}
      </View>
      {!danger && <Icon name="chevron-right" size={22} color={c.muted} />}
    </Pressable>
  );
  const go = (href: Href) => router.push(href);

  /** Signs out and leaves nothing of the account on the phone: cached data, scheduled reminders. */
  const signOut = async () => {
    try {
      await auth.signOut();
    } finally {
      await cancelReminders().catch(() => undefined);
      queryClient.clear();
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
      <Card style={{ gap: 2 }}>
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{user.name || user.email}</Text>
        <Muted>{t.menu.signedInAs(user.email, serverUrl.replace(/^https:\/\//, ""))}</Muted>
      </Card>
      {others.length > 0 && (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {others.map((a) => (
            <Item key={a.area} icon={AREA_META[a.area].icon} title={t.areas.names[a.area]} onPress={() => go(AREA_META[a.area].route)} />
          ))}
        </Card>
      )}
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <Item icon="flag" title={t.goals.title} hint={t.goals.menuHint} onPress={() => go("/goals")} />
      </Card>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <Item icon="open-in-new" title={t.menu.webSettings} hint={t.menu.webSettingsHint} onPress={() => void Linking.openURL(`${serverUrl}/profile`)} />
        <Item
          icon="logout"
          title={t.menu.signOut}
          danger
          onPress={() =>
            Alert.alert(t.menu.confirmSignOut, undefined, [
              { text: t.common.cancel, style: "cancel" },
              { text: t.menu.signOut, style: "destructive", onPress: () => void signOut() },
            ])
          }
        />
      </Card>
      {/* For bug reports: which APK and which code update is running */}
      <Text style={{ color: c.muted, fontSize: 12, textAlign: "center" }} selectable>
        {t.menu.appVersion(Application.nativeApplicationVersion ?? "?", Application.nativeBuildVersion ?? "?")}
        {"\n"}
        {Updates.isEmbeddedLaunch || !Updates.createdAt || !Updates.updateId
          ? t.menu.codeEmbedded
          : t.menu.codeUpdate(Updates.createdAt.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }), Updates.updateId.slice(0, 8))}
      </Text>
    </ScrollView>
  );
}
