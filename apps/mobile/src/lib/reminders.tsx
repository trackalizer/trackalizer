import { useQuery, useQueryClient } from "@tanstack/react-query";
import { localDateTime, type ReminderDto } from "@trackalizer/shared";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { timeZone } from "./api.ts";
import { useAreas } from "./areas.ts";
import { CALENDAR_QUERY, occurrenceTitle, occurrenceWhen } from "./calendar.ts";
import { useSession } from "./session.tsx";

/*
 * Calendar reminders as local notifications: the app asks the server for the reminders of the
 * next days and schedules them on the phone (Android alarms) – no push service needed. They are
 * scheduled again when the app starts, comes to the foreground or a calendar change happens, so
 * the app has to be opened at least once within `DAYS_AHEAD` for reminders to keep coming.
 */

const DAYS_AHEAD = 30;
/** Android keeps up to 500 alarms per app; well below that. */
const MAX_SCHEDULED = 100;
const CHANNEL = "calendar";
const KIND = "calendar-reminder";
export const REMINDERS_QUERY = [...CALENDAR_QUERY, "reminders"] as const;
export const NOTIFICATION_PERMISSION_QUERY = ["notifications", "permission"] as const;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Whether notifications may be shown; asks once when `ask` and Android still allows asking. */
export async function notificationPermission(ask: boolean): Promise<"granted" | "denied" | "undetermined"> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return "granted";
  if (ask && current.canAskAgain) return (await Notifications.requestPermissionsAsync()).granted ? "granted" : "denied";
  return current.canAskAgain ? "undetermined" : "denied";
}

/** Keeps the scheduled notifications in line with the server's reminders. */
export function ReminderScheduler() {
  const { api } = useSession();
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const { enabled } = useAreas();
  const active = enabled.some((a) => a.area === "calendar" || a.area === "contacts");
  const scheduled = useRef<string>("");

  const reminders = useQuery({
    queryKey: REMINDERS_QUERY,
    queryFn: () => {
      const from = new Date();
      return api.reminders(from.toISOString(), new Date(from.getTime() + DAYS_AHEAD * 86_400_000).toISOString());
    },
    enabled: active,
    staleTime: 10 * 60_000,
  });

  // Coming back to the foreground: fetch again (reminders may have changed on the web)
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void queryClient.invalidateQueries({ queryKey: REMINDERS_QUERY });
    });
    return () => sub.remove();
  }, [queryClient]);

  // A tapped reminder opens the calendar
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (response.notification.request.content.data?.kind === KIND) router.navigate("/calendar");
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!active) {
      void replaceScheduled([]);
      scheduled.current = "";
      return;
    }
    if (!reminders.data) return;
    const list = reminders.data.slice(0, MAX_SCHEDULED);
    const signature = list.map((r) => `${r.key}@${r.at}`).join("|");
    if (signature === scheduled.current) return;
    void (async () => {
      const permission = await notificationPermission(list.length > 0);
      queryClient.setQueryData(NOTIFICATION_PERMISSION_QUERY, permission);
      if (permission !== "granted") return;
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync(CHANNEL, {
          name: t.calendar.channel,
          importance: Notifications.AndroidImportance.HIGH,
        });
      }
      await replaceScheduled(list.map((r) => notificationFor(r)));
      scheduled.current = signature;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminders.data, active]);

  function notificationFor(r: ReminderDto): Notifications.NotificationRequestInput {
    const o = r.occurrence;
    // "Tomorrow", "Today, 18:00" … as seen at the moment the reminder appears
    const reference = localDateTime(new Date(r.at), timeZone()).slice(0, 10);
    const body = [occurrenceWhen(t, locale, o, reference), o.location].filter(Boolean).join(" · ");
    return {
      identifier: `cal-${r.key}`.replace(/[^\w-]/g, "_").slice(0, 200),
      content: { title: occurrenceTitle(t, o), body, data: { kind: KIND } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at), channelId: CHANNEL },
    };
  }

  return null;
}

/** Cancels all scheduled calendar notifications (on sign-out). */
export const cancelReminders = () => replaceScheduled([]);

/** Cancels the calendar notifications scheduled before and schedules the new ones. */
async function replaceScheduled(requests: Notifications.NotificationRequestInput[]): Promise<void> {
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of existing) {
    if (n.content.data?.kind === KIND) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  for (const r of requests) await Notifications.scheduleNotificationAsync(r);
}
