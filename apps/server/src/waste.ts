import type { WasteConfig, WasteNextDto, WasteProviderDto } from "@trackalizer/shared";
import { parseIcs } from "./ics.ts";
import { limitBody } from "./network.ts";
import { adkDriver } from "./waste/adk.ts";
import { WASTE_CATALOG, type WastePlatform } from "./waste/catalog.ts";

/*
 * Waste collection dates from a provider's public directory. A provider is one district or town
 * on a platform (C-Trace, AWIDO, abfall.io, Jumomind, AbfallNavi, or the Alb-Donau-Kreis portal);
 * each platform has a driver that walks its directory step by step (place → street → house
 * number, as the platform needs) and fetches the dates for the picked address.
 *
 * The platform APIs and the list of districts follow the Home Assistant integration
 * "Waste Collection Schedule" (github.com/mampfes/hacs_waste_collection_schedule, MIT licence).
 */

/** One collection: day and waste type. */
export interface WasteCollection {
  /** Stable per day and waste type. */
  uid: string;
  day: string;
  title: string;
}

export class WasteError extends Error {}

const TIMEOUT_MS = 30_000;
const USER_AGENT = "Trackalizer (waste collection dates)";
/** Upper limit for an answer of a waste platform. */
const MAX_BYTES = 10 * 1024 * 1024;

/** HTTP for the drivers: timeouts, errors as `waste_unreachable`. */
export class WasteHttp {
  #fetch: typeof fetch;
  constructor(fetchImpl: typeof fetch) {
    this.#fetch = fetchImpl;
  }

  async request(url: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await this.#fetch(url, {
        ...init,
        headers: { "user-agent": USER_AGENT, ...(init.headers as Record<string, string> | undefined) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new WasteError("waste_unreachable");
    }
    const redirect = init.redirect === "manual" && res.status >= 300 && res.status < 400;
    if (!res.ok && !redirect) throw new WasteError("waste_unreachable");
    return limitBody(res, MAX_BYTES);
  }

  async text(url: string, init?: RequestInit): Promise<string> {
    const res = await this.request(url, init);
    try {
      return await res.text();
    } catch {
      throw new WasteError("waste_unreachable");
    }
  }

  async json<T = unknown>(url: string, init?: RequestInit): Promise<T> {
    const res = await this.request(url, { ...init, headers: { accept: "application/json", ...(init?.headers as Record<string, string> | undefined) } });
    const body = await res.json().catch(() => undefined);
    if (body === undefined) throw new WasteError("waste_unreachable");
    return body as T;
  }
}

/** A platform's directory and dates; `instance` names the district on the platform. */
export interface WasteDriver {
  next(instance: string, path: string[]): Promise<WasteNextDto>;
  collections(instance: string, path: string[], year: number): Promise<{ day: string; type: string; title: string }[]>;
}

type DriverFactory = (http: WasteHttp) => WasteDriver;

const DRIVERS: Record<WastePlatform, () => Promise<DriverFactory>> = {
  adk: async () => adkDriver,
  ctrace: async () => (await import("./waste/ctrace.ts")).ctraceDriver,
  awido: async () => (await import("./waste/awido.ts")).awidoDriver,
  abfallio: async () => (await import("./waste/abfallio.ts")).abfallioDriver,
  jumomind: async () => (await import("./waste/jumomind.ts")).jumomindDriver,
  abfallnavi: async () => (await import("./waste/abfallnavi.ts")).abfallnaviDriver,
};

/** Provider id → platform and instance (`adk`, or `<platform>:<instance>`). */
function parseProvider(provider: string): { platform: WastePlatform; instance: string } {
  const entry = WASTE_CATALOG.get(provider);
  if (!entry) throw new WasteError("waste_provider_unknown");
  return entry;
}

export class WasteClient {
  #http: WasteHttp;
  #drivers = new Map<WastePlatform, WasteDriver>();
  constructor(fetchImpl: typeof fetch = fetch) {
    this.#http = new WasteHttp(fetchImpl);
  }

  async #driver(platform: WastePlatform): Promise<WasteDriver> {
    let d = this.#drivers.get(platform);
    if (!d) {
      d = (await DRIVERS[platform]())(this.#http);
      this.#drivers.set(platform, d);
    }
    return d;
  }

  /** Every provider, sorted by name. */
  providers(): WasteProviderDto[] {
    return [...WASTE_CATALOG.entries()].map(([id, e]) => ({ id, name: e.name })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  }

  async next(provider: string, path: string[]): Promise<WasteNextDto> {
    const { platform, instance } = parseProvider(provider);
    return (await this.#driver(platform)).next(instance, path);
  }

  /** Collections from January of `year` on (and the following year once the provider knows it). */
  async collections(config: WasteConfig, year: number): Promise<WasteCollection[]> {
    const { platform, instance } = parseProvider(config.provider);
    const rows = await (await this.#driver(platform)).collections(
      instance,
      config.path.map((p) => p.id),
      year,
    );
    // One collection per day and waste type is enough (portals list one row per bin size)
    const out = new Map<string, WasteCollection>();
    for (const r of rows) {
      if (r.day < `${year}-01-01` || !r.title) continue;
      const uid = `${config.provider}:${r.day}:${r.type}`;
      out.set(uid, { uid, day: r.day, title: r.title });
    }
    return [...out.values()].sort((a, b) => a.day.localeCompare(b.day) || a.title.localeCompare(b.title));
  }
}

/** Collections from a provider's ICS export: one per event, the summary names the waste type. */
export function icsCollections(text: string): { day: string; type: string; title: string }[] {
  if (!text.includes("BEGIN:VCALENDAR")) throw new WasteError("waste_unreachable");
  return parseIcs(text, "Europe/Berlin")
    .filter((e) => e.title && !e.recurrence)
    .map((e) => ({ day: e.start.slice(0, 10), type: e.title.trim(), title: e.title.trim() }));
}

/** Sorts directory entries by name (German collation). */
export const byName = <T extends { name: string }>(list: T[]): T[] => list.sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
