import { dayNumber, isValidDay } from "@trackalizer/shared";
import { serverToday } from "./routes/goals.ts";

/**
 * The client's "today" (`?today=`) where a route writes with it: taken when it is a calendar day
 * within one day of the server's (time zones), otherwise the server's day.
 */
export const clientToday = (q: string | undefined) => {
  const today = serverToday();
  return q && isValidDay(q) && Math.abs(dayNumber(q) - dayNumber(today)) <= 1 ? q : today;
};
