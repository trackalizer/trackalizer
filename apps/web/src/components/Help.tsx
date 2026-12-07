import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/index.tsx";
import { Icon } from "./Icon.tsx";

const WIDTH = 288;
/** Closes the help that is pinned open, so only one shows at a time. */
let closePinned: (() => void) | null = null;

/**
 * A small help icon next to a label: shows an explanation on hover, focus or tap (what a figure
 * means, how it is made up). The text stays inside the viewport.
 */
export function Help({ children, className = "" }: { children: ReactNode; className?: string }) {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const id = useId();
  const open = pinned || hover;

  useEffect(() => {
    if (!open) return;
    const r = button.current!.getBoundingClientRect();
    const width = Math.min(WIDTH, window.innerWidth - 16);
    const left = Math.min(Math.max(r.left + r.width / 2 - width / 2, 8), window.innerWidth - width - 8);
    const above = r.bottom + 180 > window.innerHeight && r.top > 200;
    setPlace({ left, top: above ? r.top - 6 : r.bottom + 6, above });
    if (!pinned) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "pointerdown" && button.current?.contains(e.target as Node)) return;
      setPinned(false);
      setHover(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open, pinned]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={t.common.help}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full align-[-0.15em] text-stone-400 hover:text-stone-600 focus-visible:text-stone-600 dark:hover:text-stone-300 ${className}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!pinned) {
            closePinned?.();
            closePinned = () => setPinned(false);
          }
          setPinned(!pinned);
        }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
      >
        <Icon name="help" className="size-4" />
      </button>
      {open && place && (
        <span
          id={id}
          role="tooltip"
          className="fixed z-50 block rounded-lg border border-stone-200 bg-white px-3 py-2 text-left text-xs leading-relaxed font-normal whitespace-normal text-stone-700 normal-case shadow-lg dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300"
          style={{ left: place.left, top: place.top, width: Math.min(WIDTH, window.innerWidth - 16), transform: place.above ? "translateY(-100%)" : undefined }}
        >
          {children}
        </span>
      )}
    </>
  );
}

/** A label with a help icon after it. */
export function WithHelp({ label, help }: { label: ReactNode; help?: ReactNode }) {
  if (!help) return <>{label}</>;
  return (
    <span>
      {label}
      <Help className="ml-1">{help}</Help>
    </span>
  );
}
