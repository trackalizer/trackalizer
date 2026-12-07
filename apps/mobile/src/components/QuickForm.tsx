import { useMutation } from "@tanstack/react-query";
import { NUTRIENTS, type DiaryEntryDto, type Meal, type NutrientKey, type Nutrients } from "@trackalizer/shared";
import { useState } from "react";
import { View } from "react-native";
import { errorText, useI18n } from "../i18n/index.ts";
import { parseDecimal } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { Button, ErrorText, Input, Label, Muted, NutrientRow } from "./ui.tsx";

const MAIN = ["energyKcal", "protein", "carbs", "fat"] as const;

/** Entry without food: name, calories, optional macros. */
export function QuickForm({ date, meal, onDone }: { date: string; meal: Meal; onDone: (e: DiaryEntryDto) => void }) {
  const { t } = useI18n();
  const { api } = useSession();
  const [name, setName] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () => {
      const nutrients = Object.fromEntries(NUTRIENTS.map((n) => [n.key, parseDecimal(values[n.key] ?? "")])) as Nutrients;
      return api.quickEntry({
        date,
        meal,
        kind: "quick",
        name: name.trim() || t.quick.defaultName,
        nutrients: { ...nutrients, energyKcal: nutrients.energyKcal ?? Number.NaN },
      });
    },
    // only the entry: onSuccess also gets the variables, which the variadic done() would add as entries
    onSuccess: (entry) => onDone(entry),
  });

  const unit = (k: NutrientKey) => NUTRIENTS.find((n) => n.key === k)!.unit;
  return (
    <View style={{ gap: 12 }}>
      <Muted>{t.quick.hint}</Muted>
      <View>
        <Label>{t.quick.name}</Label>
        <Input value={name} onChangeText={setName} placeholder={t.quick.defaultName} maxLength={200} />
      </View>
      <View style={{ gap: 6 }}>
        {MAIN.map((k) => (
          <NutrientRow
            key={k}
            label={t.nutrients[k]}
            unit={unit(k)}
            value={values[k] ?? ""}
            onChange={(v) => setValues({ ...values, [k]: v })}
            autoFocus={k === "energyKcal"}
          />
        ))}
      </View>
      <ErrorText>{save.error && errorText(t, save.error)}</ErrorText>
      <Button
        title={t.amount.add}
        icon="check"
        onPress={() => save.mutate()}
        disabled={parseDecimal(values.energyKcal ?? "") === null}
        busy={save.isPending}
      />
    </View>
  );
}
