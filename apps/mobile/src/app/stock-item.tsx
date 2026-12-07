import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dailyUseInUnit, dailyUseToPacks, formatMoney, parseMoney, stockReorderDue, stockTakeText, type StockItemDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Button, Card, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, parseDecimal, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { STOCK_QUERY } from "./stock.tsx";

const fine = (locale: string, value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(value);

/** One stock item: take packs (for a person or used up), count again, history. */
export default function StockItemScreen() {
  const { id, ledgerId: fixed } = useLocalSearchParams<{ id: string; ledgerId?: string }>();
  const { t, locale } = useI18n();
  const k = t.stock;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const item = useQuery({ queryKey: [...STOCK_QUERY, id], queryFn: () => api.stockItem(id) });
  const ledgers = (useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers }).data ?? []).filter((l) => !l.archived);
  const [count, setCount] = useState("1");
  const [ledgerId, setLedgerId] = useState<string | null>(fixed ?? null);
  const [amount, setAmount] = useState("");
  const [recount, setRecount] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [min, setMin] = useState<string | null>(null);
  const [listName, setListName] = useState<string | null>(null);
  const [daily, setDaily] = useState<string | null>(null);
  const [reorder, setReorder] = useState<string | null>(null);
  const [settingsInvalid, setSettingsInvalid] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: STOCK_QUERY });
    void queryClient.invalidateQueries({ queryKey: LEDGERS_QUERY });
  };
  const person = ledgers.find((l) => l.id === ledgerId);
  const n = parseDecimal(count);
  const estimate = item.data?.packPrice != null && n ? Math.round(item.data.packPrice * n) : null;
  const take = useMutation({
    mutationFn: (input: { count: number; amount: number | null }) =>
      api.takeStock(id, { count: input.count, date: today(), ledgerId, amount: input.amount, description: stockTakeText(input.count, item.data!.name, k.bookingPrefix) }),
    onSuccess: (res) => {
      refresh();
      if (fixed) router.back();
      else {
        setAmount("");
        const booked = res.amount !== null && person ? t.receipts.booked(person.name, formatMoney(res.amount, "EUR", locale)) : null;
        setNotice([booked, res.listed ? k.listed : null].filter(Boolean).join(" ") || null);
      }
    },
  });
  const count2 = useMutation({
    mutationFn: (quantity: number) => api.countStock(id, { quantity, date: today() }),
    onSuccess: () => {
      setRecount("");
      refresh();
    },
  });
  const settings = useMutation({
    mutationFn: (input: { minQuantity: number | null; listName: string; dailyUse: number | null; reorderDays: number | null }) => api.stockSettings(id, input),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteStock(id),
    onSuccess: () => {
      refresh();
      router.back();
    },
  });

  if (!item.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {item.error ? <ErrorText>{errorText(t, item.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const s = item.data;
  // Daily use is entered per unit of the package when its size is known, else in packs
  const unit = s.packageAmount ? t.receipts.units[s.unit] : k.packsUnit;
  const dailyShown = daily ?? (s.dailyUse !== null ? fine(locale, dailyUseInUnit(s, s.dailyUse)) : "");
  const reorderShown = reorder ?? (s.reorderDays !== null ? String(s.reorderDays) : "");
  const outlook = outlookText(s, unit, locale, k);
  const submit = () => {
    const cents = amount.trim() ? parseMoney(amount) : null;
    const ok = !!n && n > 0 && (!amount.trim() || (cents !== null && cents > 0)) && (!ledgerId || estimate !== null || cents !== null);
    setInvalid(!ok);
    if (ok) take.mutate({ count: n!, amount: cents });
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: s.name }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={{ color: s.quantity <= 0 ? c.danger : c.text, fontSize: 26, fontWeight: "600" }}>{k.packs(formatAmount(locale, s.quantity))}</Text>
          {outlook && (
            <Muted>
              <Text style={stockReorderDue(s) ? { color: "#b45309", fontWeight: "600" } : undefined}>{outlook.lasts}</Text>
              {` · ${outlook.use}`}
            </Muted>
          )}
        </View>
        {notice && <Text style={{ color: c.brand }}>{notice}</Text>}
        <Card style={{ gap: 8 }}>
          <Label>{k.take}</Label>
          <Input value={count} onChangeText={setCount} keyboardType="decimal-pad" accessibilityLabel={k.count} />
          {!fixed && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Chip label={k.myself} selected={!ledgerId} onPress={() => setLedgerId(null)} />
              {ledgers.map((l) => (
                <Chip key={l.id} label={l.name} selected={ledgerId === l.id} color="#b45309" onPress={() => setLedgerId(l.id)} />
              ))}
            </View>
          )}
          {person && (
            <>
              <Label>{k.amount}</Label>
              <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={estimate !== null ? formatMoney(estimate, "EUR", locale) : ""} />
              <Muted style={{ fontSize: 12 }}>{estimate !== null ? k.amountHint(person.name) : k.amountNeeded}</Muted>
            </>
          )}
          {invalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
          {take.error && <ErrorText>{errorText(t, take.error)}</ErrorText>}
          <Button title={person ? k.takeFor(person.name) : k.useUp} icon="remove-circle-outline" onPress={submit} busy={take.isPending} />
        </Card>
        {!fixed && (
          <>
            <Card style={{ gap: 8 }}>
              <Label>{k.recount}</Label>
              <Input value={recount} onChangeText={setRecount} keyboardType="decimal-pad" />
              {count2.error && <ErrorText>{errorText(t, count2.error)}</ErrorText>}
              <Button
                title={t.common.save}
                icon="check"
                variant="secondary"
                busy={count2.isPending}
                disabled={parseDecimal(recount) === null}
                onPress={() => count2.mutate(parseDecimal(recount)!)}
              />
            </Card>
            <Card style={{ gap: 8 }}>
              <Label>{k.minimumPacks}</Label>
              <Input
                value={min ?? (s.minQuantity !== null ? formatAmount(locale, s.minQuantity) : "")}
                onChangeText={setMin}
                keyboardType="decimal-pad"
              />
              <Label>{k.listName}</Label>
              <Input value={listName ?? s.listName ?? ""} onChangeText={setListName} placeholder={s.name} maxLength={100} />
              <Muted style={{ fontSize: 12 }}>{k.minimumHint}</Muted>
              <Label>{k.dailyUse(unit)}</Label>
              <Input value={dailyShown} onChangeText={setDaily} keyboardType="decimal-pad" />
              <Label>{k.reorderDays}</Label>
              <Input value={reorderShown} onChangeText={setReorder} keyboardType="number-pad" />
              <Muted style={{ fontSize: 12 }}>{`${k.dailyUseHint} ${k.reorderHint}`}</Muted>
              {settingsInvalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
              {settings.error && <ErrorText>{errorText(t, settings.error)}</ErrorText>}
              <Button
                title={settings.isSuccess && min === null && listName === null && daily === null && reorder === null ? k.saved : t.common.save}
                icon="check"
                variant="secondary"
                busy={settings.isPending}
                onPress={() => {
                  const value = min ?? (s.minQuantity !== null ? String(s.minQuantity) : "");
                  const d = dailyShown.trim() ? parseDecimal(dailyShown) : null;
                  const r = reorderShown.trim() ? Number(reorderShown.trim()) : null;
                  const ok = (!dailyShown.trim() || (d !== null && d > 0)) && (r === null || (Number.isInteger(r) && r >= 1 && r <= 365));
                  setSettingsInvalid(!ok);
                  if (!ok) return;
                  settings.mutate({
                    minQuantity: value.trim() ? parseDecimal(value) : null,
                    listName: listName ?? s.listName ?? "",
                    dailyUse: d !== null ? dailyUseToPacks(s, d) : null,
                    reorderDays: r,
                  });
                  setMin(null);
                  setListName(null);
                  setDaily(null);
                  setReorder(null);
                }}
              />
            </Card>
            {s.moves.length > 0 && (
              <Card style={{ gap: 4 }}>
                <Label>{k.history}</Label>
                {s.moves.map((m) => (
                  <View key={m.id} style={{ flexDirection: "row", gap: 8 }}>
                    <Muted style={{ width: 84 }}>{new Date(`${m.date}T12:00:00`).toLocaleDateString(locale)}</Muted>
                    <Text style={{ color: c.text, flex: 1 }}>{k.kinds[m.kind]}</Text>
                    <Text style={{ color: m.change < 0 ? c.danger : c.brand }}>{`${m.change > 0 ? "+" : ""}${formatAmount(locale, m.change)}`}</Text>
                  </View>
                ))}
              </Card>
            )}
            <Button
              title={k.remove}
              icon="delete"
              variant="ghost"
              busy={remove.isPending}
              style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
              onPress={() =>
                Alert.alert(k.confirmRemove(s.name), undefined, [
                  { text: t.common.cancel, style: "cancel" },
                  { text: t.day.delete, style: "destructive", onPress: () => remove.mutate() },
                ])
              }
            />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** "lasts 30 days, until 11.12." and the use per day, or null without a known use. */
function outlookText(s: StockItemDto, unit: string, locale: string, k: ReturnType<typeof useI18n>["t"]["stock"]) {
  if (s.usePerDay === null || s.daysLeft === null || s.runsOut === null) return null;
  const amount = `${fine(locale, dailyUseInUnit(s, s.usePerDay))} ${unit}`;
  return {
    lasts: k.lasts(s.daysLeft, new Date(`${s.runsOut}T12:00:00`).toLocaleDateString(locale)),
    use: s.useSource === "fixed" ? k.useFixed(amount) : k.useMeasured(amount),
  };
}
