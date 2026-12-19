---
description: "Weigh-ins and body values, steps, active calories, sleep, heart rate and workouts – and how they feed the energy balance."
---

# Body and activity

Two areas belong together: **Body** collects your weighings and body values, **Activity** the
values a device delivers once a day, such as steps, active calories, sleep and heart rate, plus
your training sessions. Both feed the [nutrition goals](./nutrition#goals) and the energy balance.

## Where the values come from

| Source | What | How |
|---|---|---|
| **Scale app via image** | Weight, body fat, muscles, water, bone, visceral fat, basal metabolic rate … | share the result image, the AI reads it ([below](#body-values-from-an-image)) |
| **Weight by hand** | Weight | Body tile on the overview |
| **Health Connect** (Android app) | Steps, active calories, resting heart rate, sleep duration | the app syncs when opened ([below](#health-connect)) |
| **Polar** | Active calories, distance, activity zones, sleep, night heart rate, HRV, training sessions | the server fetches them hourly ([below](#polar)) |
| **MyFitnessPal import** | Past weighings, steps, training sessions | see [Nutrition](./nutrition#bringing-your-data-myfitnesspal) |

Every value shows where it came from. Values without a source were entered by you.

## Body

The **Body** page shows the history and the latest value per metric at the top, your latest
measurements below.

- **History:** pick a metric with the chips, such as weight or body fat, and the range (1 month,
  3 months, 1 year, All). Point at or tap a dot to see value and date above the chart.
- **Explanation:** below the chart a short text says what the value means and how to read it.
  Values a scale estimates by bioimpedance (body fat, muscles, water) are imprecise. Compare them
  under equal conditions, for example in the morning before breakfast, and watch the trend.
- **Measurements:** a measurement holds the values of one moment, that is one weighing. The bin
  deletes it after asking.

<Shot name="body-chart" alt="Weight history over three months with the choice of metrics" />

### Recording your weight

The quickest way is the **Body** tile on the overview. It also shows the latest weight with the
change since the previous measurement and the last three months as a chart.

<Shot name="body-measurements" alt="List of measurements, older ones grouped by month" />

### Body values from an image

Many scales, for example via Huawei Health, only show their values in their own app. Trackalizer
reads the result image instead, with all values, muscle mass included:

1. In the scale app share the measurement result as an image and choose **Trackalizer**, then
   **Body values (scale)**. Or pick an image from the gallery in the app under **Body → Body
   values from image**.
2. The AI reads date, time and the values.
3. You check the form. Empty fields are not saved; implausible values block saving until you fix
   them.
4. One measurement is saved. If the same measurement (same date and time) already exists, the app
   asks whether to **replace** it.

This needs [AI to be set up](../start/first-steps#setting-up-ai-optional). A small, cheap model is
enough for copying values.

## Activity

The **Activity** page shows today's steps and active calories, the history (one bar per day) with
the latest values, your training sessions and the sources. In the app a switch splits it into
**History** and **Trainings** (with Polar and Health Connect); likewise **Body** into **History**
and **Weighings**.

- **Activity zones** (with Polar): how a day splits into rest, sitting, low, medium and high
  activity. Pick a day to see its times.
- **Training sessions** (with Polar): sport, start, duration, distance, average and maximum heart
  rate, kcal.
- **Sources:** when Health Connect and Polar last synced, with **Sync Polar now** and the way to
  the settings.

Active calories count towards your nutrition goals when you choose **measured active calories**
as the activity there.

<Shot name="activity" alt="Activity: today's steps, distance and active calories, below the step history" />

### Health Connect

Health Connect is Android's hub for health data. The phone's steps and the values of other apps,
such as your watch's, end up there. It is built into Android 14 and later; before that the
"Health Connect" app is in the Play Store.

1. In the app under **Activity → Trainings**, tap **Allow access** on the Health Connect card and grant the
   values: steps, active calories, resting heart rate, sleep. Trackalizer only reads; it writes
   nothing to Health Connect.
2. The app syncs when it opens and when it returns to the foreground, at most every 15 minutes.
   **Sync now** starts it at once. The first sync fetches the last 30 days.
3. After a sync the card shows which app delivered each value, or "no data in Health Connect".

Health Connect sums the values per day and removes overlaps between several apps. Today's value
grows with every sync. There is no background sync yet: open the app now and then to keep the
values current.

### Polar

With a Polar watch the server fetches the data straight from Polar every hour, even without the
phone: active calories, distance, activity time, activity zones, sleep duration and sleep score,
night heart rate and HRV from Nightly Recharge, and your training sessions. Steps keep coming via
Health Connect, where phone and watch are already merged.

**Once for the instance (admin):**

1. Create a client at [admin.polaraccesslink.com](https://admin.polaraccesslink.com/) with your
   Polar Flow account.
2. Enter the callback address shown under **System settings → Connections → Polar**.
3. Enter client ID and client secret there.

**Per account:** under **Profile → Connections → Polar**, click **Connect with Polar** and agree
at Polar. The first data arrives at once. Polar delivers the last 28 days, training sessions only
from the connection on. **Disconnect** stops fetching; values fetched so far are kept.

Polar has no daily resting heart rate; the night heart rate comes closest. If Polar reports
missing consents, confirm them at account.polar.com and connect again.

## Metrics at a glance

| Area | Metrics |
|---|---|
| Body | Weight, body fat, muscle mass, skeletal muscle mass, lean mass, bone mass, body water, protein, visceral fat, basal metabolic rate, heart rate (from the scale) |
| Activity | Steps, active calories, distance, activity time, daily goal, inactivity stamps, time per activity zone, resting heart rate, night heart rate, HRV (night), sleep duration, sleep score |

Skeletal muscle mass covers only the muscles you can train; it is the best value to follow the
success of strength training. The heart rate a scale measures is not a resting heart rate and is
therefore kept apart.
