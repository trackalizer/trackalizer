---
description: "System settings for admins: users, backup, Android app upload, connections, job log and updates."
---

# Administration

The **System settings** apply to the whole instance and are for admins only. You open them from the
profile menu at the top right. Their sections are **Users · Backup · Android app · Connections ·
Log**.

## Users

Here **Create account** adds further people (name, email, a password of at least 12 characters), and
you pass the password on. The list shows per account whether it is an admin or disabled, when it was
created and the last sign-in. For other accounts you set a new password or disable them. What
accounts share and what not is in the [first steps](../start/first-steps#more-people).

## Backup

Trackalizer backs up its database by itself, also while it is running:

- **Daily backup** at a **Time** (in the server's time zone) and **Keep (count)**. Older backups
  are removed.
- **Back up now** for in between, such as before an update.
- The list of backups with download and delete, above it the result of the last backup. If it
  failed, it says "Backup failed" with the reason.

<Shot name="admin-backup" alt="Backup: daily with time and count, back up now" />

Where the files go, how to back up to a network share and how to restore a backup is under
[Installation → Data and backups](../start/installation#data-and-backups).

::: tip A backup on the same server is not enough
The backups sit on the same server as Trackalizer. Copy the `/backups` folder somewhere else
regularly, such as to a NAS or encrypted to the cloud. And try once whether a backup can be
restored.
:::

## Android app

The app comes from your own server. Here you upload a newly built APK or remove it. Shown are version
and build (read from the APK), size, date and SHA-256, plus the code update the server hands out to
the apps. If APK and code update belong to different app versions, the page warns. Every account
downloads it under **Profile → Android app**. More under [Android app](../start/android-app).

The APK is kept in the data folder but is not part of the backups.

## Connections

Connections for the whole instance:

- **Polar:** your Polar app's credentials (client ID and client secret) and the callback address you
  register at Polar. Then each account connects its own Polar (see
  [Polar](../areas/body-activity#polar)).
- **Prices & dividends:** whether the server fetches prices for the
  [portfolios](../areas/depots#prices) on weekday evenings and announced dividends from DivvyDiary.
  Both are on. The exchanges and DivvyDiary see the ISINs.
- **MCP:** whether and from where AI clients may access the data, see [AI clients (MCP)](./mcp).

Personal connections such as Paperless, Open Food Facts or linking Polar are set up by each account
under **Profile → Connections**. Addresses in the local network (a Paperless or calendar server at
home) may only be used by admins; other accounts can reach public addresses only.

## Log

The **Log** shows the runs of the background jobs of the last 90 days: backup (daily), Polar (hourly
per connected account), calendar subscriptions and waste dates, security prices (weekday evenings)
and products reported to Open Food Facts (monthly). Each run shows time, outcome (OK, Partly,
Error), duration and a summary or what failed, such as which calendar with which error. You filter
by job and **Errors only**. Runs with nothing to do are not written.

If something did not arrive, such as new waste dates or Polar trainings, look here first.

## Updates

An update is a new image and a restart of the container:

```bash
docker compose pull
docker compose up -d
```

If you build the image yourself from the repository, use `git pull` and
`docker compose up -d --build` instead.

With Portainer or a similar manager, pull the image again and restart the stack (for a stack built
from the repository: **Pull and redeploy**, or automatically by webhook). Database
changes run by themselves on start. **Back up now** beforehand does no harm.

The Android app gets new code after the update by itself. Only when the native part of the app
changes is a new APK needed (see [Android app → Updates](../start/android-app#updates)).
