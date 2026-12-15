/**
 * Whether the stored session cookie and cached session may stay when signing in to `entered`:
 * only when they belong to the same server origin. Otherwise the auth client would send the
 * cookie of one server to another, so they are cleared first.
 */
export function keepsSignInData(stored: string | null, entered: string): boolean {
  if (!stored) return false;
  try {
    return new URL(stored).origin === new URL(entered).origin;
  } catch {
    return false;
  }
}
