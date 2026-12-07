import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/index.tsx";
import { authClient } from "../lib/auth.ts";
import { Avatar } from "./Avatar.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { LanguageToggle } from "./LanguageToggle.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";

/** Avatar at the top right; opens a menu with profile, system settings, language, theme and sign-out. */
export function ProfileMenu({ user }: { user: { name: string; email: string; image?: string | null; role?: string | null } }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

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

  const item = "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-stone-100 dark:hover:bg-stone-800";
  const MenuLink = ({ to, icon, children }: { to: "/profile" | "/system"; icon: IconName; children: ReactNode }) => (
    <Link to={to} className={item} onClick={() => setOpen(false)}>
      <Icon name={icon} className="size-5 text-stone-500" />
      {children}
    </Link>
  );

  return (
    <div ref={ref} className="relative">
      <button
        className="rounded-full ring-brand-600 ring-offset-2 ring-offset-white hover:ring-2 focus-visible:ring-2 focus-visible:outline-none dark:ring-offset-stone-900"
        aria-label={t.menu.open}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Avatar name={user.name} image={user.image} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-800 dark:bg-stone-900"
        >
          <div className="flex items-center gap-3 px-3 py-2">
            <Avatar name={user.name} image={user.image} className="size-10 text-sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p className="truncate text-xs text-stone-500">{user.email}</p>
            </div>
          </div>
          <div className="my-1 border-t border-stone-200 dark:border-stone-800" />
          <MenuLink to="/profile" icon="person">{t.nav.profile}</MenuLink>
          {user.role === "admin" && <MenuLink to="/system" icon="settings">{t.nav.system}</MenuLink>}
          <div className="my-1 border-t border-stone-200 dark:border-stone-800" />
          <div className="flex items-center justify-between px-3 py-1.5 text-sm">
            <span className="text-stone-500">{t.language.label}</span>
            <LanguageToggle />
          </div>
          <div className="flex items-center justify-between px-3 py-1.5 text-sm">
            <span className="text-stone-500">{t.theme.label}</span>
            <ThemeToggle />
          </div>
          <div className="my-1 border-t border-stone-200 dark:border-stone-800" />
          <button
            role="menuitem"
            className={item}
            onClick={async () => {
              setOpen(false);
              await authClient.signOut();
              await navigate({ to: "/login" });
            }}
          >
            <Icon name="logout" className="size-5 text-stone-500" />
            {t.nav.signOut}
          </button>
        </div>
      )}
    </div>
  );
}
