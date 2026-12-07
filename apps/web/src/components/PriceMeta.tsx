import { MICRO, type PriceCheckDto, type SecurityPriceSource } from "@trackalizer/shared";
import { useI18n } from "../i18n/index.tsx";
import { dayDate } from "../lib/calendar.ts";
import { Icon } from "./Icon.tsx";

const day = (locale: string, d: string) => dayDate(d).toLocaleDateString(locale);
const euro = (locale: string, micro: number) => (micro / MICRO).toLocaleString(locale, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 3 });

/**
 * The line under a position's price: its day, where it came from, and a warning when the fetched
 * price of the latest compared day is far off the broker's (details in the tooltip).
 */
export function PriceMeta({ date, source, check }: { date: string | null; source?: SecurityPriceSource | null; check?: PriceCheckDto | null }) {
  const { t, locale } = useI18n();
  const p = t.budget.portfolios;
  if (!date) return null;
  const sourceName = source ? (p.priceSources[source] ?? source) : null;
  const pct = check ? `${check.deviation > 0 ? "+" : ""}${(check.deviation * 100).toLocaleString(locale, { maximumFractionDigits: 2 })} %` : "";
  const title = [
    sourceName && p.priceSource(sourceName),
    check && p.priceCheck(p.priceSources[check.fetchedSource] ?? check.fetchedSource, euro(locale, check.fetched), pct, day(locale, check.date)),
    check?.flagged && p.priceFlagged,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <p className="flex items-center justify-end gap-1 text-xs text-stone-500" title={title || undefined}>
      {check?.flagged && <Icon name="warning" className="size-3.5 text-amber-600" />}
      {day(locale, date)}
    </p>
  );
}
