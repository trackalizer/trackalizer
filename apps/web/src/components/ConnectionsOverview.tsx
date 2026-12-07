import { Link } from "@tanstack/react-router";
import { useI18n } from "../i18n/index.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface ConnectionItem {
  to: string;
  label: string;
  icon: IconName;
  hint: string;
}

/** Overview of a group of connections (Profile / System → Connections): one link per service. */
export function ConnectionsOverview({ intro, items }: { intro: string; items: ConnectionItem[] }) {
  const { t } = useI18n();
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="hub" className="size-5 text-brand-700 dark:text-brand-500" />
          {t.connections.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{intro}</p>
      </div>
      <ul className="divide-y divide-stone-100 dark:divide-stone-800">
        {items.map((item) => (
          <li key={item.to}>
            <Link to={item.to} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-3 hover:bg-stone-50 dark:hover:bg-stone-800/60">
              <Icon name={item.icon} className="size-5 text-stone-500" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="block text-xs text-stone-500">{item.hint}</span>
              </span>
              <Icon name="chevron_right" className="size-5 text-stone-400" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
