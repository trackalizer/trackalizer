# Deployment with Docker

The usual way to run Trackalizer is the published image with
[docker-compose.image.yml](docker-compose.image.yml), described in the user guide
([installation](../docs/user/en/start/installation.md)). This file covers building the image
from the repository with [docker-compose.yml](docker-compose.yml) – as a Portainer stack with
automatic redeploys – plus backups and the Android app.

Trackalizer runs as a single container. Its data (one SQLite database, including the generated
session secret) lives in `/data`, backups in `/backups`.

## Portainer (stack from the Git repository)

1. In Forgejo/GitHub, create an access token with read access to the repository (unless it is
   public).
2. In Portainer: **Stacks → Add stack → Repository**
   - Repository URL: the HTTPS (or HTTP) URL of the repository, authentication with user name and token
   - Repository reference: `refs/heads/main`
   - Compose path: `deploy/docker-compose.yml`
3. Environment variables:

   | Variable | Example | Meaning |
   |---|---|---|
   | `PUBLIC_URL` | `https://track.example.com` | URL you open in the browser – **required** for logins and passkeys |
   | `TRACKALIZER_PORT` | `3010` | Port on the host (default `3010`) |
   | `TRACKALIZER_BIND` | `127.0.0.1` | Host address the port is published on (default `0.0.0.0`, all) |
   | `TRACKALIZER_DATA_PATH` | `/opt/trackalizer` | Host folder for the data (default: named volume `<stack>_trackalizer-data`) |
   | `TRACKALIZER_BACKUP_PATH` | `/nfs/backups/trackalizer` | Host folder or share for backups (default: named volume `<stack>_trackalizer-backups`) |
   | `USER_UID` / `USER_GID` | `1000` | Owner of the data files (default `1000`) |
   | `TRUSTED_ORIGINS` | `http://192.168.1.5:3010` | Further addresses you open Trackalizer at, comma separated |
   | `SETUP_TOKEN` | | Optional – your own setup code for the first account (at least 12 characters); otherwise one is generated and printed to the log |
   | `TRUSTED_PROXIES` | `203.0.113.10` | Optional – the reverse proxies whose `X-Forwarded-For` counts (IPs or CIDR networks, comma separated); without it every local address counts as a proxy |
   | `AUTH_SECRET` | | Optional – generated on first start and stored in the database |
   | `TZ` | `Europe/Berlin` | Time zone |

4. **Deploy the stack.** Portainer builds the image (Node on Alpine, 323 MB when measured on 2026-12-21) on the host (takes a few minutes the first
   time). Open `PUBLIC_URL` and create your account with the setup code the container prints to
   its log on start ("Setup code for the first account"; or the `SETUP_TOKEN` you set).

Updates: **Pull and redeploy** in the stack, or automatically – see below.

### Automatic deployment

In the stack: **Settings → GitOps updates → on**, mechanism **Webhook**. Portainer shows a
webhook URL; a `POST` to it pulls the repository, rebuilds the image and restarts the stack
(enable **Force redeployment** if the stack does not pick up changes). The image is never pulled
from a registry (`pull_policy: build`), so **Re-pull image** is not needed and does no harm.

To call it from Forgejo: repository **Settings → Webhooks → Add webhook → Forgejo**, target
URL = the Portainer webhook URL, method `POST`, trigger *Push events*, branch filter `main`.
Deploys on every push, even if the code does not build – the old container keeps running when
the build fails. So push to `main` only what passed the CI (`pnpm typecheck`, `pnpm test`,
`pnpm build`): this repository works on `dev` and fast-forwards `main` once the CI is green.

**Files removed from the repository stay in Portainer's checkout** (`<portainer-data>/compose/<stack-id>/`;
the data directory is the mount of the Portainer container's `/data`). Mostly harmless, but
the app's routes are files: a leftover `apps/mobile/src/app/index.tsx` next to the moved
`(tabs)/index.tsx` would win and ship an old screen with every code update. The image build
therefore stops when two route files resolve to the same path (the running version stays). To
clean up, compare the checkout with the repository and delete what `git ls-files` does not list:

```bash
sudo sh -c 'cd <portainer-data>/compose/<stack-id> && find . -type f ! -name stack.env | sed "s|^\./||" | sort'
```

Deleting the stack and creating it again from the repository also gives a clean checkout.

## Data

- **Default:** named volume, stored by Docker under `/var/lib/docker/volumes/`.
- **Host directory:** `TRACKALIZER_DATA_PATH=/opt/trackalizer`. The folder is created if missing.

