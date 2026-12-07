import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseMoney, PRODUCT_UNITS, type FoodDto, type ProductDto, type ProductUnit, type ReceiptDto, type ReceiptLineInput } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FoodForm } from "../components/FoodForm.tsx";
import { FoodSearch } from "../components/FoodSearch.tsx";
import { LEDGERS_QUERY } from "../components/ledgers/BalanceText.tsx";
import { Scanner } from "../components/Scanner.tsx";
import { Button, Card, CheckRow, Chip, ErrorText, Icon, Input, Label, Muted, Segmented } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, parseDecimal } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { RECEIPTS_QUERY } from "./receipts.tsx";

interface Target {
  id: string;
  name: string;
  brand: string | null;
  unit: string;
  packageAmount: number | null;
}
type Assign = { state: "open" | "ignored" } | { state: "food"; target: Target } | { state: "product"; target: Target & { unit: ProductUnit } };
type Step = "edit" | "food" | "scan" | "createFood" | "product" | "createProduct";

const moneyInput = (cents: number, locale: string) => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, useGrouping: false }).format(cents / 100);

/**
 * One receipt line: assign it to a food (search, barcode of the pack at home, or a new food), a
 * product, or ignore it; ask the package size when it is missing; correct the values read.
 */
export default function ReceiptLineScreen() {
  const { id, lineId } = useLocalSearchParams<{ id: string; lineId?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const receipt = useQuery({ queryKey: [...RECEIPTS_QUERY, id], queryFn: () => api.receipt(id) });
  if (!receipt.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {receipt.error ? <ErrorText>{errorText(t, receipt.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  return <LineEditor receipt={receipt.data} lineId={lineId} />;
}

function LineEditor({ receipt, lineId }: { receipt: ReceiptDto; lineId?: string }) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const line = receipt.lines.find((l) => l.id === lineId) ?? null;
  const ledgers = (useQuery({ queryKey: LEDGERS_QUERY, queryFn: api.ledgers }).data ?? []).filter((l) => !l.archived || l.id === line?.ledgerId);
  const [text, setText] = useState(line?.text ?? "");
  const [name, setName] = useState(line?.name ?? "");
  const [quantity, setQuantity] = useState(formatAmount(locale, line?.quantity ?? 1, 3));
  const [weighed, setWeighed] = useState(line?.weighed ?? false);
  const [price, setPrice] = useState(line ? moneyInput(line.price, locale) : "");
  const [deposit, setDeposit] = useState(line?.deposit ? moneyInput(line.deposit, locale) : "");
  const [ledgerId, setLedgerId] = useState<string | null>(line?.ledgerId ?? null);
  const [assign, setAssign] = useState<Assign>(() => {
    if (line?.state === "food" && line.target) return { state: "food", target: { id: line.foodId!, ...line.target } };
    if (line?.state === "product" && line.target) return { state: "product", target: { id: line.productId!, ...line.target, unit: line.target.unit as ProductUnit } };
    return { state: line?.state === "ignored" ? "ignored" : "open" };
  });
  const [step, setStep] = useState<Step>("edit");
  const [barcode, setBarcode] = useState<string | null>(null);
  const [packageAmount, setPackageAmount] = useState("");
  const [invalid, setInvalid] = useState(false);
  const target = assign.state === "food" || assign.state === "product" ? assign.target : null;
  const needsPackage = !!target && !weighed && !target.packageAmount;

  const done = (r: ReceiptDto) => {
    queryClient.setQueryData([...RECEIPTS_QUERY, receipt.id], r);
    void queryClient.invalidateQueries({ queryKey: RECEIPTS_QUERY, predicate: (q) => q.queryKey[1] === "open" });
    router.back();
  };
  const save = useMutation({
    mutationFn: async (input: ReceiptLineInput) => {
      const pkg = parseDecimal(packageAmount);
      if (needsPackage && pkg && pkg > 0) {
        if (assign.state === "food") await api.setFoodPackage(assign.target.id, pkg);
        else if (assign.state === "product") await api.updateProduct(assign.target.id, { ...assign.target, packageAmount: pkg });
      }
      return line ? api.updateReceiptLine(receipt.id, line.id, input) : api.addReceiptLine(receipt.id, input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteReceiptLine(receipt.id, line!.id), onSuccess: done });

  const submit = () => {
    const cents = parseMoney(price);
    const dep = deposit.trim() ? parseMoney(deposit) : 0;
    const qty = parseDecimal(quantity);
    const ok = cents !== null && dep !== null && !!qty && qty > 0 && !!text.trim();
    setInvalid(!ok);
    if (!ok) return;
    save.mutate({
      text,
      name,
      quantity: qty,
      weighed,
      price: cents,
      deposit: dep,
      state: assign.state,
      foodId: assign.state === "food" ? assign.target.id : null,
      productId: assign.state === "product" ? assign.target.id : null,
      ledgerId,
    });
  };
  const pickFood = (f: FoodDto) => {
    setAssign({ state: "food", target: f });
    setStep("edit");
  };
  const back = (to: Step = "edit") => <Button title={t.common.back} icon="arrow-back" variant="ghost" style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => setStep(to)} />;

  let content;
  if (step === "food") {
    content = (
      <>
        {back()}
        <Muted>{k.printed(text)}</Muted>
        <Button title={k.scanBarcode} icon="qr-code-scanner" variant="secondary" onPress={() => setStep("scan")} />
        <FoodSearch initialQuery={name || text} onPick={pickFood} />
        <Button title={k.newFood} icon="add" variant="secondary" onPress={() => setStep("createFood")} />
      </>
    );
  } else if (step === "scan") {
    content = (
      <>
        {back("food")}
        <Scanner
          onFound={pickFood}
          onUnknown={(code) => {
            setBarcode(code);
            setStep("createFood");
          }}
        />
      </>
    );
  } else if (step === "createFood") {
    content = (
      <>
        {back("food")}
        <FoodForm initial={{ name: name || text, barcode }} saveLabel={t.common.save} onSaved={pickFood} />
      </>
    );
  } else if (step === "product" || step === "createProduct") {
    content = (
      <ProductPicker
        initialName={name || text}
        creating={step === "createProduct"}
        onCreate={() => setStep("createProduct")}
        onBack={() => setStep(step === "createProduct" ? "product" : "edit")}
        onPick={(p) => {
          setAssign({ state: "product", target: p });
          setStep("edit");
        }}
      />
    );
  } else {
    content = (
      <>
        <Card style={{ gap: 8 }}>
          <Label>{k.assignment}</Label>
          {target ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name={assign.state === "food" ? "restaurant" : "inventory-2"} color={c.brand} />
              <Text style={{ color: c.text, flex: 1, fontWeight: "600" }} numberOfLines={2}>
                {target.name}
                {target.brand ? <Text style={{ color: c.muted, fontWeight: "400" }}>{`  ${target.brand}`}</Text> : null}
              </Text>
            </View>
          ) : (
            <Muted>{assign.state === "ignored" ? k.ignoredHint : k.openHint}</Muted>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Chip label={k.food} selected={assign.state === "food"} onPress={() => setStep("food")} />
            <Chip label={k.product} selected={assign.state === "product"} onPress={() => setStep("product")} />
            <Chip label={k.ignore} selected={assign.state === "ignored"} onPress={() => setAssign({ state: assign.state === "ignored" ? "open" : "ignored" })} />
          </View>
          {!!line?.suggestions.length && (
            <View style={{ gap: 4 }}>
              <Muted style={{ fontSize: 12 }}>{k.earlier}</Muted>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {line.suggestions
                  .filter((s) => s.id !== target?.id)
                  .map((s) => (
                    <Chip
                      key={s.id}
                      label={s.brand ? `${s.name} · ${s.brand}` : s.name}
                      selected={false}
                      onPress={() => setAssign(s.state === "food" ? { state: "food", target: s } : { state: "product", target: { ...s, unit: s.unit as ProductUnit } })}
                    />
                  ))}
              </View>
            </View>
          )}
          {needsPackage && (
            <View style={{ gap: 4 }}>
              <Label>{k.askPackage(target.name, k.units[target.unit as ProductUnit] ?? target.unit)}</Label>
              <Input value={packageAmount} onChangeText={setPackageAmount} keyboardType="decimal-pad" />
              <Muted style={{ fontSize: 12 }}>{k.packageHint}</Muted>
            </View>
          )}
        </Card>
        <Card style={{ gap: 8 }}>
          <Label>{k.text}</Label>
          <Input value={text} onChangeText={setText} maxLength={200} />
          <Label>{k.name}</Label>
          <Input value={name} onChangeText={setName} maxLength={200} />
          <CheckRow checked={weighed} onToggle={() => setWeighed(!weighed)}>
            <Text style={{ color: c.text }}>{k.weighed}</Text>
          </CheckRow>
          <Label>{weighed ? k.weight : k.quantity}</Label>
          <Input value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
          <Label>{k.price}</Label>
          <Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
          <Label>{k.deposit}</Label>
          <Input value={deposit} onChangeText={setDeposit} keyboardType="decimal-pad" />
          {ledgers.length > 0 && (
            <>
              <Label>{t.shopping.forPerson}</Label>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {ledgers.map((l) => (
                  <Chip key={l.id} label={l.name} selected={ledgerId === l.id} color="#b45309" onPress={() => setLedgerId(ledgerId === l.id ? null : l.id)} />
                ))}
              </View>
              <Muted style={{ fontSize: 12 }}>{k.personHint}</Muted>
            </>
          )}
        </Card>
        {invalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
        {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={submit} busy={save.isPending} />
        {line && (
          <Button
            title={t.day.delete}
            icon="delete"
            variant="ghost"
            busy={remove.isPending}
            style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
            onPress={() =>
              Alert.alert(k.confirmDeleteLine, undefined, [
                { text: t.common.cancel, style: "cancel" },
                { text: t.day.delete, style: "destructive", onPress: () => remove.mutate() },
              ])
            }
          />
        )}
      </>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: line ? k.editLine : k.addLine }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        {content}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The user's products, filtered by name, or a form for a new one. */
export function ProductPicker({
  initialName,
  creating,
  onCreate,
  onBack,
  onPick,
}: {
  initialName: string;
  creating: boolean;
  onCreate: () => void;
  onBack: () => void;
  onPick: (p: ProductDto) => void;
}) {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const products = useQuery({ queryKey: ["products"], queryFn: api.products });
  const [q, setQ] = useState("");
  const [name, setName] = useState(initialName);
  const [brand, setBrand] = useState("");
  const [unit, setUnit] = useState<ProductUnit>("pcs");
  const [pkg, setPkg] = useState("");
  const create = useMutation({
    mutationFn: () => api.createProduct({ name, brand: brand.trim() || null, unit, packageAmount: parseDecimal(pkg) || null }),
    onSuccess: (p) => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      onPick(p);
    },
  });
  const back = <Button title={t.common.back} icon="arrow-back" variant="ghost" style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={onBack} />;
  if (creating) {
    return (
      <>
        {back}
        <Muted>{k.productIntro}</Muted>
        <Label>{k.productName}</Label>
        <Input value={name} onChangeText={setName} maxLength={200} />
        <Label>{t.food.brand}</Label>
        <Input value={brand} onChangeText={setBrand} maxLength={200} />
        <Label>{k.unit}</Label>
        <Segmented value={unit} options={PRODUCT_UNITS.map((u) => ({ value: u, label: k.units[u] }))} onChange={setUnit} />
        <Label>{k.packageSize(k.units[unit])}</Label>
        <Input value={pkg} onChangeText={setPkg} keyboardType="decimal-pad" />
        {create.error && <ErrorText>{errorText(t, create.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={() => create.mutate()} busy={create.isPending} disabled={!name.trim()} />
      </>
    );
  }
  const needle = q.trim().toLocaleLowerCase();
  const shown = (products.data ?? []).filter((p) => `${p.name} ${p.brand ?? ""}`.toLocaleLowerCase().includes(needle));
  return (
    <>
      {back}
      <Input value={q} onChangeText={setQ} placeholder={k.searchProducts} autoCorrect={false} />
      {products.isPending && <ActivityIndicator color={c.brand} />}
      {shown.map((p) => (
        <Pressable key={p.id} onPress={() => onPick(p)} style={({ pressed }) => [{ flexDirection: "row", gap: 8, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.border }, pressed && { opacity: 0.6 }]}>
          <Text style={{ color: c.text, flex: 1 }}>
            {p.name}
            {p.brand ? <Text style={{ color: c.muted }}>{`  ${p.brand}`}</Text> : null}
          </Text>
          {p.packageAmount ? <Muted>{k.packageOf(formatAmount(locale, p.packageAmount), k.units[p.unit])}</Muted> : null}
        </Pressable>
      ))}
      <Button title={k.newProduct} icon="add" variant="secondary" onPress={onCreate} />
    </>
  );
}
