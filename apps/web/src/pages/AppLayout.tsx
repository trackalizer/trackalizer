import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { completeAreaSettings, type Area } from "@trackalizer/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon.tsx";
import { ProfileMenu } from "../components/ProfileMenu.tsx";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { AREA_LINKS, areaOfPath } from "../lib/areas.ts";
import { authClient } from "../lib/auth.ts";
import { SOURCE_URL } from "../lib/source.ts";

const navLink = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm hover:bg-stone-100 dark:hover:bg-stone-800";
const activeLink = `${navLink} font-semibold text-brand-700 dark:text-brand-500`;

/**
 * Header: overview · the pinned areas (up to 3) · the other enabled areas as far as the width
 * allows · "more" with the rest, in the user's order (Profile → Areas, shared with the app).
 */
export function AppLayout() {
  const { data: session, isPending } = authClient.useSession();
  const { t } = useI18n();
  const { data: stored } = useQuery({ queryKey: ["areas"], queryFn: api.areas, enabled: !!session });
  const path = useRouterState({ select: (s) => s.location.pathname });

  if (isPending) return <div className="p-8 text-sm text-stone-500">{t.common.loading}</div>;
  if (!session) return <Navigate to="/login" />;

  const enabled = (stored ?? completeAreaSettings(undefined)).filter((a) => a.enabled);
  const pinned = enabled.filter((a) => a.pinned).map((a) => a.area);
  const others = enabled.filter((a) => !a.pinned).map((a) => a.area);

  return (
    <div className="min-h-screen">
      <header className="border-b border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
        <div className="mx-auto flex max-w-[100rem] items-center gap-2 px-4 py-3">
          <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="Trackalizer">
            <img src="/favicon.svg" alt="" className="size-7" />
          </Link>
          <MainNav pinned={pinned} others={others} current={areaOfPath(path)} />
          <ProfileMenu user={session.user} />
        </div>
      </header>
      <main className="mx-auto max-w-[100rem] px-4 py-6">
        <Outlet />
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-stone-500">
        Trackalizer {__APP_VERSION__} ·{" "}
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="hover:text-stone-900 dark:hover:text-stone-100">
          {t.common.sourceCode}
        </a>
      </footer>
    </div>
  );
}

const GAP = 4; // gap-1

/**
 * Overview and pinned areas always show; the other areas follow while they fit and the rest goes
 * into "more" (left out when nothing is left). Widths come from an invisible copy of the buttons,
 * so they follow the breakpoints of the labels.
 */
function MainNav({ pinned, others, current }: { pinned: Area[]; others: Area[]; current: Area | null }) {
  const { t } = useI18n();
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(others.length);
  const key = [...pinned, "|", ...others].join(",");

  useLayoutEffect(() => {
    const nav = navRef.current;
    const box = measureRef.current;
    if (!nav || !box) return;
    const fit = () => {
      const width = (name: string) => (box.querySelector(`[data-measure="${name}"]`) as HTMLElement | null)?.getBoundingClientRect().width ?? 0;
      const fixed = ["overview", ...pinned].reduce((sum, name) => sum + width(name) + GAP, 0);
      const available = nav.clientWidth;
      let k = others.length;
      for (; k > 0; k--) {
        const rest = others.slice(k);
        const more = rest.length ? width(current && rest.includes(current) ? `more-${current}` : "more") + GAP : 0;
        const used = fixed + others.slice(0, k).reduce((sum, name) => sum + width(name) + GAP, 0) + more;
        if (used <= available) break;
      }
      setShown(k);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [key, current, t]);

  const visible = others.slice(0, shown);
  const hidden = others.slice(shown);
  const areaLink = (area: Area, measure = false) => (
    <Link key={area} to={AREA_LINKS[area].to} className={navLink} activeProps={{ className: activeLink }} title={t.overview.areas[area]} {...(measure ? { "data-measure": area, tabIndex: -1 } : {})}>
      <Icon name={AREA_LINKS[area].icon} className="size-4" />
      <span className="hidden sm:inline">{t.overview.areas[area]}</span>
    </Link>
  );
  const overview = (measure = false) => (
    <Link to="/" className={navLink} activeProps={{ className: activeLink }} activeOptions={{ exact: true }} title={t.nav.overview} {...(measure ? { "data-measure": "overview", tabIndex: -1 } : {})}>
      <Icon name="home" className="size-4" />
      <span className="hidden md:inline">{t.nav.overview}</span>
    </Link>
  );

  return (
    <nav ref={navRef} className="relative flex min-w-0 flex-1 items-center gap-1">
      {overview()}
      {pinned.map((area) => areaLink(area))}
      {visible.map((area) => areaLink(area))}
      {hidden.length > 0 && <MoreMenu areas={hidden} current={current} />}
      <div ref={measureRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex h-0 overflow-hidden">
        {overview(true)}
        {[...pinned, ...others].map((area) => areaLink(area, true))}
        <MoreButton label={null} measure="more" />
        {others.map((area) => (
          <MoreButton key={area} label={area} measure={`more-${area}`} />
        ))}
      </div>
    </nav>
  );
}

/** The "more" button; shows an area's name and icon while one from the menu is open. */
function MoreButton({ label, measure, open, onClick }: { label: Area | null; measure?: string; open?: boolean; onClick?: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className={label ? activeLink : navLink}
      aria-haspopup="menu"
      aria-expanded={open ?? false}
      onClick={onClick}
      {...(measure ? { "data-measure": measure, tabIndex: -1 } : {})}
    >
      <Icon name={label ? AREA_LINKS[label].icon : "menu"} className="size-4" />
      <span className="hidden sm:inline">{label ? t.overview.areas[label] : t.nav.more}</span>
      <Icon name="expand_more" className="size-4" />
    </button>
  );
}

/** The enabled areas that did not fit; shows the current one's name while one of them is open. */
function MoreMenu({ areas, current }: { areas: Area[]; current: Area | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inMenu = current && areas.includes(current) ? current : null;

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <MoreButton label={inMenu} open={open} onClick={() => setOpen(!open)} />
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-800 dark:bg-stone-900">
          {areas.map((area) => (
            <Link
              key={area}
              role="menuitem"
              to={AREA_LINKS[area].to}
              onClick={() => setOpen(false)}
              className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-stone-100 dark:hover:bg-stone-800 ${area === current ? "font-semibold text-brand-700 dark:text-brand-500" : ""}`}
            >
              <Icon name={AREA_LINKS[area].icon} className="size-5 text-stone-500" />
              {t.overview.areas[area]}
            </Link>
          ))}
          <div className="my-1 border-t border-stone-200 dark:border-stone-800" />
          <Link role="menuitem" to="/profile/areas" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800">
            <Icon name="settings" className="size-5" />
            {t.nav.moreHint}
          </Link>
        </div>
      )}
    </div>
  );
}
