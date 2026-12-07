import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { useTheme } from "../lib/theme.ts";

export type IconName = ComponentProps<typeof MaterialIcons>["name"];

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const c = useTheme();
  return <MaterialIcons name={name} size={size} color={color ?? c.text} />;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useTheme();
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>;
}

export function Label({ children }: { children: ReactNode }) {
  const c = useTheme();
  return <Text style={[styles.label, { color: c.muted }]}>{children}</Text>;
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  const c = useTheme();
  return <Text style={[{ color: c.muted, fontSize: 13 }, style]}>{children}</Text>;
}

export function Body({ children, style }: { children: ReactNode; style?: object }) {
  const c = useTheme();
  return <Text style={[{ color: c.text, fontSize: 15 }, style]}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useTheme();
  return children ? <Text style={{ color: c.danger, fontSize: 14 }}>{children}</Text> : null;
}

export function Input(props: TextInputProps) {
  const c = useTheme();
  return (
    <TextInput
      placeholderTextColor={c.muted}
      {...props}
      style={[styles.input, { backgroundColor: c.input, borderColor: c.border, color: c.text }, props.style]}
    />
  );
}

export function Button({
  title,
  onPress,
  icon,
  variant = "primary",
  disabled,
  busy,
  style,
  iconOnly,
}: {
  /** Also the accessibility label when `iconOnly`. */
  title: string;
  /** Show only the icon (for compact secondary actions). */
  iconOnly?: boolean;
  onPress: () => void;
  icon?: IconName;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  busy?: boolean;
  style?: ViewStyle;
}) {
  const c = useTheme();
  const primary = variant === "primary";
  const fg = primary ? "#ffffff" : variant === "ghost" ? c.muted : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: c.brand }
          : variant === "secondary"
            ? { backgroundColor: c.card, borderColor: c.border, borderWidth: 1 }
            : { backgroundColor: "transparent" },
        (disabled || busy) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon && <Icon name={icon} size={iconOnly ? 22 : 18} color={fg} />}
      {!iconOnly && (
        <Text style={{ color: fg, fontWeight: "600", fontSize: 15 }} numberOfLines={1}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

/** Compact action with the icon above the label, for a row of equal choices. */
export function ActionTile({ title, icon, onPress }: { title: string; icon: IconName; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        { flex: 1, alignItems: "center", gap: 4, paddingVertical: 10, borderRadius: 8, borderWidth: 1, backgroundColor: c.card, borderColor: c.border },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Icon name={icon} size={22} color={c.brand} />
      <Text style={{ color: c.text, fontSize: 13, fontWeight: "500" }} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/** One nutrient per row: name on the left (may wrap), number field on the right – keeps fields aligned. */
export function NutrientRow({
  label,
  unit,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Text style={{ color: c.text, flex: 1, fontSize: 14 }}>{label}</Text>
      <Input
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        autoFocus={autoFocus}
        accessibilityLabel={label}
        style={{ width: 96, textAlign: "right", paddingVertical: 8 }}
      />
      <Text style={{ color: c.muted, width: 32, fontSize: 13 }}>{unit}</Text>
    </View>
  );
}

/** Row of mutually exclusive options; `stretch` spreads them over the full width (area sub-navigation). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  stretch,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  stretch?: boolean;
}) {
  const c = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: c.bg, borderColor: c.border }, stretch && { alignSelf: "stretch" }]}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          onPress={() => onChange(o.value)}
          style={[styles.segment, stretch && { flex: 1, alignItems: "center" }, o.value === value && { backgroundColor: c.card }]}
        >
          <Text style={{ color: o.value === value ? c.text : c.muted, fontWeight: o.value === value ? "600" : "400" }}>
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Four options in a 2×2 grid (meal names are too long for one row on a phone). */
export function ChoiceGrid<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => onChange(o.value)}
            style={{
              flexBasis: "48%",
              flexGrow: 1,
              borderWidth: 1,
              borderRadius: 8,
              paddingVertical: 9,
              alignItems: "center",
              borderColor: active ? c.brand : c.border,
              backgroundColor: active ? c.brandSoft : c.card,
            }}
          >
            <Text numberOfLines={1} style={{ color: active ? c.brand : c.text, fontWeight: active ? "600" : "400" }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Square check box row for lists ("select entries"). */
export function CheckRow({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: ReactNode }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.border }}
    >
      <Icon name={checked ? "check-box" : "check-box-outline-blank"} size={22} color={checked ? c.brand : c.muted} />
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>{children}</View>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  label: { fontSize: 13, fontWeight: "500", marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  segmented: { flexDirection: "row", borderWidth: 1, borderRadius: 8, padding: 3, alignSelf: "flex-start" },
  segment: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
});

/** Small toggle chip (weekdays, reminder choices …). */
export function Chip({ label, selected, onPress, color }: { label: string; selected: boolean; onPress: () => void; color?: string }) {
  const c = useTheme();
  const bg = selected ? (color ?? c.brand) : c.card;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: selected ? bg : c.border, backgroundColor: bg },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={{ color: selected ? "#ffffff" : c.text, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}
