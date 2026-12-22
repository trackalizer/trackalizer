import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LEDGER_ENTRY_KINDS, LEDGER_KIND_SIGN, moneyInputValue, parseMoney, type LedgerEntryKind } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Button, Card, ErrorText, Input, Label, Muted, Segmented } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Add a booking to an account, or with `entryId` edit or delete one. */
export default function LedgerEntryScreen() {
  const { ledgerId, entryId } = useLocalSearchParams<{ ledgerId: string; entryId?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const ledger = useQuery({ queryKey: [...LEDGERS_QUERY, ledgerId], queryFn: () => api.ledger(ledgerId) });
  if (!ledger.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {ledger.error ? <ErrorText>{errorText(t, ledger.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const entry = entryId ? ledger.data.entries.find((e) => e.id === entryId) ?? null : null;
  return <EntryForm ledgerId={ledgerId} name={ledger.data.name} currency={ledger.data.currency} entry={entry} />;
}

function EntryForm({
  ledgerId,
  name,
  currency,
  entry,
}: {
  ledgerId: string;
  name: string;
  currency: string;
  entry: { id: string; date: string; kind: LedgerEntryKind; description: string; amount: number } | null;
}) {
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const { t, locale } = useI18n();
  const k = t.ledgers;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(entry?.date ?? today());
  const [kind, setKind] = useState<LedgerEntryKind>(entry?.kind ?? "purchase");
  const [sign, setSign] = useState<"1" | "-1">(entry ? (entry.amount > 0 ? "1" : "-1") : String(LEDGER_KIND_SIGN.purchase) as "1" | "-1");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [amount, setAmount] = useState(entry ? moneyInputValue(entry.amount, locale) : "");
  const [invalid, setInvalid] = useState(false);
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: LEDGERS_QUERY });
    router.back();
  };
  const save = useMutation({
    mutationFn: (cents: number) => {
      const input = { date, kind, description, amount: Number(sign) * Math.abs(cents) };
      return entry ? api.updateLedgerEntry(ledgerId, entry.id, input) : api.createLedgerEntry(ledgerId, input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteLedgerEntry(ledgerId, entry!.id), onSuccess: done });

  const submit = () => {
    const cents = parseMoney(amount);
    setInvalid(!cents);
    if (cents) save.mutate(cents);
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: entry ? k.editEntry : `${k.addEntry} · ${name}` }} />
      <Card style={{ gap: 8 }}>
        <Label>{k.kind}</Label>
        <Segmented
          value={kind}
          stretch
          options={LEDGER_ENTRY_KINDS.map((x) => ({ value: x, label: k.kinds[x] }))}
          onChange={(x) => {
            setKind(x);
            setSign(String(LEDGER_KIND_SIGN[x]) as "1" | "-1");
          }}
        />
        <Label>{`${k.amount} (${currency})`}</Label>
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel={k.amount} autoFocus={!entry} />
        {invalid && <ErrorText>{k.invalidAmount}</ErrorText>}
        <Label>{k.description}</Label>
        <Input value={description} onChangeText={setDescription} maxLength={300} placeholder={k.descriptionPlaceholder[kind]} accessibilityLabel={k.description} />
        <DateTimeField mode="date" value={date} onChange={setDate} label={k.date} />
        <Label>{k.direction}</Label>
        <Segmented value={sign} stretch options={[{ value: "1", label: name }, { value: "-1", label: k.forMe }]} onChange={setSign} />
        <Muted style={{ fontSize: 12 }}>{k.directionHint(name)}</Muted>
      </Card>
      {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
      <Button title={t.common.save} icon="check" onPress={submit} busy={save.isPending} />
      {entry && (
        <Button
          title={k.deleteEntry}
          icon="delete-outline"
          variant="secondary"
          busy={remove.isPending}
          onPress={() =>
            Alert.alert(k.confirmDeleteEntry, undefined, [
              { text: t.common.cancel, style: "cancel" },
              { text: k.deleteEntry, style: "destructive", onPress: () => remove.mutate() },
            ])
          }
        />
      )}
    </ScrollView>
  );
}
