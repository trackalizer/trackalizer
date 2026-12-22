---
description: "Installing Trackalizer with Docker: one container, data in a SQLite file, backups, reverse proxy and updates."
---

# Installation

Trackalizer runs as a single Docker container. Its data is one SQLite file in the container's
`/data` folder, its backups go to `/backups`.

## Requirements

- A computer or server with Docker and Docker Compose, for example a home server or a NAS.
- An HTTPS address you open Trackalizer at, such as `https://track.example.com`. For a first
  sign-in at home `http://<server>:3010` is enough, but passkeys and the Android app need HTTPS.
  A reverse proxy provides it (see below).

## Starting with Docker Compose

::: warning Alpha version
Trackalizer is still an alpha (version 0.x). Its author uses it every day, but a new version may
change behaviour or need a manual step when you update. Read the
[changes](https://github.com/trackalizer/trackalizer/blob/main/CHANGELOG.md) before each update
and set up the backup.
:::

The ready-made image is in the GitHub Container Registry. You only need the compose file and an
`.env` next to it:

```bash
mkdir trackalizer && cd trackalizer
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/trackalizer/trackalizer/main/deploy/docker-compose.image.yml
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d
```

Then open the address from `PUBLIC_URL` and create your account with the setup code from the log
(`docker compose logs trackalizer`, see [First steps](./first-steps)).

`TRACKALIZER_VERSION` in the `.env` picks the version: the default `0.3` gets every update of the
0.3 line. A fixed version such as `0.3.0` stays until you change it. We recommend that: you then
update deliberately and can first check that the image was really built from this repository.
Every image carries a signed provenance attestation that the [GitHub CLI](https://cli.github.com/)
verifies:

```bash
gh attestation verify oci://ghcr.io/trackalizer/trackalizer:0.3.0 -R trackalizer/trackalizer
```

::: details Building the image yourself
Instead of the ready-made image you can build it from the repository, for example to run your own
changes. The first build takes a few minutes.

```bash
git clone https://github.com/trackalizer/trackalizer.git
cd trackalizer/deploy
echo 'PUBLIC_URL=https://track.example.com' > .env
docker compose up -d --build
```

Update with `git pull` and `docker compose up -d --build`.
:::

## Settings

All settings are environment variables, in the `.env` file next to `docker-compose.yml` or in the
stack's variables if you use Portainer or a similar manager.

| Variable | Example | Meaning |
|---|---|---|
| `PUBLIC_URL` | `https://track.example.com` | The address you open in the browser. **Required**, otherwise sign-in and passkeys fail. |
| `TRACKALIZER_PORT` | `3010` | Port on the host (default `3010`) |
| `TRACKALIZER_BIND` | `127.0.0.1` | Host address the port is reachable on (default `0.0.0.0`, all) |
| `TRACKALIZER_DATA_PATH` | `/opt/trackalizer` | Host folder for the data (default: a Docker volume) |
| `TRACKALIZER_BACKUP_PATH` | `/mnt/backups/trackalizer` | Folder or network share for backups (default: a Docker volume) |
| `USER_UID` / `USER_GID` | `1000` | Owner of the files on the host (default `1000`, not `0`) |
| `TRUSTED_ORIGINS` | `http://192.168.1.5:3010` | Further addresses you open Trackalizer at, comma separated |
| `SETUP_TOKEN` | | Optional – your own setup code for the first account (at least 12 characters); otherwise one is generated and printed to the log |
| `TRUSTED_PROXIES` | `203.0.113.10` | Optional – the reverse proxies whose `X-Forwarded-For` counts (IPs or CIDR networks, comma separated); without it every local address counts as a proxy |
| `AUTH_SECRET` | | Optional. Otherwise generated on the first start and stored in the database. |
| `TRACKALIZER_VERSION` | `0.3.0` | Image version (default `0.3`) |
| `TZ` | `Europe/Berlin` | Time zone, for example for the backup time |

::: warning Sign in at PUBLIC_URL only
If you open Trackalizer at another address, the browser drops the sign-in without an error. The
sign-in page then warns you and links to the right address. Allow further addresses with
`TRUSTED_ORIGINS`.
:::

## Reverse proxy and HTTPS

For HTTPS, put a reverse proxy in front of Trackalizer, for example Nginx Proxy Manager, Caddy or
Traefik:

1. Create a proxy host for your domain pointing to `http://<docker-host>:3010`, with an SSL
   certificate and HTTPS enforced.
2. Set `PUBLIC_URL` to exactly that address (`https://…`, no trailing slash) and restart the
   container.
3. Expose only the proxy, not the container's port. If the proxy runs on the same machine, set
   `TRACKALIZER_BIND=127.0.0.1`: then the port cannot be reached from other machines at all
   (Docker bypasses firewalls such as ufw).
4. Uploading the Android app sends about 40 MB in one request. Allow requests that large in the
   proxy (nginx: `client_max_body_size 200m;`).
5. The proxy should pass the client address in `X-Forwarded-For`, so the sign-in history shows the
   right IP addresses and MCP access "local network only" works. If the proxy has a fixed address,
   enter it in `TRUSTED_PROXIES`: then only its header counts, and a request from it without one
   is not treated as local.
6. For passkeys in the Android app, the path `/.well-known/assetlinks.json` has to reach
   Trackalizer, and the domain has to be reachable from the internet.

## Data and backups

Without further settings Docker keeps the data in a named volume. With `TRACKALIZER_DATA_PATH` it
lives in a folder of your choice. On start the container hands the files to
`USER_UID`/`USER_GID` and then runs as that user.

Trackalizer backs up its database by itself. Set it up in the web interface under
**System settings → Backup**: daily at a chosen time (default 02:30), how many backups to keep
(default 14), plus **Back up now** and a download per backup. The files are named
`trackalizer-<date>-<time>.db.gz` and go to `/backups`, that is the volume or
`TRACKALIZER_BACKUP_PATH`.

::: danger Backups are confidential
A backup contains everything: your data, the password hashes and the session secret. Do not share
the folder and keep it private: Trackalizer creates the database and the backups readable for
their owner only, and the folder itself (or the share on your NAS) should not be readable for
other users either, for example with `chmod 700`. If you set `AUTH_SECRET` yourself, keep that
value safe as well.
:::

On a network share, the user `USER_UID` (default 1000) must be allowed to write. If that fails,
the page shows "Backup failed" with the reason.

### Restoring

1. Stop the container.
2. Move `trackalizer.db-wal` and `trackalizer.db-shm` in the data folder out of the way; they
   belong to the old database.
3. Unpack the backup:

   ```bash
   gunzip -c trackalizer-20261107-023000.db.gz > /opt/trackalizer/trackalizer.db
   ```

4. Start the container again. It sets the file's owner, and a newer version brings an older
   backup up to date automatically.

## Updating

```bash
docker compose pull
docker compose up -d
```

Database changes run automatically on start. While the version starts with `0.`, read the
[changes](https://github.com/trackalizer/trackalizer/blob/main/CHANGELOG.md) first. The Android
app also gets new code from the updated server (see [Android app](./android-app#updates)).

With Portainer or a similar manager, create a stack with the content of the compose file and
update it by pulling the image again and restarting the stack.
