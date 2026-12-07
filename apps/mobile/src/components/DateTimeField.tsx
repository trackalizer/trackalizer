import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Pressable, Text } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { useTheme } from "../lib/theme.ts";

/** Opens the system date or time dialog; shows the value like an input field. */
export function DateTimeField({
  mode,
  value,
  onChange,
  label,
  placeholder,
}: {
  mode: "date" | "time";
  /** "YYYY-MM-DD" or "HH:mm"; empty = not set. */
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
}) {
  const c = useTheme();
  const { locale } = useI18n();
  const shown = !value
    ? (placeholder ?? "")
    : mode === "date"
      ? new Date(`${value}T12:00:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" })
      : value;

  function open() {
    const now = new Date();
    const current =
      mode === "date"
        ? value
          ? new Date(`${value}T12:00:00`)
          : now
        : new Date(2000, 0, 1, value ? +value.slice(0, 2) : now.getHours(), value ? +value.slice(3, 5) : 0);
    DateTimePickerAndroid.open({
      value: current,
      mode,
      is24Hour: true,
      onChange: (event, date) => {
        if (event.type !== "set" || !date) return;
        const pad = (n: number) => String(n).padStart(2, "0");
        onChange(mode === "date" ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : `${pad(date.getHours())}:${pad(date.getMinutes())}`);
      },
    });
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${shown}`}
      onPress={open}
      style={({ pressed }) => [
        { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: c.input, borderColor: c.border },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={{ color: value ? c.text : c.muted, fontSize: 15 }}>{shown}</Text>
    </Pressable>
  );
}
