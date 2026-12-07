import { useColorScheme } from "react-native";

/** Colours of the web app (Tailwind stone + teal brand), light and dark. */
const light = {
  bg: "#fafaf9",
  card: "#ffffff",
  border: "#e7e5e4",
  text: "#1c1917",
  muted: "#78716c",
  brand: "#0f766e",
  brandSoft: "rgba(13,148,136,0.12)",
  danger: "#dc2626",
  warn: "#d97706",
  under: "#0ea5e9",
  neutral: "#a8a29e",
  input: "#ffffff",
};
const dark: typeof light = {
  bg: "#0c0a09",
  card: "#1c1917",
  border: "#44403c",
  text: "#f5f5f4",
  muted: "#a8a29e",
  brand: "#14b8a6",
  brandSoft: "rgba(20,184,166,0.15)",
  danger: "#f87171",
  warn: "#fbbf24",
  under: "#38bdf8",
  neutral: "#78716c",
  input: "#0c0a09",
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === "dark" ? dark : light);
