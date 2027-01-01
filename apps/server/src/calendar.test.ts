import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { CalendarDto, CalendarFeedDto, ContactDto, EventDto, OccurrenceDto, ReminderDto, WasteNextDto, WasteProviderDto } from "@trackalizer/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { MAX_ICS_EXDATES, parseIcs, writeIcs } from "./ics.ts";

// Host names of the fake calendars resolve to a documentation address (no DNS in tests)
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});
const TZ = "Europe/Berlin";

const SUBSCRIBED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:a@x",
  "DTSTART;VALUE=DATE:20261120",
  "DTEND;VALUE=DATE:20261121",
  "SUMMARY:Restm\\, üll",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:b@x",
  "DTSTART:20261110T170000Z",
  "DTEND:20261110T180000Z",
  "RRULE:FREQ=WEEKLY;COUNT=3",
  "SUMMARY:Training",
  "DESCRIPTION:line one\\nline two that is long enough to be folded by the writer of this test",
  "BEGIN:VALARM",
  "TRIGGER:-PT15M",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:b@x",
  "RECURRENCE-ID:20261117T170000Z",
  "DTSTART;TZID=America/New_York:20261117T130000",
  "DTEND;TZID=America/New_York:20261117T140000",
  "SUMMARY:Training moved",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

/** Answers of the waste portal (one row per bin size, so days come twice). */
const WASTE = {
  "/Orte": { d: [{ OrteId: 1, Name: "Musterdorf" }] },
  "/Strassen": { d: [{ StrassenId: 99, Name: "Allee", Anzeigename: null, OrtsteilName: null }] },
  "/AbfuhrtermineAbJahr": {
    d: [
      { Termin: "/Date(1795132800000)/", Abfuhrplan: { AbfallartenObj: { AbfallartenId: 4, Name: "Gelber Sack" } } },
      { Termin: "/Date(1795132800000)/", Abfuhrplan: { AbfallartenObj: { AbfallartenId: 4, Name: "Gelber Sack" } } },
      { Termin: "/Date(1795737600000)/", Abfuhrplan: { AbfallartenObj: { AbfallartenId: 1, Name: "Restmüll" } } },
    ],
  },
};

const fakeFetch: typeof fetch = async (input) => {
  const url = new URL(String(input));
  if (url.hostname === "cal.example.org") return new Response(SUBSCRIBED, { headers: { "content-type": "text/calendar" } });
  const key = Object.keys(WASTE).find((k) => url.pathname.endsWith(k)) as keyof typeof WASTE | undefined;
  return key ? Response.json(WASTE[key]) : new Response("", { status: 404 });
};

