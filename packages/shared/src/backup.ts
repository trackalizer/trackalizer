import { z } from "zod";

export const backupSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Local time of the daily backup, "HH:MM". */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "invalid_time"),
  /** Number of backups to keep; older ones are removed. */
  keep: z.number().int().min(1).max(365),
});

export type BackupSettings = z.infer<typeof backupSettingsSchema>;

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { enabled: true, time: "02:30", keep: 14 };

export interface BackupFileDto {
  name: string;
  size: number;
  createdAt: string;
}

export interface BackupRunDto {
  at: string;
  ok: boolean;
  file?: string;
  /** English description, also written to the log. */
  error?: string;
  /** Error code for translated messages in the UI. */
  errorCode?: "not_writable" | "no_space" | "missing" | "unreachable" | "unknown";
  errorParams?: { directory: string; uid: string };
  /** "schedule" or "manual" */
  trigger: "schedule" | "manual";
}

export interface BackupOverviewDto {
  settings: BackupSettings;
  directory: string;
  /** Time zone the schedule runs in (the server's TZ). */
  timeZone: string;
  nextRun: string | null;
  lastRun: BackupRunDto | null;
  backups: BackupFileDto[];
  /** Set when the backup directory gave no answer in time; `backups` is then the last known list. */
  storageUnreachable?: boolean;
}
