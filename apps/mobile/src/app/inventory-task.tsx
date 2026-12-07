import { useMutation, useQuery } from "@tanstack/react-query";
import { moneyInputValue, parseMoney, type InventoryDetailDto, type InventoryTaskDto, type InventoryTaskInput } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { INVENTORY_QUERY, useInventoryFinish } from "../components/inventory/format.ts";
import { Button, Card, Chip, ErrorText, Input, Label } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

/**
 * A task of an item (due date, repeating every n months) or a history entry already done (repair,
 * battery replaced) with its cost: new (`history=1` starts as a history entry), or with `taskId`
 * changed or deleted.
 */
export default function InventoryTaskScreen() {
  const { id, taskId, history } = useLocalSearchParams<{ id: string; taskId?: string; history?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const query = useQuery({ queryKey: [...INVENTORY_QUERY, id], queryFn: () => api.inventoryItem(id) });
  if (!query.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {query.error ? <ErrorText>{errorText(t, query.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  const task = taskId ? ([...query.data.tasks, ...query.data.history].find((x) => x.id === taskId) ?? null) : null;
  return <TaskForm item={query.data} task={task} history={task ? task.doneAt !== null : history === "1"} />;
}

function TaskForm({ item, task, history: initialHistory }: { item: InventoryDetailDto; task: InventoryTaskDto | null; history: boolean }) {
  const { api } = useSession();
  const { t, locale } = useI18n();
  const k = t.inventory;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const finish = useInventoryFinish();
  // A new row can switch between "due" and "already done"; an existing one keeps its kind
  const [history, setHistory] = useState(initialHistory);
  const [title, setTitle] = useState(task?.title ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? today());
  const [interval, setIntervalText] = useState(task?.intervalMonths != null ? String(task.intervalMonths) : "");
  const [doneAt, setDoneAt] = useState(task?.doneAt ?? today());
  const [cost, setCost] = useState(task?.cost != null ? moneyInputValue(task.cost, locale) : "");
  const [note, setNote] = useState(task?.note ?? "");
  const [invalid, setInvalid] = useState(false);
  const done = (d: InventoryDetailDto) => {
    finish(d);
    router.back();
  };
  const save = useMutation({ mutationFn: (input: InventoryTaskInput) => api.inventoryTask(item.id, task?.id ?? null, input), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.inventoryTask(item.id, task!.id, null), onSuccess: done });

  const submit = () => {
    const months = interval.trim() ? Number(interval.trim()) : null;
    const cents = history && cost.trim() ? parseMoney(cost) : null;
    const ok =
      title.trim().length > 0 &&
      (history || months === null || (Number.isInteger(months) && months >= 1 && months <= 120)) &&
      (!history || !cost.trim() || (cents !== null && cents >= 0));
    setInvalid(!ok);
    if (!ok) return;
    save.mutate(
      history
        ? // A done row keeps the due day and repetition it had (null for a plain history entry)
          { title: title.trim(), dueDate: task?.dueDate ?? null, intervalMonths: task?.intervalMonths ?? null, doneAt, cost: cents, note }
        : { title: title.trim(), dueDate, intervalMonths: months, doneAt: null, cost: null, note },
    );
  };

  const heading = task ? (history ? k.editHistory : k.editTask) : history ? k.newHistory : k.newTask;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Stack.Screen options={{ title: `${heading} · ${item.name}` }} />
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 8 }}>
          {!task && (
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Chip label={k.kindTask} selected={!history} onPress={() => setHistory(false)} />
              <Chip label={k.kindHistory} selected={history} onPress={() => setHistory(true)} />
            </View>
          )}
          <Label>{k.taskTitle}</Label>
          <Input value={title} onChangeText={setTitle} placeholder={history ? k.historyTitlePlaceholder : k.taskTitlePlaceholder} maxLength={100} autoFocus={!task} accessibilityLabel={k.taskTitle} />
          {history ? (
            <>
              <DateTimeField mode="date" value={doneAt} onChange={setDoneAt} label={k.doneAt} />
              <Label>{k.cost}</Label>
              <Input value={cost} onChangeText={setCost} keyboardType="decimal-pad" accessibilityLabel={k.cost} />
            </>
          ) : (
            <>
              <DateTimeField mode="date" value={dueDate} onChange={setDueDate} label={k.dueDate} />
              <Label>{k.repeatMonths}</Label>
              <Input value={interval} onChangeText={setIntervalText} keyboardType="number-pad" accessibilityLabel={k.repeatMonths} />
            </>
          )}
          <Label>{k.note}</Label>
          <Input value={note} onChangeText={setNote} maxLength={1000} accessibilityLabel={k.note} />
        </Card>
        {invalid && <ErrorText>{t.errors.invalid_input}</ErrorText>}
        {(save.error ?? remove.error) && <ErrorText>{errorText(t, save.error ?? remove.error)}</ErrorText>}
        <Button title={t.common.save} icon="check" onPress={submit} busy={save.isPending} />
        {task && (
          <Button
            title={k.delete}
            icon="delete-outline"
            variant="secondary"
            busy={remove.isPending}
            onPress={() =>
              Alert.alert(k.confirmDeleteTask(task.title), undefined, [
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
