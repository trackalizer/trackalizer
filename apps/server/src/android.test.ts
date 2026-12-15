import { describe, expect, it } from "vitest";
import { androidPasskeyOrigin, apkUploadError } from "./android.ts";

/** SHA-256 of the "Android Debug" certificate in the debug.keystore of the Expo/React Native template. */
const TEMPLATE_DEBUG_CERT = "FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C";
const OWN_CERT = "01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF";

describe("APK upload checks", () => {
  it("refuses an APK signed with the public template debug key", () => {
    expect(apkUploadError({ packageName: "app.trackalizer", certSha256: TEMPLATE_DEBUG_CERT })).toBe("apk_debug_signed");
    expect(apkUploadError({ packageName: "app.trackalizer", certSha256: TEMPLATE_DEBUG_CERT.toLowerCase() })).toBe("apk_debug_signed");
  });

  it("accepts the own package with its own key, refuses other packages", () => {
    expect(apkUploadError({ packageName: "app.trackalizer", certSha256: OWN_CERT })).toBeNull();
    expect(apkUploadError({ packageName: "app.trackalizer", certSha256: null })).toBeNull();
    expect(apkUploadError({ packageName: "org.example.tracker", certSha256: OWN_CERT })).toBe("apk_wrong_package");
    expect(apkUploadError({ packageName: null, certSha256: OWN_CERT })).toBe("apk_wrong_package");
  });

  it("never offers the template debug key as passkey origin", () => {
    expect(androidPasskeyOrigin(TEMPLATE_DEBUG_CERT)).toBeNull();
    expect(androidPasskeyOrigin(OWN_CERT)).toMatch(/^android:apk-key-hash:/);
  });
});
