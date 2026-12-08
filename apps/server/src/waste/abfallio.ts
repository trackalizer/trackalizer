import type { WasteNextDto, WasteStepKind } from "@trackalizer/shared";
import { byName, icsCollections, WasteError, type WasteDriver, type WasteHttp } from "../waste.ts";

/*
 * abfall.io (AbfallPlus web widget). Instance = the provider's widget key, `v3:<key>` for the newer
 * GraphQL widget.
 *
 * Classic: a stateless form wizard (`api.abfall.io/?key=…&modus=…&waction=…`) that answers each
 * pick with an HTML fragment holding the next <select> and the state in hidden inputs. Path entries
 * are `<field>=<value>` (f_id_kommune, f_id_bezirk, f_id_strasse, f_id_strasse_hnr); each request
 * replays the picks from the start. The dates come as ICS export (waste type = summary).
 *
 * GraphQL: city → [district] → street → [house number]; the first node with an `idHouseNumber`
 * is the address. Path entries `c:`, `d:`, `s:`, `h:` + id, with `|<idHouseNumber>` once known.
 */

const API = "https://api.abfall.io/";
const MODUS = "d6c5855a62cf32a4dadbc2831f0f295f";
const GRAPHQL = "https://widgets.abfall.io/graphql";

const FIELD_KIND: Record<string, WasteStepKind> = {
  f_id_kommune: "place",
  f_id_bezirk: "district",
  f_id_strasse: "street",
  f_id_strasse_hnr: "houseNumber",
};
const FIELD_ACTION: Record<string, string> = {
  f_id_kommune: "auswahl_kommune_set",
  f_id_bezirk: "auswahl_bezirk_set",
  f_id_strasse: "auswahl_strasse_set",
  f_id_strasse_hnr: "auswahl_hnr_set",
};

/** Plain text of an HTML fragment: drops everything from "<" to the next ">", by index scan. */
function stripTags(s: string): string {
  let out = "";
  let inTag = false;
  for (const c of s) {
    if (c === "<") inTag = true;
    else if (c === ">") inTag = false;
    else if (!inTag) out += c;
  }
  return out;
}

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? decode(m[1]!) : undefined;
};

/** Hidden inputs and the selects of one wizard fragment. */
function parseFragment(html: string) {
  const hidden: Record<string, string> = {};
  for (const m of html.matchAll(/<input\b[^>]*>/g)) {
    if (attr(m[0], "type") !== "hidden") continue;
    const name = attr(m[0], "name");
    if (name) hidden[name] = attr(m[0], "value") ?? "";
  }
  const selects = [...html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)].map((m) => ({
    name: attr(m[1]!, "name") ?? "",
    options: [...m[2]!.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)]
      // Plain text only: no angle brackets survive, also none that decoding produced.
      .map((o) => ({ id: attr(o[1]!, "value") ?? "", name: stripTags(decode(stripTags(o[2]!))).trim() }))
      .filter((o) => o.id && o.id !== "0"),
  }));
  return { hidden, select: selects.find((s) => s.name in FIELD_KIND) ?? null, done: "f_abfallarten" in hidden || selects.some((s) => s.name === "f_zeitraum") };
}

