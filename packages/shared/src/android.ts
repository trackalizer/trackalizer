/** Code update built into the server image (null if the image has none). */
export interface AppCodeUpdateDto {
  /** Native app version it fits ("0.1.0"). */
  runtimeVersion: string;
  createdAt: string;
  id: string;
}

/** The Android app offered for download (System → App). */
export interface AndroidAppDto {
  available: boolean;
  /** Bytes. */
  size: number | null;
  uploadedAt: string | null;
  /** To compare with the built file. */
  sha256: string | null;
  /** App version ("0.1.0") and Android versionCode, read from the APK; null if unknown. */
  version: string | null;
  versionCode: number | null;
  /** Android package name ("de.example.trackalizer"), read from the APK. */
  packageName?: string | null;
  /**
   * SHA-256 of the APK's signing certificate ("AB:CD:…"), read from its signature block. Links
   * the app to this domain for passkeys (/.well-known/assetlinks.json).
   */
  certSha256?: string | null;
  /** Address the APK loads code updates from (built in at build time); null if updates are off. */
  updatesUrl?: string | null;
  /** The update address points to another origin than this server's PUBLIC_URL. */
  updatesOriginMismatch?: boolean;
}

// URL exists in Node, browsers and React Native; this package is compiled without their type libraries
declare const URL: new (url: string) => { origin: string };

/**
 * Whether the app's code-update address belongs to another origin than the server it signs in
 * to. Whoever serves the updates runs code in the app, so the two should be the same server.
 * False when updates are off (no address); true when the address cannot be read.
 */
export function updatesOriginMismatch(updatesUrl: string | null | undefined, serverUrl: string): boolean {
  if (!updatesUrl) return false;
  try {
    return new URL(updatesUrl).origin !== new URL(serverUrl).origin;
  } catch {
    return true;
  }
}
