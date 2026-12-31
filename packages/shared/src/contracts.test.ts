import { describe, expect, it } from "vitest";
import { cancellation, contractGroup, contractInputSchema, contractMatches, contractStatus, matchBooking, priceOn, priceSource, replacedByDebit, settledPrices, upcomingPrice, widenRange, detectContracts, endingSoon, priceSteps, rhythm, rhythmRun, sepaRefs, suggestionFromBooking, type ContractBooking, type ContractMatch } from "./contracts.ts";
import { addMonths } from "./vehicles.ts";

const none: ContractMatch = { mandateRef: "", creditorId: "", counterpartyIban: "", counterpartyText: "", purposeText: "", amountMin: null, amountMax: null };
let n = 0;
const booking = (date: string, amount: number, counterparty: string, purpose = "", extra: Partial<ContractBooking> = {}): ContractBooking => ({
  id: `b${++n}`,
  accountId: "acc",
  date,
  amount,
  counterparty,
  counterpartyIban: null,
  purpose,
  transfer: false,
  categoryId: null,
  contractId: null,
  ...extra,
});
const debit = (mandate: string) => `Beitrag EREF: X1 MREF: ${mandate} CRED: DE00ZZZ00000000001 IBAN: DE00 BIC: TESTDEFF`;

describe("dates", () => {
  it("adds months clamped to the month's end", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-15", -3)).toBe("2025-12-15");
    expect(addMonths("2026-12-31", 12)).toBe("2027-12-31");
  });
});

describe("matching", () => {
  it("reads mandate and creditor from a SEPA purpose", () => {
    expect(sepaRefs(debit("M-42"))).toEqual({ mandate: "M-42", creditor: "DE00ZZZ00000000001" });
    expect(sepaRefs("Kartenzahlung")).toEqual({ mandate: "", creditor: "" });
  });

  it("reads values and labels torn by a space of the bank's line breaks", () => {
    const refs = { mandate: "M-42", creditor: "DE00ZZZ00000000001" };
    expect(sepaRefs("Beitrag MREF: M-42 CRED: DE00ZZZ0000 0000001 IBAN: DE00")).toEqual(refs);
    expect(sepaRefs("Beitrag MREF: M-4 2 CR ED: DE00ZZZ00000000001 B IC: TESTDEFF")).toEqual(refs);
    // Text behind the last value is not part of it
    expect(sepaRefs("MREF: M-42 CRED: DE00ZZZ00000000001 Vielen Dank")).toEqual(refs);
    expect(sepaRefs("MREF: CRED: DE00ZZZ00000000001")).toEqual({ ...refs, mandate: "" });

    const m = { ...none, mandateRef: "M-42", creditorId: "DE00ZZZ00000000001" };
    const match = (mandate: string, creditor: string, on = m) => contractMatches(on, booking("2026-01-01", -4000, "Muster Netz", `Rechnung MREF: ${mandate} CRED: ${creditor} IBAN: DE00`));
    expect(match("M-42", "DE00ZZZ0000 0000001")).toBe(true);
    expect(match("M-4 2", "DE00ZZZ00000000001")).toBe(true);
    expect(match("M-42", "DE00ZZZ0000 0000002")).toBe(false);
    // A reference with a space of its own: whole, or its first word as saved earlier
    expect(match("KD 77", "DE00ZZZ00000000001", { ...m, mandateRef: "KD 77" })).toBe(true);
    expect(match("KD 77", "DE00ZZZ00000000001", { ...m, mandateRef: "KD" })).toBe(true);
  });

  it("needs all set conditions, outgoing money and at least one condition", () => {
    const m = { ...none, mandateRef: "M-42", amountMax: 5000 };
    expect(contractMatches(m, booking("2026-01-01", -4000, "Muster Versicherung", debit("M-42")))).toBe(true);
    expect(contractMatches(m, booking("2026-01-01", -6000, "Muster Versicherung", debit("M-42")))).toBe(false);
    expect(contractMatches(m, booking("2026-01-01", -4000, "Muster Versicherung", debit("M-43")))).toBe(false);
    expect(contractMatches(m, booking("2026-01-01", 4000, "Muster Versicherung", debit("M-42")))).toBe(false);
    expect(contractMatches(none, booking("2026-01-01", -4000, "Muster Versicherung", debit("M-42")))).toBe(false);
    expect(contractMatches({ ...none, counterpartyText: "streamco" }, booking("2026-01-01", -999, "StreamCo Ltd"))).toBe(true);
  });

  it("groups PayPal debits by merchant, SEPA debits by mandate, the rest by counterparty or purpose", () => {
    expect(contractGroup({ counterparty: "PayPal Europe S.a.r.l. et Cie S.C.A", purpose: "123/. Muster Musik, Ihr Einkauf bei Muster Musik EREF: 1 MREF: PP1" })).toMatchObject({
      key: "merchant:muster musik",
      match: { counterpartyText: "paypal", purposeText: "muster musik" },
    });
    expect(contractGroup({ counterparty: "Muster Versicherung", purpose: debit("M-42") })).toMatchObject({ key: "mandate:DE00ZZZ00000000001:M-42", match: { mandateRef: "M-42" } });
    expect(contractGroup({ counterparty: "Vermieter  Muster", purpose: "Miete" })).toMatchObject({ key: "counterparty:vermieter muster" });
    expect(contractGroup({ counterparty: "", purpose: "Abschluss per 30.11.2026" })).toMatchObject({ key: "purpose:abschluss per", provider: "Abschluss per", match: { purposeText: "abschluss per" } });
    expect(contractGroup({ counterparty: "", purpose: "" })).toBeNull();
  });
});

