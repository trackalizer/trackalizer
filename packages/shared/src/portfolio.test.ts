import { describe, expect, it } from "vitest";
import { securitiesFee } from "./budget.ts";
import { accountInterest, completeOrderPurpose, orderNumber, orderPending, parseDkbPurchase, CAPITAL_GAINS_TAX, dividendForecast, advanceLumpSum, bankCode, basicAllowance, cashEffect, defaultAllowance, giroDepotTransactions, holdings, investedFlow, irr, isIsin, MICRO, parseDkbDepotCsv, parseDkbStatement, parseScalableCsv, periodReturn, retirementForecast, retirementYears, securityKind, subscriptionPaid, subscriptionPayments, taxablePart, volatility } from "./portfolio.ts";

const HEADER = "date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency";
const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");

describe("Scalable export", () => {
  it("reads rows, skips pending ones and recognises the file", () => {
    const parsed = parseScalableCsv(
      csv(
        '2026-06-08;10:00:00;Executed;"SCAL1";"MSCI World";Security;Buy;LU2903252349;698;11,546;-8.059,108;0,00;0,00;EUR',
        '2025-07-21;10:00:00;Executed;"SCAL2";"Carnival";Security;Sell;PA1436583006;45;25,44;1.144,80;0,00;0,00;EUR',
        '2021-09-30;10:00:00;Executed;"WWUM 1";"Bezugsrecht";Security;Sell;DE000A3E5B58;-35;2,05;71,75;1,50;0,00;EUR',
        '2026-07-01;10:00:00;Pending;"X";"MSCI World";Security;Buy;LU2903252349;1;11;-11,00;0,00;0,00;EUR',
      ),
    )!;
    expect(parsed.skipped).toBe(1);
    expect(parsed.transactions[0]).toMatchObject({ type: "buy", shares: 698_000_000, price: 11_546_000, amount: -805_911, fee: 0 });
    // Sales take shares out whatever the sign in the file
    expect(parsed.transactions[1]!.shares).toBe(-45_000_000);
    expect(parsed.transactions[2]).toMatchObject({ shares: -35_000_000, fee: 150 });
    expect(new Set(parsed.transactions.map((t) => t.importKey)).size).toBe(3);
    expect(parseScalableCsv("Buchungstag;Betrag\n01.01.2026;1,00")).toBeNull();
  });

  it("names executed rows of unknown types instead of only counting them", () => {
    const parsed = parseScalableCsv(
      csv(
        '2028-05-10;10:00:00;Executed;"X1";"Zulage";Cash;Bonus;;;;12,00;0,00;;EUR',
        '2028-05-11;10:00:00;Executed;"X2";"Zulage";Cash;Bonus;;;;3,50;0,00;;EUR',
        '2028-05-12;10:00:00;Executed;"X3";"?";Cash;Mystery;;;;abc;0,00;;EUR',
        '2028-05-13;10:00:00;Cancelled;"X4";"Zulage";Cash;Bonus;;;;99,00;0,00;;EUR',
        '2028-05-14;10:00:00;Executed;"X5";"ohne Art";Cash;;;;;1,00;0,00;;EUR',
        '2028-05-15;10:00:00;Executed;"D1";"Einzahlung";Cash;Deposit;;;;100,00;0,00;;EUR',
      ),
    )!;
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.unknown).toEqual([
      { type: "Bonus", count: 2, amount: 1550 },
      { type: "Mystery", count: 1, amount: 0 },
    ]);
    // Cancelled and without a type: only counted
    expect(parsed.skipped).toBe(2);
  });

  it("books orders net of fee and tax, dividends as credited", () => {
    expect(cashEffect({ type: "sell", amount: 235200, fee: 0, tax: 48925 })).toBe(186275);
    expect(cashEffect({ type: "buy", amount: -240, fee: 150, tax: 0 })).toBe(-390);
    expect(cashEffect({ type: "dividend", amount: 991, fee: 0, tax: 175 })).toBe(991);
    expect(cashEffect({ type: "corporate", amount: 44550, fee: 0, tax: 0 })).toBe(0);
  });
});

