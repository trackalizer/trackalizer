import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addressLine, contactGroups, contactName, type Address, type ContactDto, type ContactInput } from "@trackalizer/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DateTimeField } from "../components/DateTimeField.tsx";
import { Button, Card, Chip, ErrorText, Icon, Input, Label, Muted, type IconName } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { CALENDAR_QUERY, dayDate } from "../lib/calendar.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { CONTACTS_QUERY } from "./(tabs)/contacts.tsx";

type Form = Omit<ContactDto, "id" | "updatedAt">;

const empty: Form = {
  firstName: "",
  lastName: "",
  nickname: "",
  company: "",
  phones: [],
  emails: [],
  addresses: [],
  birthday: null,
  dates: [],
  notes: "",
  favorite: false,
  groups: [],
};

/** A contact: `id` shows it (call, text, mail, map) with "edit"; without `id` a new one. */
export default function ContactScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { api } = useSession();
  const { t } = useI18n();
  const c = useTheme();
  const [editing, setEditing] = useState(!id);
  const contact = useQuery({ queryKey: [...CONTACTS_QUERY, id], queryFn: () => api.contact(id!), enabled: !!id });

  if (id && !contact.data) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        {contact.error ? <ErrorText>{errorText(t, contact.error)}</ErrorText> : <ActivityIndicator color={c.brand} />}
      </View>
    );
  }
  if (contact.data && !editing) return <ContactView contact={contact.data} onEdit={() => setEditing(true)} />;
  return <ContactForm contact={contact.data ?? null} onDone={() => setEditing(false)} />;
}

function useFormatDate() {
  const { locale } = useI18n();
  return (d: string) =>
    d.startsWith("--")
      ? dayDate(`2000${d.slice(1)}`).toLocaleDateString(locale, { day: "numeric", month: "long" })
      : dayDate(d).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
}

function ContactView({ contact: x, onEdit }: { contact: ContactDto; onEdit: () => void }) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const formatDate = useFormatDate();
  const favorite = useMutation({
    mutationFn: () => api.updateContact(x.id, { ...x, favorite: !x.favorite }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONTACTS_QUERY }),
  });
  const open = (url: string) => void Linking.openURL(url);

  const line = (icon: IconName, text: string, label: string, onPress?: () => void, extra?: { icon: IconName; label: string; onPress: () => void }) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}>
      <Icon name={icon} color={c.muted} />
      <Pressable style={{ flex: 1 }} onPress={onPress} disabled={!onPress}>
        <Text style={{ color: onPress ? c.brand : c.text, fontSize: 15 }}>{text}</Text>
        {label ? <Muted style={{ fontSize: 12 }}>{label}</Muted> : null}
      </Pressable>
      {extra && (
        <Pressable hitSlop={10} accessibilityLabel={extra.label} onPress={extra.onPress}>
          <Icon name={extra.icon} color={c.brand} />
        </Pressable>
      )}
    </View>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }}>
      <Stack.Screen
        options={{
          title: contactName(x),
          headerRight: () => (
            <Pressable hitSlop={10} onPress={() => favorite.mutate()} accessibilityLabel={t.contacts.fields.favorite}>
              <Icon name={x.favorite ? "star" : "star-outline"} color={x.favorite ? "#d97706" : c.muted} />
            </Pressable>
          ),
        }}
      />
      {(x.nickname || (x.company && (x.firstName || x.lastName))) && (
        <Muted>{[x.nickname && `„${x.nickname}“`, x.firstName || x.lastName ? x.company : ""].filter(Boolean).join(" · ")}</Muted>
      )}
      {(x.phones.length > 0 || x.emails.length > 0 || x.addresses.length > 0) && (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {x.phones.map((p, i) => (
            <View key={`p${i}`}>
              {line("call", p.value, p.label, () => open(`tel:${p.value.replace(/\s/g, "")}`), {
                icon: "sms",
                label: t.contacts.sms,
                onPress: () => open(`sms:${p.value.replace(/\s/g, "")}`),
              })}
            </View>
          ))}
          {x.emails.map((p, i) => (
            <View key={`e${i}`}>{line("mail-outline", p.value, p.label, () => open(`mailto:${p.value}`))}</View>
          ))}
          {x.addresses.map((a, i) => (
            <View key={`a${i}`}>{line("place", addressLine(a), a.label, () => open(`geo:0,0?q=${encodeURIComponent(addressLine(a))}`))}</View>
          ))}
        </Card>
      )}
      {(x.birthday || x.dates.length > 0) && (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {x.birthday && line("cake", formatDate(x.birthday), t.contacts.fields.birthday)}
          {x.dates.map((d, i) => (
            <View key={`d${i}`}>{line("event", formatDate(d.date), d.label)}</View>
          ))}
        </Card>
      )}
      {x.notes ? (
        <Card>
          <Text style={{ color: c.text }}>{x.notes}</Text>
        </Card>
      ) : null}
      {x.groups.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {x.groups.map((g) => (
            <Chip key={g} label={g} selected={false} onPress={() => {}} />
          ))}
        </View>
      )}
      <Button title={t.contacts.edit} icon="edit" variant="secondary" onPress={onEdit} />
    </ScrollView>
  );
}

