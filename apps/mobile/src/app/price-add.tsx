import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FoodDto, ProductDto } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { FoodSearch } from "../components/FoodSearch.tsx";
import { Button, Card, Chip, ErrorText, Icon, Input, Label, Muted, Segmented } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { formatAmount, parseDecimal, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { ProductPicker } from "./receipt-line.tsx";

type Target = { kind: "food"; item: FoodDto } | { kind: "product"; item: ProductDto };

/**
 * Enters a price by hand (bought without a receipt): paid amount for packs or for g/ml/pieces, day
 * and an optional note. Opened for a food (`foodId`, from the day view or the prices) or a product
 * (`productId`), or without one to pick it here.
 */
export default function PriceAddScreen() {
  const { t, locale } = useI18n();
  const k = t.receipts;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ foodId?: string; productId?: string }>();
  const food = useQuery({ queryKey: ["food", params.foodId], queryFn: () => api.food(params.foodId!), enabled: !!params.foodId });
  const products = useQuery({ queryKey: ["products"], queryFn: api.products, enabled: !!params.productId });
  const [target, setTarget] = useState<Target | null>(null);
  const [step, setStep] = useState<"edit" | "food" | "product" | "createProduct">("edit");
  const [per, setPer] = useState<"packs" | "amount">("amount");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");

  const choose = (next: Target) => {
    setTarget(next);
    // With a known package "1 pack" is the quickest; without one the amount gives a price per 100 g.
    setPer(next.item.packageAmount ? "packs" : "amount");
    setQty(next.item.packageAmount ? "1" : "");
    setStep("edit");
  };
  useEffect(() => {
    if (food.data && !target) choose({ kind: "food", item: food.data });
  }, [food.data]);
  useEffect(() => {
    const p = products.data?.find((x) => x.id === params.productId);
    if (p && !target) choose({ kind: "product", item: p });
  }, [products.data]);

  const save = useMutation({
    mutationFn: () =>
      api.addPrice({
        foodId: target?.kind === "food" ? target.item.id : null,
        productId: target?.kind === "product" ? target.item.id : null,
        date,
        price: Math.round((parseDecimal(price) ?? 0) * 100),
        packs: per === "packs" ? (parseDecimal(qty) ?? 0) : null,
        amount: per === "amount" ? (parseDecimal(qty) ?? 0) : null,
        note: note.trim() || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prices"] });
      void queryClient.invalidateQueries({ queryKey: ["diary"] });
      router.back();
    },
  });
  const valid = !!target && (parseDecimal(price) ?? 0) > 0 && (parseDecimal(qty) ?? 0) > 0;
  const unit = target ? (target.item.unit === "pcs" ? k.units.pcs : target.item.unit) : "";

  let content;
  if ((params.foodId && food.isPending) || (params.productId && products.isPending)) {
    content = <ActivityIndicator color={c.brand} />;
  } else if (step === "food") {
    content = (
      <>
        <Button title={t.common.back} icon="arrow-back" variant="ghost" style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => setStep("edit")} />
        <FoodSearch onPick={(item) => choose({ kind: "food", item })} />
      </>
    );
  } else if (step === "product" || step === "createProduct") {
    content = (
      <ProductPicker
        initialName=""
        creating={step === "createProduct"}
        onCreate={() => setStep("createProduct")}
        onBack={() => setStep(step === "createProduct" ? "product" : "edit")}
        onPick={(item) => choose({ kind: "product", item })}
      />
    );
  } else {
    content = (
      <>
        <Card style={{ gap: 8 }}>
          {target ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name={target.kind === "food" ? "restaurant" : "inventory-2"} color={c.brand} />
              <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{target.item.name}</Text>
              {target.item.packageAmount ? <Muted style={{ fontSize: 12 }}>{k.packageOf(formatAmount(locale, target.item.packageAmount), unit)}</Muted> : null}
            </View>
          ) : (
            <Muted>{t.stock.chooseHint}</Muted>
          )}
          {!params.foodId && !params.productId && (
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Chip label={k.food} selected={target?.kind === "food"} onPress={() => setStep("food")} />
              <Chip label={k.product} selected={target?.kind === "product"} onPress={() => setStep("product")} />
            </View>
          )}
        </Card>
        {target && (
          <Card style={{ gap: 8 }}>
            <Label>{k.pricePaid}</Label>
            <Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" autoFocus />
            <Label>{k.priceFor}</Label>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Input value={qty} onChangeText={setQty} keyboardType="decimal-pad" />
              </View>
              <Segmented
                value={per}
                onChange={setPer}
                options={[
                  { value: "amount", label: unit },
                  { value: "packs", label: k.pricePacks },
                ]}
              />
            </View>
            {per === "packs" && !target.item.packageAmount && <Muted style={{ fontSize: 12, color: c.warn }}>{k.priceNeedsPackage}</Muted>}
            <DateTimeField mode="date" value={date} onChange={setDate} label={k.priceDate} />
            <Label>{k.priceNote}</Label>
            <Input value={note} onChangeText={setNote} placeholder={k.priceNotePlaceholder} maxLength={60} />
          </Card>
        )}
        {(save.error || food.error) && <ErrorText>{errorText(t, save.error ?? food.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={() => save.mutate()} busy={save.isPending} disabled={!valid} />
      </>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: k.addPrice }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        {content}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
