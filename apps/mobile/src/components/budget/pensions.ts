import { useQuery } from "@tanstack/react-query";
import { useSession } from "../../lib/session.tsx";

export const PENSIONS_QUERY = ["budget", "pensions"] as const;

/** Pension entitlements with their statements and totals (read only in the app). */
export function usePensions() {
  const { api } = useSession();
  return useQuery({ queryKey: PENSIONS_QUERY, queryFn: api.budgetPensions });
}