export function abfallioDriver(http: WasteHttp): WasteDriver {
  // ---- classic ----
  const post = (key: string, action: string, fields: Record<string, string>) =>
    http.text(`${API}?key=${encodeURIComponent(key)}&modus=${MODUS}&waction=${action}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    });

  /** Runs the wizard through the picks; returns the state after the last one. */
  async function replay(key: string, path: string[]) {
    const init = await post(key, "init", {});
    if (init.trimStart().startsWith("{")) throw new WasteError("waste_unreachable");
    let state = parseFragment(init);
    const hidden = { ...state.hidden };
    const picked: Record<string, string> = {};
    for (const entry of path) {
      const eq = entry.indexOf("=");
      const field = entry.slice(0, eq);
      if (eq < 0 || !FIELD_ACTION[field]) throw new WasteError("waste_address_incomplete");
      picked[field] = entry.slice(eq + 1);
      state = parseFragment(await post(key, FIELD_ACTION[field]!, { ...hidden, ...picked }));
      Object.assign(hidden, state.hidden);
    }
    return { state, fields: { ...hidden, ...picked } };
  }

  // ---- GraphQL ----
  const apiKeys = new Map<string, string>();
  async function gql<T>(key: string, query: string, variables: Record<string, unknown>): Promise<T> {
    let apiKey = apiKeys.get(key);
    if (!apiKey) {
      apiKey = (await http.json<{ apiKey?: string }>(`${API}?key=${encodeURIComponent(key)}`)).apiKey;
      if (!apiKey) throw new WasteError("waste_unreachable");
      apiKeys.set(key, apiKey);
    }
    const body = await http.json<{ data?: T; errors?: unknown[] }>(GRAPHQL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-abfallplus-api-key": apiKey },
      body: JSON.stringify({ query, variables }),
    });
    if (!body.data || body.errors?.length) throw new WasteError("waste_unreachable");
    return body.data;
  }
  type Node = { id: string; name: string; idHouseNumber?: string | null; districtsCount?: number; appointmentsSupported?: boolean };
  const entry = (prefix: string, n: Node) => ({ id: `${prefix}:${n.id}|${n.idHouseNumber ?? ""}${prefix === "c" ? `|${n.districtsCount ?? 0}` : ""}`, name: n.name.trim() });
  /** House number id of a path entry, if it is an address. */
  const address = (e: string | undefined) => (e?.startsWith("h:") ? e.slice(2) : e?.split("|")[1]) || null;

  async function nextV3(key: string, path: string[]): Promise<WasteNextDto> {
    const lastEntry = path.at(-1);
    if (lastEntry && address(lastEntry)) return { step: null, complete: true };
    if (!lastEntry) {
      const { cities } = await gql<{ cities: Node[] }>(key, "query($q:String){cities(query:$q){id name idHouseNumber districtsCount appointmentsSupported}}", { q: "" });
      const options = cities.filter((c) => c.appointmentsSupported !== false).map((c) => entry("c", c));
      return { step: { kind: "place", options: byName(options), final: false }, complete: false };
    }
    const [prefix, rest] = [lastEntry.slice(0, 1), lastEntry.slice(2)];
    const id = rest.split("|")[0]!;
    if (prefix === "c" && Number(rest.split("|")[2]) > 0) {
      const { city } = await gql<{ city: { districts: Node[] } }>(key, "query($c:ID!){city(id:$c){districts{id name idHouseNumber}}}", { c: id });
      return { step: { kind: "district", options: byName(city.districts.map((d) => entry("d", d))), final: false }, complete: false };
    }
    if (prefix === "c" || prefix === "d") {
      const parent = prefix === "c" ? "city" : "district";
      const data = await gql<Record<string, { streets: Node[] } | null>>(key, `query($id:ID!){${parent}(id:$id){streets{id name idHouseNumber}}}`, { id });
      const streets = data[parent]?.streets ?? [];
      return { step: { kind: "street", options: byName(streets.map((s) => entry("s", s))), final: streets.every((s) => s.idHouseNumber) }, complete: false };
    }
    if (prefix === "s") {
      const district = path.find((p) => p.startsWith("d:"))?.slice(2).split("|")[0] ?? null;
      const { street } = await gql<{ street: { houseNumbers: Node[] } | null }>(key, "query($s:ID!,$d:ID){street(id:$s){houseNumbers(idDistrict:$d){id name}}}", { s: id, d: district });
      const options = (street?.houseNumbers ?? []).map((h) => ({ id: `h:${h.id}`, name: h.name.trim() }));
      return { step: { kind: "houseNumber", options: byName(options), final: true }, complete: false };
    }
    return { step: null, complete: false };
  }

  return {
    async next(instance, path): Promise<WasteNextDto> {
      if (instance.startsWith("v3:")) return nextV3(instance.slice(3), path);
      const { state } = await replay(instance, path);
      if (state.select) {
        const field = state.select.name;
        return {
          step: { kind: FIELD_KIND[field]!, options: state.select.options.map((o) => ({ id: `${field}=${o.id}`, name: o.name })), final: field === "f_id_strasse_hnr" },
          complete: false,
        };
      }
      if (state.done && path.length) return { step: null, complete: true };
      throw new WasteError("waste_unreachable");
    },

    async collections(instance, path, year) {
      if (instance.startsWith("v3:")) {
        const id = address(path.at(-1));
        if (!id) throw new WasteError("waste_address_incomplete");
        const { appointments } = await gql<{ appointments: { date: string; wasteType: { id: string; name: string } }[] }>(
          instance.slice(3),
          "query($h:ID!,$min:Date,$max:Date){appointments(idHouseNumber:$h,wasteTypes:null,dateMin:$min,dateMax:$max,showInactive:false){date wasteType{id name}}}",
          { h: id, min: `${year}-01-01`, max: `${year + 1}-12-31` },
        );
        return appointments.map((a) => ({ day: a.date.slice(0, 10), type: a.wasteType.id, title: a.wasteType.name }));
      }
      const { state, fields } = await replay(instance, path);
      if (!state.done) throw new WasteError("waste_address_incomplete");
      // No waste types = all of them; the export returns the provider's season regardless of the period
      const ics = await post(instance, "export_ics", {
        ...fields,
        f_abfallarten_index_max: "0",
        f_abfallarten: "",
        f_zeitraum: `${year}0101-${year + 1}1231`,
      });
      return icsCollections(ics.replace(/^<b.*$|^<br.*$/gm, ""));
    },
  };
}
