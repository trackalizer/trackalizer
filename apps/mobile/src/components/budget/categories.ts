import { useQuery } from "@tanstack/react-query";
import { formatMoney, type BudgetCategoryDto } from "@trackalizer/shared";
import { useMemo } from "react";
import { useI18n } from "../../i18n/index.ts";
import { today } from "../../lib/format.ts";
import { useSession } from "../../lib/session.tsx";

export const BUDGET_QUERY = ["budget"] as const;
export const thisMonth = () => today().slice(0, 7);
export const money = (locale: string, cents: number) => formatMoney(Math.round(cents), "EUR", locale);
export const monthLabel = (locale: string, month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });

/** The household's categories with display names ("Food › Groceries"). */
export function useCategories() {
  const { t } = useI18n();
  const { api } = useSession();
  const { data = [] } = useQuery({ queryKey: [...BUDGET_QUERY, "categories"], queryFn: api.budgetCategories, staleTime: 5 * 60_000 });
  return useMemo(() => {
    const name = (c: BudgetCategoryDto) => c.name ?? (c.preset ? t.budget.presets[c.preset] : "?");
    const byId = new Map(data.map((c) => [c.id, c]));
    const label = (id: string | null) => {
      const c = id ? byId.get(id) : undefined;
      if (!c) return null;
      const parent = c.parentId ? byId.get(c.parentId) : undefined;
      return parent ? `${name(parent)} › ${name(c)}` : name(c);
    };
    /** The top category of a category (itself when it is one). */
    const topOf = (id: string | null) => {
      const c = id ? byId.get(id) : undefined;
      return c ? (c.parentId ?? c.id) : null;
    };
    return { list: data, tops: data.filter((c) => !c.parentId), children: (id: string) => data.filter((c) => c.parentId === id), name, label, topOf };
  }, [data, t]);
}
