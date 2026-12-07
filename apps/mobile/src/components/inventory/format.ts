import { useQueryClient } from "@tanstack/react-query";
import type { InventoryDetailDto, InventoryItemDto, InventoryTaskDto } from "@trackalizer/shared";
import type { Messages } from "../../i18n/de.ts";
import { CALENDAR_QUERY } from "../../lib/calendar.ts";
import { dateText } from "../vehicles/format.ts";

export const INVENTORY_QUERY = ["inventory"] as const;
export const PAPERLESS_SETTINGS_QUERY = ["paperless", "settings"] as const;

/** Whole days from `from` to `to` (both local days); negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** "Messer wechseln am 1.4.2027", "Messer wechseln ist fällig". */
export function taskText(t: Messages, locale: string, task: InventoryTaskDto): string {
  const k = t.inventory;
  if (task.doneAt) return k.taskDone(task.title, dateText(locale, task.doneAt));
  if (task.overdue || !task.dueDate) return k.taskOverdue(task.title);
  return k.taskOn(task.title, dateText(locale, task.dueDate));
}

/** "Hersteller · Modell" (empty parts left out). */
export const makeModel = (i: Pick<InventoryItemDto, "manufacturer" | "model">) => [i.manufacturer, i.model].filter(Boolean).join(" · ");

/** The cover line of a list row: ending soon with days left, else "until …"; null without cover. */
export function coverText(t: Messages, locale: string, i: InventoryItemDto, today: string): string | null {
  if (!i.coveredUntil || i.coveredUntil < today) return null;
  return i.coverEndsSoon ? t.inventory.coverEndsSoon(dateText(locale, i.coveredUntil), daysBetween(today, i.coveredUntil)) : t.inventory.coverUntil(dateText(locale, i.coveredUntil));
}

/** Link to a document in Paperless-ngx. */
export const paperlessLink = (address: string, paperlessId: number) => `${address.replace(/\/+$/, "")}/documents/${paperlessId}/details`;

/** Amber used for "ends soon" marks (as for logbook gaps). */
export const SOON_COLOR = "#b45309";

/** Keeps the detail, the list and the calendar in step after a change returned the item. */
export function useInventoryFinish(): (d: InventoryDetailDto) => void {
  const queryClient = useQueryClient();
  return (d) => {
    queryClient.setQueryData([...INVENTORY_QUERY, d.id], d);
    void queryClient.invalidateQueries({ queryKey: INVENTORY_QUERY, exact: true });
    void queryClient.invalidateQueries({ queryKey: CALENDAR_QUERY });
  };
}
