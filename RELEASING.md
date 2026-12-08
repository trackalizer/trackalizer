# Releasing

How a Trackalizer release is made. The Forgejo repository is the main one; every push and tag is
mirrored to GitHub, which builds the Docker image and holds the public releases.

## Version numbers

| What | Where | Tag | Changes when |
|---|---|---|---|
| Server: Docker image and web UI | `version` in the root `package.json` (shown in the web UI footer) | `vX.Y.Z` | every release |
| Android app | `expo.version` in `apps/mobile/app.json` | `app-vX.Y.Z` (optional) | native changes only |

- [Semantic Versioning](https://semver.org/). While the server is at `0.x`, a minor step
  (`0.1` → `0.2`) may break things; it then needs **Upgrade notes** in the changelog.
- The app version is also the Expo `runtimeVersion`: installed apps take code updates from the
  own server only while the versions match. So it is raised only for a native change (new native
  module, permission, config plugin), never just because the server got a release. If a server
  release needs a newer app, its release notes say "needs app ≥ X.Y.Z".
- The Android `versionCode` is 1000 + the number of commits (`apps/mobile/app.config.js`) and is
  never set by hand.

## Steps

1. On `dev`: move the entries under **[Unreleased]** in `CHANGELOG.md` to a new heading
   `## [X.Y.Z] - YYYY-MM-DD`, add the compare link at the bottom, and set `version` in the root
   `package.json` to `X.Y.Z`. Commit as `Release X.Y.Z`.
2. Push `dev`, wait for green CI (Forgejo or GitHub), fast-forward `main` (this redeploys the
   own instance – check it).
3. Tag the commit on `main` and push the tag:

   ```bash
   git tag -a vX.Y.Z -m "Trackalizer X.Y.Z" origin/main
   git push origin vX.Y.Z
   ```

   The mirror carries the tag to GitHub, where `.github/workflows/docker.yml` builds
   `ghcr.io/trackalizer/trackalizer` with the tags `X.Y.Z`, `X.Y` and `latest`.
4. When the image workflow is green, pull the image once and start it with an empty data volume
   (`deploy/docker-compose.image.yml` with `TRACKALIZER_VERSION=X.Y.Z`).
5. Create the GitHub release from the changelog section; mark `0.x` releases as pre-release:

   ```bash
   gh release create vX.Y.Z -R trackalizer/trackalizer --verify-tag --prerelease \
     --title "Trackalizer X.Y.Z" --notes-file <changelog section>
   ```

6. If user-facing behaviour changed: publish the user guide (`docs/user`, `pnpm run publish`)
   and update the website.

## Android app release

Only when `expo.version` in `apps/mobile/app.json` was raised: build the APK as described in
[deploy/README.md](deploy/README.md#android-app), list the change in the changelog under the
server release it ships with, and optionally tag the commit `app-vX.Y.Z` (this tag builds no
Docker image). The APK is not published: each instance builds its own, because the update
address is built in.

## One-time setup at the public start

- GitHub organization: Settings → Packages → package creation: tick **Public** (otherwise the
  package's visibility cannot be changed to public).
- GitHub: package `trackalizer` → Package settings → visibility **public**; repository settings →
  Security → **private vulnerability reporting** on.
- GitHub repository settings (also possible via `gh api`): secret
  scanning and push protection on, code scanning (CodeQL default setup) on, immutable releases on,
  Actions limited to GitHub-owned and verified actions plus `docker/*` and `pnpm/action-setup@*`;
  pull requests, wiki, projects and discussions off. Then look through the first CodeQL alerts.