describe("holdings", () => {
  const rows = (...r: string[]) => parseScalableCsv(csv(...r))!.transactions;

  it("keeps the cost basis through a split and a move between custodians, realises sales", () => {
    const txs = rows(
      '2022-07-06;10:00:00;Executed;"A";"NVIDIA";Security;Buy;US67066G1040;3;148,50;-445,50;0,00;0,00;EUR',
      '2024-06-10;10:00:00;Executed;"B";"NVIDIA";Security;Corporate action;US67066G1040;30;14,85;445,50;;;EUR',
      '2024-06-10;10:00:00;Executed;"C";"NVIDIA";Security;Corporate action;US67066G1040;-3;148,50;-445,50;;;EUR',
      '2024-10-08;10:00:00;Executed;"D";"NVIDIA";Security;Sell;US67066G1040;20;117,60;2.352,00;0,00;489,25;EUR',
      '2025-12-05;10:00:00;Executed;"E";"NVIDIA";Security;Security transfer;US67066G1040;-10;156,76;-1.567,60;;;EUR',
      '2025-12-06;10:00:00;Executed;"F";"NVIDIA";Security;Security transfer;US67066G1040;10;156,72;1.567,20;;;EUR',
      '2026-06-25;02:00:00;Executed;"G";"NVIDIA";Cash;Distribution;US67066G1040;;;1,87;0,00;0,33;EUR',
    );
    const { open } = holdings(txs, new Map());
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ shares: 10_000_000, cost: 14850, realized: 156575, dividends: 187, price: 156_720_000, priceDate: "2025-12-06", value: 156720 });
    // A price entered later wins; one before the last transaction does not
    expect(holdings(txs, new Map([["US67066G1040", [{ date: "2026-11-13", price: 170_000_000 }]]])).open[0]!.value).toBe(170000);
    expect(holdings(txs, new Map([["US67066G1040", [{ date: "2025-01-01", price: 1_000_000 }]]])).open[0]!.value).toBe(156720);
    // On a past day
    expect(holdings(txs, new Map(), "2024-07-01").open[0]).toMatchObject({ shares: 30_000_000, cost: 44550 });
  });

  it("passes the cost basis of securities going out on to those coming in", () => {
    const txs = rows(
      '2021-06-10;10:00:00;Executed;"A";"TUI AG";Security;Buy;DE000TUAG000;200;4,00;-800,00;0,00;0,00;EUR',
      '2023-02-24;10:00:00;Executed;"B";"TUI AG";Security;Corporate action;DE000TUAG505;20;39,599;791,98;;;EUR',
      '2023-02-24;10:00:00;Executed;"C";"TUI AG";Security;Corporate action;DE000TUAG000;-200;3,9599;-791,98;;;EUR',
      '2023-02-24;10:00:00;Executed;"D";"Zwischen";Security;Corporate action;DE000TUAG1T2;20;39,599;791,98;;;EUR',
      '2023-02-24;10:00:00;Executed;"E";"Zwischen";Security;Corporate action;DE000TUAG1T2;-20;39,599;-791,98;;;EUR',
      '2023-03-28;10:00:00;Executed;"F";"TUI Bezugsrecht";Security;Corporate action;DE000TUAG1E4;20;9,5975;191,95;;;EUR',
    );
    const { open, closed } = holdings(txs, new Map());
    expect(open.find((h) => h.isin === "DE000TUAG505")).toMatchObject({ shares: 20_000_000, cost: 80000 });
    // Rights coming in alone start at no cost
    expect(open.find((h) => h.isin === "DE000TUAG1E4")).toMatchObject({ cost: 0, value: null });
    // The interim line that went in and out the same day leaves no position
    expect(closed.map((h) => h.isin)).toEqual(["DE000TUAG000"]);
  });

  it("adds the subscription price of a rights exercise to the new shares", () => {
    const txs = rows(
      '2021-06-10;10:00:00;Executed;"A";"TUI AG";Security;Buy;DE000TUAG000;130;4,916;-639,08;0,00;0,00;EUR',
      '2021-10-08;10:00:00;Executed;"B";"TUI AG Bezugsrecht";Security;Corporate action;DE000TUAG1D6;130;0,595846;77,46;;;EUR',
      '2021-10-21;10:00:00;Executed;"C";"TUI AG Bezugsrecht";Security;Buy;DE000TUAG1D6;17;0,141;-2,40;1,50;0,00;EUR',
      '2021-10-27;10:00:00;Executed;"D";"TUI AG Bezugsrecht";Security;Corporate action;DE000TUAG1D6;-147;0,543265;-79,86;;;EUR',
      '2021-10-27;10:00:00;Executed;"E";"TUI AG";Security;Corporate action;DE000TUAG000;70;3,290857;230,36;;;EUR',
    );
    // 639.08 bought + 3.90 rights + 150.50 paid (70 × 2.15)
    expect(holdings(txs, new Map()).open).toEqual([expect.objectContaining({ isin: "DE000TUAG000", shares: 200_000_000, cost: 79348 })]);
    const paid = subscriptionPayments(txs);
    expect([...paid].map(([t, cents]) => [t.importKey, cents])).toEqual([[txs[4]!.importKey, 15050]]);
    // A split, a merger of lines or rights coming in alone pay nothing
    expect(subscriptionPaid(txs.slice(1, 2))).toBe(0);
    expect(subscriptionPaid([{ type: "corporate", isin: "A", name: "Old", shares: -10, amount: -100 }, { type: "corporate", isin: "B", name: "New", shares: 5, amount: 300 }])).toBe(0);
  });
});

