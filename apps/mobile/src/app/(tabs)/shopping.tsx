import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { inShop, type LedgerDto, type ShopDto, type ShoppingItemDto, type ShoppingListDto, type ShoppingSuggestionDto } from "@trackalizer/shared";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { LEDGERS_QUERY } from "../../components/ledgers/BalanceText.tsx";
import { Button, Card, Chip, ErrorText, Icon, Input, Muted } from "../../components/ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

export const SHOPPING_QUERY = ["shopping"] as const;

/** Shopping list in the shop: filter by shop, tick off with one tap, add with suggestions. */
export default function ShoppingScreen() {
  const { t } = useI18n();
  const k = t.shopping;
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Someone else may be shopping or adding at the same time: reload every few seconds
  const list = useQuery({ queryKey: SHOPPING_QUERY, queryFn: api.shopping, refetchInterval: 10_000 });
  const [filter, setFilter] = useState<string | null>(null);
  const ledgerList = useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers });
  const ledgers = (ledgerList.data ?? []).filter((l) => !l.archived);
  const shops = list.data?.shops ?? [];
  const shopId = filter && shops.some((s) => s.id === filter) ? filter : null;
  const items = (list.data?.items ?? []).filter((i) => inShop(i, shopId));
  const open = items.filter((i) => !i.checkedAt);
  const done = items.filter((i) => i.checkedAt);
  const toBook = ledgers
    .map((l) => ({ ledger: l, count: (list.data?.items ?? []).filter((i) => i.checkedAt && i.ledgerId === l.id && i.ledgerMine && !i.booked).length }))
    .filter((x) => x.count > 0);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: SHOPPING_QUERY });
    void queryClient.invalidateQueries({ queryKey: ["shopping-suggestions"] });
  };
  const check = useMutation({
    mutationFn: ({ id, checked }: { id: string; checked: boolean }) => api.checkShoppingItem(id, checked),
    onMutate: ({ id, checked }) => {
      queryClient.setQueryData<ShoppingListDto>(SHOPPING_QUERY, (old) =>
        old && { ...old, items: old.items.map((i) => (i.id === id ? { ...i, checkedAt: checked ? new Date().toISOString() : null, checkedBy: null } : i)) },
      );
    },
    onSettled: refresh,
  });
  const clearDone = useMutation({ mutationFn: api.clearCheckedShoppingItems, onSuccess: refresh });
  const receipts = useQuery({ queryKey: ["receipts", "open"], queryFn: () => api.receipts("open") });

  const row = (i: ShoppingItemDto) => {
    const checked = !!i.checkedAt;
    const by = checked ? i.checkedBy && k.checkedBy(i.checkedBy) : i.addedBy && k.addedBy(i.addedBy);
    const shopNames = shopId ? [] : i.shopIds.map((id) => shops.find((s) => s.id === id)?.name).filter(Boolean);
    const person = i.ledgerName && `${k.forName(i.ledgerName)}${i.booked ? ` · ${k.booked}` : ""}`;
    return (
      <View key={i.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
          accessibilityLabel={checked ? k.uncheck : k.check}
          hitSlop={8}
          onPress={() => check.mutate({ id: i.id, checked: !checked })}
          style={{ paddingVertical: 6 }}
        >
          <Icon name={checked ? "check-box" : "check-box-outline-blank"} size={28} color={checked ? c.brand : c.muted} />
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: "/shopping-item", params: { id: i.id } })}>
          <Text style={{ color: checked ? c.muted : c.text, fontSize: 16, textDecorationLine: checked ? "line-through" : "none" }} numberOfLines={1}>
            {i.name}
            {i.quantity ? <Text style={{ color: c.muted, fontSize: 14 }}>{`  ${i.quantity}`}</Text> : null}
          </Text>
          {(i.note || by || shopNames.length > 0 || person) && (
            <Text style={{ fontSize: 12, color: c.muted }}>
              {person ? <Text style={{ color: "#b45309", fontWeight: "600" }}>{person}</Text> : null}
              {person && (i.note || by || shopNames.length > 0) ? " · " : ""}
              {[i.note, shopNames.join(", "), by].filter(Boolean).join(" · ")}
            </Text>
          )}
        </Pressable>
      </View>
    );
  };

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, gap: 12 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.isRefetching && !check.isPending} onRefresh={() => void list.refetch()} />}
    >
      {shops.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <Chip label={k.all} selected={!shopId} onPress={() => setFilter(null)} />
          {shops.map((s) => (
            <Chip key={s.id} label={s.name} selected={shopId === s.id} onPress={() => setFilter(s.id)} />
          ))}
        </ScrollView>
      )}
      <AddItem shops={shops} shopId={shopId} ledgers={ledgers} onAdded={refresh} />
      {toBook.map(({ ledger, count }) => (
        <Card key={ledger.id} style={{ gap: 8, borderColor: "#f59e0b" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name="account-balance-wallet" color="#b45309" />
            <Text style={{ color: c.text, flex: 1 }}>{k.bookBanner(ledger.name, count)}</Text>
          </View>
          <Button title={k.bookButton} icon="payments" onPress={() => router.push({ pathname: "/shopping-book", params: { ledgerId: ledger.id } })} />
        </Card>
      ))}
      {list.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : list.error ? (
        <ErrorText>{errorText(t, list.error)}</ErrorText>
      ) : (
        <>
          <Card style={{ gap: 0, paddingVertical: 6 }}>
            {open.length === 0 ? <Muted style={{ paddingVertical: 8 }}>{shopId ? k.emptyShop(shops.find((s) => s.id === shopId)!.name) : k.empty}</Muted> : open.map(row)}
          </Card>
          {done.length > 0 && (
            <Card style={{ gap: 0, paddingVertical: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
                <Muted style={{ flex: 1, fontWeight: "600" }}>{k.done(done.length)}</Muted>
                <Button title={k.clearDone} icon="remove-done" variant="ghost" busy={clearDone.isPending} onPress={() => clearDone.mutate()} />
              </View>
              {done.map(row)}
            </Card>
          )}
        </>
      )}
      <Pressable onPress={() => router.push("/receipts")} style={({ pressed }) => pressed && { opacity: 0.6 }}>
        <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name="receipt-long" color={c.brand} />
          <Text style={{ color: c.text, flex: 1, fontSize: 15 }}>{t.receipts.title}</Text>
          {(receipts.data?.length ?? 0) > 0 && <Text style={{ color: "#b45309" }}>{t.receipts.openReceipts(receipts.data!.length)}</Text>}
          <Icon name="chevron-right" color={c.muted} />
        </Card>
      </Pressable>
      <Pressable onPress={() => router.push("/stock")} style={({ pressed }) => pressed && { opacity: 0.6 }}>
        <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name="inventory-2" color={c.brand} />
          <Text style={{ color: c.text, flex: 1, fontSize: 15 }}>{t.stock.title}</Text>
          <Icon name="chevron-right" color={c.muted} />
        </Card>
      </Pressable>
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/shopping`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand }}>{k.manageShops}</Text>
      </Pressable>
    </ScrollView>
  );
}

/** Name and quantity; suggestions while typing, "often bought" while the field is empty. */
function AddItem({ shops, shopId, ledgers, onAdded }: { shops: ShopDto[]; shopId: string | null; ledgers: LedgerDto[]; onAdded: () => void }) {
  const { t } = useI18n();
  const k = t.shopping;
  const c = useTheme();
  const { api } = useSession();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [ledgerId, setLedgerId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setQuery(name.trim()), 150);
    return () => clearTimeout(id);
  }, [name]);
  const suggestions = useQuery({ queryKey: ["shopping-suggestions", query], queryFn: () => api.shoppingSuggestions(query) });
  const add = useMutation({
    mutationFn: api.addShoppingItem,
    onSuccess: (res) => {
      setNotice(res.existing ? k.alreadyOnList(res.item.name) : null);
      setName("");
      setQuantity("");
      onAdded();
    },
  });
  const fromSuggestion = (s: ShoppingSuggestionDto) =>
    add.mutate({ name: s.name, quantity: s.quantity, shopIds: s.shopIds.length || !shopId ? s.shopIds : [shopId], ledgerId: ledgerId ?? s.ledgerId });
  const submit = () => name.trim() && add.mutate({ name, quantity, shopIds: shopId ? [shopId] : [], ledgerId });
  const typed = query.length > 0;
  const list = (suggestions.data ?? []).slice(0, typed ? 6 : 12);
  const shopName = (id: string) => shops.find((s) => s.id === id)?.name;

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Input value={name} onChangeText={setName} placeholder={k.itemPlaceholder} accessibilityLabel={k.name} style={{ flex: 1 }} returnKeyType="done" onSubmitEditing={submit} maxLength={100} />
        <Input value={quantity} onChangeText={setQuantity} placeholder={k.quantityPlaceholder} accessibilityLabel={k.quantity} style={{ width: 72 }} maxLength={50} onSubmitEditing={submit} />
        <Button title={k.add} iconOnly icon="add" onPress={submit} busy={add.isPending} disabled={!name.trim()} />
      </View>
      {ledgers.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <Muted style={{ fontSize: 12 }}>{k.forPerson}</Muted>
          {ledgers.map((l) => (
            <Chip key={l.id} label={l.name} selected={ledgerId === l.id} color="#b45309" onPress={() => setLedgerId(ledgerId === l.id ? null : l.id)} />
          ))}
        </View>
      )}
      {notice && <Text style={{ color: "#b45309" }}>{notice}</Text>}
      {add.error && <ErrorText>{errorText(t, add.error)}</ErrorText>}
      {typed && list.length > 0 && (
        <Card style={{ gap: 0, paddingVertical: 2 }}>
          {list.map((s) => (
            <Pressable key={s.id} onPress={() => fromSuggestion(s)} style={({ pressed }) => [{ flexDirection: "row", gap: 8, paddingVertical: 9 }, pressed && { opacity: 0.6 }]}>
              <Icon name="add" size={18} color={c.brand} />
              <Text style={{ color: c.text, flex: 1 }}>{s.name}</Text>
              <Muted>{[s.quantity, ...s.shopIds.map(shopName)].filter(Boolean).join(" · ")}</Muted>
            </Pressable>
          ))}
        </Card>
      )}
      {!typed && list.length > 0 && (
        <View style={{ gap: 6 }}>
          <Muted style={{ fontSize: 12, fontWeight: "600" }}>{k.often}</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {list.map((s) => (
              <Chip key={s.id} label={`+ ${s.name}`} selected={false} onPress={() => fromSuggestion(s)} />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}
