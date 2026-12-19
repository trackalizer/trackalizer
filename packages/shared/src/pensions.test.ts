import { describe, expect, it } from "vitest";
import { inTodaysMoney, isPensionStale, netPensionSums, NO_PENSION_DEDUCTIONS, parsePensionCsv, pensionDeductionRate, pensionDeductionsText, pensionPaperlessQuery, pensionTotals, pillarOf, projectedInTodaysMoney, referenceKey, todaysMoneyExample, type PensionValueDto } from "./pensions.ts";

// The header of the portal's export; the rows are invented
const HEADER = [
  "Unternehmensbezeichnung",
  "Kontakt-Straße",
  "Kontakt-Hausnummer",
  "Kontakt-Ort",
  "Kontakt-PLZ",
  "Kontakt-Postfach",
  "Kontakt-Staat",
  "Kontakt-URL",
  "Anspruch",
  "Ansprechpartner-E-Mail",
  "Ansprechpartner-Telefon",
  "Bezeichnung der Gesellschaft / Marke / Firma",
  "Aktenzeichen / Ordnungsbegriff",
  "Produktart",
  "Produktbezeichnung",
  "URL",
  "Leistungsbeginn Einmalbetrag",
  "Leistungsbeginn Rente",
  "Leistungsende Rente",
  "Intervall Rentenangabe",
  "Leistungsart",
  "Ratenzahlung",
  "Stichtag Wertangaben",
  "Garantiert erreichter Einmalbetrag",
  "Garantiert erreichte Rente",
  "Prognostiziert erreichter Einmalbetrag",
  "Prognostiziert erreichte Rente",
  "Garantiert erreichbarer Einmalbetrag",
  "Garantiert erreichbare Rente",
  "Prognostiziert erreichbarer Einmalbetrag",
  "Prognostiziert erreichbare Rente",
  "Garantiert erreichter Kapitalwert",
  "Prognostiziert erreichter Kapitalwert",
  "Garantiert erreichbarer Kapitalwert",
  "Prognostiziert erreichbarer Kapitalwert",
  "Stand Kapital",
  "Rentenanpassung",
  "Noch kein Anspruch",
  "Keine Beitragszahlung",
  "Invaliditätsabsicherung",
  "Hinterbliebenenabsicherung",
  "Sozialabgabenpflicht",
  "Steuerpflicht",
  "Anrechnung",
];

const row = (cells: Record<string, string>) => HEADER.map((h) => cells[h] ?? "").join(";");

const CSV = [
  HEADER.join(";"),
  row({
    Unternehmensbezeichnung: "Beispiel Leben AG",
    "Aktenzeichen / Ordnungsbegriff": "12-345678-9",
    Produktart: "Fonds- oder Indexgebundene private Altersvorsorge mit Garantieleistung",
    Produktbezeichnung: "MUSTERRENTE",
    "Leistungsbeginn Einmalbetrag": "01.04.2055",
    "Leistungsbeginn Rente": "01.04.2055",
    "Intervall Rentenangabe": "Monatsrente",
    Anspruch: "Kombination oder Wahlrecht",
    Leistungsart: "Wahlrecht keine Vorauswahl",
    "Stichtag Wertangaben": "01.04.2026",
    "Garantiert erreichte Rente": "12,30",
    "Garantiert erreichbare Rente": "45,60",
    "Prognostiziert erreichbare Rente": "1.234,56",
    "Garantiert erreichbarer Einmalbetrag": "20.000,00",
    "Stand Kapital": "5.000,01",
    Rentenanpassung: "Ja",
    Sozialabgabenpflicht: "Nein",
  }),
  row({
    Unternehmensbezeichnung: "",
    "Bezeichnung der Gesellschaft / Marke / Firma": "Muster  Rentenkasse",
    "Aktenzeichen / Ordnungsbegriff": "A1",
    Produktart: "Gesetzliche Rentenversicherung",
    "Intervall Rentenangabe": "Jahresrente",
    "Stichtag Wertangaben": "31.12.2025",
    "Garantiert erreichte Rente": "1.200,00",
  }),
  row({ Unternehmensbezeichnung: "Ohne Stichtag AG", Produktart: "Direktversicherung" }),
  "",
].join("\r\n");

describe("parsePensionCsv", () => {
  it("reads the export's columns by name", () => {
    const r = parsePensionCsv(CSV)!;
    expect(r.skipped).toBe(1);
    expect(r.rows).toHaveLength(2);
    const [a, b] = r.rows;
    expect(a).toMatchObject({
      provider: "Beispiel Leben AG",
      product: "MUSTERRENTE",
      pillar: "private",
      reference: "12-345678-9",
      pensionStart: "2055-04-01",
      lumpSumStart: "2055-04-01",
      pensionEnd: null,
      benefit: "Kombination oder Wahlrecht · Wahlrecht keine Vorauswahl",
      asOf: "2026-04-01",
    });
    expect(a!.values).toMatchObject({ pensionGuaranteedReached: 1230, pensionProjectedReached: null, pensionGuaranteedReachable: 4560, pensionProjectedReachable: 123456, lumpSumGuaranteedReachable: 2000000, currentCapital: 500001 });
    expect(a!.flags).toMatchObject({ adjusted: true, socialContributions: false, tax: null });
    // The brand stands in for a missing name; a yearly pension becomes monthly
    expect(b).toMatchObject({ provider: "Muster Rentenkasse", pillar: "statutory", asOf: "2025-12-31" });
    expect(b!.values.pensionGuaranteedReached).toBe(10000);
  });

  it("finds the header below a preamble and refuses other files", () => {
    expect(parsePensionCsv(`Export\n\n${CSV}`)!.rows).toHaveLength(2);
    expect(parsePensionCsv("Datum;Betrag\n01.01.2026;5,00")).toBeNull();
  });
});