describe("DKB", () => {
  const EXPORT = [
    "﻿Datum der Erstellung;Depotnummer;Wertpapierbezeichnung;WKN;ISIN;Einstiegskurs;Bewertungskurs;Stückzahl;Absoluter Gewinn;Relativer Gewinn;Assetklasse",
    '14.11.2026;512345678;VANG.FTSE DEV.W.U.ETF DLD;A12CX1;IE00BKX55T58;"100,00 €";"128,40 €";"120,5000";"3.422,20 €";28.40%;ETFs',
    '14.11.2026;512345678;HSBC MSCI EM UC. ETF DL;A1JCMZ;IE00B5SSQT16;"12,00 €";"14,02 €";"1.250,0000";"2.525,00 €";16.83%;ETFs',
  ].join("\n");
  const plan = (id: string, date: string, isin: string, price: string, shares: string, amount: number) => ({
    id,
    date,
    amount,
    purpose: `Depot 0512345678 Wertp.Abrechn. ${date.split("-").reverse().join(".")} 000002666666600 WKN A12CX1 Gesch.Art KV VANG.FTSE DEV.W.U.ETF DLD ISIN ${isin} Ihr Wertpapier-Sparplan Preis ${price} EUR Stück ${shares}`,
  });

  it("reads the depot export as a holdings statement", () => {
    const parsed = parseDkbDepotCsv(EXPORT)!;
    expect(parsed.accountNumber).toBe("512345678");
    expect(parsed.transactions[1]).toMatchObject({ date: "2026-11-14", type: "snapshot", isin: "IE00B5SSQT16", shares: 1_250_000_000, price: 14_020_000, amount: 1500000 });
    expect(parseDkbDepotCsv("date;time;status\n1;2;3")).toBeNull();
  });

  it("reads savings plans and dividends of the depot from giro bookings", () => {
    const txs = giroDepotTransactions(
      [
        plan("a", "2026-12-05", "IE00BKX55T58", "130,00000000", "0,7692", -10150),
        { id: "b", date: "2026-10-01", amount: 3510, purpose: "Depot 0512345678 Wertpapierertrag 30.09.2026 000077777777770 WKN A12CX1 VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58" },
        { ...plan("c", "2026-12-05", "IE00BKX55T58", "130,00000000", "0,7692", -10150), purpose: "Depot 999 Wertp.Abrechn. 05.12.2026 Gesch.Art KV X ISIN IE00BKX55T58 Preis 1 EUR Stück 1" },
      ],
      "512345678",
    );
    expect(txs).toHaveLength(2);
    expect(txs[0]).toMatchObject({ type: "buy", date: "2026-12-05", name: "VANG.FTSE DEV.W.U.ETF DLD", shares: 769_200, price: 130_000_000, amount: -10000, fee: 150, bookingId: "a" });
    expect(txs[1]).toMatchObject({ type: "dividend", date: "2026-09-30", amount: 3510 });
  });

  it("reads the older upper-case DKB purposes with run-together words", () => {
    const txs = giroDepotTransactions(
      [
        { id: "a", date: "2021-05-21", amount: -10049, purpose: "Wertpapierabrechnung DEPOT 512345678 WERTP. ABRECHN. 24.05.21000001111111100 WKN A2JSDA GESCH.ART KVAIS-AM.MS.W SRI U.ETF DRCLU1861134382IHR FONDSSPARPLANPREIS 70,0000000 EUR STÜCK 1,4286" },
        { id: "b", date: "2021-06-08", amount: -5049, purpose: "Wertpapierabrechnung DKB AG DEPOT 512345678WERTP. ABRECHN. 09.06.21000001222222200 WKN A12CX1 GESCH.ART KVVANG.FTSE DEV.W.U.ETF DLDIE00BKX55T58 IHR FONDSSPARPLANPREIS 50,0000000 EUR STÜCK 1,0000" },
        // A misread ISIN: the WKN's other bookings name the right one
        { id: "c", date: "2022-01-06", amount: -5049, purpose: "Wertpapierabrechnung DKB AG DEPOT 512345678 WERTP. ABRECHN. 07.01.22000004333333300 WKN A12CX1 GESCH.ART KVVANG.FTSE DEV.W.U.ETF DL DE000A12CX15 IHR FONDSSPARPLANPREIS 50,0000000 EUR STÜCK 1,0000" },
        { id: "d", date: "2021-07-02", amount: 53, purpose: "sonstige Abrechnung DKB AG DEPOT 512345678 02.07.2021 WERTPAPIERZAHLUNG FÜR KENN-NR. A12CX1 VANG.FTSE DEV.W.U.ETF DLDIE00BKX55T5800883000012345678900" },
        // A one-off order without shares: priced like the nearest savings plan
        { id: "e", date: "2021-06-15", amount: -10000, purpose: "Wertpapierabrechnung DEPOT 512345678 WERTP. ABRECHN. 16.06.21000001444444400 WKN A12CX1 GESCH.ART KVVANG.FTSE DEV.W.U.ETF DRC IE00BKX55T58" },
        // A four-digit year run into the order number
        { id: "g", date: "2022-11-08", amount: -5049, purpose: "Wertpapierabrechnung Depot 0512345678 Wertp.Abrechn. 07.11.2022000001555555500 WKN A12CX1 Gesch.Art KVVANG.FTSE DEV.W.U.ETF DLDIE00BKX55T58 Ihr Fondssparplan Preis 50,0000000 EUR Stück 1,0000" },
        // The text runs the next digit into the depot number
        { id: "f", date: "2022-01-03", amount: 597, purpose: "sonstige Abrechnung DKB AG DEPOT 5123456783 31.12.2021 WERTPAPIERZAHLUNG FÜR KENN-NR. A12CX1 VANG.FTSE DEV.W.U.ETF DLDIE00BKX55T5800883000098765432100" },
      ],
      "0512345678",
    );
    expect(txs.map((t) => [t.bookingId, t.type, t.date, t.isin])).toEqual([
      ["a", "buy", "2021-05-24", "LU1861134382"],
      ["b", "buy", "2021-06-09", "IE00BKX55T58"],
      ["c", "buy", "2022-01-07", "IE00BKX55T58"],
      ["d", "dividend", "2021-07-02", "IE00BKX55T58"],
      ["g", "buy", "2022-11-07", "IE00BKX55T58"],
      ["f", "dividend", "2021-12-31", "IE00BKX55T58"],
      ["e", "buy", "2021-06-16", "IE00BKX55T58"],
    ]);
    expect(txs[0]).toMatchObject({ shares: 1_428_600, price: 70_000_000, amount: -10000, fee: 49 });
    expect(txs[6]).toMatchObject({ shares: 2_000_000, price: 50_000_000, amount: -10000, fee: 0 });
    expect(txs[3]).toMatchObject({ amount: 53, shares: 0 });
    expect(isIsin("IE00BKX55T58")).toBe(true);
    expect(isIsin("IE00BKX55T59")).toBe(false);
  });

  it("works forwards before the statement when the orders up to it reach its shares", () => {
    const statement = parseDkbDepotCsv(EXPORT)!.transactions;
    const fund = statement.find((t) => t.isin === "IE00BKX55T58")!;
    // All of the fund's shares bought in two orders; the other positions have no history
    const orders = [
      { ...fund, type: "buy" as const, date: "2025-01-10", shares: fund.shares / 2, amount: -50000, price: null, importKey: "a" },
      { ...fund, type: "buy" as const, date: "2025-06-10", shares: fund.shares / 2, amount: -70000, price: null, importKey: "b" },
    ];
    const only = statement.filter((t) => t.isin === "IE00BKX55T58");
    // Complete: before the statement the real cost, not the statement's worked back
    expect(holdings([...only, ...orders], new Map(), "2025-03-01").open[0]).toMatchObject({ shares: fund.shares / 2, cost: 50000 });
    // Incomplete (other positions without orders): worked back from the statement
    expect(holdings([...statement, ...orders], new Map(), "2025-03-01").open.find((h) => h.isin === "IE00BKX55T58")).toMatchObject({ shares: fund.shares / 2 });
  });

  it("sets holdings by the statement, continues with later orders and works back before it", () => {
    const statement = parseDkbDepotCsv(EXPORT)!.transactions;
    const orders = giroDepotTransactions([plan("a", "2026-10-06", "IE00BKX55T58", "120,00", "1,0000", -12000), plan("b", "2026-12-05", "IE00BKX55T58", "130,00", "1,0000", -13000)], "512345678");
    const txs = [...statement, ...orders];
    const now = holdings(txs, new Map());
    expect(now.open.find((h) => h.isin === "IE00BKX55T58")).toMatchObject({ shares: 121_500_000, cost: 1205000 + 13000, price: 130_000_000 });
    // Before the statement: its shares minus the orders in between, priced by the orders
    const before = holdings(txs, new Map(), "2026-10-31").open.find((h) => h.isin === "IE00BKX55T58");
    expect(before).toMatchObject({ shares: 120_500_000, price: 120_000_000 });
    expect(holdings(txs, new Map(), "2026-10-01").open.find((h) => h.isin === "IE00BKX55T58")).toMatchObject({ shares: 119_500_000, price: null });
    // A later statement without a position closes it
    const later = { ...statement[0]!, date: "2026-12-31", importKey: "x" };
    expect(holdings([...txs, later], new Map()).open.map((h) => h.isin)).toEqual(["IE00BKX55T58"]);
  });
});

