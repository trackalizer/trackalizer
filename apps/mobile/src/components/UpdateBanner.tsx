import { useMutation, useQuery } from "@tanstack/react-query";
import * as Application from "expo-application";
import { File, Paths } from "expo-file-system";
import { getContentUriAsync } from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as Updates from "expo-updates";
import { Text, View } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { USER_AGENT } from "../lib/auth.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Button, Icon } from "./ui.tsx";

/** Intent.FLAG_GRANT_READ_URI_PERMISSION: the installer may read our downloaded file. */
const FLAG_GRANT_READ_URI_PERMISSION = 1;

/**
 * Update notices: a code update that expo-updates has already downloaded (applies on restart), or
 * a newer APK on the server (native changes) – downloaded here and handed to the Android
 * installer, which asks for confirmation.
 */
export function UpdateBanner() {
  const { t } = useI18n();
  const c = useTheme();
  const { api, auth, serverUrl } = useSession();
  const { isUpdatePending } = Updates.useUpdates();
  const apk = useQuery({ queryKey: ["android"], queryFn: api.androidApp, staleTime: 60 * 60_000 });
  const ownBuild = Number(Application.nativeBuildVersion ?? 0);
  const newerApk = apk.data?.available && apk.data.versionCode !== null && apk.data.versionCode > ownBuild ? apk.data : null;

  const install = useMutation({
    mutationFn: async () => {
      const target = new File(Paths.cache, "trackalizer-update.apk");
      if (target.exists) target.delete();
      const file = await File.downloadFileAsync(`${serverUrl}/api/android/download`, target, {
        headers: { cookie: await auth.getCookie(), "user-agent": USER_AGENT },
      });
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: await getContentUriAsync(file.uri),
        type: "application/vnd.android.package-archive",
        flags: FLAG_GRANT_READ_URI_PERMISSION,
      });
    },
  });

  if (!newerApk && !isUpdatePending) return null;
  return (
    <View style={{ backgroundColor: c.brandSoft, borderRadius: 10, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="system-update" size={20} color={c.brand} />
        <Text style={{ color: c.text, flex: 1 }}>
          {newerApk ? t.updates.apkAvailable(newerApk.version ?? String(newerApk.versionCode)) : t.updates.codeReady}
        </Text>
      </View>
      {install.error && <Text style={{ color: c.danger }}>{t.updates.failed}</Text>}
      {newerApk ? (
        <Button
          title={install.isPending ? t.updates.downloading : t.updates.install}
          icon="download"
          busy={install.isPending}
          onPress={() => install.mutate()}
        />
      ) : (
        <Button title={t.updates.restart} icon="refresh" onPress={() => void Updates.reloadAsync()} />
      )}
    </View>
  );
}
