import * as LocalAuthentication from "expo-local-authentication";
import * as ScreenCapture from "expo-screen-capture";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Text, View } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { useTheme } from "../lib/theme.ts";
import { Button, Icon } from "./ui.tsx";

/** Background time after which the app locks again. */
const RELOCK_MS = 2 * 60 * 1000;

/**
 * Locks the app with fingerprint/face (or the device PIN as fallback) on start and after a
 * while in the background. Without enrolled biometrics or screen lock the app stays open.
 */
export function AppLock({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const c = useTheme();
  const [locked, setLocked] = useState(true);
  const [available, setAvailable] = useState<boolean | null>(null);
  const backgroundSince = useRef<number | null>(null);
  const prompting = useRef(false);
  // Not "active" (background, app switcher): the content is hidden
  const [hidden, setHidden] = useState(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: t.lock.prompt });
      if (result.success) setLocked(false);
    } finally {
      prompting.current = false;
    }
  }, [t]);

  useEffect(() => {
    (async () => {
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      const ok = level !== LocalAuthentication.SecurityLevel.NONE;
      setAvailable(ok);
      if (!ok) setLocked(false);
    })();
  }, []);

  useEffect(() => {
    if (available && locked) void unlock();
  }, [available, locked, unlock]);

  // While the app can be locked, no screenshots and no content in the recent-apps preview (FLAG_SECURE)
  useEffect(() => {
    if (!available) return;
    void ScreenCapture.preventScreenCaptureAsync("app-lock").catch(() => undefined);
    return () => void ScreenCapture.allowScreenCaptureAsync("app-lock").catch(() => undefined);
  }, [available]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      // The system prompt itself sends the app to the background briefly; ignore that.
      if (prompting.current) return;
      setHidden(state !== "active");
      // Monotonic clock: changing the phone's time does not skip the lock
      if (state === "background") backgroundSince.current = performance.now();
      if (state === "active" && backgroundSince.current !== null) {
        if (performance.now() - backgroundSince.current > RELOCK_MS && available) setLocked(true);
        backgroundSince.current = null;
      }
    });
    return () => sub.remove();
  }, [available]);

  if (available === null) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  if (!locked)
    return (
      <View style={{ flex: 1 }}>
        {children}
        {hidden && <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.bg }} />}
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 }}>
      <Icon name="lock" size={48} color={c.brand} />
      <Text style={{ color: c.text, fontSize: 18, fontWeight: "600" }}>{t.lock.title}</Text>
      <Button title={t.lock.unlock} icon="fingerprint" onPress={unlock} />
    </View>
  );
}
