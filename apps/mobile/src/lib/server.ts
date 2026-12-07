import * as SecureStore from "expo-secure-store";

const KEY = "trackalizer.server";

/** Address of the own Trackalizer server, entered at the first login. */
export const loadServerUrl = () => SecureStore.getItemAsync(KEY);
export const saveServerUrl = (url: string) => SecureStore.setItemAsync(KEY, url);
export const clearServerUrl = () => SecureStore.deleteItemAsync(KEY);

/**
 * Turns user input into the server origin ("tr.example.org" → "https://tr.example.org").
 * Only HTTPS: Android blocks plain HTTP, and passwords should not travel unencrypted. Development
 * builds also take http://localhost (the emulator reaches the local server via `adb reverse`).
 */
export function normalizeServerUrl(input: string): string | null {
  const raw = input.trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol === "https:") return url.origin;
    return __DEV__ && url.protocol === "http:" && url.hostname === "localhost" ? url.origin : null;
  } catch {
    return null;
  }
}