/** Date with optional year ("--MM-DD" when the year is unknown). */
function ContactDateInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const c = useTheme();
  const noYear = value.startsWith("--");
  const shown = noYear ? `2000${value.slice(1)}` : value;
  return (
    <View style={{ gap: 6 }}>
      <DateTimeField mode="date" label={label} value={shown} placeholder={t.contacts.noDate} onChange={(v) => onChange(noYear ? `-${v.slice(4)}` : v)} />
      {value ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Switch value={noYear} onValueChange={(v) => onChange(v ? `-${shown.slice(4)}` : shown)} />
          <Text style={{ color: c.text }}>{t.contacts.noYear}</Text>
        </View>
      ) : null}
    </View>
  );
}

function ContactForm({ contact, onDone }: { contact: ContactDto | null; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const k = t.contacts;
  const c = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(contact ? { ...empty, ...contact } : empty);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: CONTACTS_QUERY });
    void queryClient.invalidateQueries({ queryKey: CALENDAR_QUERY });
  };
  const save = useMutation({
    mutationFn: () => {
      const input: ContactInput = {
        ...form,
        phones: form.phones.filter((p) => p.value.trim()),
        emails: form.emails.filter((p) => p.value.trim()),
        addresses: form.addresses.filter((a) => addressLine(a)),
        dates: form.dates.filter((d) => d.label.trim() && d.date),
      };
      return contact ? api.updateContact(contact.id, input) : api.createContact(input);
    },
    onSuccess: (saved) => {
      refresh();
      if (contact) onDone();
      else router.replace({ pathname: "/contact", params: { id: saved.id } });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteContact(contact!.id),
    onSuccess: () => {
      refresh();
      router.back();
    },
  });

  const removeIcon = (onPress: () => void) => (
    <Pressable hitSlop={10} accessibilityLabel={t.common.remove} onPress={onPress}>
      <Icon name="close" color={c.muted} />
    </Pressable>
  );
  const addLink = (label: string, onPress: () => void) => (
    <Pressable onPress={onPress} hitSlop={6}>
      <Text style={{ color: c.brand, fontSize: 14 }}>+ {label}</Text>
    </Pressable>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: contact ? contactName(contact) : k.add, headerRight: undefined }} />
      <Card style={{ gap: 8 }}>
        {(["firstName", "lastName", "nickname", "company"] as const).map((key) => (
          <View key={key} style={{ gap: 4 }}>
            <Label>{k.fields[key]}</Label>
            <Input value={form[key]} onChangeText={(v) => set(key, v)} maxLength={key === "company" ? 200 : 100} accessibilityLabel={k.fields[key]} autoFocus={key === "firstName" && !contact} />
          </View>
        ))}
      </Card>

      {(["phones", "emails"] as const).map((key) => (
        <Card key={key} style={{ gap: 8 }}>
          <Label>{k.fields[key]}</Label>
          {form[key].map((p, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <Input
                value={p.label}
                placeholder={k.label}
                maxLength={50}
                style={{ width: 90 }}
                accessibilityLabel={k.label}
                onChangeText={(v) => set(key, form[key].map((x, j) => (j === i ? { ...x, label: v } : x)))}
              />
              <Input
                value={p.value}
                maxLength={key === "emails" ? 200 : 50}
                style={{ flex: 1 }}
                keyboardType={key === "emails" ? "email-address" : "phone-pad"}
                autoCapitalize="none"
                accessibilityLabel={k.fields[key]}
                onChangeText={(v) => set(key, form[key].map((x, j) => (j === i ? { ...x, value: v } : x)))}
              />
              {removeIcon(() => set(key, form[key].filter((_, j) => j !== i)))}
            </View>
          ))}
          {addLink(k.addField[key], () => set(key, [...form[key], { label: form[key].length ? "" : k.defaultLabels[key], value: "" }]))}
        </Card>
      ))}

      <Card style={{ gap: 8 }}>
        <Label>{k.fields.addresses}</Label>
        {form.addresses.map((a, i) => {
          const update = (patch: Partial<Address>) => set("addresses", form.addresses.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <View key={i} style={{ gap: 6, paddingBottom: 6 }}>
              <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                <Input value={a.label} placeholder={k.label} maxLength={50} style={{ flex: 1 }} onChangeText={(v) => update({ label: v })} />
                {removeIcon(() => set("addresses", form.addresses.filter((_, j) => j !== i)))}
              </View>
              <Input value={a.street} placeholder={k.street} maxLength={200} onChangeText={(v) => update({ street: v })} />
              <View style={{ flexDirection: "row", gap: 6 }}>
                <Input value={a.postalCode} placeholder={k.postalCode} maxLength={20} style={{ width: 90 }} keyboardType="number-pad" onChangeText={(v) => update({ postalCode: v })} />
                <Input value={a.city} placeholder={k.city} maxLength={100} style={{ flex: 1 }} onChangeText={(v) => update({ city: v })} />
              </View>
              <Input value={a.country} placeholder={k.country} maxLength={100} onChangeText={(v) => update({ country: v })} />
            </View>
          );
        })}
        {addLink(k.addField.addresses, () =>
          set("addresses", [...form.addresses, { label: form.addresses.length ? "" : k.defaultLabels.addresses, street: "", postalCode: "", city: "", country: "" }]),
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <Label>{k.fields.birthday}</Label>
        <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}>
            <ContactDateInput label={k.fields.birthday} value={form.birthday ?? ""} onChange={(v) => set("birthday", v || null)} />
          </View>
          {form.birthday ? removeIcon(() => set("birthday", null)) : null}
        </View>
        <Label>{k.fields.dates}</Label>
        {form.dates.map((d, i) => (
          <View key={i} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <Input
                value={d.label}
                placeholder={k.dateLabel}
                maxLength={50}
                style={{ flex: 1 }}
                onChangeText={(v) => set("dates", form.dates.map((x, j) => (j === i ? { ...x, label: v } : x)))}
              />
              {removeIcon(() => set("dates", form.dates.filter((_, j) => j !== i)))}
            </View>
            <ContactDateInput label={d.label || k.dateLabel} value={d.date} onChange={(v) => set("dates", form.dates.map((x, j) => (j === i ? { ...x, date: v } : x)))} />
          </View>
        ))}
        {addLink(k.addField.dates, () => set("dates", [...form.dates, { label: "", date: "" }]))}
      </Card>

      <GroupsCard value={form.groups} onChange={(g) => set("groups", g)} />

      <Card style={{ gap: 8 }}>
        <Label>{k.fields.notes}</Label>
        <Input value={form.notes} onChangeText={(v) => set("notes", v)} maxLength={5000} multiline style={{ minHeight: 80, textAlignVertical: "top" }} accessibilityLabel={k.fields.notes} />
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ color: c.text, flex: 1, fontSize: 15 }}>{k.fields.favorite}</Text>
          <Switch value={form.favorite} onValueChange={(v) => set("favorite", v)} />
        </View>
      </Card>

      <ErrorText>{save.error || remove.error ? errorText(t, save.error ?? remove.error) : null}</ErrorText>
      <Button title={t.common.save} icon="check" onPress={() => save.mutate()} busy={save.isPending} />
      {contact && (
        <Button
          title={k.delete}
          icon="delete-outline"
          variant="ghost"
          busy={remove.isPending}
          onPress={() =>
            Alert.alert(k.confirmDelete(contactName(contact)), undefined, [
              { text: t.common.cancel, style: "cancel" },
              { text: t.common.remove, style: "destructive", onPress: () => remove.mutate() },
            ])
          }
        />
      )}
    </ScrollView>
  );
}

