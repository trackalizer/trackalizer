# Trackalizer

**Track** everything that matters – and **analyze** it in one place.

Self-hosted personal tracker: nutrition, body metrics and activity, contacts and calendar, open
items, shopping and supplies, vehicles, household budget, net worth and depots – on the web and
in an Android app. One container, one SQLite file, your data stays on your server.

> **Status: alpha (0.x).** In daily use by its author, but a new version may change behaviour or
> need a manual step – read the [changelog](CHANGELOG.md) before updating and set up the backup.
> User guide: [docs.trackalizer.de](https://docs.trackalizer.de) (source in [docs/user](docs/user)).
> Status and plan: [PLAN.md](PLAN.md), design notes per area: [docs/design](docs/design).

## Running with Docker

```bash
mkdir trackalizer && cd trackalizer
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/trackalizer/trackalizer/main/deploy/docker-compose.image.yml
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d
```

Open `PUBLIC_URL` and create your account with the setup code from the log
(`docker compose logs trackalizer`). Settings, reverse proxy, backups and updates:
[installation guide](https://docs.trackalizer.de/en/start/installation.html). To build the image from
this repository instead: [deploy/README.md](deploy/README.md). Releases and version numbers:
[RELEASING.md](RELEASING.md).

## Development

Requirements: Node.js ≥ 22.19 (24 recommended), pnpm 12.

```bash
pnpm install
cp .env.example .env
pnpm dev               # API on :3000, web on http://localhost:5173
```

| Command | Purpose |
|---|---|
| `pnpm typecheck` | Type-check all packages |
| `pnpm test` | Run tests |
| `pnpm build` | Build the web app |
| `pnpm db:generate --name <name>` | Create a migration after changing `packages/db/src/schema` |

## How it is built

Trackalizer is developed with the help of AI coding assistants (mainly Claude Code). The maintainer
decides on every change and is responsible for it; the full test suite runs in CI on every commit.
Commits written with substantial AI help carry a `Co-Authored-By` trailer that names the model.

## Contributing

Bug reports and ideas are welcome as issues. Trackalizer does not accept code contributions, and
pull requests are switched off; if you would like to take an active part, write to
dev@trackalizer.de. Details: [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Please report vulnerabilities privately, not in a public issue: see [SECURITY.md](SECURITY.md).

## License

Copyright (C) 2026 Michael Harder and contributors.

Trackalizer is free software under the GNU Affero General Public License, version 3 only
(AGPL-3.0-only) – see [LICENSE](LICENSE). If you run a modified version as a network service, you
must offer its source code to the users of that service.

The waste collection platforms and the list of districts follow the Home Assistant integration
[Waste Collection Schedule](https://github.com/mampfes/hacs_waste_collection_schedule)
(MIT, © Steffen Zimmermann and contributors).