async function setup() {
  const db = createDb(":memory:");
  runMigrations(db);
  const { app } = createApp(db, env, { calendarFetch: fakeFetch });
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://track.example.org" },
    body: JSON.stringify({ email: "cal@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const headers = { cookie, "content-type": "application/json" };
  const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { app, get, send, headers };
}

describe("ICS", () => {
  it("reads events, rules, changed occurrences and converts zones", () => {
    const events = parseIcs(SUBSCRIBED, TZ);
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ uid: "a@x", title: "Restm, üll", allDay: true, start: "2026-11-20", end: "2026-11-20" });
    expect(events[1]).toMatchObject({
      start: "2026-11-10T18:00",
      end: "2026-11-10T19:00",
      recurrence: { freq: "weekly", count: 3 },
      exdates: ["2026-11-17T18:00"],
      notes: "line one\nline two that is long enough to be folded by the writer of this test",
    });
    expect(events[2]).toMatchObject({ uid: "b@x#2026-11-17T18:00", title: "Training moved", start: "2026-11-17T19:00" });
  });

  it("writes what it reads", () => {
    const text = writeIcs("T", [
      {
        uid: "1",
        title: "Long, title; with\nbreak and ümlauts ".repeat(4),
        allDay: false,
        start: "2026-11-10T09:00",
        end: "2026-11-10T10:00",
        timeZone: TZ,
        recurrence: { freq: "weekly", interval: 2, byDay: ["MO", "TU"], until: "2026-12-31", count: null },
        exdates: ["2026-11-17T09:00"],
        reminders: [15, -540],
        updatedAt: new Date(),
      },
    ]);
    expect(text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(text).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU;UNTIL=20261231T225959Z");
    expect(text).toContain("TRIGGER:PT540M");
    const [back] = parseIcs(text, TZ);
    expect(back).toMatchObject({ start: "2026-11-10T09:00", exdates: ["2026-11-17T09:00"], recurrence: { until: "2026-12-31", byDay: ["MO", "TU"] } });
    expect(back!.title).toBe("Long, title; with\nbreak and ümlauts ".repeat(4).trim());
  });

  it("writes and reads monthly repetitions on a weekday", () => {
    const text = writeIcs("T", [
      {
        uid: "2",
        title: "CSV export",
        allDay: true,
        start: "2026-12-06",
        end: "2026-12-06",
        timeZone: TZ,
        recurrence: { freq: "monthly", interval: 1, byDay: [], setPos: 1, until: null, count: null },
        exdates: [],
        reminders: [],
        updatedAt: new Date(),
      },
    ]);
    expect(text).toContain("RRULE:FREQ=MONTHLY;BYDAY=1SU");
    expect(parseIcs(text, TZ)[0]!.recurrence).toMatchObject({ freq: "monthly", setPos: 1, byDay: [] });
    const rule = (r: string) =>
      parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:x", "DTSTART;VALUE=DATE:20261127", `RRULE:${r}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n"), TZ)[0]!.recurrence;
    expect(rule("FREQ=MONTHLY;BYDAY=-1FR")).toMatchObject({ setPos: -1 });
    expect(rule("FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1")).toMatchObject({ setPos: -1 });
    expect(rule("FREQ=MONTHLY;BYDAY=2MO,4MO")).toBeNull();
    expect(rule("FREQ=MONTHLY")).not.toHaveProperty("setPos");
  });
});

