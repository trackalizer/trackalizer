import { expoClient, storageAdapter } from "@better-auth/expo/client";
import { APP_USER_AGENT_PREFIX } from "@trackalizer/shared";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

/** Recognised by the server's device list ("Trackalizer app"). */
export const USER_AGENT = `${APP_USER_AGENT_PREFIX}${Constants.expoConfig?.version ?? "0"} (Android)`;

const STORAGE_PREFIX = "trackalizer";

/** Better Auth client for one server; the session cookie lives in the secure store. */
export function makeAuthClient(serverUrl: string) {
  return createAuthClient({
    baseURL: serverUrl,
    fetchOptions: { headers: { "user-agent": USER_AGENT } },
    plugins: [expoClient({ scheme: "trackalizer", storagePrefix: STORAGE_PREFIX, storage: SecureStore }), twoFactorClient()],
  });
}

/** Empties the stored session cookie and cached session (as the Expo client's sign-out does). */
export async function clearSignInData(): Promise<void> {
  const storage = storageAdapter(SecureStore);
  await storage.setItemAsync(`${STORAGE_PREFIX}_cookie`, "{}");
  await storage.setItemAsync(`${STORAGE_PREFIX}_session_data`, "{}");
}

export type AuthClient = ReturnType<typeof makeAuthClient>;

/**
 * Sign-in with a passkey of this server's domain: the server's options → Android's credential
 * picker (Credential Manager; the domain links the app via /.well-known/assetlinks.json) → the
 * server checks the signature. The challenge travels as a cookie the client stores.
 */
export async function signInWithPasskey(client: AuthClient, serverUrl: string): Promise<{ error: "cancelled" | "unsupported" | "failed" | null }> {
  // Loaded lazily: the native module only exists in builds that contain it (0.4.0 and later)
  const { Passkey } = await import("react-native-passkey");
  if (!Passkey.isSupported()) return { error: "unsupported" };
  const options = await client.$fetch<Record<string, unknown>>("/passkey/generate-authenticate-options", { method: "GET" });
  if (options.error || !options.data) return { error: "failed" };
  const request = { ...options.data, rpId: (options.data.rpId as string | undefined) ?? new URL(serverUrl).hostname } as Parameters<typeof Passkey.get>[0];
  let response: Awaited<ReturnType<typeof Passkey.get>>;
  try {
    response = await Passkey.get(request);
  } catch (e) {
    const name = (e as { error?: string; name?: string }).error ?? (e as { name?: string }).name ?? "";
    return { error: /cancel|abort|NoCredentials/i.test(name) ? "cancelled" : "failed" };
  }
  const verified = await client.$fetch("/passkey/verify-authentication", { method: "POST", body: { response } });
  return { error: verified.error ? "failed" : null };
}
