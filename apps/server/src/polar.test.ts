import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { ExerciseDto, MeasurementDto, PolarStatusDto } from "@trackalizer/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { isoDurationSeconds } from "./polar.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

/** Fake Polar: records the calls and answers like AccessLink. */
function fakePolar(calls: { url: string; init?: RequestInit }[], options: { unauthorized?: boolean } = {}) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "https://polarremote.com/v2/oauth2/token") {
      return Response.json({ access_token: "polar-token", token_type: "bearer", expires_in: 31535999, x_user_id: 4711 });
    }
    if (options.unauthorized) return new Response(null, { status: 401 });
    if (url === "https://www.polaraccesslink.com/v3/users") return new Response(null, { status: 409 });
    if (url.startsWith("https://www.polaraccesslink.com/v3/users/activities")) {
      return Response.json([
        {
          start_time: "2026-11-07T00:00:00",
          end_time: "2026-11-07T23:59:59",
          active_calories: 812.4,
          calories: 2650,
          steps: 14000,
          active_duration: "PT5H11M",
          daily_activity: 112.4,
          inactivity_alert_count: 1,
          distance_from_steps: 9281.6,
          samples: {
            activity_zones: {
              samples: [
                { zone: "SLEEP", timestamp: "2026-11-07T00:00:00" },
                { zone: "SEDENTARY", timestamp: "2026-11-07T07:00:00" },
                { zone: "MODERATE", timestamp: "2026-11-07T18:00:00" },
                { zone: "SEDENTARY", timestamp: "2026-11-07T19:00:00" },
              ],
            },
          },
        },
        { start_time: "2026-11-08T00:00:00", active_calories: 455, calories: 2201 },
      ]);
    }
    if (url === "https://www.polaraccesslink.com/v3/users/sleep") {
      return Response.json({ nights: [{ date: "2026-11-08", light_sleep: 14400, deep_sleep: 5400, rem_sleep: 5400, unrecognized_sleep_stage: 600, sleep_score: 81.5 }] });
    }
    if (url === "https://www.polaraccesslink.com/v3/users/nightly-recharge") {
      return Response.json({ recharges: [{ date: "2026-11-08", heart_rate_avg: 58, heart_rate_variability_avg: 41.6 }] });
    }
    if (url === "https://www.polaraccesslink.com/v3/exercises") {
      return Response.json([
        {
          id: "aQlC83",
          start_time: "2026-11-07T18:30:00",
          start_time_utc_offset: 60,
          duration: "PT1H2M30S",
          calories: 640,
          distance: 10250,
          heart_rate: { average: 142, maximum: 171 },
          sport: "RUNNING",
          detailed_sport_info: "ROAD_RUNNING",
        },
      ]);
    }
    if (url === "https://www.polaraccesslink.com/v3/users/4711" && init?.method === "DELETE") return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
}

