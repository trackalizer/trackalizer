import { formatMoney, type LedgerDto } from "@trackalizer/shared";
import { Text } from "react-native";
import { useI18n } from "../../i18n/index.ts";
import { useTheme } from "../../lib/theme.ts";

export const LEDGERS_QUERY = ["ledgers"] as const;

/** "You owe Anna 45,00 €" (amber), "Anna owes you …" (green) or "settled". */
export function BalanceText({ ledger, large = false }: { ledger: Pick<LedgerDto, "name" | "balance" | "currency">; large?: boolean }) {
  const { t, locale } = useI18n();
  const c = useTheme();
  const amount = formatMoney(Math.abs(ledger.balance), ledger.currency, locale);
  const style = { fontSize: large ? 22 : 14, fontWeight: large ? ("600" as const) : ("500" as const) };
  if (ledger.balance === 0) return <Text style={[style, { color: c.muted }]}>{t.ledgers.settled}</Text>;
  return ledger.balance > 0 ? (
    <Text style={[style, { color: "#b45309" }]}>{t.ledgers.youOwe(ledger.name, amount)}</Text>
  ) : (
    <Text style={[style, { color: "#047857" }]}>{t.ledgers.owesYou(ledger.name, amount)}</Text>
  );
}