describe("returns", () => {
  it("computes IRR, period returns and volatility", () => {
    // 1000 in, 1100 back after a year: 10 % p.a.
    expect(irr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }])).toBeCloseTo(0.0998, 3);
    expect(irr([{ date: "2025-01-01", amount: 1000 }])).toBeNull();
    // 100 → 110 with nothing paid in; 100 + 50 paid in → 160: 10 / 125
    expect(periodReturn(10000, 11000, 0, 0)).toBeCloseTo(0.1);
    expect(periodReturn(10000, 16000, 5000, 0)).toBeCloseTo(0.08);
    expect(periodReturn(0, 0, 0, 0)).toBe(0);
    expect(volatility([0.01, 0.01])).toBeNull();
    expect(volatility([0.02, -0.02, 0.02, -0.02])).toBeCloseTo(0.08, 2);
    expect(securityKind("IE00B4K6B022", "HSBC EURO STOXX 50")).toBe("etf");
    expect(securityKind("US67066G1040", "NVIDIA")).toBe("stock");
    expect(investedFlow({ date: "2026-01-01", type: "sell", amount: 235200, fee: 0, tax: 48925 })).toBe(-186275);
  });
});

describe("taxes", () => {
  it("computes the advance lump sum of a fund", () => {
    const base = { sharesStart: 100 * MICRO, buys: [], sharesEnd: 100 * MICRO, startPrice: 100 * MICRO, endPrice: 110 * MICRO, distributions: 0, rate: 0.0253 };
    // 10,000 € × 2.53 % × 0.7
    expect(advanceLumpSum(base)).toEqual({ startValue: 1_000_000, base: 17_710, cap: 100_000, gross: 17_710 });
    // Distributions are deducted
    expect(advanceLumpSum({ ...base, distributions: 5_000 }).gross).toBe(12_710);
    // At most the year's gain (10 ct × 100)
    expect(advanceLumpSum({ ...base, endPrice: 100.1 * MICRO }).gross).toBe(1_000);
    // A loss year or a negative base rate: none
    expect(advanceLumpSum({ ...base, endPrice: 90 * MICRO }).gross).toBe(0);
    expect(advanceLumpSum({ ...base, rate: -0.0045 }).gross).toBe(0);
    // Bought in March: 2/12 less
    expect(advanceLumpSum({ ...base, sharesStart: 0, buys: [{ month: 2, shares: 12 * MICRO }], sharesEnd: 12 * MICRO }).startValue).toBe(100_000);
  });

  it("counts 70 % of equity fund income", () => {
    expect(taxablePart("etf", 1_000)).toBe(700);
    expect(taxablePart("stock", 1_000)).toBe(1_000);
    expect(defaultAllowance(2022)).toBe(80_100);
    expect(defaultAllowance(2026)).toBe(100_000);
  });
});

