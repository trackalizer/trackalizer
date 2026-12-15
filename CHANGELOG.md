# Changelog

All notable changes to Trackalizer are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/). While the version starts with `0.`, any release may
change behaviour or need manual steps; such steps are listed under **Upgrade notes**.

The server (Docker image, web UI) and the Android app have their own version numbers: the app's
version only changes with native changes, see [RELEASING.md](RELEASING.md).

## [Unreleased]

### Added

- **Image provenance:** every published Docker image carries a signed build provenance
  attestation; check it with
  `gh attestation verify oci://ghcr.io/trackalizer/trackalizer:<version> -R trackalizer/trackalizer`.

### Changed

- **Docker:** the base images of the Dockerfile are pinned by digest and updated by pull request,
  so a build always uses a known base image.
- **Docker:** the Compose files set `no-new-privileges` and drop all capabilities except the few
  the start needs; Trackalizer itself runs without any. The new `TRACKALIZER_BIND` chooses the host
  address of the port (default `0.0.0.0` as before; `127.0.0.1` is recommended when the reverse
  proxy runs on the same host). `USER_UID=0` or `USER_GID=0` now stops the start with a message.
- **File permissions:** the database, its WAL files and the backups are now readable for their
  owner only, and the container makes `/data` and an existing database private on start. A run
  also removes snapshot files left next to the database by an interrupted backup.

### Fixed

- **Backups on a network share:** an unreachable share (e.g. a NAS reboot with an NFS `hard`
  mount) no longer freezes the server or keeps it from starting. The backup run fails with a
  clear message instead, and the backup list shows that the storage does not answer.
- **Docker build:** a locally built image no longer picks up development databases, `.env` files,
  Android keystores or APKs from anywhere in the source tree.

### Upgrade notes

- If you copied a Compose file, take over the new `security_opt`, `cap_drop`, `cap_add` and
  `ports` lines from `deploy/docker-compose.image.yml`. `USER_UID`/`USER_GID` must not be `0`.
- Backups written by earlier versions keep their permissions. Make the backup folder private
  (e.g. `chmod 700` on it, or `chmod 600` on the existing `trackalizer-*.db.gz` files).
- Backups are now first written next to the database before they are copied to `/backups`, so
  `/data` needs free space of about the database size.

## [0.1.0] - 2026-12-08

First public alpha. Trackalizer has been in daily use by its author; this is the first version
for others to try.

### Added

- **Foundation:** one container with one SQLite database; sign-in with password, passkeys and
  two-factor; automatic daily backups; German and English; light and dark theme.
- **Nutrition:** foods and barcodes from Open Food Facts, diary, daily goals with a weekend
  extra and a week budget, recipes and dishes, AI estimates from a photo or text, nutrition
  labels, MyFitnessPal import; corrections, new products and photos can be reported back to
  Open Food Facts.
- **Body and activity:** weighings (also from a photo of the scale), steps and active calories
  from Health Connect, Polar AccessLink, energy balance and an adaptive TDEE.
- **Contacts and calendar:** contacts, events with repetitions, birthdays, public holidays (DE
  by state, AT), ICS subscriptions, waste collection dates for about 175 districts, reminders.
- **Open items:** running accounts per person, recurring charges, payments and purchases.
- **Shopping and supplies:** shopping list, scanned receipts, products and prices, stock and
  reorder.
- **Inventory:** things owned with serial number, warranty and guarantee, documents from
  Paperless-ngx, maintenance tasks and reminders.
- **Vehicles:** readings, fuel and costs, reminders, tax logbook.
- **Household budget:** accounts, CSV import with categories and rules, money flow, monthly
  budgets, receipts and fuel stops linked to bookings.
- **Portfolios:** depots with dashboard, taxes and exemption orders, automatic prices, net worth.
- **Insights and AI:** insights page across the areas; MCP server with read tools for every
  area, for AI clients such as Claude or ChatGPT (API tokens or OAuth sign-in).
- **Android app 0.6.0:** built per instance and offered for download by the own server; code
  updates come from the own server.

[Unreleased]: https://github.com/trackalizer/trackalizer/compare/v0.1.0...dev
[0.1.0]: https://github.com/trackalizer/trackalizer/releases/tag/v0.1.0
