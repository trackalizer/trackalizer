import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { addressLine, contactGroups, contactName, contactMatches, contactSortKey, inGroup, type Address, type ContactDto, type ContactInput } from "@trackalizer/shared";
import { useState, type FormEvent } from "react";
import { useDialogs } from "../components/Confirm.tsx";
import { Icon } from "../components/Icon.tsx";
import { Modal } from "../components/Modal.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { dayDate } from "../lib/calendar.ts";

/** Address book: search, favourites first, each contact as a card with edit. */
export function ContactsPage() {
  const { t } = useI18n();
  const k = t.contacts;
  const search = useSearch({ from: "/app/contacts" });
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const { data: contacts = [], isLoading } = useQuery({ queryKey: ["contacts"], queryFn: () => api.contacts() });
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const open = (id: string | undefined) => void navigate({ to: "/contacts", search: id ? { id } : {}, replace: !id });
  const selected = search.id ? contacts.find((c) => c.id === search.id) : undefined;
  const editingContact = editingId ? contacts.find((c) => c.id === editingId) : undefined;

  const [group, setGroup] = useState<string | null>(null);
  const groups = contactGroups(contacts);
  const activeGroup = group && groups.some((g) => g.toLocaleLowerCase() === group.toLocaleLowerCase()) ? group : null;
  const list = contacts
    .filter((c) => contactMatches(c, query) && (!activeGroup || inGroup(c, activeGroup)))
    .sort((a, b) => contactSortKey(a).localeCompare(contactSortKey(b)));
  const favorites = query || activeGroup ? [] : list.filter((c) => c.favorite);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">{k.title}</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}>
          <Icon name="person_add" className="size-4" />
          {k.add}
        </button>
      </div>
      <div className="relative">
        <Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
        <input className="input pl-9" placeholder={k.search} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={k.search} />
      </div>
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={k.fields.groups}>
          {[null, ...groups].map((g) => {
            const on = (g === null && !activeGroup) || (g !== null && activeGroup?.toLocaleLowerCase() === g.toLocaleLowerCase());
            return (
              <button
                key={g ?? ""}
                type="button"
                aria-pressed={on}
                onClick={() => setGroup(g)}
                className={`rounded-full px-3 py-1 text-sm ${on ? "bg-brand-700 text-white" : "bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700"}`}
              >
                {g ?? k.allGroups}
                {g !== null && <span className="ml-1.5 opacity-70">{contacts.filter((c) => inGroup(c, g)).length}</span>}
              </button>
            );
          })}
        </div>
      )}

      {isLoading ? (
        <div className="card text-sm text-stone-500">{t.common.loading}</div>
      ) : contacts.length === 0 ? (
        <div className="card text-sm text-stone-500">{k.empty}</div>
      ) : (
        <>
          {favorites.length > 0 && <ContactCards title={k.favorites} contacts={favorites} onEdit={setEditingId} />}
          <ContactCards title={favorites.length > 0 ? k.all : undefined} contacts={list} onEdit={setEditingId} />
        </>
      )}

      {creating && <ContactForm contact={null} onClose={() => setCreating(false)} />}
      {editingContact && <ContactForm contact={editingContact} startEditing onClose={() => setEditingId(null)} />}
      {selected && <ContactForm contact={selected} onClose={() => open(undefined)} />}
    </div>
  );
}