describe("DKB statements", () => {
  const head = "10919 Berlin\nDepotnummer 512345678\nKundennummer 1000000001\nAbrechnungsnr. 70000000001\nHerrn Datum 30.09.2026\n";
  const pots = (year: number, after: string) =>
    `Verrechnungstöpfe ${year} Berechnungsgrundlage\nder gezahlten Steuern\nEuro Aktien Sonstige Sparer- anrechenbare Aktien und Sonstige\nPauschbetrag Quellensteuer\nVorher 0,00 0,00 0,00 0,00 0,00\nNachher ${after}\n`;

  it("reads a distribution in USD with tax", () => {
    const text =
      head +
      "Ausschüttung Investmentfonds\n\nNominale Wertpapierbezeichnung ISIN (WKN)\nStück 132,5348 VANG.FTSE DEVELOP.WORLD U.ETF IE00BKX55T58 (A12CX1)\n" +
      "Zahlbarkeitstag 30.09.2026 Ausschüttung pro St. 0,370540000 USD\n\nAusschüttung 49,11 USD 43,05+ EUR\ndavon steuerfreier Anteil wg. Teilfreistellung 14,73 USD\n" +
      "Kapitalertragsteuerpfl. Ertrag nach Teilfreistellung 34,38 USD\n\nUmrechnung in EUR 30,14 EUR\nBerechnungsgrundlage für die Kapitalertragsteuer 30,14 EUR\n\n" +
      "Kapitalertragsteuer 25 % auf 30,14 EUR 7,54- EUR\nSolidaritätszuschlag 5,5 % auf 7,54 EUR 0,41- EUR\nAusmachender Betrag 35,10+ EUR\n" +
      pots(2026, "0,00 0,00 0,00 0,00 447,19");
    expect(parseDkbStatement(text)).toEqual({
      kind: "distribution",
      accountNumber: "512345678",
      number: "70000000001",
      date: "2026-09-30",
      isin: "IE00BKX55T58",
      shares: 132_534_800,
      gross: 4305,
      taxable: 3014,
      allowanceUsed: 0,
      taxBase: 3014,
      tax: 795,
      net: 3510,
      potYear: 2026,
      allowanceLeft: 0,
      taxedYtd: 44719,
      newIsin: null,
      newShares: 0,
    });
  });

  it("reads a tax-effective fund merger, in lines and in columns", () => {
    const lines =
      "10919 Berlin Seite 1 von 4\nDepotnummer 512345678\nKundennummer 1000000001\nBelegnummer 60000001\nHerrn Datum 28.11.2026\nKapitalmaßnahme LU19319746920100\n\n" +
      "Steuerwirksame Fondsverschmelzung\nNominale Wertpapierbezeichnung ISIN (WKN)\nStück 100,5000 OLD FUND LU1931974692 (A2PBLJ)\n\n" +
      "Ihren Depotbestand haben wir mit Valuta 28.11.2026 zu folgenden Bedingungen umgebucht:\nVerhältnis: 1:1\n\n" +
      "Ausbuchung\nStück 100,5000- OLD FUND LU1931974692 (A2PBLJ)\n\nEinbuchung\nStück 100,5000 NEW FUND IE000QIF5N15 (ETF211)\n\n" +
      "Veräußerung infolge Kapitalmaßnahme Kurswert 4.000,00 EUR\nVeräußerungsergebnis (Differenzmethode) 600,00+ EUR\n" +
      "Verrechneter Sparerpauschbetrag 80,00- EUR\nBerechnungsgrundlage für die Kapitalertragsteuer 340,00+ EUR\n" +
      "Kapitalertragsteuer 25,00 % auf 340,00 EUR 85,00- EUR\nSolidaritätszuschlag 5,50% auf 85,00 EUR 4,67- EUR\nAusmachender Betrag 89,67- EUR\n" +
      "Verlustverrechnungstöpfe Berechnungsgrundlage\nVorher 0,00 0,00 80,00 0,00 0,00\nNachher 0,00 0,00 0,00 0,00 340,00\n";
    expect(parseDkbStatement(lines)).toMatchObject({
      kind: "merger",
      accountNumber: "512345678",
      number: "60000001",
      date: "2026-11-28",
      isin: "LU1931974692",
      shares: 100_500_000,
      newIsin: "IE000QIF5N15",
      newShares: 100_500_000,
      gross: 400000,
      taxable: 60000,
      allowanceUsed: 8000,
      tax: 8967,
      net: -8967,
      potYear: 2026,
      allowanceLeft: 0,
    });
    // Columns: labels first, values after; no tax
    const columns =
      "10919 Berlin\n\nDepotnummer\nKundennummer\n\nBelegnummer\nDatum\nKapitalmaßnahme\n\nSeite 1 von 4\n512345678\n1000000001\n60000002\n23.01.2026\n" +
      "LU18611343820100\n\nSteuerwirksame Fondsverschmelzung\n\nNominale\n\nStück 50,2500\n\nISIN\n\nLU1861134382\n\n" +
      "Ihren Depotbestand haben wir mit Valuta 23.01.2026 zu folgenden Bedingungen umgebucht:\n\nAusbuchung\nStück 50,2500-\n\nEinbuchung\nStück 50,2500\n\n" +
      "LU1861134382\n\n(A2JSDA)\n\nIE000Y77LGG9\n\n(ETF143)\n\nKurswert 4.400,00 EUR\n";
    expect(parseDkbStatement(columns)).toMatchObject({ kind: "merger", accountNumber: "512345678", date: "2026-01-23", isin: "LU1861134382", newIsin: "IE000Y77LGG9", shares: 50_250_000, newShares: 50_250_000, gross: 440000, tax: 0, net: 0, potYear: null });
  });

  it("reads a distribution and an advance lump sum covered by the allowance", () => {
    const distribution =
      head +
      "Ausschüttung Investmentfonds\nStück 546,6159 AMU.ETF ICAV-PRIME GLBL ETF IE000QIF5N15 (ETF211)\nZahlbarkeitstag 18.02.2026 Ausschüttung pro St. 0,600000000 USD\n" +
      "Ausschüttung 327,97 USD 275,95+ EUR\nKapitalertragsteuerpfl. Ertrag nach Teilfreistellung 229,58 USD\nUmrechnung in EUR 193,17 EUR\n" +
      "Verrechneter Sparer-Pauschbetrag 193,17 - EUR\nBerechnungsgrundlage für die Kapitalertragsteuer 0,00 EUR\nAusmachender Betrag 275,95+ EUR\n" +
      pots(2026, "0,00 0,00 305,93 0,00 0,00");
    expect(parseDkbStatement(distribution)).toMatchObject({ gross: 27595, taxable: 19317, allowanceUsed: 19317, tax: 0, net: 27595, allowanceLeft: 30593 });
    const advance =
      head +
      "Vorabpauschale Investmentfonds\nStück 67,3348 VANG.FTSE DEVELOP.WORLD U.ETF IE00BKX55T58 (A12CX1)\nZahlbarkeitstag 02.01.2026 Vorabpauschale pro St. 0,290824600 EUR\n" +
      "Steuerpflichtige Vorabpauschale 17,84+ EUR\ndavon steuerfreier Anteil wg. Teilfreistellung 5,37- EUR\nKapitalertragsteuerpfl. Ertrag nach Teilfreistellung 12,47+ EUR\n" +
      "Verrechneter Sparer-Pauschbetrag 12,47 - EUR\nBerechnungsgrundlage für die Kapitalertragsteuer 0,00+ EUR\n" +
      pots(2026, "0,00 0,00 499,10 0,00 0,00");
    expect(parseDkbStatement(advance)).toMatchObject({ kind: "advance", date: "2026-01-02", gross: 1784, taxable: 1247, allowanceUsed: 1247, tax: 0, net: 0, allowanceLeft: 49910 });
    expect(parseDkbStatement(head + "Wertpapier Abrechnung Kauf\nStück 1 X IE00BKX55T58")).toBeNull();
  });

  it("stays fast with long runs of spaces", () => {
    const spaces = " ".repeat(200_000);
    const slow = `Stück ,${spaces}x\nVerrechneter Sparerpauschbetrag ,${spaces}x\n`;
    const start = Date.now();
    expect(
      parseDkbStatement(head + slow + "Ausschüttung Investmentfonds\nStück 10 FUND IE00BKX55T58\nZahlbarkeitstag 18.02.2026\nAusschüttung 5,00+ EUR\nVerrechneter Sparer-Pauschbetrag 5,00 - EUR\n"),
    ).toMatchObject({ isin: "IE00BKX55T58", shares: 10_000_000, allowanceUsed: 500 });
    expect(
      parseDkbStatement(slow + "Steuerwirksame Fondsverschmelzung\nDepotnummer 512345678\nValuta 28.11.2026\nAusbuchung\nStück 10- LU1931974692\nEinbuchung\nStück 10 IE000QIF5N15\nKurswert 50,00 EUR\nVerrechneter Sparerpauschbetrag 5,00- EUR\n"),
    ).toMatchObject({ isin: "LU1931974692", newIsin: "IE000QIF5N15", allowanceUsed: 500 });
    expect(Date.now() - start).toBeLessThan(1000); // many seconds with overlapping parts
  });
});

describe("prices from several sources", () => {
  it("takes the best source of a day", async () => {
    const { bestPrices } = await import("./portfolio.ts");
    const rows = [
      { date: "2026-11-13", price: 53_590_000, source: "lstc" },
      { date: "2026-11-13", price: 53_595_000, source: "mcp" },
      { date: "2026-11-12", price: 54_000_000, source: "tradegate" },
      { date: "2026-11-12", price: 53_900_000, source: "lstc" },
    ];
    expect(bestPrices(rows).map((r) => [r.date, r.source])).toEqual([
      ["2026-11-12", "lstc"],
      ["2026-11-13", "mcp"],
    ]);
  });

  it("compares fetched prices with the broker's and flags large gaps", async () => {
    const { priceChecks } = await import("./portfolio.ts");
    const checks = priceChecks([
      { date: "2026-11-13", price: 53_595_000, source: "mcp" },
      { date: "2026-11-13", price: 53_590_000, source: "lstc" },
      { date: "2026-11-14", price: 10_000_000, source: "dkb" },
      { date: "2026-11-14", price: 10_200_000, source: "lstc" },
      { date: "2026-11-15", price: 10_200_000, source: "lstc" },
    ]);
    expect(checks.map((c) => [c.date, c.referenceSource, c.deviation, c.flagged])).toEqual([
      ["2026-11-13", "mcp", -0.0001, false],
      ["2026-11-14", "dkb", 0.02, true],
    ]);
  });

  it("finds splits and multiplies earlier prices back", async () => {
    const { splitRatios, unadjustedPrice } = await import("./portfolio.ts");
    const splits = splitRatios(
      [
        { date: "2024-06-10", type: "corporate", isin: "US67066G1040", shares: 30_000_000 },
        { date: "2024-06-10", type: "corporate", isin: "US67066G1040", shares: -3_000_000 },
        { date: "2023-02-24", type: "corporate", isin: "DE000TUAG505", shares: 20_000_000 },
      ],
      "US67066G1040",
    );
    expect(splits).toEqual([{ date: "2024-06-10", ratio: 10 }]);
    expect(unadjustedPrice(111_910_000, "2024-06-07", splits)).toBe(1_119_100_000);
    expect(unadjustedPrice(113_160_000, "2024-06-10", splits)).toBe(113_160_000);
  });
});

