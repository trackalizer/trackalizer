import { useState } from "react";
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, Switch, Text, View } from "react-native";
import Constants from "expo-constants";
import { updatesOriginMismatch } from "@trackalizer/shared";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "../i18n/index.ts";
import { clearSignInData, makeAuthClient, signInWithPasskey, type AuthClient } from "../lib/auth.ts";
import { loadServerUrl, normalizeServerUrl, saveServerUrl } from "../lib/server.ts";
import { keepsSignInData } from "../lib/serverSwitch.ts";
import { useTheme } from "../lib/theme.ts";
import { Button, Card, ErrorText, Input, Label, Muted } from "./ui.tsx";

/** Second step of a password sign-in with two-factor authentication. */
interface CodeStep {
  client: AuthClient;
  url: string;
  kind: "totp" | "backup";
}

/**
 * Server address, then email and password (with an authenticator or backup code when the account
 * uses two-factor sign-in) or a passkey of the server's domain; on success the server is remembered.
 */
export function LoginScreen({ initialServer, onSignedIn }: { initialServer: string | null; onSignedIn: (server: string) => void }) {
  const { t } = useI18n();
  const l = t.login;
  const c = useTheme();
  const [server, setServer] = useState(initialServer?.replace(/^https:\/\//, "") ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<CodeStep | null>(null);
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"password" | "passkey" | "code" | null>(null);
  const insets = useSafeAreaInsets();

  /**
   * The APK loads code updates from the server it was built for. Signing in to another server
   * needs a confirmation, since the update server can run code in the app. No check without updates.
   */
  const confirmUpdateOrigin = (url: string) => {
    const updatesUrl = Constants.expoConfig?.updates?.url;
    if (!updatesOriginMismatch(updatesUrl, url)) return Promise.resolve(true);
    let updates = updatesUrl!;
    try {
      updates = new URL(updates).host;
    } catch {}
    return new Promise<boolean>((resolve) =>
      Alert.alert(
        l.updateOriginTitle,
        l.updateOrigin(updates, new URL(url).host),
        [
          { text: t.common.cancel, style: "cancel", onPress: () => resolve(false) },
          { text: l.updateOriginContinue, style: "destructive", onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
  };

  /** A client for `url`; the cookie of another server stored before is dropped first. */
  const clientFor = async (url: string) => {
    if (!keepsSignInData(await loadServerUrl(), url)) await clearSignInData();
    return makeAuthClient(url);
  };

  const done = async (url: string) => {
    await saveServerUrl(url);
    onSignedIn(url);
  };

  async function submit() {
    setError(null);
    const url = normalizeServerUrl(server);
    if (!url) return setError(l.serverInvalid);
    if (!(await confirmUpdateOrigin(url))) return;
    setBusy("password");
    try {
      const client = await clientFor(url);
      const { data, error: authError } = await client.signIn.email({ email: email.trim(), password });
      if (authError) return setError(authError.status === 401 ? l.failed : authError.status === 403 ? l.banned : (authError.message ?? t.errors.generic));
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        setPassword("");
        return setStep({ client, url, kind: "totp" });
      }
      await done(url);
    } catch {
      setError(l.unreachable);
    } finally {
      setBusy(null);
    }
  }

  async function passkey() {
    setError(null);
    const url = normalizeServerUrl(server);
    if (!url) return setError(l.serverInvalid);
    if (!(await confirmUpdateOrigin(url))) return;
    setBusy("passkey");
    try {
      const result = await signInWithPasskey(await clientFor(url), url);
      if (result.error === "cancelled") return;
      if (result.error) return setError(result.error === "unsupported" ? l.passkeyUnsupported : l.passkeyFailed);
      await done(url);
    } catch {
      setError(l.passkeyFailed);
    } finally {
      setBusy(null);
    }
  }

  async function verify() {
    if (!step) return;
    setError(null);
    setBusy("code");
    try {
      const input = { code: code.trim(), trustDevice: trust };
      const { error: codeError } =
        step.kind === "backup" ? await step.client.twoFactor.verifyBackupCode(input) : await step.client.twoFactor.verifyTotp(input);
      if (codeError) {
        const expired = codeError.code === "INVALID_TWO_FACTOR_COOKIE";
        if (expired) setStep(null);
        return setError(expired ? l.codeExpired : codeError.code === "ACCOUNT_TEMPORARILY_LOCKED" ? l.codeLocked : l.codeWrong);
      }
      await done(step.url);
    } catch {
      setError(l.unreachable);
    } finally {
      setBusy(null);
    }
  }

  const link = (label: string, onPress: () => void) => (
    <Pressable onPress={onPress} hitSlop={8} style={{ alignSelf: "center", paddingVertical: 4 }}>
      <Text style={{ color: c.muted }}>{label}</Text>
    </Pressable>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 20, paddingTop: 20 + insets.top, paddingBottom: 20 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
      >
        <Card>
          <Text style={{ color: c.text, fontSize: 22, fontWeight: "700" }}>Trackalizer</Text>
          {step ? (
            <>
              <Text style={{ color: c.text, fontWeight: "600" }}>{l.codeTitle}</Text>
              <Muted>{step.kind === "totp" ? l.codeHint : l.backupHint}</Muted>
              <View>
                <Label>{step.kind === "totp" ? l.code : l.backupCode}</Label>
                <Input
                  value={code}
                  onChangeText={(v) => setCode(step.kind === "totp" ? v.replace(/\D/g, "").slice(0, 6) : v)}
                  keyboardType={step.kind === "totp" ? "number-pad" : "default"}
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  autoCapitalize="none"
                  autoFocus
                  onSubmitEditing={verify}
                />
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Switch value={trust} onValueChange={setTrust} trackColor={{ true: c.brand }} />
                <Text style={{ color: c.text, flex: 1 }}>{l.trust}</Text>
              </View>
              <ErrorText>{error}</ErrorText>
              <Button
                title={l.submit}
                icon="login"
                onPress={verify}
                busy={busy === "code"}
                disabled={step.kind === "totp" ? code.length !== 6 : !code.trim()}
              />
              {link(step.kind === "totp" ? l.useBackup : l.useApp, () => {
                setCode("");
                setError(null);
                setStep({ ...step, kind: step.kind === "totp" ? "backup" : "totp" });
              })}
              {link(l.back, () => {
                setCode("");
                setError(null);
                setStep(null);
              })}
            </>
          ) : (
            <>
              <Muted>{l.intro}</Muted>
              <View>
                <Label>{l.server}</Label>
                <Input
                  value={server}
                  onChangeText={setServer}
                  placeholder={l.serverPlaceholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
              </View>
              <View>
                <Label>{l.email}</Label>
                <Input
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="username"
                />
              </View>
              <View>
                <Label>{l.password}</Label>
                <Input
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="current-password"
                  textContentType="password"
                  onSubmitEditing={submit}
                />
              </View>
              <ErrorText>{error}</ErrorText>
              <Button title={l.submit} icon="login" onPress={submit} busy={busy === "password"} disabled={!server || !email || !password || busy !== null} />
              <Button
                title={l.passkey}
                icon="fingerprint"
                variant="secondary"
                onPress={passkey}
                busy={busy === "passkey"}
                disabled={!server || busy !== null}
              />
            </>
          )}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
