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
}
