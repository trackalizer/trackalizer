import { odometerFit, ODOMETER_JUMP_KM } from "@trackalizer/shared";
import { Text } from "react-native";
import { useI18n } from "../../i18n/index.ts";
import { kmText } from "./format.ts";

/** Hint when a km value does not fit the vehicle's latest odometer (lower, or a big jump); saving stays possible. */
export function FitWarning({ v, km }: { v: { name: string; km: number | null }; km: number | null }) {
  const { t, locale } = useI18n();
  if (km === null || v.km === null) return null;
  const fit = odometerFit(v, km);
  if (fit === "ok") return null;
  const last = kmText(locale, v.km);
  return (
    <Text style={{ color: "#b45309", fontSize: 13 }}>
      {fit === "below" ? t.vehicles.fitBelow(v.name, last) : t.vehicles.fitJump(v.name, last, kmText(locale, ODOMETER_JUMP_KM))}
    </Text>
  );
}
