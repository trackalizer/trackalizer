import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DEFAULT_LEGAL_WARRANTY_MONTHS,
  INVENTORY_STATUSES,
  addDays,
  addMonths,
  moneyInputValue,
  parseMoney,
  type InventoryDetailDto,
  type InventoryItemInput,
  type InventoryStatus,
} from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { INVENTORY_QUERY, useInventoryFinish } from "../components/inventory/format.ts";
import { Button, Card, Chip, ErrorText, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { CALENDAR_QUERY } from "../lib/calendar.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/** Create an item, or with `id` edit or delete it (all fields incl. status, warranty and guarantee). */
export default function InventoryEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const query = useQuery({ queryKey: [...INVENTORY_QUERY, id], queryFn: () => api.inventoryItem(id!), enabled: !!id });
  if (id && !query.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {query.error ? <ErrorText>{errorText(t, query.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  return <ItemForm item={query.data ?? null} />;
}

/** Whole positive number from an input, else null. */
const positiveInt = (s: string) => (/^\d+$/.test(s.trim()) && Number(s.trim()) > 0 ? Number(s.trim()) : null);

function ItemForm({ item }: { item: InventoryDetailDto | null }) {
  const { api } = useSession();
  const { t, locale } = useI18n();
  const k = t.inventory;
  const c = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const finish = useInventoryFinish();
  // Category suggestions from the other items
  const list = useQuery({ queryKey: INVENTORY_QUERY, queryFn: api.inventory });
  const [name, setName] = useState(item?.name ?? "");
  const [category, setCategory] = useState(item?.category ?? "");
  const [manufacturer, setManufacturer] = useState(item?.manufacturer ?? "");
  const [model, setModel] = useState(item?.model ?? "");
  const [serialNumber, setSerialNumber] = useState(item?.serialNumber ?? "");
  const [location, setLocation] = useState(item?.location ?? "");
  const [purchaseDate, setPurchaseDate] = useState(item?.purchaseDate ?? "");
  const [price, setPrice] = useState(item?.price != null ? moneyInputValue(item.price, locale) : "");
  const [shop, setShop] = useState(item?.shop ?? "");
  const [noWarranty, setNoWarranty] = useState(item ? item.legalWarrantyMonths === null : false);
  const [warrantyMonths, setWarrantyMonths] = useState(String(item?.legalWarrantyMonths ?? DEFAULT_LEGAL_WARRANTY_MONTHS));
  const [guaranteeUntil, setGuaranteeUntil] = useState(item?.guaranteeUntil ?? "");
  const [guaranteeMonths, setGuaranteeMonths] = useState("");
  const [status, setStatus] = useState<InventoryStatus>(item?.status ?? "in_use");
  const [statusDate, setStatusDate] = useState(item?.statusDate ?? "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [invalid, setInvalid] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (input: InventoryItemInput) => (item ? api.updateInventoryItem(item.id, input) : api.createInventoryItem(input)),
    onSuccess: (d) => {
      finish(d);
      if (item) router.back();
      else router.replace({ pathname: "/inventory-item", params: { id: d.id } });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteInventoryItem(item!.id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: [...INVENTORY_QUERY, item!.id] });
      void queryClient.invalidateQueries({ queryKey: INVENTORY_QUERY, exact: true });
      void queryClient.invalidateQueries({ queryKey: CALENDAR_QUERY });
      // Edit dialog and item view both close
      router.dismissAll();
    },
  });

  const categories = [...new Map((list.data ?? []).filter((i) => i.category.trim()).map((i) => [i.category.trim().toLowerCase(), i.category.trim()])).values()].sort((a, b) => a.localeCompare(b, locale));
  const matching = categories.filter((x) => x.toLowerCase() !== category.trim().toLowerCase() && x.toLowerCase().includes(category.trim().toLowerCase())).slice(0, 8);

  const applyGuaranteeMonths = () => {
    const n = positiveInt(guaranteeMonths);
    if (!purchaseDate) return setInvalid(k.needsPurchaseDate);
    if (n === null) return setInvalid(t.errors.invalid_input);
    setInvalid(null);
    // Last day of the guarantee, counted like the legal warranty (purchase + n months − 1 day)
    setGuaranteeUntil(addDays(addMonths(purchaseDate, n), -1));
  };

  const submit = () => {
    const cents = price.trim() ? parseMoney(price) : null;
    const months = noWarranty ? null : positiveInt(warrantyMonths);
    const ok = name.trim().length > 0 && (!price.trim() || (cents !== null && cents >= 0)) && (noWarranty || (months !== null && months <= 240));
    setInvalid(ok ? null : t.errors.invalid_input);
    if (!ok) return;
    save.mutate({
      name: name.trim(),
      category: category.trim(),
      manufacturer: manufacturer.trim(),
      model: model.trim(),
      serialNumber: serialNumber.trim(),
      location: location.trim(),
      purchaseDate: purchaseDate || null,
      price: cents,
      shop: shop.trim(),
      legalWarrantyMonths: months,
      guaranteeUntil: guaranteeUntil || null,
      status,
      statusDate: status === "in_use" ? null : statusDate || today(),
      notes,
    });
  };

  /** An optional date with a button to clear it. */
  const optionalDate = (label: string, value: string, onChange: (v: string) => void) => (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
      <View style={{ flex: 1 }}>
        <DateTimeField mode="date" value={value} onChange={onChange} label={label} placeholder={k.notSet} />
      </View>
      {value ? <Button title={k.clear} icon="close" iconOnly variant="ghost" onPress={() => onChange("")} /> : null}
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: item ? k.editItem : k.newItem }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 8 }}>
          <Label>{k.name}</Label>
          <Input value={name} onChangeText={setName} placeholder={k.namePlaceholder} maxLength={100} autoFocus={!item} accessibilityLabel={k.name} />
          <Label>{k.category}</Label>
          <Input value={category} onChangeText={setCategory} placeholder={k.categoryPlaceholder} maxLength={60} accessibilityLabel={k.category} />
          {matching.length > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {matching.map((x) => (
                <Chip key={x} label={x} selected={false} onPress={() => setCategory(x)} />
              ))}
            </View>
          )}
          <Label>{k.manufacturer}</Label>
          <Input value={manufacturer} onChangeText={setManufacturer} maxLength={100} accessibilityLabel={k.manufacturer} />
          <Label>{k.model}</Label>
          <Input value={model} onChangeText={setModel} maxLength={100} accessibilityLabel={k.model} />
          <Label>{k.serialNumber}</Label>
          <Input value={serialNumber} onChangeText={setSerialNumber} maxLength={100} autoCapitalize="characters" autoCorrect={false} accessibilityLabel={k.serialNumber} />
          <Label>{k.location}</Label>
          <Input value={location} onChangeText={setLocation} placeholder={k.locationPlaceholder} maxLength={100} accessibilityLabel={k.location} />
        </Card>

        <Card style={{ gap: 8 }}>
          <Label>{k.purchase}</Label>
          {optionalDate(k.purchaseDate, purchaseDate, setPurchaseDate)}
          <Label>{k.price}</Label>
          <Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" accessibilityLabel={k.price} />
          <Label>{k.shop}</Label>
          <Input value={shop} onChangeText={setShop} maxLength={100} accessibilityLabel={k.shop} />
          <Label>{k.legalWarrantyMonths}</Label>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {!noWarranty && <Input value={warrantyMonths} onChangeText={setWarrantyMonths} keyboardType="number-pad" accessibilityLabel={k.legalWarrantyMonths} style={{ flex: 1 }} />}
            <Chip label={k.none} selected={noWarranty} onPress={() => setNoWarranty(!noWarranty)} />
          </View>
          {noWarranty && <Muted style={{ fontSize: 12 }}>{k.noLegalWarranty}</Muted>}
          {optionalDate(k.guaranteeUntil, guaranteeUntil, setGuaranteeUntil)}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Input value={guaranteeMonths} onChangeText={setGuaranteeMonths} keyboardType="number-pad" placeholder={k.monthsFromPurchase} accessibilityLabel={k.monthsFromPurchase} style={{ flex: 1 }} />
            <Button title={k.apply} variant="secondary" onPress={applyGuaranteeMonths} />
          </View>
        </Card>

        <Card style={{ gap: 8 }}>
          <Label>{k.status}</Label>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {INVENTORY_STATUSES.map((s) => (
              <Chip key={s} label={k.statuses[s]} selected={status === s} onPress={() => setStatus(s)} />
            ))}
          </View>
          {status !== "in_use" && <DateTimeField mode="date" value={statusDate || today()} onChange={setStatusDate} label={k.statusDate} />}
          <Label>{k.notes}</Label>
          <Input value={notes} onChangeText={setNotes} multiline maxLength={4000} accessibilityLabel={k.notes} style={{ minHeight: 70, textAlignVertical: "top" }} />
        </Card>

        <Muted style={{ fontSize: 12 }}>{k.webOnly}</Muted>
        {invalid && <ErrorText>{invalid}</ErrorText>}
        {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={submit} busy={save.isPending} />
        {item && (
          <Button
            title={k.delete}
            icon="delete-outline"
            variant="secondary"
            busy={remove.isPending}
            onPress={() =>
              Alert.alert(k.confirmDelete(item.name), undefined, [
                { text: t.common.cancel, style: "cancel" },
                { text: k.delete, style: "destructive", onPress: () => remove.mutate() },
              ])
            }
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
