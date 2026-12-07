import type { WasteNextDto } from "@trackalizer/shared";
import { describe, expect, it } from "vitest";
import { WasteClient } from "./waste.ts";

/** Fake portal: the first route whose key the URL contains answers. */
function portal(routes: [string, unknown][], seen: string[] = []): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    seen.push(`${init?.method ?? "GET"} ${url}${init?.body ? ` ${String(init.body)}` : ""}`);
    const hit = routes.find(([k]) => url.includes(k));
    if (!hit) return new Response("", { status: 404 });
    const [, body] = hit;
    if (body instanceof Response) return body;
    return typeof body === "string" ? new Response(body) : Response.json(body);
  };
}

/** Walks the directory, picking the entry named `wants[i]` (or typing it). */
async function walk(client: WasteClient, provider: string, wants: string[]) {
  const path: { id: string; name: string }[] = [];
  const kinds: string[] = [];
  for (const want of wants) {
    const n: WasteNextDto = await client.next(provider, path.map((p) => p.id));
    if (!n.step) break;
    kinds.push(n.step.kind);
    const pick = n.step.options ? n.step.options.find((o) => o.name === want) : { id: want, name: want };
    if (!pick) throw new Error(`${want} not in ${n.step.kind}`);
    path.push(pick);
  }
  const done = await client.next(provider, path.map((p) => p.id));
  return { path, kinds, done };
}

