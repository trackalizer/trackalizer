import type { WasteNextDto } from "@trackalizer/shared";
import { WasteError, type WasteDriver, type WasteHttp } from "../waste.ts";

/*
 * Abfallwirtschaft Alb-Donau-Kreis citizen portal (C-Trace OData service, JSON with `d` arrays).
 * Path: place id → `<street id>|<district>` → house number (free text).
 */

const API = "https://buerger-portal-albdonaukreisabfallwirtschaft.azurewebsites.net/api";

/** OData string literal: single quotes doubled. */
const odataString = (s: string) => `'${s.replace(/'/g, "''")}'`;

export function adkDriver(http: WasteHttp): WasteDriver {
  const get = async (path: string): Promise<Record<string, unknown>[]> => {
    const body = await http.json<{ d?: unknown; value?: unknown } | null>(`${API}/${path}`);
    const list = Array.isArray(body?.d) ? body.d : Array.isArray(body?.value) ? body.value : null;
    if (!list) throw new WasteError("waste_unreachable");
    return list as Record<string, unknown>[];
  };

  return {
    async next(_instance, path): Promise<WasteNextDto> {
      if (path.length === 0) {
        const rows = await get("Orte?$orderby=Name");
        return { step: { kind: "place", options: rows.map((r) => ({ id: String(r.OrteId), name: String(r.Name) })), final: false }, complete: false };
      }
      if (path.length === 1) {
        const rows = await get(`Strassen?$filter=Ort/OrteId eq ${Number(path[0])}&$orderby=Name`);
        const seen = new Set<string>();
        const options = [];
        for (const r of rows) {
          const district = (r.OrtsteilName as string | null) || "";
          const id = `${Number(r.StrassenId)}|${district}`;
          if (seen.has(id)) continue;
          seen.add(id);
          options.push({ id, name: `${String(r.Anzeigename || r.Name)}${district ? ` (${district})` : ""}` });
        }
        options.sort((a, b) => a.name.localeCompare(b.name, "de"));
        return { step: { kind: "street", options, final: false }, complete: false };
      }
      if (path.length === 2) return { step: { kind: "houseNumber", options: null, final: true }, complete: false };
      return { step: null, complete: true };
    },

    async collections(_instance, path, year) {
      const [placeId, street, houseNumber] = path;
      if (!placeId || !street || !houseNumber) throw new WasteError("waste_address_incomplete");
      const [streetId, district] = street.split("|");
      const params = [
        `orteId=${Number(placeId)}`,
        `strassenId=${Number(streetId)}`,
        `hausNr=${encodeURIComponent(odataString(houseNumber.toLowerCase()))}`,
        `jahr=${year}`,
        "$expand=Abfuhrplan/AbfallartenObj",
      ];
      if (district) params.push(`ortsteil=${encodeURIComponent(odataString(district))}`);
      const rows = await get(`AbfuhrtermineAbJahr?${params.join("&")}`);
      const out = [];
      for (const r of rows) {
        const m = /\/Date\((-?\d+)/.exec(String(r.Termin ?? ""));
        const type = (r.Abfuhrplan as { AbfallartenObj?: { AbfallartenId?: number; Name?: string } } | undefined)?.AbfallartenObj;
        if (!m || !type?.Name) continue;
        out.push({ day: new Date(Number(m[1])).toISOString().slice(0, 10), type: String(type.AbfallartenId ?? type.Name), title: type.Name });
      }
      return out;
    },
  };
}