/** Contacts as business cards: everything at a glance, with edit and favourite on each card. */
function ContactCards({ title, contacts, onEdit }: { title?: string; contacts: ContactDto[]; onEdit: (id: string) => void }) {
  const { t, locale } = useI18n();
  const k = t.contacts;
  const queryClient = useQueryClient();
  const favorite = useMutation({
    mutationFn: (c: ContactDto) => api.updateContact(c.id, { ...c, favorite: !c.favorite }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["contacts"] }),
  });
  if (contacts.length === 0) return <div className="card text-sm text-stone-500">{k.noMatch}</div>;
  const link = "min-w-0 truncate hover:text-brand-700 hover:underline dark:hover:text-brand-500";
  return (
    <section className="space-y-2">
      {title && <h2 className="text-sm font-semibold text-stone-500">{title}</h2>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {contacts.map((c) => {
          const sub = [c.nickname && `„${c.nickname}“`, c.firstName || c.lastName ? c.company : ""].filter(Boolean).join(" · ");
          return (
            <li key={c.id} className="card flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-700 font-semibold text-white">
                  {initials(c)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{contactName(c)}</p>
                  {sub && <p className="truncate text-sm text-stone-500">{sub}</p>}
                </div>
                <button
                  type="button"
                  className={`rounded p-1 ${c.favorite ? "text-amber-500" : "text-stone-400 hover:text-amber-500"}`}
                  aria-label={c.favorite ? k.unfavorite : k.favorite}
                  title={c.favorite ? k.unfavorite : k.favorite}
                  aria-pressed={c.favorite}
                  onClick={() => favorite.mutate(c)}
                >
                  <Icon name={c.favorite ? "star_fill" : "star"} className="size-5" />
                </button>
              </div>
              <div className="flex-1 space-y-1.5 text-sm">
                {c.phones.map((p, i) => (
                  <p key={`p${i}`} className="flex items-center gap-2">
                    <Icon name="call" className="size-4 shrink-0 text-stone-400" />
                    <a className={link} href={`tel:${p.value.replace(/\s/g, "")}`}>{p.value}</a>
                    {p.label && <span className="shrink-0 text-xs text-stone-500">{p.label}</span>}
                  </p>
                ))}
                {c.emails.map((p, i) => (
                  <p key={`e${i}`} className="flex items-center gap-2">
                    <Icon name="mail" className="size-4 shrink-0 text-stone-400" />
                    <a className={link} href={`mailto:${p.value}`}>{p.value}</a>
                    {p.label && <span className="shrink-0 text-xs text-stone-500">{p.label}</span>}
                  </p>
                ))}
                {c.addresses.map((a, i) => (
                  <p key={`a${i}`} className="flex items-start gap-2">
                    <Icon name="location_on" className="mt-0.5 size-4 shrink-0 text-stone-400" />
                    <a className={`${link} whitespace-normal`} href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(addressLine(a))}`} target="_blank" rel="noreferrer">
                      {addressLine(a)}
                    </a>
                  </p>
                ))}
                {c.birthday && (
                  <p className="flex items-center gap-2">
                    <Icon name="cake" className="size-4 shrink-0 text-stone-400" />
                    {formatContactDate(c.birthday, locale)}
                  </p>
                )}
                {c.dates.map((d, i) => (
                  <p key={`d${i}`} className="flex items-center gap-2">
                    <Icon name="event" className="size-4 shrink-0 text-stone-400" />
                    {d.label}: {formatContactDate(d.date, locale)}
                  </p>
                ))}
                {c.notes && <p className="line-clamp-2 text-stone-500">{c.notes}</p>}
                {c.groups.length > 0 && (
                  <p className="flex flex-wrap gap-1 pt-1">
                    {c.groups.map((g) => (
                      <span key={g} className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                        {g}
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <button type="button" className="btn-secondary w-full" onClick={() => onEdit(c.id)}>
                <Icon name="edit" className="size-4" />
                {k.edit}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function formatContactDate(d: string, locale: string): string {
  return d.startsWith("--")
    ? dayDate(`2000${d.slice(1)}`).toLocaleDateString(locale, { day: "numeric", month: "long" })
    : dayDate(d).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
}

function initials(c: ContactDto): string {
  const parts = (c.firstName || c.lastName ? [c.firstName, c.lastName] : [contactName(c)]).filter(Boolean);
  return parts.map((p) => p[0]!.toUpperCase()).join("").slice(0, 2);
}

/**
 * Day, month and an optional year (empty = unknown, stored as --MM-DD like vCard). Emits "" until
 * day and month are chosen.
 */
function ContactDateField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { t, locale } = useI18n();
  const [day, setDay] = useState(value ? String(+value.slice(-2)) : "");
  const [month, setMonth] = useState(value ? String(+value.slice(-5, -3)) : "");
  const [year, setYear] = useState(value && !value.startsWith("--") ? value.slice(0, 4) : "");
  const emit = (d: string, m: string, y: string) => {
    if (!d || !m) return onChange("");
    // Days beyond the month (31 April) are cut to its last day; without a year February has 29
    const last = new Date(Date.UTC(/^\d{4}$/.test(y) ? +y : 2000, +m, 0)).getUTCDate();
    const dd = String(Math.min(+d, last)).padStart(2, "0");
    const mm = m.padStart(2, "0");
    onChange(/^\d{4}$/.test(y) ? `${y}-${mm}-${dd}` : `--${mm}-${dd}`);
  };
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 15)).toLocaleDateString(locale, { month: "long", timeZone: "UTC" }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        id={id}
        className="input w-20"
        aria-label={t.contacts.day}
        value={day}
        onChange={(e) => {
          setDay(e.target.value);
          emit(e.target.value, month, year);
        }}
      >
        <option value="">{t.contacts.day}</option>
        {Array.from({ length: 31 }, (_, i) => (
          <option key={i} value={String(i + 1)}>{i + 1}.</option>
        ))}
      </select>
      <select
        className="input w-36"
        aria-label={t.contacts.month}
        value={month}
        onChange={(e) => {
          setMonth(e.target.value);
          emit(day, e.target.value, year);
        }}
      >
        <option value="">{t.contacts.month}</option>
        {months.map((name, i) => (
          <option key={i} value={String(i + 1)}>{name}</option>
        ))}
      </select>
      <input
        className="input w-24"
        inputMode="numeric"
        placeholder={t.contacts.year}
        aria-label={t.contacts.year}
        maxLength={4}
        value={year}
        onChange={(e) => {
          const y = e.target.value.replace(/\D/g, "");
          setYear(y);
          if (y.length === 0 || y.length === 4) emit(day, month, y);
        }}
      />
      <span className="text-xs text-stone-500">{t.contacts.yearOptional}</span>
    </div>
  );
}

/** Groups as removable chips; typing adds one (Enter or comma), existing groups are suggested. */
function GroupInput({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const { data: contacts = [] } = useQuery({ queryKey: ["contacts"], queryFn: () => api.contacts() });
  const suggestions = contactGroups(contacts).filter((g) => !value.some((v) => v.toLocaleLowerCase() === g.toLocaleLowerCase()));
  const add = (raw: string) => {
    const g = raw.trim().slice(0, 50);
    if (g && !value.some((v) => v.toLocaleLowerCase() === g.toLocaleLowerCase()) && value.length < 20) onChange([...value, g]);
    setText("");
  };
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((g) => (
            <span key={g} className="inline-flex items-center gap-1 rounded-full bg-stone-100 py-1 pr-1 pl-3 text-sm dark:bg-stone-800">
              {g}
              <button type="button" className="rounded-full p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100" aria-label={t.common.remove} onClick={() => onChange(value.filter((x) => x !== g))}>
                <Icon name="close" className="size-4" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          id={id}
          className="input"
          list={`${id}-list`}
          placeholder={t.contacts.groupPlaceholder}
          value={text}
          maxLength={50}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(text);
            }
          }}
          onBlur={() => text.trim() && add(text)}
        />
        <datalist id={`${id}-list`}>
          {suggestions.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {suggestions.slice(0, 8).map((g) => (
            <button key={g} type="button" className="rounded-full border border-stone-300 px-2 py-0.5 text-xs text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800" onClick={() => add(g)}>
              + {g}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const emptyAddress: Address = { label: "", street: "", postalCode: "", city: "", country: "" };

function ContactForm({ contact, onClose, startEditing = false }: { contact: ContactDto | null; onClose: () => void; startEditing?: boolean }) {
  const { t, locale } = useI18n();
  const k = t.contacts;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(!contact || startEditing);
  const [form, setForm] = useState<Omit<ContactDto, "id" | "updatedAt">>(() => ({
    firstName: contact?.firstName ?? "",
    lastName: contact?.lastName ?? "",
    nickname: contact?.nickname ?? "",
    company: contact?.company ?? "",
    phones: contact?.phones ?? [],
    emails: contact?.emails ?? [],
    addresses: contact?.addresses ?? [],
    birthday: contact?.birthday ?? null,
    dates: contact?.dates ?? [],
    notes: contact?.notes ?? "",
    favorite: contact?.favorite ?? false,
    groups: contact?.groups ?? [],
  }));
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["contacts"] });
    void queryClient.invalidateQueries({ queryKey: ["calendar"] });
  };
  const save = useMutation({
    mutationFn: () => {
      const input: ContactInput = {
        ...form,
        phones: form.phones.filter((p) => p.value.trim()),
        emails: form.emails.filter((p) => p.value.trim()),
        addresses: form.addresses.filter((a) => addressLine(a)),
        dates: form.dates.filter((d) => d.label.trim() && d.date),
        birthday: form.birthday || null,
      };
      return contact ? api.updateContact(contact.id, input) : api.createContact(input);
    },
    onSuccess: () => {
      done();
      if (contact && !startEditing) setEditing(false);
      else onClose();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteContact(contact!.id),
    onSuccess: () => {
      done();
      onClose();
    },
  });
  const toggleFavorite = useMutation({
    mutationFn: () => api.updateContact(contact!.id, { ...contact!, favorite: !contact!.favorite }),
    onSuccess: done,
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const formatDate = (d: string) => formatContactDate(d, locale);

  if (contact && !editing) {
    const c = contact;
    return (
      <Modal title={contactName(c)} onClose={onClose}>
        <div className="space-y-4 text-sm">
          {(c.nickname || (c.company && (c.firstName || c.lastName))) && (
            <p className="text-stone-500">{[c.nickname && `„${c.nickname}“`, c.firstName || c.lastName ? c.company : ""].filter(Boolean).join(" · ")}</p>
          )}
          {c.phones.map((p, i) => (
            <div key={`p${i}`} className="flex items-center gap-3">
              <Icon name="call" className="size-4 text-stone-400" />
              <a className="flex-1 hover:underline" href={`tel:${p.value.replace(/\s/g, "")}`}>{p.value}</a>
              {p.label && <span className="text-xs text-stone-500">{p.label}</span>}
              <a href={`sms:${p.value.replace(/\s/g, "")}`} className="text-stone-400 hover:text-brand-700" aria-label={k.sms}>
                <Icon name="sms" className="size-4" />
              </a>
            </div>
          ))}
          {c.emails.map((p, i) => (
            <div key={`e${i}`} className="flex items-center gap-3">
              <Icon name="mail" className="size-4 text-stone-400" />
              <a className="flex-1 break-all hover:underline" href={`mailto:${p.value}`}>{p.value}</a>
              {p.label && <span className="text-xs text-stone-500">{p.label}</span>}
            </div>
          ))}
          {c.addresses.map((a, i) => (
            <div key={`a${i}`} className="flex items-start gap-3">
              <Icon name="location_on" className="mt-0.5 size-4 text-stone-400" />
              <a className="flex-1 hover:underline" href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(addressLine(a))}`} target="_blank" rel="noreferrer">
                {a.street && <span className="block">{a.street}</span>}
                <span className="block">{[a.postalCode, a.city].filter(Boolean).join(" ")}</span>
                {a.country && <span className="block">{a.country}</span>}
              </a>
              {a.label && <span className="text-xs text-stone-500">{a.label}</span>}
            </div>
          ))}
          {c.birthday && (
            <div className="flex items-center gap-3">
              <Icon name="cake" className="size-4 text-stone-400" />
              <span>{formatDate(c.birthday)}</span>
            </div>
          )}
          {c.dates.map((d, i) => (
            <div key={`d${i}`} className="flex items-center gap-3">
              <Icon name="event" className="size-4 text-stone-400" />
              <span>
                {d.label}: {formatDate(d.date)}
              </span>
            </div>
          ))}
          {c.notes && <p className="whitespace-pre-wrap text-stone-600 dark:text-stone-400">{c.notes}</p>}
          {c.groups.length > 0 && (
            <p className="flex flex-wrap gap-1">
              {c.groups.map((g) => (
                <span key={g} className="rounded-full bg-stone-100 px-2 py-0.5 text-xs dark:bg-stone-800">{g}</span>
              ))}
            </p>
          )}
          <div className="flex flex-wrap gap-2 border-t border-stone-200 pt-4 dark:border-stone-800">
            <button className="btn-primary" onClick={() => setEditing(true)}>
              <Icon name="edit" className="size-4" />
              {k.edit}
            </button>
            <button className="btn-secondary" onClick={() => toggleFavorite.mutate()} disabled={toggleFavorite.isPending}>
              <Icon name={c.favorite ? "star_fill" : "star"} className="size-4" />
              {c.favorite ? k.unfavorite : k.favorite}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const row = "grid grid-cols-[7rem_1fr_auto] items-center gap-2";
  const removeButton = (onClick: () => void) => (
    <button type="button" className="p-1 text-stone-400 hover:text-red-600" aria-label={t.common.remove} onClick={onClick}>
      <Icon name="close" className="size-4" />
    </button>
  );

  return (
    <Modal title={contact ? k.edit : k.add} onClose={contact && !startEditing ? () => setEditing(false) : onClose}>
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          {(["firstName", "lastName", "nickname", "company"] as const).map((key) => (
            <div key={key}>
              <label className="label" htmlFor={`contact-${key}`}>{k.fields[key]}</label>
              <input id={`contact-${key}`} className="input" value={form[key]} onChange={(e) => set(key, e.target.value)} maxLength={key === "company" ? 200 : 100} autoFocus={key === "firstName" && !contact} />
            </div>
          ))}
        </div>

        {(["phones", "emails"] as const).map((key) => (
          <div key={key} className="space-y-2">
            <span className="label">{k.fields[key]}</span>
            {form[key].map((p, i) => (
              <div key={i} className={row}>
                <input className="input" placeholder={k.label} value={p.label} maxLength={50} aria-label={k.label} onChange={(e) => set(key, form[key].map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input
                  className="input"
                  type={key === "emails" ? "email" : "tel"}
                  value={p.value}
                  maxLength={key === "emails" ? 200 : 50}
                  aria-label={k.fields[key]}
                  onChange={(e) => set(key, form[key].map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                />
                {removeButton(() => set(key, form[key].filter((_, j) => j !== i)))}
              </div>
            ))}
            <button type="button" className="text-sm text-brand-700 hover:underline dark:text-brand-500" onClick={() => set(key, [...form[key], { label: form[key].length ? "" : k.defaultLabels[key], value: "" }])}>
              + {k.addField[key]}
            </button>
          </div>
        ))}

        <div className="space-y-2">
          <span className="label">{k.fields.addresses}</span>
          {form.addresses.map((a, i) => {
            const update = (patch: Partial<Address>) => set("addresses", form.addresses.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="space-y-2 rounded-lg bg-stone-50 p-3 dark:bg-stone-900">
                <div className="flex gap-2">
                  <input className="input" placeholder={k.label} value={a.label} maxLength={50} aria-label={k.label} onChange={(e) => update({ label: e.target.value })} />
                  {removeButton(() => set("addresses", form.addresses.filter((_, j) => j !== i)))}
                </div>
                <input className="input" placeholder={k.street} value={a.street} maxLength={200} aria-label={k.street} onChange={(e) => update({ street: e.target.value })} />
                <div className="grid grid-cols-[6rem_1fr] gap-2">
                  <input className="input" placeholder={k.postalCode} value={a.postalCode} maxLength={20} aria-label={k.postalCode} onChange={(e) => update({ postalCode: e.target.value })} />
                  <input className="input" placeholder={k.city} value={a.city} maxLength={100} aria-label={k.city} onChange={(e) => update({ city: e.target.value })} />
                </div>
                <input className="input" placeholder={k.country} value={a.country} maxLength={100} aria-label={k.country} onChange={(e) => update({ country: e.target.value })} />
              </div>
            );
          })}
          <button type="button" className="text-sm text-brand-700 hover:underline dark:text-brand-500" onClick={() => set("addresses", [...form.addresses, { ...emptyAddress, label: form.addresses.length ? "" : k.defaultLabels.addresses }])}>
            + {k.addField.addresses}
          </button>
        </div>

        <div className="space-y-2">
          <label className="label" htmlFor="contact-birthday">{k.fields.birthday}</label>
          <ContactDateField id="contact-birthday" value={form.birthday ?? ""} onChange={(v) => set("birthday", v || null)} />
        </div>

        <div className="space-y-2">
          <span className="label">{k.fields.dates}</span>
          {form.dates.map((d, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input className="input w-40" placeholder={k.dateLabel} value={d.label} maxLength={50} aria-label={k.dateLabel} onChange={(e) => set("dates", form.dates.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <ContactDateField id={`contact-date-${i}`} value={d.date} onChange={(v) => set("dates", form.dates.map((x, j) => (j === i ? { ...x, date: v } : x)))} />
              {removeButton(() => set("dates", form.dates.filter((_, j) => j !== i)))}
            </div>
          ))}
          <button type="button" className="text-sm text-brand-700 hover:underline dark:text-brand-500" onClick={() => set("dates", [...form.dates, { label: "", date: "" }])}>
            + {k.addField.dates}
          </button>
        </div>

        <div>
          <label className="label" htmlFor="contact-notes">{k.fields.notes}</label>
          <textarea id="contact-notes" className="input min-h-20" value={form.notes} maxLength={5000} onChange={(e) => set("notes", e.target.value)} />
        </div>
        <div className="space-y-2">
          <label className="label" htmlFor="contact-groups">{k.fields.groups}</label>
          <GroupInput id="contact-groups" value={form.groups} onChange={(g) => set("groups", g)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.favorite} onChange={(e) => set("favorite", e.target.checked)} />
          {k.fields.favorite}
        </label>

        {(save.error ?? remove.error) && <p className="text-sm text-red-600">{errorText(t, save.error ?? remove.error)}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          {contact && (
            <button
              type="button"
              className="btn-secondary text-red-700 dark:text-red-400"
              disabled={remove.isPending}
              onClick={async () => (await confirm(k.confirmDelete(contactName(contact)))) && remove.mutate()}
            >
              <Icon name="delete" className="size-4" />
              {t.common.delete}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
