# Plan

Self-hosted personal tracker: nutrition, body and activity, contacts and calendar, household,
vehicles, finances and depots – web and Android app. Open source (AGPL-3.0-only); each instance belongs to
one person. What each area does: the files in `docs/design`; history: git.

## Phases

| Phase | Scope | State |
|---|---|---|
| 0 – Foundation | monorepo, login with password, passkeys and two-factor, SQLite, backups, Docker/Portainer with redeploy via webhook, German/English, light/dark | done |
| 1 – Nutrition | foods and barcodes (Open Food Facts), diary, daily goals with a weekend extra and week budget, recipes, dishes, AI estimates from photo/text, nutrition labels, MyFitnessPal import; reporting own foods back to Open Food Facts (corrections, new products, photos); open: imports from other apps | in progress |
| 2 – Body & activity | Android app, weighings (scale photo), Health Connect (steps, active calories), Polar AccessLink, energy balance, adaptive TDEE | built |
| 2b – Vehicles | readings, fuel and costs, reminders, tax logbook, odometer/pump photos; later: trips from the phone's location | built |
| 2c – Contacts & calendar | contacts, events with repetitions (also n-th weekday), birthdays, public holidays (DE by state, AT), ICS subscriptions, waste dates, app reminders, feed; later: vCard/CardDAV, more waste providers | built |
| 2d – Open items | running accounts per person, recurring charges, payments and purchases; later: receipt photo for a purchase | built |
| 2e – Shopping & supplies | shopping list, scanned receipts, products, prices, stock and reorder, cost of the logged food | built |
| 2f – Inventory | things owned: serial number, purchase, legal warranty and guarantee, Paperless documents, receipt/booking as proof, optional net worth, maintenance tasks and history, calendar reminders, MCP read tool; later: type plate photo, prefill from the invoice | built |
| 3 – Household budget | accounts, CSV import, categories and rules, money flow, monthly budgets, receipts and fuel stops linked to bookings, older statements from Paperless | built |
| 4 – Accounts & portfolios | depots (Scalable, DKB) with dashboard, taxes and exemption orders, automatic prices, net worth; bank retrieval via FinTS/PSD2 left out (monthly CSV export) | built |
| 5 – Insights & AI | MCP server with read tools for every area (API tokens, OAuth sign-in for claude.ai/ChatGPT connectors); insights page (intake and weight, maintenance from the data, calculation vs. scale, weekdays, activity, food cost, cash, fuel per km); questions across the data are left to AI clients via MCP, no chat in the app | built |

## Not tried on the live system or the phone yet

- Receipts and fuel stops linked to bookings (3c): tested locally, live since the last deploy.
- Inventory (2f): tested locally (server tests); web and app not yet on the live system or the phone.
- CSV presets other than Volksbank and DKB: need real exports.
- OAuth for MCP: tested locally (consent, code, tokens, refresh); not yet with the real claude.ai
  or ChatGPT connector (needs MCP reachability "Internet").

## Next step

None fixed. The meal-prep assistant (below) has lower priority.

## Open points

- Alpha release (decided 2026-12-08): `v0.1.0` as the first public version, before Fluxling.
  Prepared: `CHANGELOG.md`, `RELEASING.md`, `deploy/docker-compose.image.yml` (ghcr image),
  installation guide. Before going public: scan the repo for secrets and private data, make the
  ghcr package public. Pull requests stay paused until the contribution terms in
  `CONTRIBUTING.md` are checked (issues are open).

- Idea (lower priority): meal-prep assistant – suggests dishes for the week by preferences and
  goals (AI, from own recipes and new ones), scales them to portions, checks the stock and puts
  what is missing on the shopping list; prepared portions logged with one tap. Not designed yet.
- Branches: work on `dev`, CI (typecheck, tests, build, user guide) runs on the Forgejo runner
  and on GitHub after the mirror push; `main` is fast-forwarded from `dev` once green, and only `main` redeploys (Forgejo
  webhook with branch filter `main`).
- Project website trackalizer.de: built (repo `trackalizer-website`, static, screenshots from
  `apps/server/scripts/seed-demo.ts`). User guide: VitePress in `docs/user` (German and English),
  published into the website repo (docs.trackalizer.de); covers every area and operation (admin,
  MCP). Keep it in step when a user-facing feature changes.
- Waste collection providers: about 175 districts on six platforms (`apps/server/src/waste/`),
  list generated from the Home Assistant "Waste Collection Schedule" sources. Left out for now:
  App "Abfall+" (146 towns, needs app emulation), C-Trace portals with street search only,
  Rheingau-Taunus (export broken). Re-run the generator and the live walk now and then.
- Importers for other nutrition apps (Cronometer, Lose It!, Yazio, FatSecret …) next to the
  MyFitnessPal one – on demand, once someone has such an export.
- Hosting: the Forgejo repository is the main one, also after the public start (decided
  2026-12-07). It push-mirrors over SSH to the private GitHub repo `trackalizer/trackalizer`
  (writable deploy key, syncs on every push), which runs `.github/workflows/` (CI; Docker image to
  ghcr.io for `v*` tags, amd64). Forgejo Actions runs the same CI on a self-hosted runner, plus
  Renovate (`.forgejo/workflows/`). Organization profile:
  `trackalizer/.github`. Never merge on GitHub (the mirror overwrites it on every push): fetch
  PRs locally (`gh pr checkout <n>`), merge, push to Forgejo.
- Commit identity (decided 2026-12-07): `Michael Harder <dev@trackalizer.de>`, set in the repo's
  git config; `security@trackalizer.de` in `SECURITY.md`; at the public start enable GitHub private vulnerability reporting.
- License (decided 2026-12-07): AGPL-3.0-only instead of MIT. `CONTRIBUTING.md` asks for a DCO
  sign-off plus a license grant to the maintainer that allows relicensing (have it checked before
  the public start). AGPL section 13: "Source code" link on the
  login page and in the web UI footer (`apps/web/src/lib/source.ts`).
- Fresh history since 2026-12-07: one initial commit; the earlier history (with old fixtures and
  PLAN versions) is kept privately on Forgejo, the GitHub repo was recreated.
