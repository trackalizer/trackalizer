import type { Area } from "@trackalizer/shared";
import type { IconName } from "../components/Icon.tsx";

/** Start page and icon of each area (navigation and overview tiles); labels in `t.overview.areas`. */
export const AREA_LINKS: Record<Area, { to: string; icon: IconName }> = {
  nutrition: { to: "/nutrition", icon: "restaurant" },
  body: { to: "/body", icon: "monitor_weight" },
  activity: { to: "/activity", icon: "directions_run" },
  calendar: { to: "/calendar", icon: "calendar_month" },
  contacts: { to: "/contacts", icon: "contacts" },
  ledgers: { to: "/ledgers", icon: "account_balance_wallet" },
  shopping: { to: "/shopping", icon: "shopping_cart" },
  vehicles: { to: "/vehicles", icon: "directions_car" },
  inventory: { to: "/inventory", icon: "inventory_2" },
  budget: { to: "/finance", icon: "savings" },
  insights: { to: "/insights", icon: "monitoring" },
};

/** The area a path belongs to (its start page or a page below it). */
export function areaOfPath(path: string): Area | null {
  const hit = (Object.entries(AREA_LINKS) as [Area, { to: string }][]).find(([, l]) => path === l.to || path.startsWith(`${l.to}/`));
  return hit?.[0] ?? null;
}
