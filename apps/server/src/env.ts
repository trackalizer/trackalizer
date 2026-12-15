import { isIP } from "node:net";
import { z } from "zod";

/** An IP address or a CIDR network ("203.0.113.0/24", "2001:db8::/32"). */
const isAddressOrNetwork = (s: string) => {
  const [ip, prefix, ...rest] = s.split("/");
  const family = isIP(ip ?? "");
  if (!family || rest.length) return false;
  if (prefix === undefined) return true;
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128);
};

const envSchema = z.object({
  PORT: z.coerce.number().int().default(3000),
  /** Public URL the instance is reached at, e.g. https://track.example.com */
  PUBLIC_URL: z.url().default("http://localhost:3000"),
  /** Additional origins allowed to talk to the API (comma separated), e.g. the Vite dev server. */
  TRUSTED_ORIGINS: z
    .string()
    .default("")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  /**
   * Reverse proxies whose X-Forwarded-For is trusted besides those on a local address (comma
   * separated IPs or CIDR networks).
   */
  TRUSTED_PROXIES: z
    .string()
    .default("")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))
    .refine((list) => list.every(isAddressOrNetwork), "TRUSTED_PROXIES: comma separated IP addresses or CIDR networks"),
  DATABASE_PATH: z.string().default("./data/trackalizer.db"),
  /** Directory for backups (System settings → Backup in the web UI). */
  BACKUP_PATH: z.string().default("./data/backups"),
  /** Directory for the uploaded Android app (System settings → App). Docker: /data/app. */
  APP_PATH: z.string().default("./data/app"),
  /** Code update for the Android app (output of apps/mobile export-update); Docker builds it. */
  UPDATES_PATH: z.string().optional(),
  /**
   * Secret for signing sessions. Optional: if missing, one is generated on first start and
   * stored in the database (so it is part of every backup).
   */
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
  /**
   * Code needed to create the first account. Optional: if missing, one is generated on each start
   * while no account exists and printed to the log.
   */
  SETUP_TOKEN: z.string().min(12, "SETUP_TOKEN must be at least 12 characters").optional(),
  /** Directory with the built web app; served as static files when present. */
  WEB_DIST: z.string().default("../web/dist"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // docker compose passes unset variables as empty strings – treat them as missing
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    console.error("Invalid configuration:\n" + z.prettifyError(result.error));
    process.exit(1);
  }
  return result.data;
}
