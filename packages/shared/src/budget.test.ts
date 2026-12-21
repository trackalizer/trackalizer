import { describe, expect, it } from "vitest";
import { csvMappingSchema, shiftMonth, securitiesFee, detectPreset, openingFromBalances, mapRows, matchRule, monthEnd, parseAmount, parseCsv, parseDate, ruleSuggestions, suggestRuleText, type RuleLike } from "./budget.ts";

const parse = (text: string) => {
  const rows = parseCsv(text);
  const found = detectPreset(rows);
  if (!found) throw new Error("no preset");
  return { id: found.preset.id, ...mapRows(rows, found.headerRow, found.preset.mapping) };
};

describe("csv basics", () => {
  it("splits quoted cells, picks the delimiter and drops empty rows", () => {
    expect(parseCsv('﻿"a";"b ""c""";d\r\n\r\n"x;y";2;\n')).toEqual([
      ["a", 'b "c"', "d"],
      ["x;y", "2", ""],
    ]);
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("reads German and English amounts and dates", () => {
    expect(parseAmount("-1.234,56", "comma")).toBe(-123456);
    expect(parseAmount("12,30 €", "comma")).toBe(1230);
    expect(parseAmount("12,30-", "comma")).toBe(-1230);
    expect(parseAmount("1,234.50", "dot")).toBe(123450);
    expect(parseAmount("abc", "comma")).toBeNull();
    expect(parseDate("31.12.25", "dmy")).toBe("2025-12-31");
    expect(parseDate("01.02.2026", "dmy")).toBe("2026-02-01");
    expect(parseDate("2026-02-30", "ymd")).toBeNull();
    expect(parseDate("12/31/2025", "mdy")).toBe("2025-12-31");
  });
});

describe("bank presets", () => {
  it("Sparkasse CSV-CAMT: skips pending rows", () => {
    const r = parse(
      [
        '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"',
        '"DE11";"03.11.26";"03.11.26";"FOLGELASTSCHRIFT";"Strom November";"";"";"";"";"";"";"Stadtwerke Musterstadt GmbH";"DE22 1234";"XYZ";"-85,00";"EUR";"Umsatz gebucht"',
        '"DE11";"04.11.26";"04.11.26";"KARTENZAHLUNG";"";"";"";"";"";"";"";"REWE Markt";"";"";"-23,45";"EUR";"Umsatz vorgemerkt"',
      ].join("\n"),
    );
    expect(r.id).toBe("sparkasse");
    expect(r.skipped).toBe(1);
    expect(r.bookings).toMatchObject([{ date: "2026-11-03", amount: -8500, counterparty: "Stadtwerke Musterstadt GmbH", counterpartyIban: "DE221234", purpose: "Strom November", transfer: false }]);
  });

  it("DKB: preamble, payer or payee by direction", () => {
    const r = parse(
      [
        '"Girokonto";"DE33 1203 0000 0000 0000 00"',
        '"Zeitraum:";"01.10.2026 - 31.10.2026"',
        '"Kontostand vom 31.10.2026:";"1.234,56 €"',
        "",
        '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
        '"30.10.26";"30.10.26";"Gebucht";"Max Mustermann";"ALDI SUED";"Einkauf";"Ausgang";"DE44";"-41,20";"";"";""',
        '"31.10.26";"31.10.26";"Gebucht";"Arbeitgeber GmbH";"Max Mustermann";"Lohn Oktober";"Eingang";"DE55";"2.500,00";"";"";""',
        '"01.11.26";"01.11.26";"Vorgemerkt";"Max Mustermann";"Netflix";"Abo";"Ausgang";"";"-12,99";"";"";""',
      ].join("\n"),
    );
    expect(r.id).toBe("dkb");
    // With a pending row the preamble balance cannot be trusted for the opening balance
    expect(r.openingBalance).toBeNull();
    expect(r.bookings.map((b) => [b.counterparty, b.amount, b.purpose])).toEqual([
      ["ALDI SUED", -4120, "Einkauf"],
      ["Arbeitgeber GmbH", 250000, "Lohn Oktober"],
    ]);
    expect(r.skipped).toBe(1);
  });

  it("DKB: opening balance from the preamble, statements over 0,00 skipped", () => {
    const r = parse(
      [
        '"Girokonto";"DE33"',
        "",
        '"Kontostand vom 13.11.2026:";"8.188,71 €"',
        '""',
        '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
        '"10.11.26";"10.11.26";"Gebucht";"Me";"Me";"Transfer";"Eingang";"DE1";"1.350";"";"";""',
        '"01.10.26";"01.10.26";"Gebucht";"DKB AG";"DKB AG";"Abschluss";"Eingang";"";"0";"";"";""',
        '"05.10.26";"05.10.26";"Gebucht";"Me";"DKB AG";"Depot";"Ausgang";"";"-151,5";"";"";""',
      ].join("\n"),
    );
    expect(r.bookings.map((b) => b.amount)).toEqual([135000, -15150]);
    expect(r).toMatchObject({ skipped: 1, unreadable: 0, openingBalance: 818871 - 135000 + 15150 });
  });

  it("ING with duplicate currency headers, Volksbank", () => {
    const ing = parse(
      [
        "Umsatzanzeige;Datei erstellt am: 08.11.2026 10:00",
        "IBAN;DE66 5001 0517 0000 0000 00",
        "",
        "Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung",
        "05.11.2026;05.11.2026;dm-drogerie markt;Lastschrift;dm sagt danke;1.000,00;EUR;-15,95;EUR",
      ].join("\n"),
    );
    expect(ing).toMatchObject({ id: "ing", bookings: [{ counterparty: "dm-drogerie markt", amount: -1595, purpose: "dm sagt danke" }] });
    const vb = parse(
      [
        "Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Kategorie;Steuerrelevant;Glaeubiger ID;Mandatsreferenz",
        "Giro;DE77;GENO;VR Bank;02.11.2026;02.11.2026;Vermieter;DE88;XX;Dauerauftrag;Miete November;-750,00;EUR;100,00;;;;;",
      ].join("\n"),
    );
    expect(vb).toMatchObject({ id: "volksbank", bookings: [{ counterparty: "Vermieter", counterpartyIban: "DE88", amount: -75000, purpose: "Miete November" }], openingBalance: 85000 });
  });

  it("drops text patterns from a mapping sent in a request", () => {
    const parsed = csvMappingSchema.parse({ date: "Datum", dateFormat: "dmy", amount: "Betrag", decimal: "comma", counterparty: [], purpose: [], extract: { column: "Text", counterparty: "(.+)" } });
    expect(parsed).not.toHaveProperty("extract");
  });

  it("comdirect: counterparty and purpose out of one text", () => {
    const r = parse(
      [
        ';"Umsätze Girokonto";"Zeitraum: 30 Tage";',
        '"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";',
        '"offen";"--";"Lastschrift / Belastung";"Empfänger: Netflix Kto/IBAN: DE1 Buchungstext: Abo";"-12,99";',
        '"03.11.2026";"03.11.2026";"Lastschrift / Belastung";"Empfänger: Telekom Deutschland GmbH Kto/IBAN: DE2 BLZ/BIC: X Buchungstext: Rechnung 123 Ref. ABC";"-39,95";',
        '"Alter Kontostand";"1.000,00 EUR";',
      ].join("\n"),
    );
    expect(r.id).toBe("comdirect");
    expect(r.bookings).toMatchObject([{ counterparty: "Telekom Deutschland GmbH", purpose: "Rechnung 123", amount: -3995 }]);
    expect(r.unreadable).toBe(2);
  });

  it("comdirect: a very long booking text is read in linear time", () => {
    const long = "Empfänger: ".repeat(Math.ceil(1_000_000 / 11));
    const started = Date.now();
    const r = parse(
      [
        '"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";',
        `"03.11.2026";"03.11.2026";"Lastschrift / Belastung";"${long}";"-1,00";`,
        '"04.11.2026";"04.11.2026";"Lastschrift / Belastung";"Empfänger: Bäckerei Beispiel Kto/IBAN: DE3 Buchungstext: Brötchen";"-2,50";',
      ].join("\n"),
    );
    // Milliseconds when the patterns skip such a cell; minutes when they scan it from every start.
    // The bound leaves room for a busy CI runner and still fails on the quadratic case.
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r.bookings).toHaveLength(2);
    expect(r.bookings[1]).toMatchObject({ counterparty: "Bäckerei Beispiel", purpose: "Brötchen", amount: -250 });
  });

  it("PayPal: completed EUR rows, bank funding as transfer", () => {
    const r = parse(
      [
        '"Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto","Gebühr","Netto","Absender E-Mail-Adresse","Empfänger E-Mail-Adresse","Transaktionscode","Artikelbezeichnung"',
        '"02.11.2026","10:00:00","CET","Shop GmbH","Express-Checkout-Zahlung","Abgeschlossen","EUR","-29,99","0,00","-29,99","me@x","shop@x","1","Kabel"',
        '"02.11.2026","10:00:01","CET","","Bankgutschrift auf PayPal-Konto","Abgeschlossen","EUR","29,99","0,00","29,99","","","2",""',
        '"03.11.2026","11:00:00","CET","US Shop","Allgemeine Zahlung","Abgeschlossen","USD","-10,00","0,00","-10,00","","","3",""',
        '"04.11.2026","11:00:00","CET","Pending","Allgemeine Zahlung","Ausstehend","EUR","-5,00","0,00","-5,00","","","4",""',
      ].join("\n"),
    );
    expect(r.id).toBe("paypal");
    expect(r.bookings.map((b) => [b.counterparty, b.amount, b.purpose, b.transfer])).toEqual([
      ["Shop GmbH", -2999, "Kabel", false],
      ["", 2999, "Bankgutschrift auf PayPal-Konto", true],
    ]);
    expect(r.skipped).toBe(2);
  });

  it("numbers identical bookings of one file", () => {
    const rows = parseCsv("Datum;Betrag;Name\n01.11.2026;-3,00;Bäcker\n01.11.2026;-3,00;Bäcker\n");
    const r = mapRows(rows, 0, { date: "Datum", dateFormat: "dmy", amount: "Betrag", decimal: "comma", counterparty: ["Name"], purpose: [] });
    expect(r.bookings.map((b) => b.key)).toEqual(["2026-11-01|-300|bäcker||1", "2026-11-01|-300|bäcker||2"]);
  });

  it("custom mapping with debit/credit columns and inverted card amounts", () => {
    const rows = parseCsv("Date,Out,In,Payee\n2026-11-01,12.50,,Cafe\n2026-11-02,,100.00,Refund");
    const r = mapRows(rows, 0, { date: "Date", dateFormat: "ymd", amount: null, debit: "Out", credit: "In", decimal: "dot", counterparty: ["Payee"], purpose: [] });
    expect(r.bookings.map((b) => b.amount)).toEqual([-1250, 10000]);
    const card = mapRows(parseCsv("Datum;Betrag;Beschreibung\n01.11.2026;12,50;Hotel"), 0, {
      date: "Datum",
      dateFormat: "dmy",
      amount: "Betrag",
      decimal: "comma",
      counterparty: ["Beschreibung"],
      purpose: [],
      invert: true,
    });
    expect(card.bookings[0]!.amount).toBe(-1250);
  });
});

describe("opening balance", () => {
  const a = (amount: number) => ({ amount });
  it("follows the balances newest or oldest first, else gives up", () => {
    // newest first: 100 → -20 → 120 before, -30 → 150 before that
    expect(openingFromBalances([a(-20), a(-30)], [100, 120])).toBe(150);
    expect(openingFromBalances([a(-30), a(-20)], [120, 100])).toBe(150);
    expect(openingFromBalances([a(-30), a(-20)], [120, 999])).toBeNull();
    expect(openingFromBalances([a(-30)], [null])).toBeNull();
  });
});

describe("rules", () => {
  const rule = (id: string, r: Partial<RuleLike>) => ({ id, text: "", counterpartyText: "", purposeText: "", amountMin: null, amountMax: null, direction: "any", accountId: null, ...r });
  const rules = [
    rule("a", { counterpartyText: "rewe", direction: "out" }),
    rule("b", { text: "lohn", direction: "in" }),
    rule("c", { purposeText: "miete", accountId: "acc2" }),
    // Combined: PayPal payments with "steam" in the purpose up to 60 €
    rule("d", { counterpartyText: "paypal", purposeText: "steam", amountMax: 6000 }),
    rule("e", { counterpartyText: "paypal" }),
  ];
  const b = (counterparty: string, purpose: string, amount = -100, accountId = "acc1") => ({ accountId, amount, counterparty, purpose });

  it("matches in order when all conditions hold", () => {
    expect(matchRule(rules, b("REWE Markt GmbH", ""))?.id).toBe("a");
    expect(matchRule(rules, b("REWE Markt GmbH", "", 500))).toBeUndefined();
    expect(matchRule(rules, b("Firma", "Lohn Oktober", 250000))?.id).toBe("b");
    expect(matchRule(rules, b("Vermieter", "Miete"))).toBeUndefined();
    expect(matchRule(rules, b("Vermieter", "Miete", -75000, "acc2"))?.id).toBe("c");
    expect(matchRule(rules, b("PayPal Europe", "STEAM GAMES", -2999))?.id).toBe("d");
    expect(matchRule(rules, b("PayPal Europe", "STEAM GAMES", -7999))?.id).toBe("e");
    expect(matchRule(rules, b("PayPal Europe", "Shop"))?.id).toBe("e");
    expect(matchRule([rule("x", {})], b("Any", "thing"))).toBeUndefined();
  });

  it("suggests a rule text from the counterparty", () => {
    expect(suggestRuleText({ counterparty: "REWE Markt Muster oHG", purpose: "" })).toBe("REWE");
    expect(suggestRuleText({ counterparty: "", purpose: "NETFLIX.COM 866-579" })).toBe("NETFLIX");
    expect(suggestRuleText({ counterparty: "dm-drogerie markt", purpose: "" })).toBe("dm-drogerie");
    expect(suggestRuleText({ counterparty: "DM Drogerie Markt", purpose: "" })).toBe("DM Drogerie");
    expect(suggestRuleText({ counterparty: "Deutsche Bahn AG", purpose: "" })).toBe("Deutsche Bahn");
    expect(suggestRuleText({ counterparty: "Apotheke am Markt", purpose: "" })).toBe("Apotheke am Markt");
    // PayPal names the shop in the purpose
    const pp = "PayPal Europe S.a.r.l. et Cie S.C.A";
    expect(suggestRuleText({ counterparty: pp, purpose: "1054343185211/PP.2507.PP/. Microsoft Payments, Ihr Einkauf bei Microsoft Payments EREF: 1054343185211 MREF: X" })).toBe("Microsoft");
    expect(suggestRuleText({ counterparty: pp, purpose: "1053309273418/PP.2507.PP/. Snocks GmbH, Ihr Einkauf" })).toBe("Snocks");
    expect(suggestRuleText({ counterparty: pp, purpose: "1047971315469/. zooplus SE, Ihr Einkauf" })).toBe("zooplus");
    expect(suggestRuleText({ counterparty: pp, purpose: "1/PP.2507.PP/. www.steampowered.com, Ihr Einkauf" })).toBe("steampowered");
  });

  it("groups uncategorised bookings into rule suggestions", () => {
    const list = ruleSuggestions([
      { amount: -1000, counterparty: "REWE Markt GmbH", purpose: "Einkauf" },
      { amount: -2000, counterparty: "REWE Markt Muster oHG", purpose: "Einkauf" },
      { amount: -5000, counterparty: "VOLKSBANK", purpose: "VOLKSBANK GAA Musterstr. 1" },
      { amount: 300, counterparty: "rewe markt", purpose: "Pfand" },
      { amount: -999, counterparty: "PayPal Europe S.a.r.l. et Cie S.C.A", purpose: "1/PP.2507.PP/. Snocks GmbH, Ihr Einkauf bei Snocks GmbH EREF: 1" },
    ]);
    expect(list).toEqual([
      { text: "REWE", count: 3, amount: -2700, direction: "any", counterparties: ["REWE Markt GmbH", "REWE Markt Muster oHG", "rewe markt"], example: "Einkauf", cash: false },
      { text: "GAA", count: 1, amount: -5000, direction: "out", counterparties: ["VOLKSBANK"], example: "VOLKSBANK GAA Musterstr. 1", cash: true },
      { text: "Snocks", count: 1, amount: -999, direction: "out", counterparties: ["Snocks GmbH (PayPal)"], example: "1/PP.2507.PP/. Snocks GmbH, Ihr Einkauf bei Snocks GmbH EREF: 1", cash: false },
    ]);
  });

  it("counts months", () => {
    expect(shiftMonth("2026-01", -2)).toBe("2025-11");
    expect(monthEnd("2028-02")).toBe("2028-02-29");
  });
});

describe("securitiesFee", () => {
  const plan = "Depot 05 Wertp.Abrechn. 05.11.2026 WKN A12CX1 Gesch.Art KV VANG.FTSE ISIN IE00BKX55T58 Ihr Wertpapier-Sparplan";
  it("takes the fee of a savings plan out of the amount", () => {
    expect(securitiesFee({ amount: -15150, purpose: `${plan} Preis 123,40000000 EUR Stück 1,2156` })).toBe(150);
    // 0,7792 × 128,34 = 100,0025 and 1,5056 × 66,42 = 100,00: the round sum
    expect(securitiesFee({ amount: -10150, purpose: `${plan} Preis 128,34000000 EUR Stück 0,7792` })).toBe(150);
    expect(securitiesFee({ amount: -10150, purpose: `${plan} Preis 1.234,50 EUR Stück 0,0810` })).toBe(150);
  });
  it("knows sales and leaves other bookings alone", () => {
    expect(securitiesFee({ amount: 9850, purpose: "Gesch.Art VK Preis 100,00 EUR Stück 1,0000" })).toBe(150);
    expect(securitiesFee({ amount: -641880, purpose: "Wertp.Abrechn. Gesch.Art KV Stück 60,0000 AME-MWSCPAAL" })).toBeNull();
    expect(securitiesFee({ amount: -10000, purpose: `${plan} Preis 100,00 EUR Stück 1,0000` })).toBeNull();
    expect(securitiesFee({ amount: -50000, purpose: `${plan} Preis 100,00 EUR Stück 1,0000` })).toBeNull();
  });
});
