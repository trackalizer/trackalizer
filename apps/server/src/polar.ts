import { randomBytes } from "node:crypto";
import { dataSource, exercise, user, userSetting, type Db } from "@trackalizer/db";
import { zoneMinutes, type MetricKey, type PolarClientInput, type PolarStatusDto, type PolarSyncResultDto } from "@trackalizer/shared";
import { and, eq } from "drizzle-orm";
import { outcomeOf, writeJobRun } from "./jobLog.ts";
import { upsertSourceValues } from "./measurements.ts";
import type { SecretBox } from "./secrets.ts";
import { getSetting, setSetting } from "./settings.ts";

/** Polar AccessLink API v3 (https://www.polar.com/accesslink-api/). */
const AUTHORIZE_URL = "https://flow.polar.com/oauth2/authorization";
const TOKEN_URL = "https://polarremote.com/v2/oauth2/token";
const API = "https://www.polaraccesslink.com/v3";

const CLIENT_KEY = "polar";
const STATE_KEY = "polar_oauth_state";
const CONNECTOR = "polar";
/** Polar keeps daily activity, sleep and recharge lists for 28 days. */
const MAX_DAYS = 28;
/** Every connected user is synced this often. */
const SYNC_INTERVAL_MS = 60 * 60_000;
/**
 * Version of what is read from the daily activity. A connection synced with an older version
 * fetches the full 28 days once, so newly added values are filled in for the past as well.
 */
const ACTIVITY_VERSION = 2;

interface StoredClient {
  clientId: string;
  /** Encrypted. */
  clientSecret?: string;
}

interface SourceConfig {
  polarUserId: number;
  /** Encrypted access token; Polar tokens do not expire unless revoked. */
  accessToken: string;
  lastError?: string | null;
  /** ACTIVITY_VERSION of the last successful sync (missing = 1). */
  activityVersion?: number;
}

export class PolarError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

type Fetch = typeof fetch;

interface Activity {
  start_time: string;
  end_time?: string;
  active_calories?: number;
  /** ISO 8601 duration */
  active_duration?: string;
  /** Daily goal reached, percent */
  daily_activity?: number;
  inactivity_alert_count?: number;
  /** Meters */
  distance_from_steps?: number;
  samples?: { activity_zones?: { samples?: { zone: string; timestamp: string }[] } };
}

