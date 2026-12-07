import { ActivityIndicator, Text, View } from "react-native";
import { useI18n } from "../i18n/index.ts";
import type { OffUploadState } from "../lib/off.ts";
import { useTheme } from "../lib/theme.ts";
import { Icon } from "./ui.tsx";

/** Status line of a photo upload for Open Food Facts: spinner while it goes up, a tick when saved. */
export function OffUploadStatus({ status }: { status: OffUploadState }) {
  const { t } = useI18n();
  const c = useTheme();
  if (!status) return null;
  const o = t.off;
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, paddingVertical: 6 };
  if (status.state === "uploading") {
    return (
      <View style={row} accessibilityLiveRegion="polite">
        <ActivityIndicator color={c.brand} />
        <Text style={{ color: c.text }}>{o.uploading(o.photoKinds[status.kind], status.index, status.total)}</Text>
      </View>
    );
  }
  if (status.state === "done") {
    return (
      <View style={row} accessibilityLiveRegion="polite">
        <Icon name="check-circle" size={20} color={c.brand} />
        <Text style={{ color: c.brand, fontWeight: "600" }}>{o.uploaded(status.saved)}</Text>
      </View>
    );
  }
  return (
    <View style={row} accessibilityLiveRegion="polite">
      <Icon name="error-outline" size={20} color={c.danger} />
      <Text style={{ color: c.danger }}>{o.uploadFailed}</Text>
    </View>
  );
}
