import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FoodDto, ProductDto } from "@trackalizer/shared";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FoodForm } from "../components/FoodForm.tsx";
import { FoodSearch } from "../components/FoodSearch.tsx";
import { Scanner } from "../components/Scanner.tsx";
import { Button, Card, Chip, ErrorText, Icon, Input, Label, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { parseDecimal, today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { ProductPicker } from "./receipt-line.tsx";
import { STOCK_QUERY } from "./stock.tsx";

type Target = { kind: "food"; food: FoodDto } | { kind: "product"; product: ProductDto };

/** Keep a food (search, barcode, new) or a product in stock, with the packs there now (initial count). */
export default function StockAddScreen() {
  const { t } = useI18n();
  const k = t.stock;
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<Target | null>(null);
  const [step, setStep] = useState<"edit" | "food" | "scan" | "createFood" | "product" | "createProduct">("edit");
  const [barcode, setBarcode] = useState<string | null>(null);
  const [count, setCount] = useState("");
  const add = useMutation({
    mutationFn: () =>
      api.createStock({
        foodId: target?.kind === "food" ? target.food.id : null,
        productId: target?.kind === "product" ? target.product.id : null,
        quantity: parseDecimal(count) ?? 0,
        date: today(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: STOCK_QUERY });
      router.back();
    },
  });
  const pickFood = (food: FoodDto) => {
    setTarget({ kind: "food", food });
    setStep("edit");
  };
  const back = (to: typeof step = "edit") => <Button title={t.common.back} icon="arrow-back" variant="ghost" style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => setStep(to)} />;

  let content;
  if (step === "food") {
    content = (
      <>
        {back()}
        <Button title={t.receipts.scanBarcode} icon="qr-code-scanner" variant="secondary" onPress={() => setStep("scan")} />
        <FoodSearch onPick={pickFood} />
        <Button title={t.receipts.newFood} icon="add" variant="secondary" onPress={() => setStep("createFood")} />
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
        <FoodForm initial={{ barcode }} saveLabel={t.common.save} onSaved={pickFood} />
      </>
    );
  } else if (step === "product" || step === "createProduct") {
    content = (
      <ProductPicker
        initialName=""
        creating={step === "createProduct"}
        onCreate={() => setStep("createProduct")}
        onBack={() => setStep(step === "createProduct" ? "product" : "edit")}
        onPick={(product) => {
          setTarget({ kind: "product", product });
          setStep("edit");
        }}
      />
    );
  } else {
    content = (
      <>
        <Card style={{ gap: 8 }}>
          {target ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name={target.kind === "food" ? "restaurant" : "inventory-2"} color={c.brand} />
              <Text style={{ color: c.text, fontWeight: "600", flex: 1 }}>{target.kind === "food" ? target.food.name : target.product.name}</Text>
            </View>
          ) : (
            <Muted>{k.chooseHint}</Muted>
          )}
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Chip label={t.receipts.food} selected={target?.kind === "food"} onPress={() => setStep("food")} />
            <Chip label={t.receipts.product} selected={target?.kind === "product"} onPress={() => setStep("product")} />
          </View>
        </Card>
        <Card style={{ gap: 8 }}>
          <Label>{k.countNow}</Label>
          <Input value={count} onChangeText={setCount} keyboardType="decimal-pad" />
          <Muted style={{ fontSize: 12 }}>{k.countHint}</Muted>
        </Card>
        {add.error && <ErrorText>{errorText(t, add.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={() => add.mutate()} busy={add.isPending} disabled={!target} />
      </>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: k.add }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        {content}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