describe("anchoring fetched prices", () => {
  it("scales an adjusted history between broker prices, leaves out the days around the measure and keeps small gaps", async () => {
    const { anchorFetchedPrices } = await import("./portfolio.ts");
    const days = ["2021-06-30", "2021-07-15", "2021-07-30", "2021-08-16", "2021-08-31", "2021-09-15", "2021-09-30", "2021-10-15"];
    const rows = [
      // L&S: adjusted by 0.72 for a rights issue in September
      ...days.map((date, i) => ({ date, price: Math.round((i < 6 ? 9.6 * 0.72 : 7.0) * 1e6), source: "lstc" })),
      { date: "2021-06-30", price: 9_600_000, source: "mcp" },
      { date: "2021-07-30", price: 9_600_000, source: "mcp" },
      { date: "2021-08-31", price: 9_600_000, source: "mcp" },
      { date: "2021-09-30", price: 7_020_000, source: "mcp" },
    ];
    const { rows: out, scaled, dropped } = anchorFetchedPrices(rows);
    const lstc = (d: string) => out.find((r) => r.date === d && r.source === "lstc")?.price;
    expect(lstc("2021-07-15")).toBeCloseTo(9_600_000, -2);
    expect(lstc("2021-08-16")).toBeCloseTo(9_600_000, -2);
    expect(lstc("2021-09-15")).toBeUndefined();
    expect(lstc("2021-10-15")).toBe(7_000_000);
    expect(lstc("2021-09-30")).toBe(7_000_000);
    expect({ scaled, dropped }).toEqual({ scaled: 5, dropped: 1 });

    // A US stock 2 % off at one month end (results after the close) stays as fetched
    const noisy = [
      { date: "2024-04-30", price: 167_790_000, source: "lstc" },
      { date: "2024-04-30", price: 164_410_000, source: "mcp" },
      { date: "2024-05-15", price: 170_000_000, source: "lstc" },
    ];
    expect(anchorFetchedPrices(noisy)).toEqual({ rows: noisy, scaled: 0, dropped: 0 });
  });
});

describe("account interest", () => {
  it("reads gross interest, taxes withheld and the settlement day from a DKB settlement", () => {
    const q3 =
      "Abrechnung 30.09.2026 siehe Anlage Abrechnung 30.09.2026 Information zur Abrechnung Kontostand am 30.09.2026 30.348,94 + Abrechnungszeitraum vom 01.07.2026 bis 30.09.2026 Zinsen für Guthaben 75,87+ 1,0000 v.H. Haben-Zins bis 30.09.2026 Kapitalertragsteuer 18,97- Solidaritätszuschlag 1,04- 20,01- 20,01- Abrechnung 30.09.2026 55,86+";
    expect(accountInterest(q3, "2026-10-01")).toEqual({ gross: 7587, tax: 2001, date: "2026-09-30" });
    const q1 = "Abrechnung 31.03.2026 siehe Anlage Zinsen für Guthaben 1.075,50+ 1,0000 v.H. Haben-Zins bis 30.03.2026 Abrechnung 31.03.2026 75,50+";
    expect(accountInterest(q1, "2026-04-01")).toEqual({ gross: 107550, tax: 0, date: "2026-03-31" });
    expect(accountInterest("Gutschrift Miete", "2026-04-01")).toBeNull();
    expect(bankCode("DE50120300009876543210")).toBe("12030000");
    expect(bankCode("AT611904300234573201")).toBeNull();
  });
});

