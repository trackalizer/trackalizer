import { Link } from "@tanstack/react-router";
import { useI18n } from "../i18n/index.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const TABS = [
  { to: "/shopping", key: "list", icon: "shopping_cart", exact: true },
  { to: "/shopping/receipts", key: "receipts", icon: "receipt_long", exact: false },
  { to: "/shopping/stock", key: "stock", icon: "inventory_2", exact: true },
  { to: "/shopping/prices", key: "prices", icon: "sell", exact: true },
] as const satisfies readonly { to: string; key: string; icon: IconName; exact: boolean }[];

/** Tabs of the shopping area: list, receipts, stock, prices. */
export function ShoppingTabs() {
  const { t } = useI18n();
  return (
    <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-stone-200 dark:border-stone-800" aria-label={t.overview.areas.shopping}>
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          to={tab.to}
          activeOptions={{ exact: tab.exact, includeSearch: false }}
          className="-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
          activeProps={{ className: "!border-brand-600 font-semibold !text-brand-700 dark:!text-brand-500" }}
        >
          <Icon name={tab.icon} className="size-4" />
          {t.receipts.tabs[tab.key]}
        </Link>
      ))}
    </nav>
  );
}
