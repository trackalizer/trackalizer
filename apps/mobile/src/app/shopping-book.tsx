import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseMoney, shoppingBookingText } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Button, Card, CheckRow, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { SHOPPING_QUERY } from "./(tabs)/shopping.tsx";

/** Checked items bought for one person → one purchase on their ledger, amount from the receipt. */
export default function ShoppingBookScreen() {
  const insets = useSafeAreaInsets();
  const { ledgerId } = useLocalSearchParams<{ ledgerId: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const k = t.shopping;
  const c = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping });
  const ledgers = useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers });
  const ledger = ledgers.data?.find((l) => l.id === ledgerId);
  const items = (list.data?.items ?? []).filter((i) => i.checkedAt && i.ledgerId === ledgerId && i.ledgerMine && !i.booked);
  const [unchosen, setUnchosen] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const chosen = items.filter((i) => !unchosen.includes(i.id));
  const text = description ?? shoppingBookingText(chosen.map((i) => i.name));
  const book = useMutation({
    mutationFn: (cents: number) => api.bookShopping({ ledgerId, itemIds: chosen.map((i) => i.id), amount: cents, date, description: text }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SHOPPING_QUERY });
      void queryClient.invalidateQueries({ queryKey: LEDGERS_QUERY });
      router.back();
    },
  });

  if (!ledger || !list.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {list.error || ledgers.error ? <ErrorText>{errorText(t, list.error ?? ledgers.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const submit = () => {
    const cents = parseMoney(amount);
    const ok = !!cents && cents > 0;
    setInvalid(!ok);
    if (ok && chosen.length) book.mutate(cents);
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: k.bookTitle(ledger.name) }} />
      <Card style={{ gap: 4 }}>
        <Label>{k.bookItems}</Label>
        {items.map((i) => (
          <CheckRow key={i.id} checked={!unchosen.includes(i.id)} onToggle={() => setUnchosen(unchosen.includes(i.id) ? unchosen.filter((x) => x !== i.id) : [...unchosen, i.id])}>
            <Text style={{ color: c.text, fontSize: 15 }}>{i.quantity ? `${i.name} (${i.quantity})` : i.name}</Text>
          </CheckRow>
        ))}
      </Card>
      <Card style={{ gap: 8 }}>
        <Label>{k.bookAmount(ledger.name)}</Label>
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoFocus accessibilityLabel={k.bookAmount(ledger.name)} />
        {invalid && <ErrorText>{t.ledgers.invalidAmount}</ErrorText>}
        <DateTimeField mode="date" value={date} onChange={setDate} label={k.date} />
        <Label>{k.description}</Label>
        <Input value={text} onChangeText={setDescription} maxLength={300} accessibilityLabel={k.description} />
        <Muted style={{ fontSize: 12 }}>{k.bookHint(ledger.name)}</Muted>
      </Card>
      {book.error && <ErrorText>{errorText(t, book.error)}</ErrorText>}
      <Button title={k.bookButton} icon="check" onPress={submit} busy={book.isPending} disabled={chosen.length === 0} />
    </ScrollView>
  );
}
