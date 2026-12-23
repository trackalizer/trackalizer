import { TwoFactorCard } from "../components/TwoFactorCard.tsx";
import { OwnMcpLogCard } from "../components/McpLog.tsx";
import { AndroidAppCard } from "../components/AndroidAppCard.tsx";
import { PolarConnectionCard } from "../components/PolarCards.tsx";
import { PaperlessCard } from "../components/PaperlessCard.tsx";
import { BookingSourceCard } from "../components/BookingSourceCard.tsx";
import { OffAccountCard } from "../components/OffAccountCard.tsx";
import { ImportCard } from "../components/ImportCard.tsx";
import { useMutation } from "@tanstack/react-query";
import { useDialogs } from "../components/Confirm.tsx";
import { describeUserAgent } from "@trackalizer/shared";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Avatar } from "../components/Avatar.tsx";
import { AiFeatureCard } from "../components/AiFeatureCard.tsx";
import { AiSettingsCard } from "../components/AiSettingsCard.tsx";
import { ApiTokensCard } from "../components/ApiTokensCard.tsx";
import { SessionsCards } from "../components/SessionsCards.tsx";
import { BodyCard } from "../components/BodyCard.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import { SectionLayout } from "../components/SectionLayout.tsx";
import { ConnectionsOverview, type ConnectionItem } from "../components/ConnectionsOverview.tsx";
import { AreasCard } from "../components/AreasCard.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { authClient } from "../lib/auth.ts";
import { squareThumbnail } from "../lib/image.ts";

