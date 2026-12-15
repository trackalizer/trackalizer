---
description: "The Android app for on the go: scan barcodes, send photos to the AI, steps from Health Connect and reminders of events."
---

# Android app

The app has the same areas as the web interface and is made for recording on the go: scanning
barcodes, handing photos to the AI, steps and active calories from Health Connect, reminders of
dates. Rarely used settings such as AI models, backups, passkeys or recipes stay in the browser.
The app opens them with **Settings in the browser**.

The app is not in the Play Store. Your server offers it for download itself.

## Installing

1. Open your Trackalizer address in the phone's browser and go to **Profile → Android app**.
2. Download the APK and install it. Android asks once whether the browser may install apps.
3. Start the app and enter the **Server address**, such as `track.example.com`. The app needs
   HTTPS.
4. Sign in with email and password (plus the code with two-factor sign-in) or with a passkey you
   created on the web under **Profile → Security** for this domain.

If **Profile → Android app** shows no app yet, an admin has to build it first and upload it under
**System settings → Android app**. How to build the APK is described in the repository in
`deploy/README.md`, section "Android app". The APK has to be signed with your own release key:
without it the build stops, and the server refuses an APK signed with the public debug key.

## Lock

The app locks itself when opened and after two minutes in the background. You unlock it with
fingerprint, face or the phone's screen lock. While the lock is active, screenshots are blocked
and the preview in the recent-apps list stays blank.

**Sign out** under **More** also deletes the cached data and the scheduled reminders on the phone.
When you sign in to another server, the app first discards the stored sign-in of the previous
one.

## Navigation

The tab bar at the bottom holds the **Overview**, up to three pinned areas and **More**. Under
**More** you find the other areas, the goals, **Settings in the browser** and **Sign out**. Choose
the pinned areas with the gear at the top right; the setting applies to the web too.

## Sharing images with Trackalizer

Trackalizer shows up in Android's share menu. When you share an image, the app asks "What does
the image show?" and opens the matching feature:

- **Body values (scale)**: the result image of your scale app; the AI reads date and values.
- **Estimate dish**: a photo of your food, for the AI estimate.
- **Nutrition label**: creates your own food with the values from the label.
- **Dates**: dates from an image, for example waste collection dates from a letter.
- **Receipt**: reads the lines, which you then assign to foods or products.
- **Odometer (dashboard)** and **Fuel stop (pump)** for the vehicles.

Last time's choice is at the top. Only enabled areas are offered. Everything the AI reads needs
[AI to be set up](./first-steps#setting-up-ai-optional).

## Reminders

The app schedules reminders of dates as notifications on the phone itself, without a push
service. It loads the next 30 days each time, so open the app at least once a month. It asks for
the notification permission when the first reminder is due.

## Updates

- **New code** arrives by itself: after a server update the app loads it on its next start. When
  "A new version has been downloaded" shows, **Restart** applies it at once.
- **A new app version** (a new APK) shows as "App version … is available". **Install** downloads
  the APK from the server, and Android installs it.

Which app version and code update are running is shown at the bottom of **More**, useful for bug
reports.

The app loads new code from the server the APK was built for (`TRACKALIZER_URL` at build time).
Whoever controls that address, its HTTPS connection (such as the reverse proxy) or the server's
Docker image can run code in the app this way and read your sign-in. So install the app only from
your own server. When you sign in to another server than the one the app loads its updates from,
it warns you first; **System settings → Android app** also warns after you upload an APK built for
another address.
