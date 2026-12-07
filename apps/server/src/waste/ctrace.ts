import type { WasteNextDto } from "@trackalizer/shared";
import { byName, icsCollections, WasteError, type WasteDriver, type WasteHttp } from "../waste.ts";

/*
 * C-Trace portals: `https://web.c-trace.de/{service}`, an ASP.NET app with the session in the path
 * (`/(S(…))/`, from the redirect of `/Abfallkalender`). The lists come in three forms (plain JSON
 * string arrays, Bremen's `Data/…`, or OData); the dates are an ICS export by place, street and
 * house number names. Instance = service. Path entries are the names as listed:
 * place → [district] → street → house number (Bremen: street → house number).
 */

type Variant = "list" | "bremen" | "odata";
const SERVICES: Record<string, { variant: Variant; district?: boolean }> = {
  bremenabfallkalender: { variant: "bremen" },
  augsburglandkreis: { variant: "odata" },
  "segebergwzv-abfallkalender": { variant: "list" },
  "maintauberkreis-abfallkalender": { variant: "list" },
  "grossgeraulandkreis-abfallkalender": { variant: "list", district: true },
  "bayreuthstadt-abfallkalender": { variant: "list" },
  "arnsberg-abfallkalender": { variant: "list" },
};
/** Groß-Gerau's entry for places without districts: left out of the export. */
const NO_DISTRICT = "ohne Ortsteil";

/** OData string literal: single quotes doubled. */
const lit = (s: string) => encodeURIComponent(`'${s.replace(/'/g, "''")}'`);
const q = encodeURIComponent;
const names = (list: string[]) => byName([...new Set(list.map((s) => String(s).trim()).filter(Boolean))].map((s) => ({ id: s, name: s })));

export function ctraceDriver(http: WasteHttp): WasteDriver {
  async function session(service: string): Promise<string> {
    const base = `https://web.c-trace.de/${q(service)}`;
    const res = await http.request(`${base}/Abfallkalender`, { redirect: "manual" });
    const segment = res.headers.get("location")?.split("/")[2];
    await res.body?.cancel();
    return segment?.startsWith("(S(") ? `${base}/${segment}` : base;
  }
  const json = <T>(url: string) => http.json<T>(url);
  const odata = async (url: string) => (await json<{ d?: Record<string, unknown>[] }>(url)).d ?? [];

  /** Steps of the instance: what each path entry is. */
  const kinds = (service: string) => {
    const s = SERVICES[service]!;
    return s.variant === "bremen" ? (["street", "houseNumber"] as const) : s.district ? (["place", "district", "street", "houseNumber"] as const) : (["place", "street", "houseNumber"] as const);
  };
  /** Place, district, street and house number from the path. */
  const address = (service: string, path: string[]) => {
    const k = kinds(service);
    const at = (kind: string) => path[(k as readonly string[]).indexOf(kind)];
    const district = at("district");
    return { place: SERVICES[service]!.variant === "bremen" ? "Bremen" : at("place"), district: district === NO_DISTRICT ? undefined : district, street: at("street"), number: at("houseNumber") };
  };

  return {
    async next(service, path): Promise<WasteNextDto> {
      const conf = SERVICES[service];
      if (!conf) throw new WasteError("waste_provider_unknown");
      const k = kinds(service);
      if (path.length >= k.length) return { step: null, complete: true };
      const kind = k[path.length]!;
      const s = await session(service);
      const a = address(service, path);
      const ortsteil = a.district ? `&ortsteil=${q(a.district)}` : "";
      let options;
      if (conf.variant === "bremen") {
        options = names(await json<string[]>(kind === "street" ? `${s}/Data/Strassen?ort=Bremen` : `${s}/Data/Hausnummern?ort=Bremen&strasse=${q(a.street!)}`));
      } else if (conf.variant === "list") {
        const url = {
          place: `${s}/Orte`,
          district: `${s}/Ortsteil?ort=${q(a.place!)}`,
          street: `${s}/Strassen?ort=${q(a.place!)}${ortsteil}`,
          houseNumber: `${s}/Hausnummern?ort=${q(a.place!)}&strasse=${q(a.street!)}${ortsteil}`,
        }[kind];
        options = names(await json<string[]>(url));
      } else if (kind === "place") {
        options = names((await odata(`${s}/OData.svc/Orte?$orderby=Name`)).map((r) => String(r.Name)));
      } else if (kind === "street") {
        options = names((await odata(`${s}/OData.svc/Strassen?$filter=${q(`Ort/Name eq '${a.place!.replace(/'/g, "''")}'`)}&$orderby=Name`)).map((r) => String(r.Name)));
      } else {
        const rows = await odata(`${s}/OData.svc/AktuelleObjekte?ort=${lit(a.place!)}&strasse=${lit(a.street!)}`);
        const seen = new Map<string, string>();
        for (const r of rows) {
          const nr = String(r.HausNr ?? "").trim();
          if (nr && !seen.has(nr)) seen.set(nr, `${nr}${(r.HausNrZus as string | null) ?? ""}`.trim());
        }
        options = byName([...seen].map(([id, name]) => ({ id, name })));
      }
      return { step: { kind, options, final: kind === "houseNumber" }, complete: false };
    },

    async collections(service, path, year) {
      if (!SERVICES[service]) throw new WasteError("waste_provider_unknown");
      const a = address(service, path);
      if (!a.place || !a.street || !a.number) throw new WasteError("waste_address_incomplete");
      const s = await session(service);
      const params = `Ort=${q(a.place)}&Gemeinde=${q(a.place)}&Strasse=${q(a.street)}&Hausnr=${q(a.number)}&Abfall=${q(Array.from({ length: 300 }, (_, i) => i).join("|"))}${a.district ? `&Ortsteil=${q(a.district)}` : ""}`;
      const out = icsCollections(await http.text(`${s}/abfallkalender/cal?${params}`));
      // The next year once published (until then the portal answers with an error)
      const next = await http.text(`${s}/abfallkalender/cal?${params}&Jahr=${year + 1}`).catch(() => "");
      if (next.includes("BEGIN:VCALENDAR")) out.push(...icsCollections(next));
      return out.map((c) => {
        const title = c.title.replace(/^Abfuhr:\s*/, "").trim();
        return { day: c.day, type: title, title };
      });
    },
  };
}
