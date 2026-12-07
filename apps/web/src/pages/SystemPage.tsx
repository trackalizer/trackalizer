import { AdminMcpLogCard } from "../components/McpLog.tsx";
import { UsersCard } from "../components/UsersCard.tsx";
import { authClient } from "../lib/auth.ts";
import { AndroidAppCard } from "../components/AndroidAppCard.tsx";
import { BackupCard } from "../components/BackupCard.tsx";
import { McpCard } from "../components/McpCard.tsx";
import { PolarClientCard } from "../components/PolarCards.tsx";
import { SecurityDataCard } from "../components/SecurityDataCard.tsx";
import { SectionLayout } from "../components/SectionLayout.tsx";
import { ConnectionsOverview, type ConnectionItem } from "../components/ConnectionsOverview.tsx";
import { JobLogCard } from "../components/JobLog.tsx";
import { useI18n } from "../i18n/index.tsx";

/** System settings: only for admins (the server rejects the rest anyway). */
export function SystemLayout() {
  const { t } = useI18n();
  const { data: session } = authClient.useSession();
  if (session?.user.role !== "admin") {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <h1 className="text-lg font-semibold">{t.nav.system}</h1>
        <div className="card text-sm text-stone-500">{t.users.adminOnly}</div>
      </div>
    );
  }
  return (
    <SectionLayout
      title={t.nav.system}
      items={[
        { to: "/system/users", label: t.users.title, icon: "group" },
        { to: "/system/backup", label: t.backup.title, icon: "backup" },
        { to: "/system/app", label: t.android.title, icon: "mobile" },
        {
          to: "/system/connections",
          label: t.connections.title,
          icon: "hub",
          children: systemConnections(t).map(({ hint: _, ...item }) => item),
        },
        { to: "/system/log", label: t.jobLog.title, icon: "history" },
      ]}
    />
  );
}

export const SystemBackupPage = BackupCard;
export const SystemAppPage = () => <AndroidAppCard manage />;
export const SystemMcpPage = () => (
  <div className="space-y-6">
    <McpCard />
    <AdminMcpLogCard />
  </div>
);
export const SystemPolarPage = PolarClientCard;

type T = ReturnType<typeof useI18n>["t"];
const systemConnections = (t: T): ConnectionItem[] => [
  { to: "/system/connections/polar", label: t.polar.title, icon: "watch", hint: t.connections.hints.polarClient },
  { to: "/system/connections/securities", label: t.securityData.title, icon: "candlestick_chart", hint: t.connections.hints.securities },
  { to: "/system/connections/mcp", label: t.mcp.title, icon: "network_check", hint: t.connections.hints.mcp },
];

export function SystemConnectionsPage() {
  const { t } = useI18n();
  return <ConnectionsOverview intro={t.connections.systemIntro} items={systemConnections(t)} />;
}
export const SystemSecuritiesPage = SecurityDataCard;
export const SystemLogPage = JobLogCard;
export const SystemUsersPage = UsersCard;