function Card({ icon, title, hint, children }: { icon: IconName; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name={icon} className="size-5 text-brand-700 dark:text-brand-500" />
          {title}
        </h2>
        {hint && <p className="mt-1 text-sm text-stone-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Profile area: account, body data, security; more sub-pages can be added to the list. */
export function ProfileLayout() {
  const { t } = useI18n();
  return (
    <SectionLayout
      title={t.nav.profile}
      items={[
        { to: "/profile/account", label: t.profile.sections.account, icon: "person" },
        { to: "/profile/areas", label: t.profile.sections.areas, icon: "menu" },
        { to: "/profile/body", label: t.profile.sections.body, icon: "monitor_weight" },
        { to: "/profile/security", label: t.profile.sections.security, icon: "lock" },
        { to: "/profile/sessions", label: t.profile.sections.sessions, icon: "devices" },
        {
          to: "/profile/ai",
          label: t.profile.sections.ai,
          icon: "wand_stars",
          children: [
            { to: "/profile/ai/estimate", label: t.ai.features.estimate, icon: "restaurant" },
            { to: "/profile/ai/label", label: t.ai.features.label, icon: "document_scanner" },
            { to: "/profile/ai/body", label: t.ai.features.body, icon: "monitor_weight" },
            { to: "/profile/ai/dates", label: t.ai.features.dates, icon: "event" },
            { to: "/profile/ai/receipt", label: t.ai.features.receipt, icon: "receipt_long" },
            { to: "/profile/ai/vehicle", label: t.ai.features.vehicle, icon: "directions_car" },
            { to: "/profile/ai/statement", label: t.ai.features.statement, icon: "account_balance" },
          ],
        },
        {
          to: "/profile/connections",
          label: t.connections.title,
          icon: "hub",
          children: profileConnections(t).map(({ hint: _, ...item }) => item),
        },
        { to: "/profile/tokens", label: t.profile.sections.tokens, icon: "key" },
        { to: "/profile/app", label: t.android.title, icon: "mobile" },
      ]}
    />
  );
}

export const ProfileAccountPage = AccountCard;
export const ProfileAreasPage = AreasCard;
export const ProfileBodyPage = BodyCard;
export const ProfileSessionsPage = SessionsCards;
export const ProfileAiPage = AiSettingsCard;
export const ProfileTokensPage = () => (
  <div className="space-y-6">
    <ApiTokensCard />
    <OwnMcpLogCard />
  </div>
);
export const ProfilePolarPage = PolarConnectionCard;
export const ProfilePaperlessPage = PaperlessCard;
export const ProfileBookingSourcePage = BookingSourceCard;
export const ProfileOffPage = OffAccountCard;
export const ProfileImportPage = ImportCard;

type T = ReturnType<typeof useI18n>["t"];
const profileConnections = (t: T): ConnectionItem[] => [
  { to: "/profile/connections/polar", label: t.profile.sections.polar, icon: "watch", hint: t.connections.hints.polar },
  { to: "/profile/connections/paperless", label: t.profile.sections.paperless, icon: "description", hint: t.connections.hints.paperless },
  { to: "/profile/connections/booking-source", label: t.profile.sections.bookingSource, icon: "account_balance", hint: t.connections.hints.bookingSource },
  { to: "/profile/connections/openfoodfacts", label: t.profile.sections.openFoodFacts, icon: "grocery", hint: t.connections.hints.openFoodFacts },
  { to: "/profile/connections/myfitnesspal", label: t.profile.sections.myFitnessPal, icon: "upload_file", hint: t.connections.hints.myFitnessPal },
];

export function ProfileConnectionsPage() {
  const { t } = useI18n();
  return <ConnectionsOverview intro={t.connections.profileIntro} items={profileConnections(t)} />;
}
export const ProfileAiEstimatePage = () => <AiFeatureCard feature="estimate" />;
export const ProfileAiLabelPage = () => <AiFeatureCard feature="label" />;
export const ProfileAiBodyPage = () => <AiFeatureCard feature="body" />;
export const ProfileAiDatesPage = () => <AiFeatureCard feature="dates" />;
export const ProfileAiReceiptPage = () => <AiFeatureCard feature="receipt" />;
export const ProfileAiVehiclePage = () => <AiFeatureCard feature="vehicle" />;
export const ProfileAiStatementPage = () => <AiFeatureCard feature="statement" />;

export function ProfileSecurityPage() {
  return (
    <>
      <PasswordCard />
      <TwoFactorCard />
      <PasskeyCard />
    </>
  );
}

function AccountCard() {
  const { t } = useI18n();
  const { confirm } = useDialogs();
  const p = t.profile;
  const { data: session, refetch } = authClient.useSession();
  const user = session!.user;
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(user.name);
  const [saved, setSaved] = useState(false);

  const photo = useMutation({
    mutationFn: async (file: File | null) => (file ? api.uploadPhoto(await squareThumbnail(file)) : api.deletePhoto()),
    onSuccess: () => refetch(),
  });
  const rename = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.updateUser({ name: name.trim() });
      if (error) throw error;
    },
    onSuccess: () => {
      setSaved(true);
      refetch();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    rename.mutate();
  }

  return (
    <Card icon="person" title={p.account}>
      <div className="flex items-center gap-4">
        <Avatar name={user.name} image={user.image} className="size-20 text-2xl" />
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={photo.isPending} onClick={() => fileInput.current?.click()}>
            <Icon name="photo_camera" className="size-4" />
            {user.image ? p.changePhoto : p.uploadPhoto}
          </button>
          {user.image && (
            <button className="btn-secondary" disabled={photo.isPending} onClick={async () => (await confirm(p.confirmRemovePhoto, { confirmLabel: t.common.remove })) && photo.mutate(null)}>
              <Icon name="delete" className="size-4" />
              {p.removePhoto}
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) photo.mutate(file);
            }}
          />
        </div>
      </div>
      {photo.error && <p className="text-sm text-red-600">{errorText(t, photo.error, p.photoFailed)}</p>}

      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="profile-name">{p.name}</label>
          <input id="profile-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        </div>
        <div>
          <span className="label">{p.email}</span>
          <p className="py-2 text-sm text-stone-500">{user.email}</p>
        </div>
        <button className="btn-primary" disabled={rename.isPending || name.trim() === user.name}>{t.common.save}</button>
      </form>
      {saved && <p className="text-sm text-stone-500">{t.common.saved}</p>}
      {rename.error && <p className="text-sm text-red-600">{errorText(t, rename.error)}</p>}
    </Card>
  );
}

function PasswordCard() {
  const { t } = useI18n();
  const p = t.profile;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);

  const change = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.changePassword({
        currentPassword: current,
        newPassword: next,
        revokeOtherSessions: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setDone(true);
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setDone(false);
    change.mutate();
  }

  return (
    <Card icon="lock" title={p.password} hint={p.passwordHint}>
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="password-current">{p.currentPassword}</label>
          <input
            id="password-current"
            type="password"
            autoComplete="current-password"
            className="input"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="password-new">{p.newPassword}</label>
          <input
            id="password-new"
            type="password"
            autoComplete="new-password"
            minLength={12}
            className="input"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
          />
        </div>
        <button className="btn-primary" disabled={change.isPending}>{p.changePassword}</button>
      </form>
      {done && <p className="text-sm text-stone-500">{p.passwordChanged}</p>}
      {change.error && <p className="text-sm text-red-600">{errorText(t, change.error)}</p>}
    </Card>
  );
}

/** Name for a new passkey: browser and system ("Chrome unter Windows"); can be renamed later. */
function defaultPasskeyName(t: ReturnType<typeof useI18n>["t"]): string {
  const d = describeUserAgent(navigator.userAgent);
  if (d.client && d.os) return t.sessions.on(d.client, d.os);
  return d.os ?? d.client ?? t.settings.passkeyDefaultName;
}

function PasskeyCard() {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const { data: passkeys, refetch } = authClient.useListPasskeys();
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  async function addPasskey() {
    setMessage(null);
    const result = await authClient.passkey.addPasskey({ name: defaultPasskeyName(t) });
    if (result?.error) return setMessage(t.settings.passkeyFailed);
    setMessage(t.settings.passkeyAdded);
    refetch();
  }

  async function deletePasskey(id: string, name: string) {
    if (!(await confirm(t.settings.confirmDeletePasskey(name)))) return;
    await authClient.passkey.deletePasskey({ id });
    refetch();
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    const { error } = await authClient.passkey.updatePasskey({ id: editing.id, name: editing.name.trim() });
    if (error) return setMessage(errorText(t, error));
    setEditing(null);
    refetch();
  }

  return (
    <Card icon="key" title={t.settings.passkeys} hint={t.settings.passkeysHint}>
      {passkeys && passkeys.length > 0 && (
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {passkeys.map((pk) => {
            const name = pk.name ?? t.settings.passkeyDefaultName;
            return editing?.id === pk.id ? (
              <li key={pk.id} className="py-2">
                <form onSubmit={rename} className="flex gap-2">
                  <input
                    className="input"
                    aria-label={t.settings.passkeyName}
                    value={editing.name}
                    maxLength={100}
                    autoFocus
                    onChange={(e) => setEditing({ id: pk.id, name: e.target.value })}
                  />
                  <button className="btn-primary shrink-0">{t.common.save}</button>
                  <button type="button" className="btn-secondary shrink-0" onClick={() => setEditing(null)}>
                    {t.common.cancel}
                  </button>
                </form>
              </li>
            ) : (
              <li key={pk.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate">{name}</p>
                  {pk.createdAt && <p className="text-xs text-stone-500">{t.settings.passkeyCreated(dateFmt.format(new Date(pk.createdAt)))}</p>}
                </div>
                <button
                  className="inline-flex items-center gap-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                  onClick={() => setEditing({ id: pk.id, name })}
                >
                  <Icon name="edit" className="size-4" />
                  {t.settings.renamePasskey}
                </button>
                <button className="inline-flex items-center gap-1 text-stone-400 hover:text-red-600" onClick={() => deletePasskey(pk.id, name)}>
                  <Icon name="delete" className="size-4" />
                  {t.common.remove}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {message && <p className="text-sm text-stone-600 dark:text-stone-400">{message}</p>}
      <button className="btn-primary" onClick={addPasskey}>
        <Icon name="add" className="size-4" />
        {t.settings.addPasskey}
      </button>
    </Card>
  );
}

/** Profile → Android app: download for every account. */
export const ProfileAppPage = () => <AndroidAppCard />;
