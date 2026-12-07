// Takes the guide's screenshots from a local Trackalizer instance filled with demo data
// (apps/server/scripts/seed-demo.ts). Never point it at a real instance.
//
//   PLAYWRIGHT=<path to playwright-core> node scripts/shots.mjs [base-url] [only-name …]
//
// Writes public/shots/<name>-<lang>-<theme>.webp (device scale 2, so text stays sharp) and the
// display sizes to .vitepress/theme/shots.json, which the <Shot> component reads. The window is
// 760 px wide, about the width of the guide's text column, so text in the images stays readable.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public/shots");
const sizesFile = join(root, ".vitepress/theme/shots.json");
const playwright = process.env.PLAYWRIGHT;
if (!playwright) {
  console.error("Set PLAYWRIGHT to the playwright-core package folder (e.g. from an npx cache).");
  process.exit(2);
}
const { chromium } = await import(pathToFileURL(join(playwright, "index.mjs")).href);

const [base = "http://localhost:3120", ...only] = process.argv.slice(2);
const login = { email: "demo@trackalizer.de", password: "demo-password-123" };

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const t = (lang, de, en) => (lang === "de" ? de : en);
/** `YYYY-MM` of the month `offset` months from now. */
const month = (offset) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
/** The n-th card of the page (counted the same in every language). */
const nth = (page, n) => page.locator("main .card").nth(n);
/** Row `n` (an `li`) inside card `c`. */
const row = (page, c, n) => nth(page, c).locator("li").nth(n);
const h1 = (page) => page.locator("main h1").first();
/** Opens the first link of a list page, e.g. the first vehicle; `suffix` is appended to its address. */
const openFirst = (prefix, suffix = "") => async (page, _lang, base) => {
  const href = await page.locator(`main a[href^='${prefix}']`).first().getAttribute("href");
  await page.goto(`${base}${href}${suffix}`);
};
/** The card (`.card`) whose heading is `title`. */
const card = (page, title) =>
  page.locator(".card").filter({ has: page.getByRole("heading", { name: title, exact: true }) }).first();

/**
 * One entry per image. `path` is opened after sign-in, `prepare` may click before the shot, and
 * `target` returns the locator to photograph (default: the main content) – or `area` returns two
 * locators, and the shot runs from the top of the first to the bottom of the second, full width.
 * `pad` is the space kept below an area (less when it ends in a list, so the next row stays out).
 * `width` widens the window for wide charts and tables. The demo's own address is shown as
 * https://track.example.com in every image.
 */
const shots = [
  {
    // Yesterday is a complete day in the demo data; today has only just begun.
    name: "nutrition-day",
    path: () => `/nutrition?date=${day(-1)}`,
    // The date and the day's summary card.
    area: (page) => [page.locator("main h1").first(), page.locator("main .card").first()],
  },
  {
    name: "nutrition-meal",
    path: () => `/nutrition?date=${day(-1)}`,
    target: (page, lang) => card(page, t(lang, "Frühstück", "Breakfast")),
  },
  {
    name: "nutrition-add",
    path: () => `/nutrition?date=${day(-1)}`,
    prepare: async (page, lang) => {
      await page.getByRole("button", { name: t(lang, "Hinzufügen", "Add") }).first().click();
      await page.getByRole("dialog").waitFor();
    },
    target: (page) => page.getByRole("dialog"),
  },
  {
    // The goals form shows the calculation of the automatic goal without saving anything.
    name: "nutrition-goals",
    path: () => "/nutrition/goals",
    prepare: async (page, lang) => {
      await page.getByText(t(lang, "Automatisch", "Automatic"), { exact: true }).first().click();
    },
    target: (page, lang) => card(page, t(lang, "Berechnung", "Calculation")),
  },
  {
    // Last week is complete.
    name: "nutrition-week",
    path: () => `/nutrition/week?date=${day(-7)}`,
    area: (page) => [page.locator("main h1").first(), page.locator("main .card").last()],
  },
  // Body and activity
  { name: "body-chart", path: () => "/body", target: (page) => nth(page, 0) },
  { name: "body-measurements", path: () => "/body", target: (page) => nth(page, 2) },
  { name: "activity", path: () => "/activity", area: (page) => [h1(page), nth(page, 3)] },
  // Contacts and calendar
  { name: "contacts", pad: 6, path: () => "/contacts", area: (page) => [h1(page), nth(page, 1)] },
  { name: "calendar-month", path: () => "/calendar", area: (page) => [h1(page), nth(page, 0)] },
  { name: "calendar-settings", path: () => "/calendar/settings", target: (page) => nth(page, 0) },
  // Open items: the account list, then the second account (the household help).
  { name: "ledgers-list", path: () => "/ledgers", area: (page) => [h1(page), page.locator("main .card").last()] },
  {
    name: "ledger-account",
    path: () => "/ledgers",
    prepare: async (page) => {
      await page.locator("main a.card").nth(1).click();
      await page.waitForURL((url) => url.search.includes("id="));
    },
    area: (page) => [nth(page, 0), nth(page, 1)],
  },
  {
    name: "ledger-entries",
    path: () => "/ledgers",
    prepare: async (page) => {
      await page.locator("main a.card").nth(1).click();
      await page.waitForURL((url) => url.search.includes("id="));
    },
    target: (page) => nth(page, 2),
  },
  // Shopping and stock
  { name: "shopping-list", path: () => "/shopping", area: (page) => [h1(page), nth(page, 0)] },
  { name: "shopping-stock", path: () => "/shopping/stock", area: (page) => [h1(page), nth(page, 0)] },
  { name: "shopping-prices", pad: 1, path: () => "/shopping/prices", area: (page) => [h1(page), row(page, 0, 5)] },
  // Inventory
  { name: "inventory-list", path: () => "/inventory", area: (page) => [h1(page), nth(page, 2)] },
  { name: "inventory-item", path: () => "/inventory", prepare: openFirst("/inventory/"), area: (page) => [h1(page), nth(page, 1)] },
  // Vehicles
  { name: "vehicle-overview", path: () => "/vehicles", prepare: openFirst("/vehicles/"), area: (page) => [h1(page), nth(page, 1)] },
  {
    name: "vehicle-costs", pad: 1,
    path: () => "/vehicles",
    prepare: openFirst("/vehicles/", "?tab=costs"),
    area: (page) => [h1(page), row(page, 0, 7)],
  },
  // Finances: last month is complete.
  { name: "finance-flow", path: () => `/finance?month=${month(-1)}`, width: 1000, target: (page) => nth(page, 6) },
  { name: "finance-categories", path: () => `/finance?month=${month(-1)}`, target: (page) => nth(page, 7) },
  { name: "finance-bookings", path: () => "/finance/bookings", target: (page) => nth(page, 0) },
  { name: "finance-budgets", path: () => `/finance/limits?month=${month(-1)}`, target: (page) => nth(page, 0) },
  { name: "finance-rules", pad: 1, path: () => "/finance/rules", area: (page) => [nth(page, 0), row(page, 0, 7)] },
  // Portfolios
  { name: "depot-overview", path: () => "/finance/portfolios", area: (page) => [nth(page, 0), nth(page, 9)] },
  { name: "depot-chart", path: () => "/finance/portfolios", target: (page) => nth(page, 10) },
  { name: "depot-dividends", path: () => "/finance/portfolios?view=dividends", target: (page) => nth(page, 11) },
  { name: "depot-taxes", path: () => "/finance/portfolios?view=taxes", width: 1000, target: (page) => nth(page, 1) },
  // Insights
  { name: "insights-tiles", path: () => "/insights", area: (page) => [nth(page, 0), nth(page, 3)] },
  { name: "insights-calories", path: () => "/insights", target: (page) => nth(page, 4) },
  { name: "insights-weekday", path: () => "/insights", target: (page) => nth(page, 5) },
  // Profile and system settings
  { name: "profile-areas", pad: 1, path: () => "/profile/areas", area: (page) => [nth(page, 0), row(page, 0, 5)] },
  {
    name: "admin-backup",
    path: () => "/system/backup",
    target: (page) => nth(page, 0),
    // The demo's backup folder is a temporary one; the Docker image uses /backups.
    prepare: (page) => page.locator("main code").first().evaluate((el) => (el.textContent = "/backups")),
  },
  { name: "mcp-settings", path: () => "/system/connections/mcp", target: (page) => nth(page, 0) },
  { name: "mcp-tokens", path: () => "/profile/tokens", target: (page) => nth(page, 0) },
];

