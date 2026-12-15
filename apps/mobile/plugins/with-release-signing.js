// Signs release builds with the key named in ~/.gradle/gradle.properties (never in the repo):
//   TRACKALIZER_STORE_FILE, TRACKALIZER_STORE_PASSWORD, TRACKALIZER_KEY_ALIAS, TRACKALIZER_KEY_PASSWORD
// Without them the release build fails, since the debug key is public; for a local test build
// signed with the debug key pass -PtrackalizerAllowDebugSigning (the server refuses such an APK).
const { withAppBuildGradle } = require("expo/config-plugins");

const PROPERTIES = "TRACKALIZER_STORE_FILE, TRACKALIZER_STORE_PASSWORD, TRACKALIZER_KEY_ALIAS, TRACKALIZER_KEY_PASSWORD";

const SIGNING = `
        release {
            if (project.hasProperty('TRACKALIZER_STORE_FILE')) {
                storeFile file(TRACKALIZER_STORE_FILE)
                storePassword TRACKALIZER_STORE_PASSWORD
                keyAlias TRACKALIZER_KEY_ALIAS
                keyPassword TRACKALIZER_KEY_PASSWORD
            } else if (!project.hasProperty('trackalizerAllowDebugSigning')) {
                gradle.taskGraph.whenReady { graph ->
                    if (graph.allTasks.any { it.project == project && it.name.toLowerCase().contains('release') }) {
                        throw new GradleException("Release builds need your own signing key: set ${PROPERTIES} in ~/.gradle/gradle.properties (see deploy/README.md). For a local test build signed with the public debug key pass -PtrackalizerAllowDebugSigning.")
                    }
                }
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
