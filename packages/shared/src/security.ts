/** One sign-in attempt, newest first in the list. */
export interface LoginEventDto {
  id: number;
  method: "password" | "passkey";
  success: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

/** A signed-in device (active session) of the own account; the token never leaves the server. */
export interface SessionDto {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface DeviceInfo {
  /** Browser name ("Firefox", "Chrome" …; product names, not UI texts) or null. */
  client: string | null;
  /** The Trackalizer Android app (the UI names it). */
  app: boolean;
  /** "Android", "Windows", "iOS" … or null when unknown. */
  os: string | null;
  mobile: boolean;
}

/** User agent of the Android app (set by apps/mobile). */
export const APP_USER_AGENT_PREFIX = "Trackalizer-App/";

/** Rough device description from a user agent – enough to recognise one's own devices. */
export function describeUserAgent(ua: string | null | undefined): DeviceInfo {
  if (!ua) return { client: null, app: false, os: null, mobile: false };
  if (ua.startsWith(APP_USER_AGENT_PREFIX)) return { client: null, app: true, os: "Android", mobile: true };
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  const client = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\/|FxiOS/.test(ua)
        ? "Firefox"
        : /Chrome\/|CriOS/.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  return { client, app: false, os, mobile: /Mobile|Android|iPhone|iPad/.test(ua) };
}

/** An account as admins see it under System → Users. */
export interface UserAdminDto {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  /** Disabled by an admin: cannot sign in */
  banned: boolean;
  /** Two-factor authentication switched on */
  twoFactor: boolean;
  createdAt: string;
  /** Last successful sign-in (password or passkey), null if never */
  lastSignInAt: string | null;
}