/** End of a Polar activity day: its end_time, at most the start of the next day (local date-times). */
function activityEnd(a: Activity): string {
  const next = new Date(Date.parse(`${a.start_time.slice(0, 10)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 19);
  const end = a.end_time?.slice(0, 19);
  return end && end < next ? end : next;
}

/** The values of one Polar activity day. */
function activityValues(a: Activity) {
  const date = a.start_time;
  const activeSeconds = isoDurationSeconds(a.active_duration);
  return [
    ...(a.active_calories === undefined ? [] : [dayValue("activity.active_energy", date, Math.round(a.active_calories))]),
    ...(a.distance_from_steps === undefined ? [] : [dayValue("activity.distance", date, Math.round(a.distance_from_steps) / 1000)]),
    ...(a.active_duration === undefined ? [] : [dayValue("activity.active_time", date, Math.min(1440, Math.round(activeSeconds / 60)))]),
    ...(a.daily_activity === undefined ? [] : [dayValue("activity.goal", date, Math.min(1000, Math.round(a.daily_activity)))]),
    ...(a.inactivity_alert_count === undefined ? [] : [dayValue("activity.inactivity_stamps", date, Math.min(24, a.inactivity_alert_count))]),
    ...Object.entries(zoneMinutes(a.samples?.activity_zones?.samples ?? [], activityEnd(a))).map(([metric, minutes]) =>
      dayValue(metric as MetricKey, date, minutes),
    ),
  ];
}
interface Night {
  date: string;
  light_sleep?: number;
  deep_sleep?: number;
  rem_sleep?: number;
  unrecognized_sleep_stage?: number;
  sleep_score?: number;
}
interface Recharge {
  date: string;
  heart_rate_avg?: number;
  heart_rate_variability_avg?: number;
}
interface PolarExercise {
  id: string;
  start_time: string;
  start_time_utc_offset?: number;
  duration?: string;
  calories?: number;
  distance?: number;
  heart_rate?: { average?: number; maximum?: number };
  sport?: string;
  detailed_sport_info?: string;
}

/** "PT1H2M3.5S" → seconds. */
export function isoDurationSeconds(value: string | undefined): number {
  const m = value?.match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (!m) return 0;
  return Math.round(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
}

/** Daily values are stored at noon UTC of their day, so the date is the same in every time zone. */
const dayValue = (metric: MetricKey, date: string, value: number) => ({
  metric,
  value,
  measuredAt: `${date.slice(0, 10)}T12:00:00.000Z`,
  externalId: `${metric}:${date.slice(0, 10)}`,
});

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Polar AccessLink: the instance's client (System → Connections → Polar), the per-user connection (OAuth, kept
 * as data source "Polar" with the encrypted token) and the sync of daily activity, sleep, nightly
 * recharge and exercises – hourly for every connected user and on request.
 */
export class PolarService {
  #db: Db;
  #secrets: SecretBox;
  #fetch: Fetch;
  #redirectUri: string;
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(db: Db, secrets: SecretBox, publicUrl: string, fetchImpl: Fetch = fetch) {
    this.#db = db;
    this.#secrets = secrets;
    this.#fetch = fetchImpl;
    this.#redirectUri = `${publicUrl.replace(/\/+$/, "")}/api/polar/callback`;
  }

  #client(): { clientId: string; clientSecret: string } | null {
    const stored = getSetting<StoredClient>(this.#db, CLIENT_KEY);
    const secret = stored?.clientSecret ? this.#secrets.decrypt(stored.clientSecret) : null;
    return stored?.clientId && secret ? { clientId: stored.clientId, clientSecret: secret } : null;
  }

  saveClient(input: Required<PolarClientInput>): void {
    const stored = getSetting<StoredClient>(this.#db, CLIENT_KEY);
    setSetting<StoredClient>(this.#db, CLIENT_KEY, {
      clientId: input.clientId,
      clientSecret: input.clientSecret ? this.#secrets.encrypt(input.clientSecret) : stored?.clientSecret,
    });
  }

  #source(userId: string) {
    return this.#db
      .select()
      .from(dataSource)
      .where(and(eq(dataSource.userId, userId), eq(dataSource.connector, CONNECTOR)))
      .get();
  }

  status(userId: string): PolarStatusDto {
    const stored = getSetting<StoredClient>(this.#db, CLIENT_KEY);
    const source = this.#source(userId);
    const config = source?.enabled ? (source.config as SourceConfig | null) : null;
    return {
      configured: !!this.#client(),
      clientId: stored?.clientId ?? null,
      hasSecret: !!stored?.clientSecret,
      redirectUri: this.#redirectUri,
      connected: !!config?.accessToken,
      polarUserId: config?.polarUserId ?? null,
      lastSyncAt: config ? (source?.lastSyncAt?.toISOString() ?? null) : null,
      lastError: config?.lastError ?? null,
    };
  }

  /** Where the browser goes to sign in at Polar; remembers a one-time state for the callback. */
  authorizeUrl(userId: string): string {
    const client = this.#client();
    if (!client) throw new PolarError("polar_not_configured");
    const state = randomBytes(24).toString("base64url");
    const value = { state, expires: Date.now() + 15 * 60_000 };
    this.#db
      .insert(userSetting)
      .values({ userId, key: STATE_KEY, value })
      .onConflictDoUpdate({ target: [userSetting.userId, userSetting.key], set: { value } })
      .run();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: client.clientId,
      redirect_uri: this.#redirectUri,
      scope: "accesslink.read_all",
      state,
    });
    return `${AUTHORIZE_URL}?${params}`;
  }

  /** Polar sent the user back: exchange the code, register the user, store the connection. */
  async connect(userId: string, code: string, state: string): Promise<void> {
    const where = and(eq(userSetting.userId, userId), eq(userSetting.key, STATE_KEY));
    const saved = this.#db.select().from(userSetting).where(where).get()?.value as { state?: string; expires?: number } | undefined;
    this.#db.delete(userSetting).where(where).run();
    if (!saved?.state || saved.state !== state || (saved.expires ?? 0) < Date.now()) throw new PolarError("polar_state_invalid");
    const client = this.#client();
    if (!client) throw new PolarError("polar_not_configured");

    const tokenRes = await this.#fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json;charset=UTF-8",
      },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: this.#redirectUri }),
    });
    if (!tokenRes.ok) throw new PolarError("polar_token_failed");
    const token = (await tokenRes.json()) as { access_token?: string; x_user_id?: number };
    if (!token.access_token || !token.x_user_id) throw new PolarError("polar_token_failed");

    // Register the user with this client; 409 = already registered (e.g. a reconnect)
    const register = await this.#fetch(`${API}/users`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ "member-id": userId }),
    });
    if (register.status === 403) throw new PolarError("polar_consent_missing");
    if (!register.ok && register.status !== 409) throw new PolarError("polar_register_failed");

    const config: SourceConfig = { polarUserId: token.x_user_id, accessToken: this.#secrets.encrypt(token.access_token), lastError: null };
    const existing = this.#source(userId);
    if (existing) {
      this.#db.update(dataSource).set({ config: { ...config }, enabled: true }).where(eq(dataSource.id, existing.id)).run();
    } else {
      this.#db.insert(dataSource).values({ userId, connector: CONNECTOR, name: "Polar", config: { ...config } }).run();
    }
  }

  /** Revokes the token at Polar and forgets it; values and exercises stay. */
  async disconnect(userId: string): Promise<void> {
    const source = this.#source(userId);
    const config = source?.config as SourceConfig | null | undefined;
    if (!source || !config?.accessToken) return;
    const token = this.#secrets.decrypt(config.accessToken);
    if (token) {
      // Best effort: the connection is removed here even if Polar is unreachable
      await this.#fetch(`${API}/users/${config.polarUserId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    }
    this.#db.update(dataSource).set({ config: null, enabled: false }).where(eq(dataSource.id, source.id)).run();
  }

  async #get<T>(token: string, path: string): Promise<T | null> {
    const res = await this.#fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (res.status === 204 || res.status === 404) return null;
    if (res.status === 401 || res.status === 403) throw new PolarError("polar_unauthorized");
    if (res.status === 429) throw new PolarError("polar_rate_limited");
    if (!res.ok) throw new PolarError("polar_unavailable");
    return (await res.json()) as T;
  }

  /** Fetches the last days from Polar and stores them; errors are kept for the status. */
  async sync(userId: string, now = new Date()): Promise<PolarSyncResultDto> {
    const source = this.#source(userId);
    const config = source?.enabled ? (source.config as SourceConfig | null) : null;
    if (!source || !config?.accessToken) throw new PolarError("polar_not_connected");
    const token = this.#secrets.decrypt(config.accessToken);
    if (!token) throw new PolarError("polar_unauthorized");

    try {
      // Activity per day: since two days before the last sync, at most the 28 days Polar allows
      const from = new Date(now.getTime() - (MAX_DAYS - 1) * 86_400_000);
      if (source.lastSyncAt && config.activityVersion === ACTIVITY_VERSION) {
        const since = new Date(source.lastSyncAt.getTime() - 2 * 86_400_000);
        if (since > from) from.setTime(since.getTime());
      }
      const [activities, sleep, recharge, exercises] = await Promise.all([
        this.#get<Activity[]>(token, `/users/activities?from=${isoDate(from)}&to=${isoDate(now)}&activity_zones=true`),
        this.#get<{ nights?: Night[] }>(token, "/users/sleep"),
        this.#get<{ recharges?: Recharge[] }>(token, "/users/nightly-recharge"),
        this.#get<PolarExercise[]>(token, "/exercises"),
      ]);

      const values = [
        ...(activities ?? []).flatMap(activityValues),
        ...(sleep?.nights ?? []).flatMap((n) => {
          const seconds = (n.light_sleep ?? 0) + (n.deep_sleep ?? 0) + (n.rem_sleep ?? 0) + (n.unrecognized_sleep_stage ?? 0);
          return [
            ...(seconds > 0 ? [dayValue("sleep.duration", n.date, Math.min(1440, Math.round(seconds / 60)))] : []),
            ...(n.sleep_score ? [dayValue("sleep.score", n.date, Math.round(n.sleep_score))] : []),
          ];
        }),
        ...(recharge?.recharges ?? []).flatMap((r) => [
          ...(r.heart_rate_avg ? [dayValue("vitals.night_heart_rate", r.date, Math.round(r.heart_rate_avg))] : []),
          ...(r.heart_rate_variability_avg ? [dayValue("vitals.hrv", r.date, Math.round(r.heart_rate_variability_avg))] : []),
        ]),
      ];

      const stored = this.#db.transaction((tx) => {
        upsertSourceValues(tx, userId, source.id, values);
        for (const e of exercises ?? []) {
          const offset = e.start_time_utc_offset ?? 0;
          // start_time is local time without offset; the offset is given separately in minutes
          const startTime = new Date(Date.parse(`${e.start_time.slice(0, 19)}Z`) - offset * 60_000);
          const row = {
            userId,
            sourceId: source.id,
            externalId: e.id,
            startTime,
            utcOffset: offset,
            durationSec: isoDurationSeconds(e.duration),
            sport: e.sport ?? "OTHER",
            detailedSport: e.detailed_sport_info ?? null,
            kcal: e.calories ?? null,
            heartRateAvg: e.heart_rate?.average ?? null,
            heartRateMax: e.heart_rate?.maximum ?? null,
            distance: e.distance ?? null,
          };
          tx.insert(exercise)
            .values(row)
            .onConflictDoUpdate({ target: [exercise.sourceId, exercise.externalId], set: row })
            .run();
        }
        tx.update(dataSource)
          .set({ lastSyncAt: now, config: { ...config, lastError: null, activityVersion: ACTIVITY_VERSION } })
          .where(eq(dataSource.id, source.id))
          .run();
        return { values: values.length, exercises: exercises?.length ?? 0 };
      });
      return { ...stored, lastSyncAt: now.toISOString() };
    } catch (error) {
      const code = error instanceof PolarError ? error.code : "polar_unavailable";
      this.#db.update(dataSource).set({ config: { ...config, lastError: code } }).where(eq(dataSource.id, source.id)).run();
      throw error instanceof PolarError ? error : new PolarError(code);
    }
  }

  /** Syncs every connected user (hourly); one failing user does not stop the others. */
  async syncAll(): Promise<void> {
    if (!this.#client()) return;
    const sources = this.#db
      .select({ userId: dataSource.userId, config: dataSource.config })
      .from(dataSource)
      .where(and(eq(dataSource.connector, CONNECTOR), eq(dataSource.enabled, true)))
      .all();
    const startedAt = new Date();
    const failed: { user: string; error: string }[] = [];
    let users = 0;
    let values = 0;
    let exercises = 0;
    for (const s of sources) {
      if (!(s.config as SourceConfig | null)?.accessToken) continue;
      users++;
      try {
        const r = await this.sync(s.userId);
        values += r.values;
        exercises += r.exercises;
      } catch (e) {
        console.warn(`Polar sync failed for a user: ${(e as Error).message}`);
        const name = this.#db.select({ name: user.name }).from(user).where(eq(user.id, s.userId)).get()?.name ?? s.userId;
        failed.push({ user: name, error: e instanceof PolarError ? e.code : (e as Error).message });
      }
    }
    if (users) {
      writeJobRun(this.#db, {
        job: "polar",
        startedAt,
        outcome: outcomeOf(users, failed.length),
        message: failed.length ? failed.map((f) => `${f.user}: ${f.error}`).join("; ") : `${users} account(s): ${values} values, ${exercises} trainings`,
        details: { users, values, exercises, failed },
      });
    }
  }

  start(): void {
    this.stop();
    this.#timer = setInterval(() => void this.syncAll(), SYNC_INTERVAL_MS);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}
