// Signs release builds with the key named in ~/.gradle/gradle.properties (never in the repo):
//   TRACKALIZER_STORE_FILE, TRACKALIZER_STORE_PASSWORD, TRACKALIZER_KEY_ALIAS, TRACKALIZER_KEY_PASSWORD
// Without these properties the release build falls back to the debug key.
const { withAppBuildGradle } = require("expo/config-plugins");

const SIGNING = `
        release {
            if (project.hasProperty('TRACKALIZER_STORE_FILE')) {
                storeFile file(TRACKALIZER_STORE_FILE)
                storePassword TRACKALIZER_STORE_PASSWORD
                keyAlias TRACKALIZER_KEY_ALIAS
                keyPassword TRACKALIZER_KEY_PASSWORD
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (!gradle.includes("TRACKALIZER_STORE_FILE")) {
      gradle = gradle.replace(/signingConfigs \{/, `signingConfigs {${SIGNING}`);
      gradle = gradle.replace(
        /(release \{\s*\n(?:\s*\/\/[^\n]*\n)*\s*)signingConfig signingConfigs\.debug/,
        "$1signingConfig project.hasProperty('TRACKALIZER_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
      );
    }
    cfg.modResults.contents = gradle;
    return cfg;
  });
};
