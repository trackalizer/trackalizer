// Dynamic part of the app configuration; the static rest is in app.json.
//
// TRACKALIZER_URL (build time, e.g. https://track.example.org): the own server. The APK then
// fetches code updates from it (/api/updates/manifest). Without it, updates are off. The address
// is not kept in the repository – each instance builds its own APK.
const { execSync } = require("node:child_process");

/**
 * Android versionCode: must grow with every APK, so 1000 + the number of commits. The offset keeps
 * it above the codes of APKs built before the history cut of 2026-12-07 (up to 98); Android refuses
 * to install an APK with a lower versionCode over the installed one.
 */
function buildNumber() {
  if (process.env.TRACKALIZER_BUILD_NUMBER) return Number(process.env.TRACKALIZER_BUILD_NUMBER);
  try {
    const commits = Number(execSync("git rev-list --count HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim());
    return 1000 + (commits || 0);
  } catch {
    return 1000;
  }
}

module.exports = ({ config }) => {
  const server = process.env.TRACKALIZER_URL?.trim().replace(/\/+$/, "") || null;
  return {
    ...config,
    // Code updates only reach apps with the same native state. Bump `version` in app.json for
    // every native change (new module, permission, config plugin) and build a new APK.
    runtimeVersion: { policy: "appVersion" },
    android: { ...config.android, versionCode: buildNumber() },
    updates: server
      ? { enabled: true, url: `${server}/api/updates/manifest`, checkAutomatically: "ON_LOAD", fallbackToCacheTimeout: 0 }
      : { enabled: false },
  };
};