The container starts as root only to hand its files in `/data` to `USER_UID`/`USER_GID` and
then runs as that user, so the files on the host belong to this user. `USER_UID` and `USER_GID`
must be positive numbers; Trackalizer does not run as root. The Compose files drop all
capabilities except the few the start needs, and Trackalizer itself runs without any
(`no-new-privileges`, empty capability set). The image's init process (tini, PID 1) keeps
`KILL`: without it, `docker stop` cannot reach Trackalizer and the container is cut off instead
of shutting down cleanly.

## Backup

Trackalizer backs up its database by itself – set it up under **System settings → Backup** in the web
UI: daily at a chosen time (default 02:30), how many backups to keep (default 14, the oldest are
removed), plus **Back up now** and a download per backup. The copies are consistent while
Trackalizer keeps running and are stored as `trackalizer-<date>-<time>.db.gz` in `/backups`.

Where `/backups` ends up on the host:

- **Default:** a named volume (`<stack>_trackalizer-backups`).
- **Your own folder or network share:** `TRACKALIZER_BACKUP_PATH`, e.g. `/nfs/backups/trackalizer`.

Trackalizer runs as `USER_UID` (default 1000) and has to be able to write there. On an NFS share,
root in the container usually cannot change owners (`root_squash`), so the export must allow
it – e.g. a folder owned by UID 1000, or `all_squash,anonuid=1000,anongid=1000`. If writing
fails, the web UI shows "Sicherung fehlgeschlagen" with the reason.

If the share is unreachable (e.g. the NAS reboots), Trackalizer keeps running and starts as
usual; a backup in that time fails with "storage does not answer", and the next one works again.
Backups are first written next to the database, so `/data` needs free space of about the
database size.

A backup contains everything: your data, password hashes and the session secret (unless you
set `AUTH_SECRET` yourself – then keep that value safe, too). Don't share the folder, and keep it
private: Trackalizer writes the database and its backups readable for their owner only, but the
backup folder (or share export) itself should not be readable for other users either, e.g.
`chmod 700` on the folder. On start the container also restricts `/data` and the database files
to their owner.

**Restore:** stop the stack, move `trackalizer.db-wal` and `trackalizer.db-shm` in the data
folder out of the way (they belong to the old database), unpack the backup and start again:

```bash
gunzip -c /nfs/backups/trackalizer/trackalizer-20261107-023000.db.gz > /opt/trackalizer/trackalizer.db
```

The owner is set automatically on the next start; newer versions migrate an older backup on
start.

## Reverse proxy (e.g. Nginx Proxy Manager)

1. Proxy host for your domain → `http://<docker host>:3010`, with an SSL certificate,
   *Force SSL* and *HTTP/2* on.
2. Set `PUBLIC_URL` to exactly that URL (`https://…`, no trailing slash) and redeploy.
   Passkeys only work over HTTPS (or `localhost`) and are bound to this host name.
