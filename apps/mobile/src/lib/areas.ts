import { useQuery } from "@tanstack/react-query";
import { completeAreaSettings, type Area, type AreaSetting } from "@trackalizer/shared";
import type { IconName } from "../components/ui.tsx";
import { useSession } from "./session.tsx";

/** Tab route and icon per area; labels are in the translations (`t.areas.names`). */
export const AREA_META: Record<Area, { route: "/nutrition" | "/body" | "/activity" | "/calendar" | "/contacts" | "/ledgers" | "/shopping" | "/vehicles" | "/inventory" | "/budget" | "/insights"; icon: IconName }> = {
  nutrition: { route: "/nutrition", icon: "restaurant" },
  body: { route: "/body", icon: "monitor-weight" },
  activity: { route: "/activity", icon: "directions-run" },
  calendar: { route: "/calendar", icon: "event" },
  contacts: { route: "/contacts", icon: "contacts" },
  ledgers: { route: "/ledgers", icon: "account-balance-wallet" },
  shopping: { route: "/shopping", icon: "shopping-cart" },
  vehicles: { route: "/vehicles", icon: "directions-car" },
  inventory: { route: "/inventory", icon: "inventory-2" },
  budget: { route: "/budget", icon: "savings" },
  insights: { route: "/insights", icon: "insights" },
};

export const AREAS_QUERY = ["profile", "areas"] as const;

/**
 * The user's areas (on/off, pinned, order). Until the server answered, the defaults apply, so the
 * tab bar never waits for the network.
 */
export function useAreas(): { all: AreaSetting[]; enabled: AreaSetting[]; pinned: Area[] } {
  const { api } = useSession();
  const query = useQuery({ queryKey: AREAS_QUERY, queryFn: api.areas, staleTime: 5 * 60_000 });
  const all = query.data ?? completeAreaSettings(undefined);
  const enabled = all.filter((a) => a.enabled);
  return { all, enabled, pinned: enabled.filter((a) => a.pinned).map((a) => a.area) };
}