/** Groups as chips: tap to remove, type a new one or tap one used elsewhere. */
function GroupsCard({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useI18n();
  const { api } = useSession();
  const [text, setText] = useState("");
  const all = useQuery({ queryKey: CONTACTS_QUERY, queryFn: api.contacts });
  const has = (g: string) => value.some((v) => v.toLocaleLowerCase() === g.toLocaleLowerCase());
  const suggestions = contactGroups(all.data ?? []).filter((g) => !has(g));
  const add = (raw: string) => {
    const g = raw.trim().slice(0, 50);
    if (g && !has(g) && value.length < 20) onChange([...value, g]);
    setText("");
  };
  return (
    <Card style={{ gap: 8 }}>
      <Label>{t.contacts.fields.groups}</Label>
      {value.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {value.map((g) => (
            <Chip key={g} label={`${g}  ✕`} selected onPress={() => onChange(value.filter((x) => x !== g))} />
          ))}
        </View>
      )}
      <Input value={text} onChangeText={setText} placeholder={t.contacts.groupPlaceholder} maxLength={50} onSubmitEditing={() => add(text)} onBlur={() => text.trim() && add(text)} returnKeyType="done" />
      {suggestions.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {suggestions.slice(0, 10).map((g) => (
            <Chip key={g} label={`+ ${g}`} selected={false} onPress={() => add(g)} />
          ))}
        </View>
      )}
    </Card>
  );
}