describe("dividend forecast", () => {
  const tx = (portfolioId: string, date: string, type: "buy" | "dividend", isin: string, shares: number, amount: number, tax = 0) => ({ portfolioId, date, type, isin, name: isin === "US1912161007" ? "Coca-Cola" : "HSBC MSCI EM UC. ETF", shares: shares * MICRO, price: null, amount, fee: 0, tax });
  const EM = "IE00B5SSQT16";
  const KO = "US1912161007";

  it("projects last year's payments per share onto today's shares", () => {
    const txs = [
      tx("a", "2025-01-10", "buy", EM, 100, -100_000),
      tx("a", "2025-11-27", "dividend", EM, 0, 3000),
      tx("a", "2026-02-26", "dividend", EM, 0, 2000),
      tx("a", "2026-03-01", "buy", EM, 100, -100_000),
      tx("a", "2026-05-28", "dividend", EM, 0, 5000),
    ];
    const f = dividendForecast(txs, "2026-11-22");
    expect(f.map((x) => [x.date, x.gross, x.late])).toEqual([
      ["2026-11-27", 6000, false], // 0.30 € per share last November, now 200 shares
      ["2027-02-26", 4000, false],
      ["2027-05-28", 5000, false],
    ]);
    expect(f[0]).toMatchObject({ basedOn: "2025-11-27", perShare: 300_000, shares: 200 * MICRO, net: Math.round(6000 - 4200 * CAPITAL_GAINS_TAX) });
  });

  it("keeps a payment that is due but has not come yet, drops one that came early", () => {
    const txs = [tx("a", "2025-01-10", "buy", EM, 100, -100_000), tx("a", "2025-11-10", "dividend", EM, 0, 3000), tx("a", "2025-12-15", "dividend", KO, 0, 0)];
    expect(dividendForecast(txs, "2026-11-22").map((x) => [x.date, x.late])).toEqual([["2026-11-10", true]]);
    // Paid in late October instead: received
    expect(dividendForecast([...txs, tx("a", "2026-10-30", "dividend", EM, 0, 3100)], "2026-11-22").map((x) => x.date)).toEqual(["2027-10-30"]);
  });

  it("drops securities sold or without payments in the last year", () => {
    const txs = [tx("a", "2023-01-10", "buy", KO, 10, -50_000), tx("a", "2024-09-01", "dividend", KO, 0, 400, 70)];
    expect(dividendForecast(txs, "2026-11-22")).toEqual([]);
  });

  it("covers the taxable part with the allowance left, per depot and year", () => {
    const txs = [
      tx("a", "2025-01-10", "buy", EM, 100, -100_000),
      tx("b", "2025-01-10", "buy", KO, 10, -50_000),
      tx("a", "2025-12-01", "dividend", EM, 0, 10_000),
      tx("b", "2026-04-01", "dividend", KO, 0, 425, 75),
    ];
    const left = new Map([
      ["a", new Map([[2026, 3500], [2027, 0]])],
      ["b", new Map([[2027, 100_000]])],
    ]);
    const [em, ko] = dividendForecast(txs, "2026-11-22", left);
    // 10,000 gross, 7,000 taxable, 3,500 covered
    expect(em).toMatchObject({ date: "2026-12-01", gross: 10_000, net: 10_000 - Math.round(3500 * CAPITAL_GAINS_TAX) });
    // US stock within the allowance: still the 15 % withheld
    expect(ko).toMatchObject({ date: "2027-04-01", gross: 500, net: 425 });
  });
  it("takes no German tax off a retirement depot, but the US withholding", () => {
    const txs = [
      tx("a", "2025-01-10", "buy", EM, 100, -100_000),
      tx("b", "2025-01-10", "buy", EM, 100, -100_000),
      tx("b", "2025-01-10", "buy", KO, 10, -50_000),
      tx("a", "2025-12-01", "dividend", EM, 0, 10_000),
      tx("b", "2025-12-01", "dividend", EM, 0, 10_000),
      tx("b", "2026-04-01", "dividend", KO, 0, 425, 75),
    ];
    const [em, ko] = dividendForecast(txs, "2026-11-22", new Map(), new Map(), new Set(["b"]));
    // Only depot a's half is taxed
    expect(em).toMatchObject({ gross: 20_000, net: 20_000 - Math.round(7000 * CAPITAL_GAINS_TAX) });
    expect(ko).toMatchObject({ gross: 500, net: 425 });
  });

  it("uses announced dividends: exact day and amount, also without history", () => {
    const txs = [
      tx("a", "2025-01-10", "buy", KO, 25, -150_000),
      tx("a", "2025-12-15", "dividend", KO, 0, 930, 164),
      tx("a", "2026-10-01", "dividend", KO, 0, 991, 175),
      tx("a", "2026-06-01", "buy", EM, 1000, -100_000),
    ];
    const announced = new Map([
      [KO, [
        { exDate: "2026-09-15", payDate: "2026-10-01", amount: 530_000, currency: "USD", amountEur: 456_000, special: false }, // booked: received
        { exDate: "2026-12-01", payDate: "2026-12-15", amount: 530_000, currency: "USD", amountEur: 456_000, special: false },
      ]],
      [EM, [{ exDate: "2026-10-29", payDate: "2026-11-20", amount: 111_000, currency: "USD", amountEur: 95_600, special: false }]],
    ]);
    const f = dividendForecast(txs, "2026-11-22", new Map(), announced);
    expect(f.map((x) => [x.isin, x.date, x.announced, x.late, x.gross])).toEqual([
      [EM, "2026-11-20", true, true, 9560], // paid per DivvyDiary, not booked yet
      [KO, "2026-12-15", true, false, 1140], // replaces the projection from 2025-12-15
      [KO, "2027-10-01", false, false, 1166],
    ]);
    expect(f[1]).toMatchObject({ exDate: "2026-12-01", basedOn: null, perShare: 456_000 });
  });
});


