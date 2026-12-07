import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  breakdownByMeal,
  formatMoney,
  groupEntries,
  MEALS,
  sumCosts,
  sumNutrients,
  type BreakdownKey,
  type DiaryDayDto,
  type DiaryEntryDto,
  type Meal,
} from "@trackalizer/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Button, Card, ErrorText, Icon, Muted } from "../ui.tsx";
import { errorText, useI18n } from "../../i18n/index.ts";
import { addDays, formatAmount, formatNutrient, today } from "../../lib/format.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";

/** Day view: calories against the target, macros, and the meals with their entries. */
export function DiaryView() {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const router = useRouter();
  const [date, setDate] = useState(today());
  // Week/month view and the overview open a day via the route parameter.
  const param = useLocalSearchParams<{ date?: string }>().date;
  useEffect(() => {
    if (param) setDate(param);
  }, [param]);
  const day = useQuery({ queryKey: ["diary", date], queryFn: () => api.diary(date) });
  const [breakdown, setBreakdown] = useState<BreakdownKey | null>(null);

  const dateLabel = (() => {
    const offset = Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(`${today()}T12:00:00`).getTime()) / 86_400_000);
    if (offset === 0) return t.day.today;
    if (offset === -1) return t.day.yesterday;
    if (offset === 1) return t.day.tomorrow;
    return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00`));
  })();

  return (
    <>
      <ScrollView
        contentContainerStyle={{ padding: 14, gap: 12 }}
        refreshControl={<RefreshControl refreshing={day.isRefetching} onRefresh={() => void day.refetch()} />}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Pressable onPress={() => setDate(addDays(date, -1))} hitSlop={12} accessibilityLabel="−1">
            <Icon name="chevron-left" size={28} />
          </Pressable>
          <Pressable onPress={() => setDate(today())}>
            <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{dateLabel}</Text>
          </Pressable>
          <Pressable onPress={() => setDate(addDays(date, 1))} hitSlop={12} accessibilityLabel="+1">
            <Icon name="chevron-right" size={28} />
          </Pressable>
        </View>

        {day.isPending ? (
          <ActivityIndicator color={c.brand} style={{ marginTop: 40 }} />
        ) : day.error ? (
          <Card>
            <ErrorText>{errorText(t, day.error)}</ErrorText>
            <Button title={t.common.retry} variant="secondary" onPress={() => void day.refetch()} />
          </Card>
        ) : (
          <>
            <Summary
              day={day.data}
              onPress={() => router.push({ pathname: "/goals", params: { date } })}
              breakdown={breakdown}
              onBreakdown={setBreakdown}
            />
            {breakdown && day.data.entries.length > 0 && (
              <Breakdown
                day={day.data}
                nutrient={breakdown}
                onClose={() => setBreakdown(null)}
                onOpen={(e) => router.push({ pathname: "/entry", params: { id: e.id, date } })}
              />
            )}
            {MEALS.map((meal) => (
              <MealCard
                key={meal}
                meal={meal}
                date={date}
                entries={day.data.entries.filter((e) => e.meal === meal)}
                onAdd={() => router.push({ pathname: "/add", params: { date, meal } })}
                onCopy={() => router.push({ pathname: "/copy", params: { date, meal } })}
                onSaveDish={() => router.push({ pathname: "/dish", params: { date, meal } })}
                onOpen={(e) => router.push({ pathname: "/entry", params: { id: e.id, date } })}
              />
            ))}
          </>
        )}
      </ScrollView>
    </>
  );
}

const MACROS = ["protein", "carbs", "fat"] as const;

/** Where a nutrient of the day comes from: meals with amount and share, tapped open to their entries. */
function Breakdown({
  day,
  nutrient,
  onClose,
  onOpen,
}: {
  day: DiaryDayDto;
  nutrient: BreakdownKey;
  onClose: () => void;
  onOpen: (e: DiaryEntryDto) => void;
}) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const [open, setOpen] = useState<Meal[]>([]);
  const target = day.targets.status === "ok" ? day.targets.targets[nutrient] : null;
  const rows = breakdownByMeal(day.entries, nutrient, target);
  const percent = (share: number) => new Intl.NumberFormat(locale, { style: "percent" }).format(share);
  const amount = (e: DiaryEntryDto) =>
    e.kind !== "food"
      ? e.kind === "estimate"
        ? t.add.estimate
        : t.add.quick
      : e.servingCount && e.servingLabel
        ? `${formatAmount(locale, e.servingCount)} × ${e.servingLabel}`
        : `${formatAmount(locale, e.amount)} ${e.unit}`;
  return (
    <Card style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: c.text, fontWeight: "600" }}>{nutrient === "energyKcal" ? "kcal" : t.nutrients[nutrient]}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Muted style={{ fontSize: 12 }}>{target ? t.day.breakdownOfTarget : t.day.breakdownOfTotal}</Muted>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.common.close}>
            <Icon name="close" size={18} color={c.muted} />
          </Pressable>
        </View>
      </View>
      {rows.map((row) => {
        const expanded = open.includes(row.meal);
        return (
          <View key={row.meal}>
            <Pressable
              onPress={() => setOpen(expanded ? open.filter((m) => m !== row.meal) : [...open, row.meal])}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }, pressed && { opacity: 0.6 }]}
            >
              <Icon name={expanded ? "expand-more" : "chevron-right"} size={18} color={c.muted} />
              <Text style={{ color: c.text, flex: 1 }}>{t.meals[row.meal]}</Text>
              <Text style={{ color: c.text, fontWeight: "600" }}>{formatNutrient(locale, nutrient, row.value)}</Text>
              <Muted style={{ width: 44, textAlign: "right" }}>{row.share !== null ? percent(row.share) : ""}</Muted>
            </Pressable>
            {expanded && (
              <View style={{ marginLeft: 8, paddingLeft: 12, borderLeftWidth: 1, borderColor: c.border }}>
                {row.entries.map(({ entry: e, value }) => (
                  <Pressable
                    key={e.id}
                    onPress={() => onOpen(e)}
                    style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 }, pressed && { opacity: 0.6 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: c.text }} numberOfLines={1}>{e.name}</Text>
                      <Muted style={{ fontSize: 12 }}>{amount(e)}</Muted>
                    </View>
                    <Text style={{ color: c.text }}>{formatNutrient(locale, nutrient, value)}</Text>
                    <View style={{ width: 44 }} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        );
      })}
    </Card>
  );
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const c = useTheme();
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: c.border, overflow: "hidden" }}>
      <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color }} />
    </View>
  );
}

export function Summary({
  day,
  onPress,
  breakdown,
  onBreakdown,
}: {
  day: DiaryDayDto;
  onPress: () => void;
  /** With `onBreakdown`, calories and each macro toggle a breakdown by meal (shown by the caller). */
  breakdown?: BreakdownKey | null;
  onBreakdown?: (key: BreakdownKey | null) => void;
}) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const router = useRouter();
  const [showMissing, setShowMissing] = useState(false);
  // Foods of the day without a price yet (each once; quick entries never have one)
  const missing = [...new Map(day.entries.filter((e) => e.kind === "food" && e.foodId && e.cost === null).map((e) => [e.foodId!, e])).values()];
  const canBreak = !!onBreakdown && day.entries.length > 0;
  // Inner pressables take the tap, so the rest of the card still opens the goals.
  const toggle = (k: BreakdownKey, children: ReactNode) =>
    canBreak ? (
      <Pressable
        onPress={() => onBreakdown(breakdown === k ? null : k)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ expanded: breakdown === k }}
        accessibilityLabel={t.day.breakdownHint(k === "energyKcal" ? "kcal" : t.nutrients[k])}
        style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 2 }, pressed && { opacity: 0.6 }]}
      >
        {children}
        <Icon name={breakdown === k ? "expand-less" : "expand-more"} size={18} color={breakdown === k ? c.brand : c.muted} />
      </Pressable>
    ) : (
      children
    );
  const kcal = day.totals.energyKcal ?? 0;
  const targets = day.targets.status === "ok" ? day.targets.targets : null;
  const diff = targets ? targets.energyKcal - kcal : 0;
  const over = targets && diff < 0;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={t.goals.title} style={({ pressed }) => pressed && { opacity: 0.7 }}>
    <Card>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        {toggle(
          "energyKcal",
          <Text style={{ color: c.text, fontSize: 28, fontWeight: "700" }}>
            {formatNutrient(locale, "energyKcal", kcal, false)}
            <Text style={{ fontSize: 14, fontWeight: "400", color: c.muted }}>
              {" "}
              {targets ? t.day.of(formatNutrient(locale, "energyKcal", targets.energyKcal)) : "kcal"}
            </Text>
          </Text>,
        )}
        {targets && (
          <Text style={{ color: over ? c.warn : c.brand, fontWeight: "600" }}>
            {(over ? t.day.over : t.day.left)(formatNutrient(locale, "energyKcal", Math.abs(diff)))}
          </Text>
        )}
      </View>
      {targets ? <Bar value={kcal} max={targets.energyKcal} color={over ? c.warn : c.brand} /> : <Muted>{t.day.noTargets}</Muted>}
      <View style={{ flexDirection: "row", gap: 12 }}>
        {(["protein", "carbs", "fat"] as const).map((k) => (
          <View key={k} style={{ flex: 1, gap: 4 }}>
            {toggle(k, <Muted>{t.nutrients[k]}</Muted>)}
            <Text style={{ color: c.text, fontWeight: "600" }}>
              {formatNutrient(locale, k, day.totals[k] ?? 0)}
              {targets && <Text style={{ color: c.muted, fontWeight: "400" }}> / {formatNutrient(locale, k, targets[k], false)}</Text>}
            </Text>
            {targets && <Bar value={day.totals[k] ?? 0} max={targets[k]} color={c.brand} />}
          </View>
        ))}
      </View>
      <WeekLine day={day} />
      {(day.cost || missing.length > 0) && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Icon name="payments" size={16} color={c.muted} />
          {day.cost && <Text style={{ color: c.text, fontWeight: "600" }}>{t.day.cost(formatMoney(day.cost.cents, "EUR", locale))}</Text>}
          {day.cost && day.cost.coverage < 1 && (
            <Muted style={{ fontSize: 12 }}>{t.day.costCoverage(new Intl.NumberFormat(locale, { style: "percent" }).format(day.cost.coverage))}</Muted>
          )}
          {missing.length > 0 && (
            <Pressable
              onPress={() => setShowMissing(!showMissing)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityState={{ expanded: showMissing }}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center" }, pressed && { opacity: 0.6 }]}
            >
              <Text style={{ color: c.brand, fontSize: 12 }}>{t.day.missingPrices(missing.length)}</Text>
              <Icon name={showMissing ? "expand-less" : "expand-more"} size={16} color={c.brand} />
            </Pressable>
          )}
        </View>
      )}
      {showMissing &&
        missing.map((e) => (
          <Pressable
            key={e.foodId}
            onPress={() => router.push({ pathname: "/price-add", params: { foodId: e.foodId! } })}
            accessibilityRole="button"
            accessibilityHint={t.receipts.addPrice}
            style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 22 }, pressed && { opacity: 0.6 }]}
          >
            <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>{e.name}</Text>
            <Icon name="add" size={16} color={c.brand} />
            <Text style={{ color: c.brand, fontSize: 12 }}>{t.receipts.addPrice}</Text>
          </Pressable>
        ))}
    </Card>
    </Pressable>
  );
}

function MealCard({
  meal,
  date,
  entries,
  onAdd,
  onCopy,
  onSaveDish,
  onOpen,
}: {
  meal: Meal;
  date: string;
  entries: DiaryEntryDto[];
  onAdd: () => void;
  onCopy: () => void;
  onSaveDish: () => void;
  onOpen: (e: DiaryEntryDto) => void;
}) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: api.deleteEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["diary", date] }),
  });
  const removeGroup = useMutation({
    mutationFn: api.deleteEntryGroup,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["diary", date] }),
  });
  const sums = sumNutrients(entries.map((e) => e.nutrients));
  const kcal = sums.energyKcal ?? 0;
  const cost = sumCosts(entries.map((e) => ({ cost: e.cost, energyKcal: e.nutrients.energyKcal })));
  const money = (cents: number) => formatMoney(Math.round(cents), "EUR", locale);

  const detail = (e: DiaryEntryDto) => {
    if (e.kind !== "food") return e.kind === "estimate" ? t.add.estimate : t.add.quick;
    const amount = `${formatAmount(locale, e.amount)} ${e.unit}${e.cost !== null ? ` · ${money(e.cost)}` : ""}`;
    return e.servingCount && e.servingLabel ? `${formatAmount(locale, e.servingCount)} × ${e.servingLabel} · ${amount}` : amount;
  };

  // Only the dish's own trash button deletes all its parts – a stray tap on the header (between
  // entries that open on tap) must not offer it – and the question names the whole dish.
  const confirmGroup = (id: string, name: string, count: number) =>
    Alert.alert(t.dishes.confirmDeleteGroup(name), t.dishes.confirmDeleteGroupDetail(count), [
      { text: t.common.cancel, style: "cancel" },
      { text: t.dishes.deleteGroupButton(count), style: "destructive", onPress: () => removeGroup.mutate(id) },
    ]);

  const entryRow = (e: DiaryEntryDto) => (
    <Pressable
      key={e.id}
      onPress={() => onOpen(e)}
      onLongPress={() =>
        Alert.alert(t.day.deleteEntry(e.name), undefined, [
          { text: t.common.cancel, style: "cancel" },
          { text: t.day.delete, style: "destructive", onPress: () => remove.mutate(e.id) },
        ])
      }
      style={({ pressed }) => [{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 4 }, pressed && { opacity: 0.6 }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text }} numberOfLines={1}>{e.name}</Text>
        <Muted>{detail(e)}</Muted>
      </View>
      <Text style={{ color: c.text }}>{formatNutrient(locale, "energyKcal", e.nutrients.energyKcal)}</Text>
    </Pressable>
  );

  return (
    <Card style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{t.meals[meal]}</Text>
        <View style={{ alignItems: "flex-end" }}>
          <Muted>
            {formatNutrient(locale, "energyKcal", kcal)}
            {cost ? ` · ${money(cost.cents)}` : ""}
          </Muted>
          {entries.length > 0 && (
            <Muted style={{ fontSize: 12 }}>
              {MACROS.map((k) => `${t.day.macroShort[k]} ${formatNutrient(locale, k, sums[k] === null ? null : Math.round(sums[k]), false)}`).join(" · ")}
            </Muted>
          )}
        </View>
      </View>
      {entries.length === 0 && <Muted>{t.day.empty}</Muted>}
      {groupEntries(entries).map((row) =>
        row.kind === "entry" ? (
          entryRow(row.entry)
        ) : (
          <View key={row.id}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 }}>
              <Icon name="bookmark" size={16} color={c.brand} />
              {/* Marked as a dish: its name is often the same as one of its parts */}
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: "600" }} numberOfLines={1}>{row.name}</Text>
                <Muted>{t.dishes.groupInfo(row.entries.length)}</Muted>
              </View>
              <Text style={{ color: c.text, fontWeight: "600" }}>
                {formatNutrient(locale, "energyKcal", row.entries.reduce((s, e) => s + (e.nutrients.energyKcal ?? 0), 0))}
              </Text>
              <Pressable
                onPress={() => confirmGroup(row.id, row.name, row.entries.length)}
                accessibilityRole="button"
                accessibilityLabel={t.dishes.delete}
                accessibilityHint={t.dishes.deleteGroup}
                hitSlop={8}
                style={({ pressed }) => [{ marginLeft: 6 }, pressed && { opacity: 0.6 }]}
              >
                <Icon name="delete-outline" size={20} color={c.muted} />
              </Pressable>
            </View>
            <View style={{ marginLeft: 7, paddingLeft: 12, borderLeftWidth: 1, borderColor: c.border }}>{row.entries.map(entryRow)}</View>
          </View>
        ),
      )}
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Button title={t.day.add} icon="add" variant="ghost" onPress={onAdd} style={{ paddingHorizontal: 0 }} />
        {entries.length > 0 && (
          <Button title={t.dishes.save} icon="bookmark-add" variant="ghost" onPress={onSaveDish} style={{ paddingHorizontal: 0 }} />
        )}
        <Button title={t.day.copy} icon="content-copy" variant="ghost" onPress={onCopy} style={{ paddingHorizontal: 0 }} />
      </View>
    </Card>
  );
}

/** The day's place in its week: weekend split and – from Tuesday on – the week so far and the day's budget. */
function WeekLine({ day }: { day: DiaryDayDto }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const w = t.day.week;
  const n = new Intl.NumberFormat(locale);
  const split = day.targets.status === "ok" ? day.targets.split : null;
  const week = day.week;
  if (!split && !(week && week.plannedBefore > 0)) return null;
  const diff = week ? week.eatenBefore - week.plannedBefore : 0;
  return (
    <View style={{ gap: 2 }}>
      {split && (
        <Muted style={split.belowBmr ? { color: c.warn } : undefined}>
          {split.weekend ? w.weekend(n.format(split.extra)) : w.weekday(n.format(Math.round((2 * split.extra) / 5)))}
        </Muted>
      )}
      {week && week.plannedBefore > 0 && (
        <>
          <Muted>{w.soFar(n.format(week.eatenBefore), n.format(week.plannedBefore), `${diff > 0 ? "+" : ""}${n.format(diff)}`)}</Muted>
          <Text style={{ color: c.text, fontWeight: "600" }}>{w.budget(n.format(week.budget))}</Text>
        </>
      )}
    </View>
  );
}
