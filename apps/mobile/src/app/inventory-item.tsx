import { useMutation, useQuery } from "@tanstack/react-query";
import { formatMoney, parseMoney, type InventoryTaskDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { daysBetween, INVENTORY_QUERY, makeModel, PAPERLESS_SETTINGS_QUERY, paperlessLink, SOON_COLOR, taskText, useInventoryFinish } from "../components/inventory/format.ts";
import { Button, Card, ErrorText, Icon, Input, Label, Muted, Segmented } from "../components/ui.tsx";
import { dateText } from "../components/vehicles/format.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/**
 * One item: facts (serial number selectable to copy), purchase, legal warranty and guarantee with the
 * days left, status, Paperless documents (open in the browser), proof of purchase, open tasks
 * (mark done) and the history with its costs. Linking documents, receipts, bookings and the net
 * worth stays on the web. A switch below the header: details (facts, purchase, documents) ·
 * care (tasks, history), kept in the route (`tab`).
 */
export default function InventoryItemScreen() {
  const insets = useSafeAreaInsets();
  const { id, tab: param } = useLocalSearchParams<{ id: string; tab?: string }>();
  const tab = param === "care" ? "care" : "details";
  const { t, locale } = useI18n();
  const k = t.inventory;
  const c = useTheme();
  const { api, serverUrl } = useSession();
  const router = useRouter();
  const finish = useInventoryFinish();
  const query = useQuery({ queryKey: [...INVENTORY_QUERY, id], queryFn: () => api.inventoryItem(id) });
  const hasDocuments = (query.data?.documentList.length ?? 0) > 0;
  const paperless = useQuery({ queryKey: PAPERLESS_SETTINGS_QUERY, queryFn: api.paperlessSettings, enabled: hasDocuments, staleTime: 10 * 60_000 });
  // The task whose "done" form is open, with its optional cost and note
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState(false);
  const done = useMutation({
    mutationFn: (input: { task: InventoryTaskDto; cost: number | null; note: string }) => api.inventoryTaskDone(id, input.task.id, { date: today(), cost: input.cost, note: input.note }),
    onSuccess: (d) => {
      finish(d);
      setDoneFor(null);
    },
  });

  const i = query.data;
  if (!i) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {query.error ? <ErrorText>{errorText(t, query.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const day = today();
  const money = (cents: number) => formatMoney(cents, "EUR", locale);
  const openDone = (task: InventoryTaskDto) => {
    setDoneFor(doneFor === task.id ? null : task.id);
    setCost("");
    setNote("");
    setInvalid(false);
    done.reset();
  };
  const submitDone = (task: InventoryTaskDto) => {
    const cents = cost.trim() ? parseMoney(cost) : null;
    const ok = !cost.trim() || (cents !== null && cents >= 0);
    setInvalid(!ok);
    if (ok) done.mutate({ task, cost: cents, note: note.trim() });
  };

  const fact = (label: string, value: ReactNode) => (
    <View key={label} style={{ flexDirection: "row", gap: 10, paddingVertical: 3 }}>
      <Muted style={{ width: 120 }}>{label}</Muted>
      <View style={{ flex: 1 }}>{typeof value === "string" ? <Text style={{ color: c.text }}>{value}</Text> : value}</View>
    </View>
  );
  /** Legal warranty or guarantee: end date with days left (amber when ending soon), or why there is none. */
  const cover = (end: string | null, none: string) => {
    if (!end) return <Muted>{none}</Muted>;
    const left = daysBetween(day, end);
    const soon = left >= 0 && i.coverEndsSoon && end === i.coveredUntil;
    return (
      <Text style={{ color: left < 0 ? c.muted : soon ? SOON_COLOR : c.text, fontWeight: soon ? "600" : "400" }}>
        {`${k.until(dateText(locale, end))} · ${left < 0 ? k.ended : k.daysLeft(left)}`}
      </Text>
    );
  };
  const editTask = (task: InventoryTaskDto) => router.push({ pathname: "/inventory-task", params: { id, taskId: task.id } });
  const address = paperless.data?.url || null;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
    >
      <Stack.Screen
        options={{
          title: i.name,
          headerRight: () => (
            <Pressable hitSlop={10} onPress={() => router.push({ pathname: "/inventory-edit", params: { id } })} accessibilityRole="button" accessibilityLabel={k.edit}>
              <Icon name="edit" size={22} color={c.text} />
            </Pressable>
          ),
        }}
      />

      <Segmented
        stretch
        value={tab}
        options={[
          { value: "details", label: k.tabs.details },
          { value: "care", label: i.tasks.length ? `${k.tabs.care} (${i.tasks.length})` : k.tabs.care },
        ]}
        onChange={(x) => router.setParams({ tab: x })}
      />

      {tab === "details" && (
        <>
          <Card style={{ gap: 2 }}>
            {makeModel(i) ? <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", paddingBottom: 4 }}>{makeModel(i)}</Text> : null}
            {i.category ? fact(k.category, i.category) : null}
            {i.serialNumber
              ? fact(
                  k.serialNumber,
                  <View>
                    <Text style={{ color: c.text, fontVariant: ["tabular-nums"] }} selectable>
                      {i.serialNumber}
                    </Text>
                    <Muted style={{ fontSize: 11 }}>{k.copyHint}</Muted>
                  </View>,
                )
              : null}
            {i.location ? fact(k.location, i.location) : null}
            {fact(
              k.status,
              <Text style={{ color: i.status === "defective" ? c.danger : c.text }}>{i.statusDate ? k.statusSince(k.statuses[i.status], dateText(locale, i.statusDate)) : k.statuses[i.status]}</Text>,
            )}
            {i.notes ? <Text style={{ color: c.text, paddingTop: 6 }}>{i.notes}</Text> : null}
          </Card>

          <Card style={{ gap: 2 }}>
            <Label>{k.purchase}</Label>
            {fact(k.purchaseDate, i.purchaseDate ? dateText(locale, i.purchaseDate) : k.notSet)}
            {i.price !== null ? fact(k.price, money(i.price)) : null}
            {i.shop ? fact(k.shop, i.shop) : null}
            {fact(k.legalWarranty, cover(i.legalWarrantyEnd, i.legalWarrantyMonths === null ? k.noLegalWarranty : k.noPurchaseDate))}
            {fact(k.guarantee, cover(i.guaranteeUntil, k.noGuarantee))}
            {i.receipt && <Text style={{ color: c.text, paddingTop: 4 }}>{k.receipt(i.receipt.shopName, dateText(locale, i.receipt.date), money(i.receipt.total))}</Text>}
            {i.payment && <Text style={{ color: c.text }}>{k.payment(i.payment.accountName, dateText(locale, i.payment.date), money(Math.abs(i.payment.amount)))}</Text>}
            {i.value && (
              <Pressable onPress={() => i.assetId && router.push({ pathname: "/asset-value", params: { id: i.assetId } })}>
                <Text style={{ color: c.text }}>{k.value(money(i.value.amount), dateText(locale, i.value.date))}</Text>
              </Pressable>
            )}
          </Card>

          {hasDocuments && (
            <Card style={{ gap: 0 }}>
              <Label>{k.documents}</Label>
              {i.documentList.map((d) => (
                <Pressable
                  key={d.id}
                  accessibilityRole="link"
                  disabled={!address}
                  onPress={() => address && void Linking.openURL(paperlessLink(address, d.paperlessId))}
                  style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 }, pressed && { opacity: 0.6 }]}
                >
                  <Icon name="description" size={18} color={c.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text }} numberOfLines={2}>
                      {d.title || `#${d.paperlessId}`}
                    </Text>
                    <Muted style={{ fontSize: 12 }}>{k.roles[d.role]}</Muted>
                  </View>
                  {address && <Icon name="open-in-new" size={18} color={c.brand} />}
                </Pressable>
              ))}
              {paperless.data && !address && <Muted style={{ fontSize: 12 }}>{k.noPaperless}</Muted>}
            </Card>
          )}
        </>
      )}

      {tab === "care" && (
        <>
          <Card style={{ gap: 6 }}>
            <Label>{k.tasks}</Label>
            {i.tasks.length === 0 && <Muted>{k.noTasks}</Muted>}
            {i.tasks.map((task) => (
              <View key={task.id} style={{ gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Pressable style={{ flex: 1 }} onPress={() => editTask(task)} accessibilityRole="button">
                    <Text style={{ color: task.overdue ? c.danger : c.text }}>{taskText(t, locale, task)}</Text>
                    {task.intervalMonths !== null || task.note ? (
                      <Muted style={{ fontSize: 12 }}>{[task.intervalMonths !== null ? k.every(task.intervalMonths) : "", task.note].filter(Boolean).join(" · ")}</Muted>
                    ) : null}
                  </Pressable>
                  <Button title={k.done} icon="check" variant="secondary" onPress={() => openDone(task)} />
                </View>
                {doneFor === task.id && (
                  <View style={{ gap: 6, paddingBottom: 6 }}>
                    <Input value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder={k.cost} accessibilityLabel={k.cost} />
                    <Input value={note} onChangeText={setNote} placeholder={k.note} accessibilityLabel={k.note} maxLength={1000} />
                    {invalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
                    <Button title={k.doneToday} icon="check" busy={done.isPending} onPress={() => submitDone(task)} />
                  </View>
                )}
              </View>
            ))}
            {done.error && <ErrorText>{errorText(t, done.error)}</ErrorText>}
            <View style={{ flexDirection: "row", gap: 8, paddingTop: 4 }}>
              <Button title={k.addTask} icon="add" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: "/inventory-task", params: { id } })} />
              <Button title={k.addHistory} icon="history" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: "/inventory-task", params: { id, history: "1" } })} />
            </View>
          </Card>

          <Card style={{ gap: 0 }}>
            <Label>{k.history}</Label>
            {i.history.length === 0 && <Muted style={{ paddingVertical: 6 }}>{k.noHistory}</Muted>}
            {i.history.map((h) => (
              <Pressable
                key={h.id}
                accessibilityRole="button"
                onPress={() => editTask(h)}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 }, pressed && { opacity: 0.6 }]}
              >
                <Icon name="history" size={18} color={c.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text }} numberOfLines={1}>
                    {h.title}
                  </Text>
                  <Muted style={{ fontSize: 12 }}>{[h.doneAt ? dateText(locale, h.doneAt) : "", h.note].filter(Boolean).join(" · ")}</Muted>
                </View>
                {h.cost !== null && <Text style={{ color: c.text, fontVariant: ["tabular-nums"] }}>{money(h.cost)}</Text>}
              </Pressable>
            ))}
            {i.historyCost > 0 && <Text style={{ color: c.text, fontWeight: "600", paddingTop: 6 }}>{k.historyTotal(money(i.historyCost))}</Text>}
          </Card>
        </>
      )}

      <Muted style={{ fontSize: 12 }}>{k.webOnly}</Muted>
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/inventory/${i.id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand }}>{k.manageInBrowser}</Text>
      </Pressable>
    </ScrollView>
  );
}