describe("orders fetched without price and shares", () => {
  const FULL = "Depot 0512345678 Wertp.Abrechn. 05.11.2026 000001711442700 WKN A12CX1 Gesch.Art KV VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58 Ihr Fondssparplan Preis 125,12500000 EUR Stück 3,9960";
  const CUT = FULL.slice(0, 140).trim();
  const statement = (over: Record<string, string> = {}) => {
    const v = { shares: "3,996", price: "125,13", gross: "500,00-", net: "501,50-", ...over };
    return `Depotnummer 512345678\nKundennummer 1234567890\nAuftragsnummer 171144/27.00\nWertpapier Abrechnung Kauf\nNominale Wertpapierbezeichnung ISIN (WKN)\nStück ${v.shares} VANGUARD FTSE DEV.WORLD IE00BKX55T58 (A12CX1)\nSchlusstag/-Zeit 05.11.2026 09:04:00\nAusführungskurs ${v.price} EUR Auftragserteilung/ -ort sonstige\nKurswert ${v.gross} EUR\nProvision 1,50- EUR\nAusmachender Betrag ${v.net} EUR\nDen Gegenwert buchen wir mit Valuta 09.11.2026 zu Lasten des Kontos 1234567890\nIhr ETF-Sparplan Nr. 1`;
  };

  it("waits instead of guessing the shares, but only for fetched bookings", () => {
    const priced = { id: "a", date: "2026-10-07", amount: -50150, purpose: FULL.replace("05.11.2026", "05.10.2026") };
    const cut = { id: "b", date: "2026-11-09", amount: -50150, purpose: CUT };
    expect(orderPending(CUT)).toBe(true);
    expect(orderPending(FULL)).toBe(false);
    expect(giroDepotTransactions([priced, { ...cut, fetched: true }], "512345678").find((t) => t.bookingId === "b")).toMatchObject({ pending: true, shares: 0, amount: -50150, isin: "IE00BKX55T58", date: "2026-11-09" });
    // Old statements' orders without shares are still estimated
    expect(giroDepotTransactions([priced, cut], "512345678").find((t) => t.bookingId === "b")).toMatchObject({ shares: 4_000_000 });
  });

  it("does not trust shares that end where the text is cut off", () => {
    const text = "Depot 0512345678 Wertp.Abrechn. 05.11.2026 000001711442700 WKN A12CX1 Gesch.Art KV VANG. ISIN IE00BKX55T58 Preis 125,12500000 EUR Stück 13,9960";
    expect(orderPending(text.slice(0, 140))).toBe(true);
  });

  it("finds the security's name, also with long runs of spaces in the text", () => {
    const name = (purpose: string) => giroDepotTransactions([{ id: "a", date: "2026-11-09", amount: -50150, purpose }], "512345678")[0]?.name;
    expect(name(FULL)).toBe("VANG.FTSE DEV.W.U.ETF DLD");
    expect(name(FULL.replace("VANG.FTSE DEV.W.U.ETF DLD ", ""))).toBe("");
    const start = Date.now();
    expect(name(`Depot 0512345678 Wertp.Abrechn. 05.11.2026 000001711442700 ISIN IE00BKX55T58 WKN A12CX1 Gesch.Art KV${" ".repeat(4000)}x Preis 125,12500000 EUR Stück 3,9960`)).toBe("");
    expect(Date.now() - start).toBeLessThan(1000); // seven seconds with overlapping parts
  });

  it("completes the text from the statement, so that fee and shares come out as from the CSV", () => {
    const s = parseDkbPurchase(statement())!;
    expect(s).toEqual({ accountNumber: "512345678", number: "1711442700", isin: "IE00BKX55T58", shares: 3_996_000, gross: 50000, net: 50150 });
    expect(orderNumber(CUT)).toBe(s.number);
    const purpose = completeOrderPurpose(CUT, s);
    expect(purpose).toMatch(/ISIN IE00BKX55T58.* Preis 125,12512513 EUR Stück 3,996$/);
    expect(securitiesFee({ amount: -50150, purpose })).toBe(150);
    expect(giroDepotTransactions([{ id: "b", date: "2026-11-09", amount: -50150, purpose, fetched: true }], "512345678")).toMatchObject([{ type: "buy", date: "2026-11-05", shares: 3_996_000, amount: -50000, fee: 150 }]);
    // Whole shares, a text cut inside the ISIN
    const whole = completeOrderPurpose("Depot 0512345678 Wertp.Abrechn. 05.11.2026 000001711442700 WKN A12CX1 Gesch.Art KV VANG ISIN IE00BKX", { isin: s.isin, shares: 10_000_000, gross: 100_000 });
    expect(whole).toMatch(/ISIN IE00BKX55T58 Preis 100,00000000 EUR Stück 10$/);
  });

  it("refuses statements that do not add up or are none of a purchase", () => {
    expect(parseDkbPurchase(statement({ shares: "39,96" }))).toBeNull();
    expect(parseDkbPurchase(statement({ net: "50,15-" }))).toBeNull();
    expect(parseDkbPurchase(statement().replace("Abrechnung Kauf", "Abrechnung Verkauf"))).toBeNull();
  });

  it("takes the first ISIN after the shares, also right behind them or on the next line", () => {
    const at = (position: string) => parseDkbPurchase(statement().replace(/^Stück.*$/m, position))?.isin;
    expect(at("Stück 3,996 IE00BKX55T58 IE00B4L5Y983")).toBe("IE00BKX55T58");
    expect(at("Stück 3,996\n  VANGUARD FTSE IE00BKX55T58 (A12CX1)")).toBe("IE00BKX55T58");
    expect(parseDkbPurchase(statement({ gross: "500,00 -" }))?.gross).toBe(50000);
  });

  it("stays fast with long runs of spaces", () => {
    const spaces = " ".repeat(200_000);
    const start = Date.now();
    expect(parseDkbPurchase(`Wertpapier Abrechnung Kauf Stück ,${spaces}x`)).toBeNull();
    expect(parseDkbPurchase(`Wertpapier Abrechnung Kauf Kurswert ,${spaces}x`)).toBeNull();
    expect(completeOrderPurpose(`a${spaces}b`, { isin: "IE00BKX55T58", shares: 1_000_000, gross: 10_000 })).toMatch(/^a +b ISIN/);
    expect(Date.now() - start).toBeLessThan(1000); // 25 seconds and more with overlapping parts
  });
});

describe("retirement depot", () => {
  it("works out the basic allowance: 50 % up to 360 €, 25 % up to 1,800 €, nothing below 120 €", () => {
    expect([0, 11_999, 12_000, 36_000, 45_000, 180_000, 684_000].map(basicAllowance)).toEqual([0, 0, 6_000, 18_000, 20_250, 54_000, 54_000]);
  });

  it("adds up what was paid in per year, newest first", () => {
    const tx = (date: string, type: "deposit" | "withdrawal" | "buy", amount: number) => ({ date, type, amount });
    const years = retirementYears(
      [tx("2027-02-05", "deposit", 100_000), tx("2027-02-06", "buy", -100_000), tx("2027-03-05", "deposit", 20_000), tx("2027-03-09", "withdrawal", -20_000), tx("2028-01-05", "deposit", 10_000)],
      "2028-02-01",
    );
    expect(years).toEqual([
      { year: 2028, contribution: 10_000, allowance: 0, open: 170_000, openAllowance: 54_000 },
      { year: 2027, contribution: 100_000, allowance: 34_000, open: 80_000, openAllowance: 20_000 },
    ]);
  });

  it("forecasts the running year with the savings rate", () => {
    const tx = (date: string, amount: number, type: "deposit" | "withdrawal" = "deposit") => ({ date, type, amount });
    const full = { year: 2027, contribution: 180_000, allowance: 54_000, missing: 0, neededMonthly: null };
    // Nothing paid in yet, then January's rate: the same forecast
    expect(retirementForecast([], 15_000, "2027-01-01")).toEqual(full);
    expect(retirementForecast([tx("2027-01-05", 15_000)], 15_000, "2027-01-20")).toEqual(full);
    // February not in yet counts until the month is over; then it is missing (10 months are left)
    expect(retirementForecast([tx("2027-01-05", 15_000)], 15_000, "2027-02-28")).toEqual(full);
    expect(retirementForecast([tx("2027-01-05", 15_000)], 15_000, "2027-03-01")).toEqual({ year: 2027, contribution: 165_000, allowance: 50_250, missing: 15_000, neededMonthly: 16_500 });
    // A returned debit is still due this month
    expect(retirementForecast([tx("2027-01-05", 15_000), tx("2027-01-08", -15_000, "withdrawal")], 15_000, "2027-01-20")).toEqual(full);
    // December is in: no month left to make up for it
    expect(retirementForecast([tx("2027-12-06", 15_000)], 15_000, "2027-12-20")).toMatchObject({ contribution: 15_000, allowance: 7_500, missing: 165_000, neededMonthly: null });
    expect(retirementForecast([], 15_000, "2026-12-31")).toBeNull();
  });

  it("starts with the first subsidised year and stays empty when deposits are not known", () => {
    expect(retirementYears([], "2026-12-31")).toEqual([]);
    expect(retirementYears([], "2027-01-01")).toEqual([{ year: 2027, contribution: 0, allowance: 0, open: 180_000, openAllowance: 54_000 }]);
    expect(retirementYears([{ date: "2027-01-05", type: "buy", amount: -5_000 }], "2027-02-01")).toEqual([]);
  });
});