describe("pensions", () => {
  it("derives the pillar from the product type", () => {
    expect(pillarOf("Direktversicherung")).toBe("occupational");
    expect(pillarOf("Pensionskasse")).toBe("occupational");
    expect(pillarOf("Gesetzliche Rentenversicherung")).toBe("statutory");
    expect(pillarOf("Berufsständisches Versorgungswerk")).toBe("statutory");
    expect(pillarOf("Riester-Rentenversicherung")).toBe("private");
  });

  it("compares references on letters and digits", () => {
    expect(referenceKey("12-345 678/9a")).toBe(referenceKey("123456789A"));
  });

  it("calls a reference date stale after 15 months", () => {
    expect(isPensionStale("2025-09-19", "2026-12-19")).toBe(false);
    expect(isPensionStale("2025-09-18", "2026-12-19")).toBe(true);
  });

  it("adds up the newest values of the claims not archived", () => {
    const v = (asOf: string, reached: number, lump: number | null) => ({ id: asOf, asOf, pensionGuaranteedReached: reached, lumpSumProjectedReachable: lump }) as unknown as PensionValueDto;
    const totals = pensionTotals([
      { archived: false, values: [v("2026-01-01", 100, 5000), v("2025-01-01", 90, null)] },
      { archived: false, values: [v("2025-06-01", 50, null)] },
      { archived: true, values: [v("2026-01-01", 1000, null)] },
      { archived: false, values: [] },
    ]);
    expect(totals.pension.guaranteedReached).toBe(150);
    expect(totals.pension.projectedReachable).toBe(0);
    expect(totals.lumpSum.projectedReachable).toBe(5000);
  });

  it("brings future pensions back to today's money", () => {
    expect(inTodaysMoney(10_000, "2026-01-01", "2026-01-01")).toBe(10_000);
    expect(inTodaysMoney(10_000, "2026-01-01", null)).toBe(10_000);
    // 2 % a year over ten years: 1 / 1.02^10
    expect(inTodaysMoney(10_000, "2026-01-01", "2036-01-01")).toBe(Math.round(10_000 / 1.02 ** (3652 / 365.25)));
    const claim = (pensionStart: string | null, projected: number | null, archived = false) => ({ archived, pensionStart, values: [{ pensionProjectedReachable: projected } as PensionValueDto] });
    expect(projectedInTodaysMoney([claim(null, 100), claim("2026-01-01", null), claim(null, 1000, true)], "2026-01-01")).toBe(100);
    expect(todaysMoneyExample([claim(null, 500), claim("2036-01-01", 10_000), claim("2030-01-01", 2_000), claim("2040-01-01", 99_000, true)], "2026-01-01")).toEqual({ nominal: 10_000, today: inTodaysMoney(10_000, "2026-01-01", "2036-01-01"), year: "2036" });
  });

  it("takes the deductions off per pillar, the general rate where a pillar has none", () => {
    const d = { healthInsurance: null, rate: 20, pillars: { statutory: null, occupational: 30, private: null } };
    expect(pensionDeductionRate(d, "statutory")).toBe(20);
    expect(pensionDeductionRate(d, "occupational")).toBe(30);
    expect(pensionDeductionRate({ ...d, rate: null }, "private")).toBeNull();
    expect(pensionDeductionsText(d, { statutory: "Gesetzlich", occupational: "Betrieblich", private: "Privat" }, "de-DE")).toBe("20 % · Betrieblich 30 %");
    const value = (guaranteed: number, projected: number | null) => ({ pensionGuaranteedReachable: guaranteed, pensionProjectedReachable: projected }) as PensionValueDto;
    const claims = [
      { pillar: "statutory" as const, archived: false, pensionStart: null, values: [value(100_000, 150_000)] },
      { pillar: "occupational" as const, archived: false, pensionStart: null, values: [value(0, 50_000)] },
      { pillar: "private" as const, archived: true, pensionStart: null, values: [value(99_999, 99_999)] },
    ];
    expect(netPensionSums(claims, NO_PENSION_DEDUCTIONS, "2026-01-01")).toBeNull();
    expect(netPensionSums(claims, d, "2026-01-01")).toEqual({ guaranteedReachable: 80_000, projectedReachable: 120_000 + 35_000, projectedToday: 120_000 + 35_000 });
    // A pillar rate alone: the others count in full
    expect(netPensionSums(claims, { healthInsurance: null, rate: null, pillars: { statutory: null, occupational: 30, private: null } }, "2026-01-01")!.projectedReachable).toBe(150_000 + 35_000);
  });

  it("searches Paperless for the reference as letters print it", () => {
    const q = (reference: string, paperlessQuery = "") => pensionPaperlessQuery({ reference, paperlessQuery });
    expect(q("12150385D123")).toBe('"12 150385 D 123" OR 12150385D123');
    expect(q("12 150385 D 123")).toBe('"12 150385 D 123" OR 12150385D123');
    expect(q("77-123456-1")).toBe('"77 123456 1" OR 771234561');
    expect(q("BD47110815")).toBe("BD47110815");
    expect(q("")).toBe("");
    expect(q("77-123456-1", " tag:rente ")).toBe("tag:rente");
  });
});
