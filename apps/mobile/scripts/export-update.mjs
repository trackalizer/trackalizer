// Builds a code update (JavaScript bundle + assets) for the server's update endpoint:
//   node scripts/export-update.mjs <output dir>
// Runs `expo export` and adds update.json (runtime version, time, public app config), which the
// server needs for the manifest. Used by the Docker build; works locally the same way.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Fails when two route files resolve to the same URL, e.g. `index.tsx` and `(tabs)/index.tsx`.
 * expo-router then silently picks one. This happens when the build directory keeps files that were
 * moved or deleted in the repository – Portainer's Git checkout does not delete them.
 */
function checkRoutes(dir) {
  const routes = new Map();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(tsx?|jsx?)$/.test(entry.name)) continue;
    const file = relative(dir, join(entry.parentPath, entry.name)).split("\\").join("/");
    // Layouts and special files (+not-found, +html …) are no routes of their own
    if (/(^|\/)(_layout|\+[^/]+)\.[jt]sx?$/.test(file)) continue;
    const path = file
      .replace(/\.[jt]sx?$/, "")
      .split("/")
      .filter((part) => !/^\(.+\)$/.test(part))
      .join("/")
      .replace(/(^|\/)index$/, "");
    routes.set(path, [...(routes.get(path) ?? []), file]);
  }
  const duplicates = [...routes.values()].filter((files) => files.length > 1);
  if (duplicates.length) {
    throw new Error(
      `Route files resolve to the same path: ${duplicates.map((f) => f.join(" + ")).join("; ")}. ` +
        "Leftovers from moved or deleted files? Portainer's Git checkout keeps them – see deploy/README.md.",
    );
  }
}

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? join(appDir, "dist-update"));
const expo = (...args) => execFileSync("npx", ["expo", ...args], { cwd: appDir, env: { ...process.env, CI: "1" }, stdio: ["ignore", "pipe", "inherit"] });

checkRoutes(join(appDir, "src", "app"));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
expo("export", "--platform", "android", "--output-dir", out);

const config = JSON.parse(expo("config", "--type", "public", "--json").toString());
const { version } = JSON.parse(readFileSync(join(appDir, "app.json"), "utf8")).expo;
writeFileSync(
  join(out, "update.json"),
  JSON.stringify({ runtimeVersion: version, createdAt: new Date().toISOString(), expoClient: config }, null, 2),
);
console.log(`Code update for runtime ${version} in ${out}`);