const ics = (events: [string, string][]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap(([day, title], i) => ["BEGIN:VEVENT", `UID:${i}@x`, `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${title}`, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");

describe("waste providers", () => {
  it("lists the providers of every platform", () => {
    const ids = new WasteClient().providers().map((p) => p.id);
    for (const platform of ["adk", "awido:", "abfallio:", "abfallio:v3:", "jumomind:", "abfallnavi:", "ctrace:"]) {
      expect(ids.some((id) => id.startsWith(platform))).toBe(true);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("rejects unknown providers", async () => {
    await expect(new WasteClient(portal([])).next("awido:nope", [])).rejects.toThrow("waste_provider_unknown");
  });

  it("AWIDO: place → street → house number, dates by fraction code", async () => {
    const client = new WasteClient(
      portal([
        ["getPlaces/client=bgl", [{ key: "p1", value: "Laufen" }]],
        ["getGroupedStreets/p1", [{ key: "s1", value: "Ahornweg" }, { key: "s2", value: "Abtsee" }]],
        ["getStreetAddons/s1", [{ key: "s1", value: "1" }, { key: "h4", value: "4" }]],
        [
          "getData/h4",
          {
            calendar: [
              { dt: "20260101", fr: null, ad: null, ft: "Neujahr" },
              { dt: "20260102", fr: ["RT", "BT", "XX"], ad: ["Laufen, Ahornweg 4", "Laufen, Ahornweg 4", "x"] },
            ],
            fracts: [{ snm: "RT", nm: "Restmülltonne" }, { snm: "BT", nm: "Biotonne" }],
          },
        ],
      ]),
    );
    const { path, kinds, done } = await walk(client, "awido:bgl", ["Laufen", "Ahornweg", "4"]);
    expect(kinds).toEqual(["place", "street", "houseNumber"]);
    expect(done).toEqual({ step: null, complete: true });
    const dates = await client.collections({ provider: "awido:bgl", path, address: "" }, 2026);
    expect(dates.map((d) => [d.day, d.title])).toEqual([["2026-01-02", "Biotonne"], ["2026-01-02", "Restmülltonne"]]);
    expect(dates[0]!.uid).toBe("awido:bgl:2026-01-02:BT");
  });

  it("Jumomind: house numbers only where they lead to different areas", async () => {
    const seen: string[] = [];
    const client = new WasteClient(
      portal(
        [
          ["r=cities_web", [{ id: "87", name: "Recklinghausen", area_id: "0", has_streets: true }, { id: "5", name: "Dorf", area_id: "5", has_streets: false }]],
          ["r=streets&city_id=87", [{ id: "1", name: "Abdinghof", area_id: "1", houseNumbers: [["1", "1", ""], ["11", "9", ""]] }]],
          ["r=trash", [{ name: "REST", title: "Restmülltonne" }]],
          ["r=dates/0", [{ day: "2026-12-04", trash_name: "REST", title: "Rest" }]],
        ],
        seen,
      ),
    );
    const { path, kinds } = await walk(client, "jumomind:ksr", ["Recklinghausen", "Abdinghof", "11"]);
    expect(kinds).toEqual(["place", "street", "houseNumber"]);
    const dates = await client.collections({ provider: "jumomind:ksr", path, address: "" }, 2026);
    expect(dates.map((d) => [d.day, d.title])).toEqual([["2026-12-04", "Restmülltonne"]]);
    expect(seen.at(-1)).toContain("city_id=87&area_id=9");
    // A town without streets is complete right away
    expect((await walk(client, "jumomind:ksr", ["Dorf"])).done.complete).toBe(true);
  });

  it("AbfallNavi: house number only when the street has several", async () => {
    const client = new WasteClient(
      portal([
        ["/orte/11/strassen", [{ id: 21, name: "Abteiplatz" }, { id: 22, name: "Ring", ortsteilName: "Nord" }, { id: 23, name: "Ring", ortsteilName: "Süd" }]],
        ["/orte", [{ id: 11, name: "Aachen" }]],
        ["/strassen/21/termine", []],
        ["/strassen/21", { id: 21, name: "Abteiplatz", hausNrList: [{ id: 31, nr: "2-4" }, { id: 32, nr: "6" }] }],
        ["/fraktionen", [{ id: 0, name: "Bio 2wö" }]],
        ["/hausnummern/31/termine", [{ datum: "2025-12-30", bezirk: { fraktionId: 0 } }, { datum: "2026-01-06", bezirk: { fraktionId: 0 } }]],
      ]),
    );
    const streets = (await client.next("abfallnavi:aachen", ["11"])).step!.options!.map((o) => o.name);
    expect(streets).toEqual(["Abteiplatz", "Ring (Nord)", "Ring (Süd)"]);
    const { path, kinds } = await walk(client, "abfallnavi:aachen", ["Aachen", "Abteiplatz", "2-4"]);
    expect(kinds).toEqual(["place", "street", "houseNumber"]);
    const dates = await client.collections({ provider: "abfallnavi:aachen", path, address: "" }, 2026);
    // Earlier years are not kept
    expect(dates.map((d) => [d.day, d.title])).toEqual([["2026-01-06", "Bio 2wö"]]);
  });

  it("abfall.io classic: replays the form wizard and reads the ICS export", async () => {
    const select = (name: string, options: [string, string][]) =>
      `<select name="${name}" awk-data-onchange-submit-waction="x"><option value="0">Bitte auswählen...</option>${options.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>`;
    const seen: string[] = [];
    const client = new WasteClient(
      portal(
        [
          ["waction=init", `<input type="hidden" name="f_posts_json[]" value="a:0:{}" /><input type="hidden" name="tok" value="v" />${select("f_id_kommune", [["1316", "Aalen"]])}`],
          ["waction=auswahl_kommune_set", `<input type="hidden" name="f_posts_json[]" value="a:1:{s:1:&quot;k&quot;;}" />${select("f_id_strasse", [["7238", "Aalener Stra&szlig;e"], ["9", "Weg &amp; Steg"]])}`],
          ["waction=auswahl_strasse_set", select("f_id_strasse_hnr", [["7238", "Alle Hausnummern"]])],
          ["waction=auswahl_hnr_set", `<input type="hidden" name="f_abfallarten" value="133,134" />${select("f_zeitraum", [["20260101-20261231", "2026"]])}`],
          ["waction=export_ics", ics([["20261103", "Schadstoffmobil"], ["20251230", "Restmüll"]])],
        ],
        seen,
      ),
    );
    const provider = "abfallio:3ca331fb42d25e25f95014693ebcf855";
    const step = (await client.next(provider, ["f_id_kommune=1316"])).step!;
    expect(step.options!.map((o) => o.name)).toEqual(["Aalener Stra&szlig;e", "Weg & Steg"]);
    const { path, kinds, done } = await walk(client, provider, ["Aalen", "Aalener Stra&szlig;e", "Alle Hausnummern"]);
    expect(kinds).toEqual(["place", "street", "houseNumber"]);
    expect(done.complete).toBe(true);
    const dates = await client.collections({ provider, path, address: "" }, 2026);
    expect(dates.map((d) => [d.day, d.title])).toEqual([["2026-11-03", "Schadstoffmobil"]]);
    const exported = seen.find((s) => s.includes("export_ics"))!;
    expect(exported).toContain("tok=v");
    expect(exported).toContain("f_id_strasse_hnr=7238");
    expect(exported).toContain(`f_posts_json%5B%5D=${encodeURIComponent('a:1:{s:1:"k";}')}`);
  });

  it("abfall.io GraphQL: stops at the first node with a house number id", async () => {
    const gql = async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).includes("graphql")) return Response.json({ apiKey: "k" });
      const { query } = JSON.parse(String(init!.body)) as { query: string };
      if (query.includes("cities")) return Response.json({ data: { cities: [{ id: "1", name: "Wannweil", idHouseNumber: null, districtsCount: 0, appointmentsSupported: true }] } });
      if (query.includes("streets")) return Response.json({ data: { city: { streets: [{ id: "7", name: "Bahnhofstraße", idHouseNumber: null }, { id: "8", name: "Weg", idHouseNumber: "99" }] } } });
      if (query.includes("houseNumbers")) return Response.json({ data: { street: { houseNumbers: [{ id: "58444", name: "5" }] } } });
      return Response.json({ data: { appointments: [{ date: "2026-12-03", wasteType: { id: "50", name: "Biotonne" } }] } });
    };
    const client = new WasteClient(gql as typeof fetch);
    const provider = "abfallio:v3:15f69fab91c4cae50d9dbb5bcfd383f0";
    const { path, kinds, done } = await walk(client, provider, ["Wannweil", "Bahnhofstraße", "5"]);
    expect(kinds).toEqual(["place", "street", "houseNumber"]);
    expect(done.complete).toBe(true);
    expect((await walk(client, provider, ["Wannweil", "Weg"])).done.complete).toBe(true);
    const dates = await client.collections({ provider, path, address: "" }, 2026);
    expect(dates).toEqual([{ uid: `${provider}:2026-12-03:50`, day: "2026-12-03", title: "Biotonne" }]);
  });

  it("C-Trace: session from the redirect, lists by name, ICS by name", async () => {
    const seen: string[] = [];
    const client = new WasteClient(
      portal(
        [
          ["/Abfallkalender", new Response("", { status: 302, headers: { location: "/segebergwzv-abfallkalender/(S(abc))/Abfallkalender" } })],
          ["/Orte", ["Bark"]],
          ["/Strassen?ort=Bark", ["Birkenweg", ""]],
          ["/Hausnummern?ort=Bark&strasse=Birkenweg", ["1", "2"]],
          ["Jahr=2027", new Response("error", { status: 500 })],
          ["/abfallkalender/cal", ics([["20260103", "Abfuhr: Bio"], ["20260105", "Abfuhr: Restabfall"]])],
        ],
        seen,
      ),
    );
    const provider = "ctrace:segebergwzv-abfallkalender";
    const { path, kinds } = await walk(client, provider, ["Bark", "Birkenweg", "1"]);
    expect(kinds).toEqual(["place", "street", "houseNumber"]);
    const dates = await client.collections({ provider, path, address: "" }, 2026);
    expect(dates.map((d) => [d.day, d.title])).toEqual([["2026-01-03", "Bio"], ["2026-01-05", "Restabfall"]]);
    expect(seen.some((s) => s.includes("/(S(abc))/abfallkalender/cal?Ort=Bark&Gemeinde=Bark&Strasse=Birkenweg&Hausnr=1"))).toBe(true);
  });
});
