# Body and activity

Measurements (weighings, body values, daily activity), Polar, Health Connect and the energy balance: data model, sources and UI.

## Data model

- **Measurements as a generic time series** (`measurement`): `metric` (key from the catalog in
  `packages/shared/src/metrics.ts`), `value`, `unit`, `measuredAt`, `sourceId`, `externalId`.
  A new metric only needs a catalog entry, no migration. Plausibility ranges per metric
  validate manual entries. `POST /api/measurements/batch` stores several metrics of one moment
  (one weighing) in one request. A metric that already has a value at exactly that moment is a
  duplicate (the same image imported twice; the image shows the time to the minute): 409
  `measurement_exists`, or the old values are replaced with `replace: true`. Scales show skeletal muscle mass (`body.skeletal_muscle_mass`),
  kept apart from total muscle mass; the heart rate a scale measures is `vitals.heart_rate`, not
  the resting heart rate.
- **Origin and duplicates:** every synced measurement has `sourceId` + `externalId` (unique
  together); manual entries have no source. The API returns the source's name as `source`
  (null = entered by hand); app and web show it next to the value.

## Data sources

- **Polar:** AccessLink API v3 (official, OAuth2, free), polled by the server, independent of
  the phone (`apps/server/src/polar.ts`).
  - Each instance registers its own client at admin.polaraccesslink.com (Polar Flow login) with
    the callback `<PUBLIC_URL>/api/polar/callback`; client ID and secret (encrypted) under
    System → Connections → Polar (`app_setting` "polar"); `GET /api/polar` gives the client ID
    to admins only.
  - Per user: Profile → Connections → Polar → "Connect" → Polar sign-in → token exchange
    (polarremote.com, Basic auth) → `POST /v3/users` (409 = already registered). The token
    (does not expire) is kept encrypted in the user's data source "Polar" (`data_source.config`);
    disconnect calls `DELETE /v3/users/{id}` and keeps the data.
  - Sync hourly for all connected users and on request: daily activity with
    `activity_zones=true` (active kcal, `distance_from_steps` → `activity.distance` in km,
    `active_duration` → `activity.active_time`, `daily_activity` → `activity.goal` in %,
    inactivity stamps, minutes per zone SLEEP/SEDENTARY/LIGHT/MODERATE/VIGOROUS →
    `activity.zone_*`, each zone sample lasting until the next; since two days before the last
    sync, at most 28 days – a sync with a newer `ACTIVITY_VERSION` refetches all 28), sleep (light+deep+REM+unrecognized seconds →
    `sleep.duration`, `sleep.score`), Nightly Recharge (average heart rate →
    `vitals.night_heart_rate`, HRV → `vitals.hrv`), exercises (`exercise` table: start with
    offset, duration, sport code, kcal, Ø/max heart rate, distance). Daily values sit at noon UTC
    of their day, `externalId` `<metric>:<date>`, exercises by Polar's id.
  - Polar has no daily resting heart rate (only in physical info); the night average is the
    closest. Exercises only exist from the connection on (30-day list), sleep and recharge for
    28 days. Polar's activity-based night sleep (watches without Sleep Plus) is not in the API;
    its time shows in the rest zone. Steps stay with Health Connect (phone + Polar merged). No webhooks (would need the
    server reachable from the internet).
- **Health Connect (Android):** hub for everything that only reaches the phone; the app reads it
  and sends it to the server (`react-native-health-connect` with its Expo plugin, minSdk 26).
  Read access only: steps, active calories, resting heart rate, sleep sessions. Daily values:
  Health Connect aggregates steps, active kcal and resting heart rate per local day (it removes
  overlaps of several apps); sleep is summed per night and counted on the day it ends. Each value
  is stored at the local midnight of its day with `externalId` `<metric>:<YYYY-MM-DD>`
  (`POST /api/measurements/sync`, one data source "Health Connect" per user), so later syncs
  update today's growing values. Sync when the app starts or returns to the foreground (at most
  every 15 min) and per button in the body area; the first sync reaches back 30 days, later
  ones the days since the last sync (at least 3). No background sync yet.
- **Scales via Huawei Health** (e.g. Honor Scale 2): Huawei Health Kit is hardly accessible to
  individual developers. Route: Huawei Health → "Health Sync" app → Health Connect. Health
  Connect knows weight, body fat, lean mass, bone mass, body water and BMR – **no muscle mass**;
  it is then missing or has to come another way. Reading the scale directly via Bluetooth
  (openScale) is unverified. Health Sync is paid after a trial; chosen first instead: Huawei
  Health shares the measurement result as an image, the app reads it with the AI (like the
  nutrition label) – all values shown, muscle mass included, at the cost of a few taps per
  measurement.
- **Energy balance:** expenditure = BMR + active calories (Polar), not steps × factor. In
  addition an adaptive TDEE from the weight trend and intake over several weeks.

## UI (web `/body`, `/activity`, app areas)

- **Split:** metrics flagged `daily` in the catalog (steps, active calories, resting and night
  heart rate, HRV, sleep duration and score – one value per day from a device) belong to the
  activity area; everything else (body composition, the scale's heart rate) to the weighings in
  the body area. The list API filters with `?daily=true|false`, so many days of steps never push
  out the weighings. Shared parts: `components/MetricHistory.tsx` (web and app).
- **History chart:** one metric at a time (chips for every metric that has values, weight resp.
  steps first), range 1 month · 3 months · 1 year · all (default 3 months for weighings, 1 month
  for daily values). Daily values are bars from zero (one per day, date without time). Single series, so no legend: line 2 px
  in brand teal 600 (`#0d9488`, contrast checked on light and dark cards), dots with a card-coloured
  ring up to 60 (web) / 40 (app) points, recessive grid with round ticks (`niceScale` in
  `packages/shared/src/chart.ts`), first and last date below. Hover (web) or tap selects the
  nearest point: crosshair, value and date above the plot (default the latest point).
  Web: SVG. App: plain views (rotated line segments), so no SVG native module and no new APK.
- Below the chart a short explanation of the chosen metric (`metricInfo` in the translations:
  what it is, rough reference ranges, how to read it); body composition values estimated by
  the scale also get a bioimpedance note (`metricInfoScale`: compare under equal conditions,
  watch the trend).
- The chart loads all values of the chosen metric (`?metric=…&limit=5000`); the list below
  only the latest rows.
- Web body page: chart and latest values side by side (stacked on phones), then the last 30
  weighings with source and delete.
- Web activity page: today's steps and active calories, chart and latest values, the last 20
  training sessions (Polar: sport, start, duration, distance, Ø/max heart rate, kcal), sources
  (last Health Connect sync, Polar status, link to Profile → Connections → Polar). Header link "Activity";
  below `sm` the header shows icons only.
