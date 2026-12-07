import { Link, useSearch } from "@tanstack/react-router";
import { useI18n } from "../i18n/index.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const TABS = [
  { to: "/nutrition", key: "day", icon: "today" },
  { to: "/nutrition/week", key: "week", icon: "date_range" },
  { to: "/nutrition/month", key: "month", icon: "calendar_month" },
  { to: "/nutrition/foods", key: "foods", icon: "grocery" },
  { to: "/nutrition/goals", key: "goals", icon: "flag" },
] as const satisfies readonly { to: string; key: string; icon: IconName }[];

/** Tabs of the nutrition area; day, week and month keep the selected date. */
export function NutritionTabs() {
  const { t } = useI18n();
  const { date } = useSearch({ strict: false }) as { date?: string };

  return (
    <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-stone-200 dark:border-stone-800" aria-label={t.nav.nutrition}>
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          to={tab.to}
          search={tab.key === "goals" || !date ? {} : { date }}
          activeOptions={{ exact: true, includeSearch: false }}
          className="-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
          activeProps={{ className: "!border-brand-600 font-semibold !text-brand-700 dark:!text-brand-500" }}
        >
          <Icon name={tab.icon} className="size-4" />
          {t.tabs[tab.key]}
        </Link>
      ))}
    </nav>
  );
}