describe("detection", () => {
  it("finds the interval most gaps fit", () => {
    expect(rhythm(["2026-01-01", "2026-02-01", "2026-03-02", "2026-04-01"])).toBe(1);
    expect(rhythm(["2025-01-15", "2025-04-15", "2025-07-14"])).toBe(3);
    expect(rhythm(["2025-03-01", "2026-03-02"])).toBe(12);
    expect(rhythm(["2026-01-01", "2026-01-08", "2026-01-15"])).toBeNull();
    expect(rhythm(["2026-01-01", "2026-02-01"])).toBeNull();
  });

  it("suggests steady recurring debits and leaves shops, dismissed and linked groups out", () => {
    const today = "2026-06-10";
    const rows = [
      ...["2026-01-02", "2026-02-02", "2026-03-02", "2026-04-02", "2026-05-04", "2026-06-02"].map((d) => booking(d, -1999, "Muster Telefon GmbH", debit("TEL-1"), { categoryId: "phone" })),
      // A shop sharing one mandate: different amounts on irregular days
      ...["2026-01-05", "2026-01-09", "2026-02-20", "2026-04-01", "2026-05-30"].map((d, i) => booking(d, -(1000 + i * 1777), "Muster Shop", debit("SHOP"))),
      // Yearly
      booking("2025-03-01", -12000, "Muster Haftpflicht", debit("H-1")),
      booking("2026-03-02", -12500, "Muster Haftpflicht", debit("H-1")),
      // Weekly groceries
      ...["2026-05-02", "2026-05-09", "2026-05-16", "2026-05-23"].map((d) => booking(d, -5000, "Muster Markt")),
      // Ended a year ago
      ...["2025-01-01", "2025-02-01", "2025-03-01"].map((d) => booking(d, -500, "Alter Dienst")),
    ];
    const found = detectContracts(rows, today);
    expect(found.map((s) => [s.provider, s.interval, s.amount, s.count])).toEqual([
      ["Muster Telefon GmbH", 1, 1999, 6],
      ["Muster Haftpflicht", 12, 12500, 2],
    ]);
    expect(found[0]).toMatchObject({ mandateRef: "TEL-1", categoryId: "phone", accountId: "acc", first: "2026-01-02", last: "2026-06-02", yearly: 23988, amountMin: null });
    const linked = rows.map((b) => (b.counterparty === "Muster Haftpflicht" ? { ...b, contractId: "c1" } : b));
    expect(detectContracts(linked, today).map((s) => s.provider)).toEqual(["Muster Telefon GmbH"]);
  });

  it("keeps the debits of one mandate together when the premium rises by more than 20 %", () => {
    const rows = [booking("2025-05-02", -48000, "Muster Tierversicherung", debit("TIER-1")), booking("2026-05-04", -72500, "Muster Tierversicherung", debit("TIER-1"))];
    const [s] = detectContracts(rows, "2026-12-18");
    expect(s).toMatchObject({ provider: "Muster Tierversicherung", interval: 12, amount: 72500, count: 2, mandateRef: "TIER-1", amountMin: null, amountMax: null });
    // Without a mandate the 20 % band still decides
    const plain = rows.map((b) => ({ ...b, purpose: "Beitrag" }));
    expect(detectContracts(plain, "2026-12-18")).toEqual([]);
  });

  it("finds a yearly fee among many other debits of the same mandate by its exact amount", () => {
    const shop = (d: string, amount: number) => booking(d, amount, "Muster Versand", debit("SHOP-1"));
    const rows = [
      shop("2025-03-10", -4990),
      shop("2026-03-11", -4990),
      // A purchase of the same amount, and the latest ones far from it
      shop("2026-10-20", -4990),
      ...["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((d, i) => shop(d, -(500 + i * 333))),
      ...["2026-02-11", "2026-05-20", "2026-08-02"].map((d, i) => shop(d, -(4100 + i * 450))),
    ];
    const found = detectContracts(rows, "2026-12-18");
    expect(found.map((s) => [s.provider, s.interval, s.amount, s.count, s.amountMin, s.amountMax, s.last])).toEqual([["Muster Versand", 12, 4990, 2, 4990, 4990, "2026-03-11"]]);
  });

  it("keeps the yearly run of dates among extra ones", () => {
    expect(rhythmRun(["2025-03-10", "2026-03-11", "2026-10-20"])).toEqual({ interval: 12, dates: ["2025-03-10", "2026-03-11"] });
    expect(rhythmRun(["2026-01-03", "2026-01-20", "2026-02-03", "2026-03-04"])).toEqual({ interval: 1, dates: ["2026-01-03", "2026-02-03", "2026-03-04"] });
    expect(rhythmRun(["2026-01-03", "2026-05-20"])).toBeNull();
  });

  it("groups a bank's own fee without counterparty by the start of its purpose", () => {
    const rows = ["2026-08-31", "2026-09-30", "2026-10-30", "2026-11-30"].map((d, i) => booking(d, -(900 + i * 40), "", `Abschluss per ${d.split("-").reverse().join(".")}`));
    const [s] = detectContracts(rows, "2026-12-18");
    expect(s).toMatchObject({ provider: "Abschluss per", interval: 1, amount: 1020, count: 4, purposeText: "abschluss per", counterpartyText: "", amountMin: 720, amountMax: 1224 });
    expect(contractMatches(s!, rows[0]!)).toBe(true);
    // Without words to go by, no group
    expect(contractGroup({ counterparty: "", purpose: "12345 X" })).toBeNull();
  });

  it("leaves out orders that are partly a transfer between own accounts", () => {
    const part = (id: string, amount: number, transfer: boolean) => ({ id, amount, note: "", transfer, categoryId: null, contractId: null });
    const rows = ["2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"].map((d, i) => booking(d, -10150, "Muster Bank", "Sparplan", { parts: [part(`t${i}`, -10000, true), part(`f${i}`, -150, false)] }));
    expect(detectContracts(rows, "2026-12-18")).toEqual([]);
  });

  it("separates a subscription from other purchases at the same merchant by its amount", () => {
    const pp = (d: string, amount: number) => booking(d, amount, "PayPal Europe", `1/. Muster Apps, Ihr Einkauf bei Muster Apps EREF: 1 MREF: PP1`);
    const rows = [pp("2026-03-24", -799), pp("2026-04-24", -799), pp("2026-04-28", -299), pp("2026-05-24", -799), pp("2026-06-01", -4999)];
    const [s] = detectContracts(rows, "2026-06-05");
    expect(s).toMatchObject({ provider: "Muster Apps", amount: 799, count: 3, amountMin: 639, amountMax: 959 });
  });
});

describe("status", () => {
  const base = { ...none, mandateRef: "M", amount: 1000, interval: 1, startDate: null, endDate: null, archived: false, noticeMonths: null, noticeTo: "term" as const, minTermUntil: null, autoRenewMonths: null };

  it("computes cost, next payment and a missing debit", () => {
    const s = contractStatus(base, [{ date: "2026-05-01", amount: -1000 }], "2026-06-05");
    expect(s).toMatchObject({ monthly: 1000, yearly: 12000, lastDate: "2026-05-01", nextDue: "2026-06-01", missing: false, priceChange: null });
    expect(contractStatus(base, [{ date: "2026-04-01", amount: -1000 }], "2026-06-05").missing).toBe(true);
    // Entered by hand: next payment from the start, never missing
    expect(contractStatus({ ...base, mandateRef: "", startDate: "2026-01-15" }, [], "2026-06-20")).toMatchObject({ nextDue: "2026-07-15", missing: false });
    // Entered by hand with a term: paid ahead until the term ends, then per renewal
    const ahead = { ...base, mandateRef: "", interval: 12, startDate: "2026-12-21", minTermUntil: "2028-12-21", autoRenewMonths: 12 };
    expect(contractStatus(ahead, [], "2026-12-22").nextDue).toBe("2028-12-21");
    expect(contractStatus(ahead, [], "2028-12-22").nextDue).toBe("2029-12-21");
    expect(contractStatus({ ...ahead, startDate: null }, [], "2026-12-22").nextDue).toBe("2028-12-21");
    // With conditions the term does not move the payments
    expect(contractStatus({ ...ahead, mandateRef: "M" }, [], "2027-01-05").nextDue).toBe("2027-12-21");
    // Cancelled: the year's cost only up to the end, the month's as today
    expect(contractStatus({ ...base, endDate: "2026-07-05" }, [], "2026-06-05")).toMatchObject({ monthly: 1000, yearly: Math.round((12000 * 30) / 365) });
    expect(contractStatus({ ...base, endDate: "2030-01-01" }, [], "2026-06-05").yearly).toBe(12000);
    // Cancelled: no payment for the time from the end on
    expect(contractStatus({ ...ahead, endDate: "2028-12-21" }, [], "2026-12-22").nextDue).toBeNull();
    expect(contractStatus({ ...ahead, endDate: "2029-01-31" }, [], "2026-12-22").nextDue).toBe("2028-12-21");
    expect(contractStatus({ ...base, interval: 3, amount: 3000 }, [], "2026-06-05")).toMatchObject({ monthly: 1000, yearly: 12000 });
    expect(contractStatus({ ...base, interval: 0 }, [{ date: "2026-05-01", amount: -500 }, { date: "2025-01-01", amount: -900 }], "2026-06-05")).toMatchObject({ yearly: 500, nextDue: null });
  });

  it("shows a price change once the new amount is booked twice (yearly: once)", () => {
    expect(contractStatus(base, [{ date: "2026-06-01", amount: -1100 }, { date: "2026-05-01", amount: -1000 }], "2026-06-05").priceChange).toBeNull();
    expect(contractStatus(base, [{ date: "2026-06-01", amount: -1100 }, { date: "2026-05-01", amount: -1100 }], "2026-06-05").priceChange).toEqual({ date: "2026-06-01", from: 1000, to: 1100 });
    expect(contractStatus({ ...base, interval: 12 }, [{ date: "2026-06-01", amount: -1100 }], "2026-06-05").priceChange).toEqual({ date: "2026-06-01", from: 1000, to: 1100 });
  });

  it("leaves a credit linked by hand out of next payment and price change", () => {
    const refunded = [{ date: "2026-06-08", amount: 1000 }, { date: "2026-06-01", amount: -1000 }];
    expect(contractStatus(base, refunded, "2026-06-10")).toMatchObject({ lastDate: "2026-06-01", nextDue: "2026-07-01", priceChange: null });
    expect(contractStatus({ ...base, interval: 12 }, refunded, "2026-06-10")).toMatchObject({ yearly: 1000, nextDue: "2027-06-01", priceChange: null });
    // A credit between two debits at the new amount does not hide the price change
    const raised = [{ date: "2026-06-01", amount: -1100 }, { date: "2026-05-08", amount: 1100 }, { date: "2026-05-01", amount: -1100 }];
    expect(contractStatus(base, raised, "2026-06-10").priceChange).toEqual({ date: "2026-06-01", from: 1000, to: 1100 });
    // An irregular contract costs what is left after the credit
    expect(contractStatus({ ...base, interval: 0 }, [{ date: "2026-06-08", amount: 200 }, { date: "2026-06-01", amount: -1000 }], "2026-06-10").yearly).toBe(800);
  });

  it("finds the cancellation deadline", () => {
    const c = { noticeMonths: 3, noticeTo: "term" as const, minTermUntil: "2026-12-31", autoRenewMonths: 12, startDate: null, endDate: null };
    expect(cancellation(c, "2026-08-15")).toEqual({ cancelBy: "2026-09-30", endsAt: "2026-12-31", deadline: true, soon: true });
    expect(cancellation(c, "2026-06-01")).toMatchObject({ cancelBy: "2026-09-30", soon: false });
    // Deadline missed: renewed by a year
    expect(cancellation(c, "2026-10-01")).toMatchObject({ cancelBy: "2027-09-30", endsAt: "2027-12-31" });
    // Monthly after the minimum term
    expect(cancellation({ ...c, autoRenewMonths: null, noticeMonths: 1 }, "2027-03-10")).toMatchObject({ cancelBy: "2027-03-31", endsAt: "2027-04-30" });
    expect(cancellation({ ...c, noticeTo: "month", minTermUntil: null, noticeMonths: 1 }, "2026-06-10")).toEqual({ cancelBy: "2026-06-10", endsAt: "2026-07-31", deadline: false, soon: false });
    expect(cancellation({ ...c, noticeTo: "any", minTermUntil: null, noticeMonths: 0 }, "2026-06-10")).toMatchObject({ endsAt: "2026-06-10", deadline: false });
    // Not started yet: never ends before the start
    const later = { ...c, noticeTo: "any" as const, minTermUntil: null, noticeMonths: 0, startDate: "2026-07-21" };
    expect(cancellation(later, "2026-06-10")).toEqual({ cancelBy: "2026-06-10", endsAt: "2026-07-21", deadline: false, soon: false });
    expect(cancellation({ ...later, noticeTo: "month" }, "2026-06-10")).toMatchObject({ endsAt: "2026-07-31" });
    expect(cancellation(later, "2026-08-01")).toMatchObject({ endsAt: "2026-08-01" });
    expect(cancellation({ ...c, noticeMonths: null }, "2026-06-10")).toBeNull();
    // Cancelled to the term's end: nothing left to cancel; a later end leaves the earlier one open
    expect(cancellation({ ...c, endDate: "2026-12-31" }, "2026-08-15")).toBeNull();
    expect(cancellation({ ...c, endDate: "2040-12-31" }, "2026-08-15")).toMatchObject({ endsAt: "2026-12-31" });
    expect(cancellation({ ...c, minTermUntil: null }, "2026-06-10")).toBeNull();
  });
});

describe("priceSteps", () => {
  const b = (date: string, amount: number) => ({ date, amount: -amount });
  it("finds raises and ignores single outliers", () => {
    expect(priceSteps([b("2026-03-01", 120), b("2026-01-01", 100), b("2026-02-01", 100), b("2026-04-01", 120), b("2026-05-01", 999), b("2026-06-01", 120)], 1)).toEqual([
      { fromDate: "2026-01-01", amount: 100 },
      { fromDate: "2026-03-01", amount: 120 },
    ]);
  });
  it("counts single yearly bookings and skips irregular contracts", () => {
    expect(priceSteps([b("2025-02-01", 50), b("2026-02-01", 60)], 12)).toEqual([
      { fromDate: "2025-02-01", amount: 50 },
      { fromDate: "2026-02-01", amount: 60 },
    ]);
    expect(priceSteps([b("2026-01-01", 10), b("2026-02-01", 10)], 0)).toEqual([]);
  });
  it("leaves credits out", () => {
    expect(priceSteps([b("2026-02-01", 50), b("2026-02-08", -50)], 12, 50)).toEqual([{ fromDate: "2026-02-01", amount: 50 }]);
    expect(priceSteps([b("2026-01-01", 10), b("2026-01-08", -10), b("2026-02-01", 10)], 1)).toEqual([{ fromDate: "2026-01-01", amount: 10 }]);
  });
  it("starts the current price at its latest booking, even a single one", () => {
    const rows = [b("2026-02-01", 100), b("2026-05-01", 100), b("2026-08-01", 100), b("2026-11-01", 110)];
    expect(priceSteps(rows, 3)).toEqual([{ fromDate: "2026-02-01", amount: 100 }]);
    expect(priceSteps(rows, 3, 110)).toEqual([
      { fromDate: "2026-02-01", amount: 100 },
      { fromDate: "2026-11-01", amount: 110 },
    ]);
    // A single outlier that is not the contract's price stays out
    expect(priceSteps([...rows.slice(0, 3), b("2026-11-01", 999)], 3, 100)).toEqual([{ fromDate: "2026-02-01", amount: 100 }]);
  });
});

describe("contractInputSchema", () => {
  it("refuses implausible years", () => {
    expect(contractInputSchema.safeParse({ name: "X", amount: 1, minTermUntil: "2027-01-17" }).success).toBe(true);
    expect(contractInputSchema.safeParse({ name: "X", amount: 1, minTermUntil: "0227-01-17" }).success).toBe(false);
  });
});

describe("matchBooking", () => {
  const sammel = (extra: Partial<ContractMatch>) => ({ ...none, mandateRef: "SAMMEL-1", ...extra });
  const b = booking("2026-03-01", -12500, "Muster Versicherung", `11-111 Hausrat / 22-222 Rente ${debit("SAMMEL-1")}`, {
    parts: [
      { id: "p1", amount: -4500, note: "11-111 Hausrat", transfer: false, categoryId: null, contractId: null },
      { id: "p2", amount: -8000, note: "22-222 Rente", transfer: false, categoryId: null, contractId: null },
    ],
  });
  it("links the parts whose note names a contract", () => {
    const found = matchBooking([{ id: "h", ...sammel({ purposeText: "11-111 hausrat" }) }], b);
    expect(found).toEqual({ contractId: null, parts: new Map([["p1", "h"], ["p2", null]]) });
  });
  it("checks the amount range against the part", () => {
    expect(matchBooking([{ id: "h", ...sammel({ purposeText: "11-111", amountMin: 10000, amountMax: null }) }], b).parts.get("p1")).toBeNull();
  });
  it("links the whole booking when no part matches (no purpose text)", () => {
    expect(matchBooking([{ id: "all", ...sammel({}) }], b)).toEqual({ contractId: "all", parts: new Map([["p1", null], ["p2", null]]) });
  });
});

describe("ending soon", () => {
  it("lists the running contracts that end within 60 days, the earliest first", () => {
    const c = (name: string, endDate: string | null, archived = false) => ({ name, endDate, archived });
    const list = [c("open", null), c("late", "2026-08-04"), c("edge", "2026-08-03"), c("next", "2026-06-05"), c("today", "2026-06-04"), c("archived", "2026-06-10", true)];
    expect(endingSoon(list, "2026-06-04").map((x) => x.name)).toEqual(["next", "edge"]);
  });
});

describe("planned prices", () => {
  const c = { ...none, mandateRef: "M-1", amount: 1999, interval: 1, startDate: null, endDate: null, archived: false, noticeMonths: null, noticeTo: "term" as const, minTermUntil: null, autoRenewMonths: null };
  const bookings = [{ date: "2026-06-01", amount: -1999 }, { date: "2026-05-01", amount: -1999 }];
  it("shows a price planned for later and counts it into the next twelve months", () => {
    const prices = [{ fromDate: "2025-12-01", amount: 1999 }, { fromDate: "2026-12-01", amount: 3999 }];
    const s = contractStatus(c, bookings, "2026-06-10", prices);
    expect(s.upcomingPrice).toEqual({ date: "2026-12-01", from: 1999, to: 3999, soon: false });
    expect(s.monthly).toBe(1999);
    // 174 of 365 days at the old price, the rest at the new one
    expect(s.yearly).toBe(Math.round((1999 * (174 / 365) + 3999 * (191 / 365)) * 12));
    // Ends 200 days on: 26 of them at the new price; before the new price: none
    expect(contractStatus({ ...c, endDate: "2026-12-27" }, bookings, "2026-06-10", prices).yearly).toBe(Math.round((1999 * (174 / 365) + 3999 * (26 / 365)) * 12));
    expect(contractStatus({ ...c, endDate: "2026-09-18" }, bookings, "2026-06-10", prices).yearly).toBe(Math.round(1999 * (100 / 365) * 12));
    expect(contractStatus(c, bookings, "2026-10-15", prices).upcomingPrice?.soon).toBe(true);
  });
  it("takes a debit at the planned price as no surprise", () => {
    const early = [{ date: "2026-06-01", amount: -3999 }, { date: "2026-05-01", amount: -3999 }];
    expect(contractStatus(c, early, "2026-06-10", [{ fromDate: "2026-07-01", amount: 3999 }]).priceChange).toBeNull();
    expect(contractStatus(c, early, "2026-06-10", []).priceChange).toEqual({ date: "2026-06-01", from: 1999, to: 3999 });
  });
  it("finds the price of a day and widens an amount range", () => {
    const prices = [{ fromDate: "2025-01-01", amount: 100 }, { fromDate: "2026-07-01", amount: 200 }];
    expect(priceOn(prices, "2026-06-30")?.amount).toBe(100);
    expect(priceOn(prices, "2026-07-01")?.amount).toBe(200);
    expect(priceOn(prices, "2024-12-31")).toBeNull();
    expect(upcomingPrice(prices, "2026-06-10", 100)?.fromDate).toBe("2026-07-01");
    expect(upcomingPrice(prices, "2026-06-10", 200)).toBeUndefined();
    expect(widenRange({ amountMin: 1599, amountMax: 2399 }, 3999)).toEqual({ amountMin: 1599, amountMax: 4799 });
    expect(widenRange({ amountMin: null, amountMax: null }, 3999)).toEqual({ amountMin: null, amountMax: null });
  });
});

describe("suggestionFromBooking", () => {
  const base = { id: "b1", date: "2026-10-30", accountId: "acc", categoryId: "cat" };
  it("drafts a monthly contract by mandate and creditor", () => {
    const s = suggestionFromBooking({ ...base, amount: -4754, counterparty: "Muster Netz GmbH", purpose: "Rechnung 1 EREF: X MREF: NETZ-1 CRED: DE00ZZZ00000000009" });
    expect(s).toMatchObject({ name: "Muster Netz GmbH", provider: "Muster Netz GmbH", interval: 1, amount: 4754, mandateRef: "NETZ-1", creditorId: "DE00ZZZ00000000009", amountMin: null, amountMax: null, categoryId: "cat", accountId: "acc", bookingIds: ["b1"], key: "" });
  });
  it("adds an amount range without a mandate, and skips income", () => {
    expect(suggestionFromBooking({ ...base, amount: -1000, counterparty: "Muster Verein", purpose: "Beitrag" })).toMatchObject({ counterpartyText: "muster verein", amountMin: 800, amountMax: 1200 });
    expect(suggestionFromBooking({ ...base, amount: 1000, counterparty: "Muster Verein", purpose: "Beitrag" })).toBeNull();
  });
});

describe("prices and debits", () => {
  const debits = [
    { date: "2026-05-04", amount: -2000 },
    { date: "2026-06-03", amount: -2500 },
  ];
  it("moves a price to the debit within half an interval, not further", () => {
    const prices = [
      { id: "a", fromDate: "2026-05-04", amount: 2000 },
      { id: "b", fromDate: "2026-06-01", amount: 2500 },
      { id: "c", fromDate: "2026-07-01", amount: 2500 },
    ];
    expect(settledPrices(prices, debits, 1)).toEqual([{ id: "b", fromDate: "2026-06-03" }]);
    expect(settledPrices(prices, debits, 0)).toEqual([]);
  });
  it("replaces only unconfirmed prices near the debit and names the source", () => {
    const prices = [
      { id: "a", fromDate: "2026-05-04", amount: 2000 },
      { id: "b", fromDate: "2026-06-10", amount: 2400 },
    ];
    expect(replacedByDebit(prices, debits, 1, "2026-06-03").map((p) => p.id)).toEqual(["b"]);
    expect(priceSource(prices[0]!, debits, "2026-06-05")).toBe("booking");
    expect(priceSource(prices[1]!, debits, "2026-06-05")).toBe("planned");
    expect(priceSource(prices[1]!, debits, "2026-06-20")).toBe("manual");
  });
});
