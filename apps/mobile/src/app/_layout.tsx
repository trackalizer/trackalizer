import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router, Stack, useRootNavigationState } from "expo-router";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppLock } from "../components/AppLock.tsx";
import { LoginScreen } from "../components/LoginScreen.tsx";
import { makeApi } from "../lib/api.ts";
import { makeAuthClient } from "../lib/auth.ts";
import { HealthAutoSync } from "../lib/healthSync.tsx";
import { ReminderScheduler } from "../lib/reminders.tsx";
import { loadServerUrl } from "../lib/server.ts";
import { setSharedFile } from "../lib/sharedPhoto.ts";
import { SessionContext, type Session } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } });

export default function RootLayout() {
  const c = useTheme();
  // undefined = still loading from the secure store
  const [server, setServer] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    loadServerUrl().then(setServer);
  }, []);

  return (
    // Before all other providers, as the module asks; the content is picked up once signed in
    <ShareIntentProvider>
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <QueryClientProvider client={queryClient}>
        <AppLock>
          {server === undefined ? (
            <View style={{ flex: 1, backgroundColor: c.bg }} />
          ) : server === null ? (
            <LoginScreen initialServer={null} onSignedIn={setServer} />
          ) : (
            <SignedIn key={server} serverUrl={server} onServerChange={setServer} />
          )}
        </AppLock>
      </QueryClientProvider>
    </SafeAreaProvider>
    </ShareIntentProvider>
  );
}

/**
 * "Send to" → Trackalizer: opens the share screen with the image once the app is signed in and
 * unlocked (until then the content waits in the provider). Other content (text) is ignored.
 */
function ShareHandler() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const ready = !!useRootNavigationState()?.key;
  useEffect(() => {
    if (!hasShareIntent || !ready) return;
    const file = shareIntent.files?.find((f) => f.mimeType.startsWith("image/"));
    if (file) {
      setSharedFile({ uri: file.path, width: file.width ?? undefined, height: file.height ?? undefined });
      router.push("/share");
    }
    resetShareIntent();
  }, [hasShareIntent, ready, shareIntent, resetShareIntent]);
  return null;
}

/** Checks the stored session for the server; shows the login when there is none. */
function SignedIn({ serverUrl, onServerChange }: { serverUrl: string; onServerChange: (url: string) => void }) {
  const c = useTheme();
  const auth = useMemo(() => makeAuthClient(serverUrl), [serverUrl]);
  const { data, isPending, refetch } = auth.useSession();
  const session = useMemo<Session | null>(
    () =>
      data
        ? { serverUrl, auth, api: makeApi(serverUrl, () => auth.getCookie()), user: { email: data.user.email, name: data.user.name } }
        : null,
    [data, serverUrl, auth],
  );

  if (isPending) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={c.brand} />
      </View>
    );
  }
  if (!session) {
    return (
      <LoginScreen
        initialServer={serverUrl}
        onSignedIn={(url) => (url === serverUrl ? void refetch() : onServerChange(url))}
      />
    );
  }
  return (
    <SessionContext.Provider value={session}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.card },
          headerTintColor: c.text,
          contentStyle: { backgroundColor: c.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="add" options={{ presentation: "modal" }} />
        <Stack.Screen name="entry" options={{ presentation: "modal" }} />
        <Stack.Screen name="copy" options={{ presentation: "modal" }} />
        <Stack.Screen name="dish" options={{ presentation: "modal" }} />
        <Stack.Screen name="dish-edit" options={{ presentation: "modal" }} />
        <Stack.Screen name="goals" />
        <Stack.Screen name="food" options={{ presentation: "modal" }} />
        <Stack.Screen name="measure" options={{ presentation: "modal" }} />
        <Stack.Screen name="areas" />
        <Stack.Screen name="share" options={{ presentation: "modal" }} />
        <Stack.Screen name="event" options={{ presentation: "modal" }} />
        <Stack.Screen name="contact" options={{ presentation: "modal" }} />
        <Stack.Screen name="ledger" />
        <Stack.Screen name="ledger-entry" options={{ presentation: "modal" }} />
        <Stack.Screen name="shopping-item" options={{ presentation: "modal" }} />
        <Stack.Screen name="shopping-book" options={{ presentation: "modal" }} />
        <Stack.Screen name="dates" options={{ presentation: "modal" }} />
        <Stack.Screen name="receipts" />
        <Stack.Screen name="receipt" />
        <Stack.Screen name="receipt-line" options={{ presentation: "modal" }} />
        <Stack.Screen name="prices" />
        <Stack.Screen name="stock" />
        <Stack.Screen name="stock-item" options={{ presentation: "modal" }} />
        <Stack.Screen name="stock-add" options={{ presentation: "modal" }} />
        <Stack.Screen name="price-add" options={{ presentation: "modal" }} />
        <Stack.Screen name="vehicle" />
        <Stack.Screen name="inventory-item" />
        <Stack.Screen name="inventory-edit" options={{ presentation: "modal" }} />
        <Stack.Screen name="inventory-task" options={{ presentation: "modal" }} />
        <Stack.Screen name="budget-booking" options={{ presentation: "modal" }} />
        <Stack.Screen name="assets" />
        <Stack.Screen name="asset" options={{ presentation: "modal" }} />
        <Stack.Screen name="contracts" />
        <Stack.Screen name="contract" />
        <Stack.Screen name="contract-costs" />
        <Stack.Screen name="pensions" />
        <Stack.Screen name="asset-value" options={{ presentation: "modal" }} />
        <Stack.Screen name="vehicle-trip" options={{ presentation: "modal" }} />
        <Stack.Screen name="vehicle-cost" options={{ presentation: "modal" }} />
        <Stack.Screen name="vehicle-reading" options={{ presentation: "modal" }} />
        <Stack.Screen name="vehicle-photo" options={{ presentation: "modal" }} />
      </Stack>
      <ShareHandler />
      <HealthAutoSync />
      <ReminderScheduler />
    </SessionContext.Provider>
  );
}
