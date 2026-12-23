import { useQuery } from "@tanstack/react-query";
import { CONTRACT_KINDS, type ContractDto, type ContractKind } from "@trackalizer/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import { useI18n } from "../../i18n/index.ts";
import { today } from "../../lib/format.ts";
import { useSession } from "../../lib/session.tsx";
import { useTheme } from "../../lib/theme.ts";
import { Icon, type IconName } from "../ui.tsx";
import { BUDGET_QUERY, money, useCategories } from "./categories.ts";

/** Under the budget key, so a changed booking refreshes the contracts too. */
export const CONTRACTS_QUERY = [...BUDGET_QUERY, "contracts"] as const;

export function useContracts() {
  const { api } = useSession();
  return useQuery({ queryKey: CONTRACTS_QUERY, queryFn: api.budgetContracts });
}

export const CONTRACT_ICONS: Record<ContractKind, IconName> = {
  housing: "house",
  insurance: "shield",
  telecom: "wifi",
  energy: "bolt",
  subscription: "subscriptions",
  hosting: "dns",
  membership: "card-membership",
  donation: "volunteer-activism",
  loan: "request-quote",
  tax: "account-balance",
  other: "description",
};

export const contractEnded = (c: ContractDto, day = today()) => c.archived || (!!c.endDate && c.endDate <= day);
export const dayText = (locale: string, day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale);

/** The running contract with the earliest real cancellation deadline. */
export const nextDeadline = (contracts: ContractDto[]) =>
  contracts
    .filter((c) => !contractEnded(c) && c.status.cancellation?.deadline)
    .sort((a, b) => (a.status.cancellation!.cancelBy < b.status.cancellation!.cancelBy ? -1 : 1))[0];

export type GroupBy = "kind" | "category";
// Kept while the app runs, shared by the list and the fixed costs breakdown
let savedGroupBy: GroupBy = "kind";
export function useGroupBy() {
  const [groupBy, set] = useState<GroupBy>(savedGroupBy);
  return [groupBy, (by: GroupBy) => set((savedGroupBy = by))] as const;
}

export type ContractGroup = { key: string; label: string; icon?: IconName; items: ContractDto[] };

/** Contracts by kind (fixed order) or by top category (in the categories' order, those without one last) – as on the web. */
export function useGroupContracts() {
  const { t } = useI18n();
  const k = t.budget.contracts;
  const categories = useCategories();
  return (list: ContractDto[], by: GroupBy): ContractGroup[] =>
    (by === "kind"
      ? CONTRACT_KINDS.map((kind) => ({ key: kind, label: k.kinds[kind], icon: CONTRACT_ICONS[kind], items: list.filter((c) => c.kind === kind) }))
      : [
          ...categories.tops.map((top) => ({ key: top.id, label: categories.name(top), items: list.filter((c) => categories.topOf(c.categoryId) === top.id) })),
          { key: "__none", label: k.groupNoCategory, items: list.filter((c) => !categories.topOf(c.categoryId)) },
        ]
    ).filter((g) => g.items.length);
}

/** Missing payment, price change, planned price, set end and cancellation date of a contract; amber when soon. */
export function ContractWarnings({ contract }: { contract: ContractDto }) {
  const { t, locale } = useI18n();
  const k = t.budget.contracts;
  const c = useTheme();
  const s = contract.status;
  const line = (icon: IconName, color: string, text: string, strong = false) => (
    <View key={text} style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
      <Icon name={icon} size={16} color={color} />
      <Text style={{ color, fontSize: 13, flex: 1, fontWeight: strong ? "600" : "400" }}>{text}</Text>
    </View>
  );
  const lines = [
    s.missing && s.nextDue ? line("error-outline", c.danger, k.missing(dayText(locale, s.nextDue)), true) : null,
    s.priceChange ? line("trending-up", c.warn, k.priceChange(money(locale, s.priceChange.from), money(locale, s.priceChange.to), dayText(locale, s.priceChange.date))) : null,
    s.upcomingPrice
      ? line("schedule", s.upcomingPrice.soon ? c.warn : c.muted, k.upcomingPrice(dayText(locale, s.upcomingPrice.date), money(locale, s.upcomingPrice.to), money(locale, s.upcomingPrice.from)), s.upcomingPrice.soon)
      : null,
    contract.endDate && !contractEnded(contract) ? line("event-busy", c.text, k.endsOn(dayText(locale, contract.endDate)), true) : null,
    s.cancellation
      ? line(
          s.cancellation.soon ? "warning" : "event",
          s.cancellation.soon ? c.warn : c.muted,
          s.cancellation.deadline ? k.cancelBy(dayText(locale, s.cancellation.cancelBy), dayText(locale, s.cancellation.endsAt)) : k.cancelAnytime(dayText(locale, s.cancellation.endsAt)),
          s.cancellation.soon,
        )
      : null,
  ].filter(Boolean);
  return lines.length ? <View style={{ gap: 3 }}>{lines}</View> : null;
}
