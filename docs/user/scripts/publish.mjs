// Builds the user docs and copies them into the website repository (docs/, next to public/),
// where they go live at docs.trackalizer.de with the website's next push. The website path
// defaults to ../trackalizer-website next to this repository; pass another one as the first
// argument.
//
//   pnpm run publish [path-to-trackalizer-website]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const docsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const website = resolve(process.argv[2] ?? join(docsDir, "../../../trackalizer-website"));
const target = join(website, "docs");

if (!existsSync(join(website, "public/index.html"))) {
  console.error(`No website found at ${website} (expected public/index.html).`);
  process.exit(1);
}

execFileSync("pnpm", ["build"], { cwd: docsDir, stdio: "inherit", env: { ...process.env, DOCS_BASE: "/" } });

// Replace the whole folder, so pages removed here also disappear from the website.
rmSync(target, { recursive: true, force: true });
cpSync(join(docsDir, "dist"), target, { recursive: true });
console.log(`Copied the docs to ${target}. Check and commit them in the website repository.`);