async function setup(options: { unauthorized?: boolean } = {}) {
  const db = createDb(":memory:");
  runMigrations(db);
  const calls: { url: string; init?: RequestInit }[] = [];
  const { app } = createApp(db, env, { polarFetch: fakePolar(calls, options) });
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://track.example.org" },
    body: JSON.stringify({ email: "polar@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
  const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
  const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

  /** Saves the client, starts the sign-in and comes back from Polar with a code. */
  async function connect() {
    await send("PUT", "/api/polar/client", { clientId: "client-1", clientSecret: "secret-1" });
    const start = await app.request("/api/polar/connect", { headers });
    const location = new URL(start.headers.get("location")!);
    const state = location.searchParams.get("state")!;
    return app.request(`/api/polar/callback?code=abc&state=${state}`, { headers });
  }
  return { app, calls, get, send, connect, headers };
}

describe("polar", () => {
  it("parses ISO 8601 durations", () => {
    expect(isoDurationSeconds("PT2H44M")).toBe(9840);
    expect(isoDurationSeconds("PT1H2M30.4S")).toBe(3750);
    expect(isoDurationSeconds("P1D")).toBe(0);
  });

  it("keeps the client secret write-only and needs it before connecting", async () => {
    const { get, send, app, headers } = await setup();
    const empty = await get<PolarStatusDto>("/api/polar");
    expect(empty).toMatchObject({ configured: false, connected: false, redirectUri: "https://track.example.org/api/polar/callback" });
    const notConfigured = await app.request("/api/polar/connect", { headers });
    expect(notConfigured.headers.get("location")).toBe("/profile/connections/polar?error=polar_not_configured");

    await send("PUT", "/api/polar/client", { clientId: "client-1", clientSecret: "secret-1" });
    const saved = await get<PolarStatusDto & Record<string, unknown>>("/api/polar");
    expect(saved).toMatchObject({ configured: true, clientId: "client-1", hasSecret: true });
    expect(JSON.stringify(saved)).not.toContain("secret-1");
    // An empty secret keeps the stored one
    await send("PUT", "/api/polar/client", { clientId: "client-2", clientSecret: "" });
    expect(await get<PolarStatusDto>("/api/polar")).toMatchObject({ clientId: "client-2", configured: true });
  });

  it("shows the Polar client id to admins only", async () => {
    const { app, send, get, headers } = await setup();
    await send("PUT", "/api/polar/client", { clientId: "client-1", clientSecret: "secret-1" });
    const origin = { "content-type": "application/json", origin: "https://track.example.org" };
    await app.request("/api/auth/admin/create-user", { method: "POST", headers: { ...headers, ...origin }, body: JSON.stringify({ email: "plain@example.com", password: "another-secure-password", name: "Plain" }) });
    const login = await app.request("/api/auth/sign-in/email", { method: "POST", headers: origin, body: JSON.stringify({ email: "plain@example.com", password: "another-secure-password" }) });
    const plain = (await (await app.request("/api/polar", { headers: { cookie: login.headers.get("set-cookie")!.split(";")[0]! } })).json()) as PolarStatusDto;
    expect(plain).toMatchObject({ configured: true, clientId: null, connected: false });
    expect((await get<PolarStatusDto>("/api/polar")).clientId).toBe("client-1");
  });

  it("connects via OAuth, registers the user and syncs values and exercises", async () => {
    const { calls, get, send, connect } = await setup();
    const callback = await connect();
    expect(callback.headers.get("location")).toBe("/profile/connections/polar?connected=1");

    const token = calls.find((c) => c.url === "https://polarremote.com/v2/oauth2/token")!;
    expect((token.init!.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("client-1:secret-1").toString("base64")}`);
    expect(String(token.init!.body)).toContain("redirect_uri=https%3A%2F%2Ftrack.example.org%2Fapi%2Fpolar%2Fcallback");
    expect(calls.some((c) => c.url === "https://www.polaraccesslink.com/v3/users" && c.init?.method === "POST")).toBe(true);

    const status = await get<PolarStatusDto>("/api/polar");
    expect(status).toMatchObject({ connected: true, polarUserId: 4711, lastError: null });
    expect(status.lastSyncAt).not.toBeNull();

    const values = await get<MeasurementDto[]>("/api/measurements?categories=activity,vitals,sleep");
    const byMetric = (metric: string) => values.filter((v) => v.metric === metric).map((v) => [v.measuredAt.slice(0, 10), v.value]);
    expect(byMetric("activity.active_energy")).toEqual([
      ["2026-11-08", 455],
      ["2026-11-07", 812],
    ]);
    expect(byMetric("activity.distance")).toEqual([["2026-11-07", 9.282]]);
    expect(byMetric("activity.active_time")).toEqual([["2026-11-07", 311]]);
    expect(byMetric("activity.goal")).toEqual([["2026-11-07", 112]]);
    expect(byMetric("activity.inactivity_stamps")).toEqual([["2026-11-07", 1]]);
    expect(byMetric("activity.zone_rest")).toEqual([["2026-11-07", 420]]);
    expect(byMetric("activity.zone_sedentary")).toEqual([["2026-11-07", 660 + 300]]);
    expect(byMetric("activity.zone_moderate")).toEqual([["2026-11-07", 60]]);
    expect(calls.find((c) => c.url.includes("/users/activities"))!.url).toContain("activity_zones=true");
    expect(byMetric("sleep.duration")).toEqual([["2026-11-08", 430]]);
    expect(byMetric("sleep.score")).toEqual([["2026-11-08", 82]]);
    expect(byMetric("vitals.night_heart_rate")).toEqual([["2026-11-08", 58]]);
    expect(byMetric("vitals.hrv")).toEqual([["2026-11-08", 42]]);
    expect(values.every((v) => v.source === "Polar")).toBe(true);

    const exercises = await get<ExerciseDto[]>("/api/exercises");
    expect(exercises).toEqual([
      expect.objectContaining({
        startTime: "2026-11-07T18:30:00+01:00",
        durationSec: 3750,
        sport: "RUNNING",
        detailedSport: "ROAD_RUNNING",
        kcal: 640,
        heartRateAvg: 142,
        heartRateMax: 171,
        distance: 10250,
        source: "Polar",
        timeKnown: true,
      }),
    ]);

    // A second sync updates instead of duplicating
    expect((await send("POST", "/api/polar/sync")).status).toBe(200);
    expect(await get<ExerciseDto[]>("/api/exercises")).toHaveLength(1);
    expect((await get<MeasurementDto[]>("/api/measurements?categories=activity,vitals,sleep")).length).toBe(values.length);

    // Disconnect revokes at Polar and keeps the data
    expect((await send("DELETE", "/api/polar/connection")).status).toBe(204);
    expect(calls.some((c) => c.url === "https://www.polaraccesslink.com/v3/users/4711" && c.init?.method === "DELETE")).toBe(true);
    expect(await get<PolarStatusDto>("/api/polar")).toMatchObject({ connected: false });
    expect(await get<ExerciseDto[]>("/api/exercises")).toHaveLength(1);
    expect((await send("POST", "/api/polar/sync")).status).toBe(409);
  });

  it("rejects a wrong state and keeps sync errors for the status", async () => {
    const { app, headers, send, get, connect } = await setup({ unauthorized: true });
    await send("PUT", "/api/polar/client", { clientId: "client-1", clientSecret: "secret-1" });
    await app.request("/api/polar/connect", { headers });
    const forged = await app.request("/api/polar/callback?code=abc&state=forged", { headers });
    expect(forged.headers.get("location")).toBe("/profile/connections/polar?error=polar_state_invalid");
    const denied = await app.request("/api/polar/callback?error=access_denied", { headers });
    expect(denied.headers.get("location")).toBe("/profile/connections/polar?error=access_denied");

    // Registration answers 401 here → the connection fails
    expect((await connect()).headers.get("location")).toBe("/profile/connections/polar?error=polar_register_failed");
    expect(await get<PolarStatusDto>("/api/polar")).toMatchObject({ connected: false });
  });
});
