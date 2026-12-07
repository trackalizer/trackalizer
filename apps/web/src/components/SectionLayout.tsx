import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Icon, type IconName } from "./Icon.tsx";

export interface SectionItem {
  to: string;
  label: string;
  icon: IconName;
  /** Sub-pages, shown below the item while it or one of them is open. */
  children?: SectionItem[];
}

const link =
  "inline-flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm text-stone-600 hover:bg-stone-100 md:flex dark:text-stone-400 dark:hover:bg-stone-800";
const active = `${link} bg-stone-100 font-semibold !text-brand-700 dark:bg-stone-800 dark:!text-brand-500`;

/**
 * Area with sub-pages (profile, system settings): navigation on the left on wide screens, as
 * scrollable tabs on the phone; the sub-page renders next to it. Items can have one level of
 * sub-pages (e.g. AI → its functions), indented on wide screens.
 */
export function SectionLayout({ title, items }: { title: string; items: SectionItem[] }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const nav = useRef<HTMLElement>(null);
  // On the phone the tabs scroll sideways: keep the open page's tab visible.
  useEffect(() => {
    nav.current?.querySelector("[data-status=active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-lg font-semibold">{title}</h1>
      <div className="grid gap-4 md:grid-cols-[200px_1fr] md:gap-6">
        <nav ref={nav} aria-label={title} className="-mx-1 flex gap-1 overflow-x-auto px-1 md:mx-0 md:flex-col md:overflow-visible md:px-0">
          {items.map((item) => {
            const open = item.children && (pathname === item.to || pathname.startsWith(`${item.to}/`));
            return [
              <Link
                key={item.to}
                to={item.to}
                className={link}
                activeOptions={{ exact: !!item.children }}
                activeProps={{ className: active }}
              >
                <Icon name={item.icon} className="size-5" />
                {item.label}
              </Link>,
              ...(open
                ? item.children!.map((child) => (
                    <Link
                      key={child.to}
                      to={child.to}
                      className={`${link} md:ml-7`}
                      activeProps={{ className: `${active} md:ml-7` }}
                    >
                      <Icon name={child.icon} className="size-4" />
                      {child.label}
                    </Link>
                  ))
                : []),
            ];
          })}
        </nav>
        <div className="min-w-0 space-y-6">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
