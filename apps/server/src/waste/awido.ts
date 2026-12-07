import type { WasteNextDto } from "@trackalizer/shared";
import { byName, icsCollections, WasteError, type WasteDriver, type WasteHttp } from "../waste.ts";

/*
 * AWIDO (cubefour): `https://awido.cubefour.de/WebServices/Awido.Service.svc/secure`. Instance =
 * customer id. Path: place key → street key (skipped for places without streets) → house number
 * key (only when the street has several). The last key is the address (`oid`).
 */

const BASE = "https://awido.cubefour.de/WebServices/Awido.Service.svc/secure";

type Entry = { key: string; value: string };
const toOptions = (list: Entry[]) => byName(list.map((e) => ({ id: e.key, name: e.value.trim() })));

export function awidoDriver(http: WasteHttp): WasteDriver {
  const list = async (path: string) => {
    const body = await http.json<Entry[]>(`${BASE}/${path}`);
    return Array.isArray(body) ? body : [];
  };
  const streets = (customer: string, place: string) => list(`getGroupedStreets/${encodeURIComponent(place)}?client=${encodeURIComponent(customer)}`);
  const numbers = async (customer: string, street: string) => {
    const l = await list(`getStreetAddons/${encodeURIComponent(street)}?client=${encodeURIComponent(customer)}`);
    return l.length === 1 && !l[0]!.value.trim() ? [] : l;
  };

  return {
    async next(customer, path): Promise<WasteNextDto> {
      if (path.length === 0) {
        const places = await list(`getPlaces/client=${encodeURIComponent(customer)}`);
        if (places.length === 0) throw new WasteError("waste_unreachable");
        return { step: { kind: "place", options: toOptions(places), final: false }, complete: false };
      }
      if (path.length === 1) {
        const s = await streets(customer, path[0]!);
        if (s.length > 1) return { step: { kind: "street", options: toOptions(s), final: false }, complete: false };
        // A place without streets: its only entry is the address
        if (s.length === 1 && (await numbers(customer, s[0]!.key)).length <= 1) return { step: null, complete: true };
        if (s.length === 0) throw new WasteError("waste_unreachable");
        return { step: { kind: "houseNumber", options: toOptions(await numbers(customer, s[0]!.key)), final: true }, complete: false };
      }
      const streetKey = path[1]!;
      if (path.length === 2) {
        const n = await numbers(customer, streetKey);
        if (n.length > 1) return { step: { kind: "houseNumber", options: toOptions(n), final: true }, complete: false };
      }
      return { step: null, complete: true };
    },

    async collections(customer, path, year) {
      if (path.length === 0) throw new WasteError("waste_address_incomplete");
      let oid = path.at(-1)!;
      if (path.length === 1) {
        const s = await streets(customer, path[0]!);
        if (s.length !== 1) throw new WasteError("waste_address_incomplete");
        oid = s[0]!.key;
      }
      const c = encodeURIComponent(customer);
      const res = await http.request(`${BASE}/getData/${encodeURIComponent(oid)}?fractions=&client=${c}`).catch(() => null);
      const data = res ? ((await res.json().catch(() => null)) as {
        calendar?: { dt: string; fr: string[] | null; ad: string[] | null }[];
        fracts?: { snm: string; nm: string }[];
      } | null) : null;
      if (data?.calendar) {
        const names = new Map((data.fracts ?? []).map((f) => [f.snm, f.nm]));
        return data.calendar.flatMap((e) =>
          e.ad && e.fr && /^\d{8}$/.test(e.dt)
            ? e.fr.filter((code) => names.has(code)).map((code) => ({ day: `${e.dt.slice(0, 4)}-${e.dt.slice(4, 6)}-${e.dt.slice(6, 8)}`, type: code, title: names.get(code)! }))
            : [],
        );
      }
      // Some customers only offer the ICS export
      const out = [];
      for (const y of [year, year + 1]) {
        const ics = await http
          .text(`https://awido.cubefour.de/Customer/${c}/KalenderICS.aspx?oid=${encodeURIComponent(oid)}&jahr=${y}&fraktionen=&reminder=-1.17:00`)
          .catch((e) => (y === year ? Promise.reject(e) : ""));
        if (!ics) continue;
        out.push(...icsCollections(ics.replace(/^(EXDATE;VALUE=DATE:\d{8})\r?$/gm, "$1T010000")));
      }
      return out;
    },
  };
}
