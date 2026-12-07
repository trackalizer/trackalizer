import type { WasteNextDto } from "@trackalizer/shared";
import { byName, WasteError, type WasteDriver, type WasteHttp } from "../waste.ts";

/*
 * AbfallNavi (regio iT): `https://{service}-abfallapp.regioit.de/abfall-app-{service}/rest`, a few
 * services only on the shared host. Instance = service id.
 * Path: place id → street id → house number id (only for streets with house numbers).
 */

/** Services whose own subdomain no longer resolves. */
const SHARED_HOST = new Set(["unna", "frankenthal", "awvlippe", "kranenburg"]);

const base = (service: string) =>
  SHARED_HOST.has(service)
    ? `https://abfallapp.regioit.de/abfall-app-${service}/rest`
    : `https://${service}-abfallapp.regioit.de/abfall-app-${service}/rest`;

interface Street {
  id: number;
  name: string;
  ortsteilName?: string | null;
  hausNrList?: { id: number; nr: string }[];
}

export function abfallnaviDriver(http: WasteHttp): WasteDriver {
  const get = <T>(service: string, path: string) => http.json<T>(`${base(encodeURIComponent(service))}${path}`);
  const street = (service: string, id: string) => get<Street>(service, `/strassen/${encodeURIComponent(id)}`);

  return {
    async next(instance, path): Promise<WasteNextDto> {
      if (path.length === 0) {
        const places = await get<{ id: number; name: string }[]>(instance, "/orte");
        return { step: { kind: "place", options: byName(places.map((p) => ({ id: String(p.id), name: p.name }))), final: false }, complete: false };
      }
      if (path.length === 1) {
        const streets = await get<Street[]>(instance, `/orte/${encodeURIComponent(path[0]!)}/strassen`);
        const names = new Map<string, number>();
        for (const s of streets) names.set(s.name, (names.get(s.name) ?? 0) + 1);
        // Same name twice: tell them apart by the district
        const options = streets.map((s) => ({
          id: String(s.id),
          name: (names.get(s.name)! > 1 && s.ortsteilName ? `${s.name} (${s.ortsteilName})` : s.name).trim(),
        }));
        return { step: { kind: "street", options: byName(options), final: false }, complete: false };
      }
      if (path.length === 2) {
        const numbers = (await street(instance, path[1]!)).hausNrList ?? [];
        if (numbers.length > 1) {
          return { step: { kind: "houseNumber", options: byName(numbers.map((n) => ({ id: String(n.id), name: n.nr }))), final: true }, complete: false };
        }
      }
      return { step: null, complete: true };
    },

    async collections(instance, path, _year) {
      const [, streetId, numberId] = path;
      if (!streetId) throw new WasteError("waste_address_incomplete");
      let target = numberId ? `/hausnummern/${encodeURIComponent(numberId)}` : `/strassen/${encodeURIComponent(streetId)}`;
      if (!numberId) {
        // A single house number is picked without asking; the street alone would list all its districts
        const numbers = (await street(instance, streetId)).hausNrList ?? [];
        if (numbers.length === 1) target = `/hausnummern/${numbers[0]!.id}`;
        else if (numbers.length > 1) throw new WasteError("waste_address_incomplete");
      }
      const [types, dates] = await Promise.all([
        get<{ id: number; name: string }[]>(instance, "/fraktionen"),
        get<{ datum: string; bezirk?: { fraktionId?: number } }[]>(instance, `${target}/termine`),
      ]);
      const names = new Map(types.map((t) => [t.id, t.name]));
      return dates
        .filter((d) => d.bezirk?.fraktionId !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(d.datum))
        .map((d) => ({ day: d.datum, type: String(d.bezirk!.fraktionId), title: names.get(d.bezirk!.fraktionId!) ?? "" }));
    },
  };
}
