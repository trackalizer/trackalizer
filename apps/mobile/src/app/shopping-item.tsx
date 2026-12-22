import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LedgerDto, ShopDto, ShoppingItemDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { SHOPPING_QUERY } from "./(tabs)/shopping.tsx";

/** Edit or delete one item of the shopping list. */
export default function ShoppingItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const list = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping });
  const item = list.data?.items.find((i) => i.id === id);
  const ledgers = useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers });
  if (!item) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {list.error ? <ErrorText>{errorText(t, list.error)}</ErrorText> : list.isPending ? <ActivityIndicator color={c.brand} /> : <Muted>{t.errors.not_found}</Muted>}
      </View>
    );
  }
  return <ItemForm item={item} shops={list.data!.shops} ledgers={(ledgers.data ?? []).filter((l) => !l.archived)} />;
}

function ItemForm({ item, shops, ledgers }: { item: ShoppingItemDto; shops: ShopDto[]; ledgers: LedgerDto[] }) {
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const { t } = useI18n();
  const k = t.shopping;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity);
  const [note, setNote] = useState(item.note);
  const [shopIds, setShopIds] = useState(item.shopIds);
  const [ledgerId, setLedgerId] = useState(item.ledgerId);
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: SHOPPING_QUERY });
    void queryClient.invalidateQueries({ queryKey: ["shopping-suggestions"] });
    router.back();
  };
  const save = useMutation({ mutationFn: () => api.updateShoppingItem(item.id, { name, quantity, note, shopIds, ledgerId }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.deleteShoppingItem(item.id), onSuccess: done });

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: k.edit }} />
      <Card style={{ gap: 8 }}>
        <Label>{k.name}</Label>
        <Input value={name} onChangeText={setName} maxLength={100} accessibilityLabel={k.name} />
        <Label>{k.quantity}</Label>
        <Input value={quantity} onChangeText={setQuantity} maxLength={50} accessibilityLabel={k.quantity} />
        <Label>{k.note}</Label>
        <Input value={note} onChangeText={setNote} maxLength={300} accessibilityLabel={k.note} />
        {shops.length > 0 && (
          <>
            <Label>{k.shops}</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {shops.map((s) => (
                <Chip
                  key={s.id}
                  label={s.name}
                  selected={shopIds.includes(s.id)}
                  onPress={() => setShopIds(shopIds.includes(s.id) ? shopIds.filter((x) => x !== s.id) : [...shopIds, s.id])}
                />
              ))}
            </View>
            <Muted style={{ fontSize: 12 }}>{k.shopsHint}</Muted>
          </>
        )}
        {(ledgers.length > 0 || (item.ledgerId && !item.ledgerMine)) && (
          <>
            <Label>{k.forPerson}</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {item.ledgerId && !item.ledgerMine && <Chip label={item.ledgerName ?? "?"} selected={ledgerId === item.ledgerId} color="#b45309" onPress={() => !item.booked && setLedgerId(ledgerId === item.ledgerId ? null : item.ledgerId)} />}
              {ledgers.map((l) => (
                <Chip key={l.id} label={l.name} selected={ledgerId === l.id} color="#b45309" onPress={() => !item.booked && setLedgerId(ledgerId === l.id ? null : l.id)} />
              ))}
            </View>
          </>
        )}
      </Card>
      {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
      <Button title={t.common.save} icon="check" onPress={() => save.mutate()} busy={save.isPending} disabled={!name.trim()} />
      <Button title={k.deleteItem} icon="delete-outline" variant="secondary" onPress={() => remove.mutate()} busy={remove.isPending} />
    </ScrollView>
  );
}
