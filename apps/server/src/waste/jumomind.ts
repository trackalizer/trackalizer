import type { WasteNextDto } from "@trackalizer/shared";
import { byName, WasteError, type WasteDriver, type WasteHttp } from "../waste.ts";

/*
 * Jumomind / MyMüll: `https://{service}.jumomind.com/mmapp/api.php?r=…`. Instance = service id,
 * optionally `/<city>` to narrow the city list of a service that serves many towns (mymuell).
 * Path: `<city id>|<area id>|<has streets>` → `<street id>|<area id>` → `<number>|<area id>`
 * (house numbers only on streets split by number); the dates belong to city and area.
 */

interface City {
  id: string;
  name: string;
  area_id: string;
  has_streets: boolean;
}
interface Street {
  id: string;
  name: string;
  area_id: string;
  houseNumbers?: [string, string, string?][];
}

const last = (id: string) => id.split("|")[1] ?? "";

export function jumomindDriver(http: WasteHttp): WasteDriver {
  const api = <T>(service: string, query: string) => http.json<T>(`https://${encodeURIComponent(service)}.jumomind.com/mmapp/api.php?${query}`);
  const split = (instance: string) => {
    const [service, city] = instance.split("/");
    return { service: service!, city: city?.toLowerCase() };
  };
  const streets = async (service: string, cityId: string) => {
    const list = await api<Street[]>(service, `r=streets&city_id=${encodeURIComponent(cityId)}`);
    return Array.isArray(list) ? list : [];
  };
  /** House numbers worth asking for: only when they lead to different areas. */
  const numbers = (s: Street | undefined) => (s?.houseNumbers && new Set(s.houseNumbers.map((h) => h[1])).size > 1 ? s.houseNumbers : null);

  return {
    async next(instance, path): Promise<WasteNextDto> {
      const { service, city } = split(instance);
      if (path.length === 0) {
        const list = await api<City[]>(service, "r=cities_web");
        if (!Array.isArray(list) || list.length === 0) throw new WasteError("waste_unreachable");
        const narrowed = city ? list.filter((c) => c.name.toLowerCase().includes(city)) : [];
        const options = (narrowed.length ? narrowed : list).map((c) => ({ id: `${c.id}|${c.area_id}|${c.has_streets ? 1 : 0}`, name: c.name.trim() }));
        return { step: { kind: "place", options: byName(options), final: false }, complete: false };
      }
      const [cityId, , hasStreets] = path[0]!.split("|");
      if (hasStreets !== "1") return { step: null, complete: true };
      const list = await streets(service, cityId!);
      if (path.length === 1) {
        const options = list.map((s) => ({ id: `${s.id}|${s.area_id}`, name: s.name.trim() }));
        return { step: { kind: "street", options: byName(options), final: !list.some((s) => numbers(s)) }, complete: false };
      }
      const street = list.find((s) => s.id === path[1]!.split("|")[0]);
      const nrs = numbers(street);
      if (path.length === 2 && nrs) {
        return { step: { kind: "houseNumber", options: nrs.map(([nr, area]) => ({ id: `${nr}|${area}`, name: nr })), final: true }, complete: false };
      }
      return { step: null, complete: true };
    },

    async collections(instance, path, _year) {
      const { service } = split(instance);
      const cityId = path[0]?.split("|")[0];
      const area = last(path.at(-1)!);
      if (!cityId || !area || area === "0") throw new WasteError("waste_address_incomplete");
      const q = `city_id=${encodeURIComponent(cityId)}&area_id=${encodeURIComponent(area)}`;
      const [types, dates] = await Promise.all([
        api<{ name: string; title: string }[]>(service, `r=trash&${q}`),
        api<{ day: string; trash_name: string; title: string }[]>(service, `r=dates/0&${q}&ws=3`),
      ]);
      const names = new Map((Array.isArray(types) ? types : []).map((t) => [t.name, t.title]));
      return (Array.isArray(dates) ? dates : [])
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day))
        .map((d) => ({ day: d.day, type: d.trash_name, title: names.get(d.trash_name) ?? d.title }));
    },
  };
}
