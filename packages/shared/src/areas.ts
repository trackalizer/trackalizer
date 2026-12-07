import { z } from "zod";

/**
 * Areas of the app (nutrition, body, activity, … finance, insights). Each can be switched off; up to
 * `MAX_PINNED_AREAS` sit in the app's tab bar between the overview and "more", the rest are reached
 * from the overview tiles and the "more" tab.
 */
export const AREAS = ["nutrition", "body", "activity", "calendar", "contacts", "ledgers", "shopping", "vehicles", "inventory", "budget", "insights"] as const;
export type Area = (typeof AREAS)[number];

export const MAX_PINNED_AREAS = 3;

export interface AreaSetting {
  area: Area;
  enabled: boolean;
  /** Shown in the tab bar (only when enabled). */
  pinned: boolean;
}

/** All areas in display order; areas missing from the input are appended with their defaults. */
export const areaSettingsSchema = z
  .array(z.object({ area: z.enum(AREAS), enabled: z.boolean(), pinned: z.boolean() }))
  .max(AREAS.length)
  .refine((list) => new Set(list.map((a) => a.area)).size === list.length, { message: "invalid_input" })
  .refine((list) => list.filter((a) => a.enabled && a.pinned).length <= MAX_PINNED_AREAS, { message: "too_many_pinned" });

/** Defaults for areas a user has not configured yet: everything that exists so far is on and pinned. */
const DEFAULTS: Record<Area, Omit<AreaSetting, "area">> = {
  nutrition: { enabled: true, pinned: true },
  body: { enabled: true, pinned: true },
  activity: { enabled: true, pinned: true },
  calendar: { enabled: true, pinned: false },
  contacts: { enabled: true, pinned: false },
  ledgers: { enabled: true, pinned: false },
  shopping: { enabled: true, pinned: false },
  vehicles: { enabled: true, pinned: false },
  inventory: { enabled: true, pinned: false },
  budget: { enabled: true, pinned: false },
  insights: { enabled: true, pinned: false },
};

/** Stored settings (possibly from an older version) completed to all known areas. */
export function completeAreaSettings(stored: unknown): AreaSetting[] {
  const parsed = areaSettingsSchema.safeParse(stored);
  const list: AreaSetting[] = parsed.success ? parsed.data : [];
  const out = [...list];
  for (const area of AREAS) {
    if (!out.some((a) => a.area === area)) out.push({ area, ...DEFAULTS[area] });
  }
  // A new default-pinned area must not push the tab bar over the limit
  let pinned = 0;
  return out.map((a) => {
    const keep = a.enabled && a.pinned && pinned < MAX_PINNED_AREAS;
    if (keep) pinned++;
    return { ...a, pinned: keep };
  });
}