const sizes = existsSync(sizesFile) ? JSON.parse(readFileSync(sizesFile, "utf8")) : {};
const tmp = mkdtempSync(join(tmpdir(), "shots-"));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const lang of ["de", "en"]) {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width: 760, height: 900 },
        deviceScaleFactor: 2,
        colorScheme: theme,
        locale: lang === "de" ? "de-DE" : "en-GB",
      });
      await context.addInitScript(([l, th]) => {
        localStorage.setItem("lang", l);
        localStorage.setItem("theme", th);
      }, [lang, theme]);
      const page = await context.newPage();
      await page.goto(`${base}/login`);
      await page.fill("#email", login.email);
      await page.fill("input[type=password]", login.password);
      await page.press("input[type=password]", "Enter");
      await page.waitForURL((url) => !url.pathname.startsWith("/login"));
      for (const shot of shots) {
        if (only.length && !only.includes(shot.name)) continue;
        await page.setViewportSize({ width: shot.width ?? 760, height: 900 });
        await page.goto(`${base}${shot.path()}`);
        await page.waitForLoadState("networkidle");
        if (shot.prepare) {
          await shot.prepare(page, lang, base);
          await page.waitForLoadState("networkidle");
        }
        await page.evaluate(([from, to]) => {
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) {
            const node = walk.currentNode;
            if (node.nodeValue.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to);
          }
        }, [base, "https://track.example.com"]);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
        const png = join(tmp, `${shot.name}-${lang}-${theme}.png`);
        let box;
        if (shot.area) {
          const [from, to] = shot.area(page, lang);
          const main = await page.locator("main").boundingBox();
          const a = await from.boundingBox();
          const b = await to.boundingBox();
          const top = Math.max(0, a.y - 16);
          box = { x: main.x, y: top, width: main.width, height: b.y + b.height + (shot.pad ?? 16) - top };
          await page.screenshot({ path: png, clip: box, fullPage: true, animations: "disabled" });
        } else {
          const target = shot.target ? shot.target(page, lang) : page.locator("main");
          box = await target.boundingBox();
          await target.screenshot({ path: png, animations: "disabled" });
        }
        const webp = join(out, `${shot.name}-${lang}-${theme}.webp`);
        execFileSync("python3", ["-I", "-c", "import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert('RGB').save(sys.argv[2], 'WEBP', quality=80, method=6)", png, webp]);
        sizes[`${shot.name}-${lang}`] = { width: Math.round(box.width), height: Math.round(box.height) };
        console.log(webp.slice(root.length + 1));
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
writeFileSync(sizesFile, `${JSON.stringify(sizes, null, 2)}\n`);
