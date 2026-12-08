# Trackalizer

Self-hosted personal tracker (nutrition, body and activity, calendar, household, vehicles, finances and depots).
Read only what the task needs:

| Task | Read |
|---|---|
| Status, phases, next step, open points | `PLAN.md` (whole file is small) |
| Architecture: stack, monorepo, Android app build and updates, shared tables, connectors, auth, secrets, AI, MCP, configuration, backups | `docs/design/architecture.md` |
| UI rules: design, theme, languages, login, app navigation and areas, header, profile and system settings | `docs/design/web-ui.md` |
| Nutrition: foods, diary, recipes, dishes, daily goals, Open Food Facts, MyFitnessPal | `docs/design/nutrition.md` |
| Body and activity: measurements, Polar, Health Connect, energy balance | `docs/design/body-activity.md` |
| Contacts and calendar: events, repetitions, ICS, waste dates, feed | `docs/design/calendar.md` |
| Open items, shopping list, receipts, products, prices, stock, inventory (serial numbers, warranty, maintenance) | `docs/design/household.md` |
| Vehicles and the tax logbook | `docs/design/vehicles.md` |
| Finances: accounts, CSV, rules, budgets, receipt/fuel matching, Paperless statements, net worth | `docs/design/finances.md` |
| Depots: feature list (built, planned, left out), data model, prices, broker imports, taxes | `docs/design/depots.md` |
| Insights across areas (intake and weight, maintenance, weekdays) | `docs/design/insights.md` |
| Docker, Portainer, reverse proxy, backups, restore | `deploy/README.md` |
| Releases: version numbers (server and app), tags, changelog, GitHub release | `RELEASING.md`, `CHANGELOG.md` |
| User guide (VitePress, German and English, published at docs.trackalizer.de) | `docs/user/README.md` |

## Keeping the docs small

- Each area file holds its data model, data sources and UI; cross-cutting topics stay in
  `architecture.md` and `web-ui.md`.
- Agreed decisions go into the matching topic file, as the current state and not as a diary; history is in git.
- `PLAN.md` holds status and next step only, a few lines per phase. Keep it under about 5 KB.
- `README.md` stays a short entry point (what it is, quick start, links) – details belong in the files above.
- Do not put IP addresses, host names or other details of the private installation into the repo,
  nor real personal data (also not in test fixtures); the repo will be public.

## Conventions

- The web UI is German and English: every UI text goes into both `apps/web/src/i18n/de.ts` and `en.ts`; the server sends error codes, never UI texts.
- Checks: `pnpm typecheck`, `pnpm test`, `pnpm build`. Schema changes: edit `packages/db/src/schema`, then `pnpm db:generate --name <name>`.
- Server code runs with Node's native TypeScript: only erasable syntax (no enums, no constructor parameter properties), relative imports with `.ts` extension.
- Pin exact dependency versions in `package.json`.
- Work and commit on `dev`; `main` is the release branch (a push to `main` deploys) and is only
  fast-forwarded from `dev` once the CI for that commit is green: the Forgejo CI
  (`.forgejo/workflows/ci.yml`, self-hosted runner) or the GitHub CI, either one is enough. Keep
  both workflow files in step.
- The CI also runs gitleaks over the whole history. A known test value that looks like a secret gets
  a `gitleaks:allow` comment on its line; never commit real tokens or keys.
- Dependency updates come as Renovate pull requests in Forgejo against `dev` (`renovate.json`,
  `.forgejo/workflows/renovate.yml`; security fixes daily, the rest on Monday mornings). Renovate
  reads its config and the workflow from `main`, so config changes take effect after `main` is
  fast-forwarded. GitHub only keeps Dependabot alerts.
- User-facing changes get a line under **[Unreleased]** in `CHANGELOG.md` (with **Upgrade notes**
  when an update needs a manual step).
- MCP server (`apps/server/src/mcp.ts`): every feature gets read tools right away (so its data
  can be checked on the live system); write tools only when a use case needs them.
- Android app: every native change (new Expo/native module, permission, config plugin, native
  config) needs a higher `version` in `apps/mobile/app.json` – it is the runtime version that
  matches code updates to installed APKs.

## Related projects
- Deployment host and stack (Dockhand git stack, reverse proxy, backups): skill `homelab`.
  Private installation details stay out of this repo.
- `../trackalizer-website`: the public site trackalizer.de (static HTML, Plesk). When a
  user-facing feature ships, check whether the site needs an update; its claims must match what is built.