3. Do not forward the container port itself, only the proxy. If the proxy runs on the same host,
   set `TRACKALIZER_BIND=127.0.0.1` so the port is not reachable from other machines at all
   (Docker's port rules bypass host firewalls such as ufw).
4. Uploading the Android app sends about 40 MB in one request. Nginx Proxy Manager allows that
   by default; other proxies may need a larger body limit (nginx: `client_max_body_size 200m;`).
   The proxy must pass `X-Forwarded-For` (NPM does), so the sign-in history shows client IPs.
   Without `TRUSTED_PROXIES` the header counts when it comes from a local address (the proxy in
   the same network or Docker network); with it, only from the proxies listed there. Otherwise
   the server uses the address of the connection. Sign-in limits and the sign-in history use the
   same address.
5. The MCP server (System settings → MCP) is "local network only" by default: it relies on the
   proxy adding the client address as the last `X-Forwarded-For` entry (NPM does). A last entry
   that is not a plain IP address (e.g. with a port) leaves the client unknown, which counts as not
   local. Set `TRUSTED_PROXIES` to the proxy's address so that a request from the proxy without
   the header is refused as well, and other local peers count as clients. The page shows which
   address the server sees.

## Docker Compose without Portainer

```bash
cd deploy
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d --build
```

Update: `git pull && docker compose up -d --build`. Migrations run automatically on start.

## Demo data

For screenshots, `apps/server/scripts/seed-demo.ts` creates a new database with a fictional account
(`demo@trackalizer.de` / `demo-password-123`, the test login printed at the end) and fills every
area through the app's own API, in-process and without network access. It refuses to touch an
existing file; dates are relative to `--today` (default: the current day).

```bash
cd apps/server && node scripts/seed-demo.ts /tmp/demo.db [--today 2026-12-03]
DATABASE_PATH=/tmp/demo.db node src/index.ts
```

Automatic price and dividend fetching is switched off in the demo database. Bank accounts,
depot and diary only cover the recent past (3 months, 2 years and 28 days).

## Android app

The app is built locally; nothing is uploaded to Expo. Requirements outside the repository:
JDK 17 and the Android SDK command-line tools (with accepted licences), for example in
`~/.local/jdk-17` and `~/Android/Sdk`.

Signing key (once, and mandatory; keep the keystore and passwords safe – updates must be signed
with the same key, otherwise the app has to be uninstalled first). Without these properties the
release build stops with an error, and the server refuses an APK signed with the public debug
key of the Expo template, since anyone could sign an update with that key:

```bash
keytool -genkeypair -keystore ~/Android/trackalizer-release.keystore -alias trackalizer \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Trackalizer"
```

and in `~/.gradle/gradle.properties`: `TRACKALIZER_STORE_FILE`, `TRACKALIZER_STORE_PASSWORD`,
`TRACKALIZER_KEY_ALIAS`, `TRACKALIZER_KEY_PASSWORD`. A release build signed with the debug key
for local tests only needs `-PtrackalizerAllowDebugSigning`; such an APK cannot be uploaded.

Build:

```bash
cd apps/mobile
export TRACKALIZER_URL=https://track.example.com   # your PUBLIC_URL: source of code updates
npx expo prebuild --platform android --clean
cd android
JAVA_HOME=~/.local/jdk-17 ANDROID_HOME=~/Android/Sdk ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

`arm64-v8a` covers current phones and keeps the APK at about 40 MB (all architectures: about
115 MB). The APK is `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`. Upload it under
**System settings → App** in the web UI; then open that page in the phone's browser, download
and install it (allow installing from the browser) and sign in with the server address, e.g.
`track.example.com`. The server needs HTTPS. The upload lives in `/data/app` and survives
updates of the image.

Updates afterwards:

- **Code changes** reach the app by themselves: the Docker build also builds the app's
  JavaScript, and the app loads it on its next start ("Restart" in the app applies it at once).
- Which APK and which code update an app runs is shown at the bottom of its profile tab. If a
  code update shows an old state, look for leftover files in Portainer's checkout (see above).
- **Native changes** (new Expo module, permission, config plugin): raise `version` in
  `apps/mobile/app.json`, build the APK as above and upload it under System → App. The app shows
  "App version … is available – Install"; Android asks once whether Trackalizer may install apps.
- **Passkeys in the app** work once the APK is uploaded: the server then answers
  `https://<domain>/.well-known/assetlinks.json` with the app's package and signing key. The
  reverse proxy has to pass that path through to Trackalizer (Nginx Proxy Manager only keeps
  `/.well-known/acme-challenge` for itself), and the domain must be reachable from the internet.

### Emulator for development

Changes can be tried without a deploy: a debug build in the Android emulator loads the
JavaScript live from Metro on the PC and talks to a local server.

- Once: allow KVM (`sudo usermod -aG kvm $USER`, effective after the next login or with
  `sg kvm -c …`), install the emulator and an image and create a device:

  ```bash
  ~/Android/Sdk/cmdline-tools/latest/bin/sdkmanager "emulator" "system-images;android-37.0;google_apis;x86_64"
  ~/Android/Sdk/cmdline-tools/latest/bin/avdmanager create avd -n trackalizer \
    -k "system-images;android-37.0;google_apis;x86_64" -d pixel_7
  ```

- Start the emulator, forward the ports, build and install the debug app (once per native
  change), then start Metro:

  ```bash
  ~/Android/Sdk/emulator/emulator -avd trackalizer &
  adb reverse tcp:8081 tcp:8081 && adb reverse tcp:3000 tcp:3000
  cd apps/mobile
  JAVA_HOME=~/.local/jdk-17 ANDROID_HOME=~/Android/Sdk npx expo run:android --no-bundler
  npx expo start
  ```

- Sign in with `http://localhost:3000` (the local server from `pnpm dev`, port as in
  `PUBLIC_URL`). Debug builds accept `http://localhost`; release APKs only HTTPS.
- Screenshots: `adb exec-out screencap -p > screen.png`.
