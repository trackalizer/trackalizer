import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { moneyInputValue, parseMoney, suggestRuleText, type BudgetAccountDto, type BudgetBookingDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BUDGET_QUERY, money, useCategories } from "../components/budget/categories.ts";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, CheckRow, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** A booking: assign category or transfer (imported ones), or a new one booked by hand (cash). */
export default function BudgetBookingScreen() {
  const { id, month, filter } = useLocalSearchParams<{ id?: string; month: string; filter?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const bookings = useQuery({
    queryKey: [...BUDGET_QUERY, "bookings", month, filter ?? "all"],
    queryFn: () => api.budgetBookings({ month, categoryId: filter === "none" ? "none" : undefined }),
    enabled: !!id,
  });
  const accounts = useQuery({ queryKey: [...BUDGET_QUERY, "accounts"], queryFn: api.budgetAccounts });
  const booking = id ? bookings.data?.find((b) => b.id === id) : null;
  if (!accounts.data || (id && !booking)) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {(accounts.error ?? bookings.error) ? <ErrorText>{errorText(t, accounts.error ?? bookings.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  return <BookingForm booking={booking ?? null} accounts={accounts.data} />;
}

const signedInput = (cents: number, locale: string) => `${cents < 0 ? "-" : ""}${moneyInputValue(cents, locale)}`;

function BookingForm({ booking, accounts }: { booking: BudgetBookingDto | null; accounts: BudgetAccountDto[] }) {
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const { t, locale } = useI18n();
  const b = t.budget;
  const c = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const active = accounts.filter((a) => !a.archived);
  const [accountId, setAccountId] = useState(booking?.accountId ?? active.find((a) => a.kind === "cash")?.id ?? active[0]?.id ?? "");
  const [date, setDate] = useState(booking?.date ?? today());
  const [amount, setAmount] = useState(booking ? signedInput(booking.amount, locale) : "-");
  const [counterparty, setCounterparty] = useState(booking?.counterparty ?? "");
  const [purpose, setPurpose] = useState(booking?.purpose ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(booking?.categoryId ?? null);
  const [transfer, setTransfer] = useState(booking?.transfer ?? false);
  const [note, setNote] = useState(booking?.note ?? "");
  const [remember, setRemember] = useState(false);
  const [ruleText, setRuleText] = useState(booking ? suggestRuleText(booking) : "");
  const [openTop, setOpenTop] = useState<string | null>(categories.tops.find((top) => top.id === categoryId || categories.children(top.id).some((x) => x.id === categoryId))?.id ?? null);
  const imported = !!booking?.importId;
  const split = !!booking?.splits.length;
  const offerRule = (!booking || (!booking.categoryId && !booking.transfer && !split) || booking.categorySource === "rule") && (!!categoryId || transfer);
  const cents = parseMoney(amount);

  const finish = () => {
    void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY });
    router.back();
  };
  const save = useMutation({
    mutationFn: async () => {
      const category = split ? { note } : { categoryId: transfer ? null : categoryId, transfer, note };
      if (booking) await api.updateBudgetBooking(booking.id, imported ? category : { ...category, date, amount: cents!, counterparty, purpose });
      else await api.createBudgetBooking({ accountId, date, amount: cents!, counterparty, purpose, categoryId: transfer ? null : categoryId, transfer, note, splits: [] });
      const text = ruleText.trim() || suggestRuleText({ counterparty, purpose });
      if (remember && offerRule && text.length >= 2) {
        await api.createBudgetRule({ text, direction: (cents ?? 0) < 0 ? "out" : "in", accountId: null, categoryId: transfer ? null : categoryId, transfer });
      }
    },
    onSuccess: finish,
  });
  const remove = useMutation({ mutationFn: () => api.deleteBudgetBooking(booking!.id), onSuccess: finish });
  const valid = cents !== null && cents !== 0 && !!accountId;

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: booking ? b.booking : b.add }} />
      {imported ? (
        <Card style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{booking.counterparty || "–"}</Text>
            <Text style={{ color: booking.amount > 0 ? c.brand : c.text, fontWeight: "600" }}>{money(locale, booking.amount)}</Text>
          </View>
          {!!booking.purpose && <Text style={{ color: c.text }}>{booking.purpose}</Text>}
          <Muted style={{ fontSize: 12 }}>
            {new Date(`${booking.date}T12:00:00`).toLocaleDateString(locale)} · {accounts.find((a) => a.id === booking.accountId)?.name}
          </Muted>
          <Muted style={{ fontSize: 12 }}>{b.imported}</Muted>
        </Card>
      ) : (
        <Card style={{ gap: 8 }}>
          {!booking && active.length > 1 && (
            <>
              <Label>{b.account}</Label>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {active.map((a) => (
                  <Chip key={a.id} label={a.name} selected={a.id === accountId} onPress={() => setAccountId(a.id)} />
                ))}
              </View>
            </>
          )}
          <Label>{b.amount}</Label>
          <Input value={amount} onChangeText={setAmount} keyboardType="numbers-and-punctuation" autoFocus={!booking} accessibilityLabel={b.amount} />
          <Muted style={{ fontSize: 12 }}>{b.amountHint}</Muted>
          <DateTimeField mode="date" value={date} onChange={setDate} label={b.date} />
          <Label>{b.counterparty}</Label>
          <Input
            value={counterparty}
            onChangeText={(v) => {
              setCounterparty(v);
              setRuleText(suggestRuleText({ counterparty: v, purpose }));
            }}
            maxLength={200}
          />
          <Label>{b.purpose}</Label>
          <Input value={purpose} onChangeText={setPurpose} maxLength={500} />
        </Card>
      )}
      {!!booking?.receipts.length && (
        <Card style={{ gap: 2 }}>
          <Muted>{b.paidReceipts}</Muted>
          {booking.receipts.map((r) => (
            <Text key={r.id} style={{ color: c.text }} numberOfLines={1}>
              {r.shopName || "?"} · {new Date(`${r.date}T12:00:00`).toLocaleDateString(locale)} · {money(locale, -r.total)}
            </Text>
          ))}
        </Card>
      )}
      {!!booking?.fuelStops.length && (
        <Card style={{ gap: 2 }}>
          <Muted>{b.paidFuel}</Muted>
          {booking.fuelStops.map((f) => (
            <Text key={f.id} style={{ color: c.text }} numberOfLines={1}>
              {f.vehicleName} · {new Date(`${f.date}T12:00:00`).toLocaleDateString(locale)}
              {f.quantity !== null ? ` · ${f.quantity.toLocaleString(locale)} ${f.kind === "charging" ? "kWh" : "l"}` : ""}
            </Text>
          ))}
        </Card>
      )}
      {split ? (
        <Card>
          <Muted>{b.split(booking!.splits.length)}</Muted>
          {booking!.splits.map((s, i) => (
            <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>{s.transfer ? b.transferShort : (categories.label(s.categoryId) ?? b.uncategorisedShort)}{s.note ? ` · ${s.note}` : ""}</Text>
              <Text style={{ color: c.text }}>{money(locale, s.amount)}</Text>
            </View>
          ))}
        </Card>
      ) : (
        <Card style={{ gap: 8 }}>
          <CheckRow checked={transfer} onToggle={() => setTransfer(!transfer)}>
            <Text style={{ color: c.text, flex: 1 }}>{b.transfer}</Text>
          </CheckRow>
          {!transfer && (
            <>
              <Label>
                {b.category}: {categories.label(categoryId) ?? b.none}
              </Label>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {categories.tops.map((top) => (
                  <Chip
                    key={top.id}
                    label={categories.name(top)}
                    selected={openTop === top.id || categoryId === top.id}
                    onPress={() => {
                      setOpenTop(openTop === top.id ? null : top.id);
                      if (!categories.children(top.id).length) setCategoryId(top.id);
                    }}
                  />
                ))}
              </View>
              {openTop && categories.children(openTop).length > 0 && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 6, borderTopWidth: 1, borderColor: c.border }}>
                  {[categories.tops.find((x) => x.id === openTop)!, ...categories.children(openTop)].map((x) => (
                    <Chip key={x.id} label={x.parentId ? categories.name(x) : `${categories.name(x)} (${b.all})`} selected={categoryId === x.id} onPress={() => setCategoryId(categoryId === x.id ? null : x.id)} />
                  ))}
                </View>
              )}
            </>
          )}
          {offerRule && (
            <>
              <CheckRow checked={remember} onToggle={() => setRemember(!remember)}>
                <Text style={{ color: c.text, flex: 1 }}>{b.remember}</Text>
              </CheckRow>
              {remember && (
                <>
                  <Muted style={{ fontSize: 12 }}>{b.rememberHint}</Muted>
                  <Input value={ruleText} onChangeText={setRuleText} maxLength={100} />
                </>
              )}
            </>
          )}
        </Card>
      )}
      <Card style={{ gap: 4 }}>
        <Label>{b.note}</Label>
        <Input value={note} onChangeText={setNote} maxLength={1000} />
      </Card>
      {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
      <Button title={t.common.save} icon="check" onPress={() => valid && save.mutate()} disabled={!valid} busy={save.isPending} />
      {booking && (
        <Button
          title={b.delete}
          icon="delete-outline"
          variant="secondary"
          busy={remove.isPending}
          onPress={() =>
            Alert.alert(imported ? b.confirmDeleteImported : b.confirmDelete, undefined, [
              { text: t.common.cancel, style: "cancel" },
              { text: b.delete, style: "destructive", onPress: () => remove.mutate() },
            ])
          }
        />
      )}
    </ScrollView>
  );
}