describe("Contacts and calendar", () => {
  afterEach(() => void vi.useRealTimers());

  it("keeps contacts and shows their birthdays", async () => {
    const { get, send } = await setup();
    expect((await send("POST", "/api/contacts", { firstName: "" })).status).toBe(400);
    const anna = (await (
      await send("POST", "/api/contacts", {
        firstName: "Anna",
        lastName: "Muster",
        phones: [{ label: "mobile", value: "+49 170 1234567" }],
        birthday: "1990-11-20",
        dates: [{ label: "Hochzeitstag", date: "--11-25" }],
        groups: ["Familie", "familie", "Freunde"],
      })
    ).json()) as ContactDto;
    await send("POST", "/api/contacts", { company: "Zahnarzt Beispiel" });
    expect((await get<ContactDto[]>("/api/contacts")).map((c) => c.lastName || c.company)).toEqual(["Muster", "Zahnarzt Beispiel"]);
    expect(await get<ContactDto[]>("/api/contacts?q=1234")).toHaveLength(1);
    expect(anna.groups).toEqual(["Familie", "Freunde"]);
    expect((await get<ContactDto[]>("/api/contacts?group=familie")).map((c) => c.firstName)).toEqual(["Anna"]);

    const calendars = await get<CalendarDto[]>(`/api/calendar/calendars?timeZone=${TZ}`);
    expect(calendars.map((c) => c.kind)).toEqual(["local", "birthdays"]);
    const occ = await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-11-01&to=2026-11-30");
    expect(occ.map((o) => [o.kind, o.start, o.title, o.years, o.label])).toEqual([
      ["birthday", "2026-11-20", "Anna Muster", 36, null],
      ["anniversary", "2026-11-25", "Anna Muster", null, "Hochzeitstag"],
    ]);
    // Birthday reminder at 09:00 local on the day
    const reminders = await get<ReminderDto[]>("/api/calendar/reminders?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z");
    expect(reminders.map((r) => r.at)).toEqual(["2026-11-20T08:00:00.000Z", "2026-11-25T08:00:00.000Z"]);

    expect((await send("DELETE", `/api/contacts/${anna.id}`)).status).toBe(204);
    expect(await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-11-01&to=2026-11-30")).toEqual([]);
  });

  it("repeats events, changes and removes single occurrences", async () => {
    const { get, send } = await setup();
    const [local] = await get<CalendarDto[]>(`/api/calendar/calendars?timeZone=${TZ}`);
    const event = (await (
      await send("POST", "/api/calendar/events", {
        calendarId: local!.id,
        title: "Sport",
        allDay: false,
        start: "2026-11-02T18:00",
        end: "2026-11-02T19:30",
        timeZone: TZ,
        recurrence: { freq: "weekly", byDay: ["MO", "TH"] },
        reminders: [30],
      })
    ).json()) as EventDto;
    const starts = async () => (await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-11-01&to=2026-11-15")).map((o) => [o.start, o.end, o.title]);
    expect(await starts()).toEqual([
      ["2026-11-02T18:00", "2026-11-02T19:30", "Sport"],
      ["2026-11-05T18:00", "2026-11-05T19:30", "Sport"],
      ["2026-11-09T18:00", "2026-11-09T19:30", "Sport"],
      ["2026-11-12T18:00", "2026-11-12T19:30", "Sport"],
    ]);
    // Only one occurrence moved, another one left out
    const moved = await send("PUT", `/api/calendar/events/${event.id}`, {
      calendarId: local!.id,
      title: "Sport (später)",
      allDay: false,
      start: "2026-11-05T19:00",
      end: "2026-11-05T20:30",
      timeZone: TZ,
      occurrence: "2026-11-05T18:00",
    });
    expect(moved.status).toBe(201);
    expect((await send("DELETE", `/api/calendar/events/${event.id}?occurrence=2026-11-09T18:00`)).status).toBe(204);
    expect(await starts()).toEqual([
      ["2026-11-02T18:00", "2026-11-02T19:30", "Sport"],
      ["2026-11-05T19:00", "2026-11-05T20:30", "Sport (später)"],
      ["2026-11-12T18:00", "2026-11-12T19:30", "Sport"],
    ]);
    const reminders = await get<ReminderDto[]>("/api/calendar/reminders?from=2026-11-12T00:00:00Z&to=2026-11-13T00:00:00Z");
    expect(reminders.map((r) => r.at)).toEqual(["2026-11-12T16:30:00.000Z"]);
    // Whole series gone
    expect((await send("DELETE", `/api/calendar/events/${event.id}`)).status).toBe(204);
    expect(await starts()).toHaveLength(1);
    // Many at once (dates read from an image), only into own calendars
    const batch = await send("POST", "/api/calendar/events/batch", [
      { calendarId: local!.id, title: "Blaue Tonne", allDay: true, start: "2026-11-04", end: "2026-11-04", timeZone: TZ },
      { calendarId: local!.id, title: "Blaue Tonne", allDay: true, start: "2026-11-11", end: "2026-11-11", timeZone: TZ },
    ]);
    expect(batch.status).toBe(201);
    expect(await starts()).toHaveLength(3);
    const birthdays = (await get<CalendarDto[]>("/api/calendar/calendars")).find((x) => x.kind === "birthdays")!;
    expect((await send("POST", "/api/calendar/events/batch", [{ calendarId: birthdays.id, title: "x", allDay: true, start: "2026-11-04", end: "2026-11-04", timeZone: TZ }])).status).toBe(400);
    // Hidden calendars are left out
    await send("PUT", `/api/calendar/calendars/${local!.id}`, { name: "", color: "blue", visible: false });
    expect(await starts()).toEqual([]);
    expect((await send("DELETE", `/api/calendar/calendars/${local!.id}`)).status).toBe(409);
  });

  it("stops reading a subscription once it is larger than allowed", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(1024 * 1024).fill(65);
    const huge: typeof fetch = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (++pulled > 50) controller.close();
            else controller.enqueue(chunk);
          },
        }),
        { headers: { "content-type": "text/calendar" } },
      );
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env, { calendarFetch: huge });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "cal@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const sub = (await (
      await app.request("/api/calendar/calendars", { method: "POST", headers, body: JSON.stringify({ kind: "subscription", name: "Groß", color: "blue", url: "https://big.example.org/a.ics", timeZone: TZ }) })
    ).json()) as CalendarDto;
    expect(sub).toMatchObject({ events: 0, syncError: "calendar_too_large" });
    expect(pulled).toBeLessThan(10);
  });

  it("parses many changed occurrences in linear time", () => {
    const lines = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:s@x", "DTSTART:20260101T100000Z", "RRULE:FREQ=DAILY", "SUMMARY:Serie", "END:VEVENT"];
    for (let i = 0; i < 70_000; i++) {
      const at = new Date(Date.UTC(2026, 0, 1, 10) + i * 86_400_000).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
      lines.push("BEGIN:VEVENT", "UID:s@x", `RECURRENCE-ID:${at}`, `DTSTART:${at}`, "SUMMARY:Geändert", "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    const started = Date.now();
    const events = parseIcs(lines.join("\r\n"), TZ);
    // About 0.4 s alone, 3.5 s on a CI runner busy with another job; quadratic would take a minute
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(events.length).toBeLessThanOrEqual(20_000);
    expect(events[0]).toMatchObject({ uid: "s@x" });
  });

  it("reads excluded dates in UTC, floating, all-day and with a time zone", () => {
    const event = (start: string, ...exdates: string[]) =>
      parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:e@x", start, "RRULE:FREQ=WEEKLY", ...exdates, "END:VEVENT", "END:VCALENDAR"].join("\r\n"), TZ)[0]!.exdates;
    expect(event("DTSTART:20261110T090000Z", "EXDATE:20261117T090000Z")).toEqual(["2026-11-17T10:00"]);
    expect(event("DTSTART:20261110T090000", "EXDATE:20261117T090000,20261124T090000")).toEqual(["2026-11-17T09:00", "2026-11-24T09:00"]);
    expect(event("DTSTART;VALUE=DATE:20261110", "EXDATE;VALUE=DATE:20261117")).toEqual(["2026-11-17"]);
    expect(event("DTSTART:20261110T090000Z", "EXDATE;TZID=America/New_York:20261117T090000", "EXDATE;TZID=Mars/Base:20261124T090000")).toEqual([
      "2026-11-17T15:00",
      "2026-11-24T09:00",
    ]);
  });

  it("reads excluded dates only up to the limit", () => {
    const values = Array.from({ length: 300_000 }, (_, i) =>
      new Date(Date.UTC(2026, 0, 1, 10) + i * 86_400_000).toISOString().replace(/[-:]/g, "").slice(0, 15),
    );
    const half = values.length / 2;
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:x@x",
      "DTSTART;TZID=America/New_York:20260101T100000",
      "RRULE:FREQ=DAILY",
      `EXDATE;TZID=America/New_York:${values.slice(0, half).join(",")}`,
      `EXDATE;TZID=America/New_York:${values.slice(half).join(",")}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const started = Date.now();
    const [event] = parseIcs(ics, TZ);
    // Milliseconds once it stops at the limit; seconds when every value is converted
    expect(Date.now() - started).toBeLessThan(1500);
    expect(event!.exdates).toHaveLength(MAX_ICS_EXDATES);
    expect(event!.exdates[0]).toBe("2026-01-01T16:00");
  });

  it("subscribes to local addresses only for admins, in any spelling", async () => {
    const seen: string[] = [];
    const server = createServer((req, res) => {
      seen.push(req.url ?? "");
      res.setHeader("content-type", "text/calendar");
      res.end(SUBSCRIBED);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const db = createDb(":memory:");
      runMigrations(db);
      const { app } = createApp(db, env);
      const auth = (path: string, body: unknown, cookie?: string) =>
        app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://track.example.org", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
      const cookieOf = (r: Response) => r.headers.get("set-cookie")!.split(";")[0]!;
      const admin = cookieOf(await auth("/api/auth/sign-up/email", { email: "admin@example.com", password: "a-very-secure-password", name: "Admin", setupCode: "test-setup-code-0001" }));
      await auth("/api/auth/admin/create-user", { email: "user@example.com", password: "another-secure-password", name: "User" }, admin);
      const user = cookieOf(await auth("/api/auth/sign-in/email", { email: "user@example.com", password: "another-secure-password" }));
      const subscribe = async (cookie: string, url: string) =>
        (await (await auth("/api/calendar/calendars", { kind: "subscription", name: "Intern", color: "blue", url, timeZone: TZ }, cookie)).json()) as CalendarDto;

      for (const host of ["0.0.0.0", "0", "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "127.0.0.1"]) {
        const url = `http://${host}:${port}/`;
        expect(await subscribe(user, url), url).toMatchObject({ events: 0, syncError: "calendar_address_not_allowed" });
      }
      expect(seen).toEqual([]);
      // Admins may subscribe in the home network
      expect(await subscribe(admin, `http://127.0.0.1:${port}/intern.ics`)).toMatchObject({ events: 3, syncError: null });
      expect(seen).toEqual(["/intern.ics"]);
    } finally {
      server.close();
    }
  });

  it("keeps the feed token and query strings out of the request log", async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => void lines.push(args.join(" ")));
    try {
      const { app, send } = await setup();
      const { url } = (await (await send("POST", "/api/calendar/feed")).json()) as CalendarFeedDto;
      const token = new URL(url!).pathname.split("/").pop()!.replace(/\.ics$/, "");
      lines.length = 0;
      expect((await app.request(`${new URL(url!).pathname}?lang=de`)).status).toBe(200);
      await app.request("/api/paperless/documents?q=invented-search-text");
      const log = lines.join("\n");
      expect(log).toContain("/api/calendar/feed/");
      expect(log).not.toContain(token);
      expect(log).not.toContain("invented-search-text");
    } finally {
      spy.mockRestore();
    }
  });

  it("stops the feed of a disabled account", async () => {
    const { app, send, headers } = await setup();
    const origin = { "content-type": "application/json", origin: "https://track.example.org" };
    const admin = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { ...headers, ...origin }, body: JSON.stringify(body) });
    await admin("/api/auth/admin/create-user", { email: "member@example.com", password: "another-secure-password", name: "Member" });
    const login = await app.request("/api/auth/sign-in/email", { method: "POST", headers: origin, body: JSON.stringify({ email: "member@example.com", password: "another-secure-password" }) });
    const member = { cookie: login.headers.get("set-cookie")!.split(";")[0]!, ...origin };
    const { url } = (await (await app.request("/api/calendar/feed", { method: "POST", headers: member })).json()) as CalendarFeedDto;
    const path = new URL(url!).pathname;
    expect((await app.request(path)).status).toBe(200);
    const users = (await (await send("GET", "/api/users")).json()) as { id: string; email: string }[];
    expect((await admin("/api/auth/admin/ban-user", { userId: users.find((u) => u.email === "member@example.com")!.id })).status).toBe(200);
    expect((await app.request(path)).status).toBe(404);
  });

  it("subscribes to ICS addresses and waste dates (read-only) and offers a feed", async () => {
    // Waste dates are taken from the current year on: the test data is from 2026
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
    const { app, get, send } = await setup();
    const sub = (await (
      await send("POST", "/api/calendar/calendars", { kind: "subscription", name: "Verein", color: "blue", url: "https://cal.example.org/v.ics", timeZone: TZ })
    ).json()) as CalendarDto;
    expect(sub).toMatchObject({ events: 3, syncError: null });
    const providers = await get<WasteProviderDto[]>("/api/calendar/waste/providers");
    expect(providers.length).toBeGreaterThan(150);
    expect(providers.find((p) => p.id === "adk")?.name).toBe("Abfallwirtschaft Alb-Donau-Kreis");
    const next = async (path: string[]) => (await (await send("POST", "/api/calendar/waste/next", { provider: "adk", path })).json()) as WasteNextDto;
    expect(await next([])).toEqual({ step: { kind: "place", options: [{ id: "1", name: "Musterdorf" }], final: false }, complete: false });
    expect((await next(["1"])).step).toEqual({ kind: "street", options: [{ id: "99|", name: "Allee" }], final: false });
    expect((await next(["1", "99|"])).step).toEqual({ kind: "houseNumber", options: null, final: true });
    expect((await send("POST", "/api/calendar/waste/next", { provider: "nope", path: [] })).status).toBe(404);
    const waste = (await (
      await send("POST", "/api/calendar/calendars", {
        kind: "waste",
        name: "Müll",
        color: "brown",
        reminders: [300],
        timeZone: TZ,
        waste: {
          provider: "adk",
          path: [
            { id: "1", name: "Musterdorf" },
            { id: "99|", name: "Allee" },
            { id: "1", name: "1" },
          ],
          address: "Allee 1, Musterdorf",
        },
      })
    ).json()) as CalendarDto;
    expect(waste).toMatchObject({ kind: "waste", events: 2, waste: { provider: "adk", address: "Allee 1, Musterdorf" } });
    // Syncing again keeps the events (same UIDs)
    expect(((await (await send("POST", `/api/calendar/calendars/${waste.id}/sync`)).json()) as CalendarDto).events).toBe(2);

    const occ = await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-11-01&to=2026-11-30");
    expect(occ.map((o) => [o.start, o.title, o.readOnly])).toEqual([
      ["2026-11-10T18:00", "Training", true],
      ["2026-11-17T19:00", "Training moved", true],
      ["2026-11-20", "Gelber Sack", true],
      ["2026-11-20", "Restm, üll", true],
      ["2026-11-24T18:00", "Training", true],
      ["2026-11-27", "Restmüll", true],
    ]);
    expect(occ.find((o) => o.title === "Gelber Sack")!.icon).toBe("recycling");
    expect(occ.find((o) => o.title === "Training")!.icon).toBeNull();
    // Waste reminder the evening before at 19:00
    const reminders = await get<ReminderDto[]>("/api/calendar/reminders?from=2026-11-19T00:00:00Z&to=2026-11-20T00:00:00Z");
    expect(reminders.map((r) => [r.at, r.occurrence.title])).toEqual([["2026-11-19T18:00:00.000Z", "Gelber Sack"]]);
    const eventId = occ[2]!.eventId!;
    expect((await send("DELETE", `/api/calendar/events/${eventId}`)).status).toBe(400);

    expect((await get<CalendarFeedDto>("/api/calendar/feed")).url).toBeNull();
    const { url } = (await (await send("POST", "/api/calendar/feed")).json()) as CalendarFeedDto;
    expect(url).toMatch(/^https:\/\/track\.example\.org\/api\/calendar\/feed\/[\w-]+\.ics$/);
    const feed = await app.request(`${new URL(url!).pathname}?lang=de`);
    expect(feed.status).toBe(200);
    expect(feed.headers.get("content-type")).toContain("text/calendar");
    const text = await feed.text();
    expect(text).toContain("SUMMARY:Gelber Sack");
    expect(parseIcs(text, TZ)).toHaveLength(5);
    expect((await app.request("/api/calendar/feed/wrong-token-0123456789abc.ics")).status).toBe(404);
    await send("DELETE", "/api/calendar/feed");
    expect((await app.request(new URL(url!).pathname)).status).toBe(404);
  });

  it("generates public holidays for a state, in the view, reminders and the feed", async () => {
    const { app, get, send } = await setup();
    const res = await send("POST", "/api/calendar/calendars", { kind: "holidays", name: "Feiertage", color: "green", icon: "party", reminders: [-540], timeZone: TZ, holidays: { country: "DE", region: "BY" } });
    expect(res.status).toBe(201);
    const cal = (await res.json()) as CalendarDto;
    expect(cal).toMatchObject({ kind: "holidays", allDay: true, holidays: { country: "DE", region: "BY" } });
    expect((await send("POST", "/api/calendar/calendars", { kind: "holidays", name: "X", color: "green", timeZone: TZ, holidays: { country: "DE", region: "XX" } })).status).toBe(400);

    const occ = await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2026-12-20&to=2027-01-07");
    expect(occ.map((o) => [o.start, o.kind, o.holiday, o.title, o.icon])).toEqual([
      ["2026-12-25", "holiday", "christmasDay", "1. Weihnachtstag", "party"],
      ["2026-12-26", "holiday", "boxingDay", "2. Weihnachtstag", "party"],
      ["2027-01-01", "holiday", "newYear", "Neujahr", "party"],
      ["2027-01-06", "holiday", "epiphany", "Heilige Drei Könige", "party"],
    ]);
    const reminders = await get<ReminderDto[]>("/api/calendar/reminders?from=2026-12-25T00:00:00Z&to=2026-12-26T00:00:00Z");
    expect(reminders.map((r) => [r.at, r.occurrence.holiday])).toEqual([["2026-12-25T08:00:00.000Z", "christmasDay"]]);

    const { url } = (await (await send("POST", "/api/calendar/feed")).json()) as CalendarFeedDto;
    const text = await (await app.request(`${new URL(url!).pathname}?lang=en`)).text();
    expect(text).toContain("SUMMARY:Boxing Day");
    expect((await send("DELETE", `/api/calendar/calendars/${cal.id}`)).status).toBe(204);
  });
});
