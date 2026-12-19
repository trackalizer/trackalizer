import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { ContractDto, PensionClaimDto, PensionImportDto, PensionsDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

// Only the columns the import reads, with invented claims
const header = "Unternehmensbezeichnung;Aktenzeichen / Ordnungsbegriff;Produktart;Produktbezeichnung;Leistungsbeginn Rente;Stichtag Wertangaben;Garantiert erreichte Rente;Prognostiziert erreichbare Rente;Stand Kapital;Steuerpflicht";
const csv = (...rows: string[]) => [header, ...rows].join("\r\n");
const statutory = (asOf: string, reached: string) => `Muster Rentenkasse;A 1;Gesetzliche Rentenversicherung;Regelaltersrente;01.05.2060;${asOf};${reached};2.000,00;;Ja`;
const priv = (asOf: string) => `Beispiel Leben AG;12-345678-9;Private Rentenversicherung;MUSTERRENTE;01.04.2058;${asOf};10,00;150,00;3.000,00;Ja`;

describe("pensions", () => {
  let send: (method: string, path: string, body?: unknown) => Promise<Response>;
  let other: (method: string, path: string, body?: unknown) => Promise<Response>;
  const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;

  beforeEach(async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env);
    const auth = (path: string, body: unknown) =>
      app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://track.example.org" }, body: JSON.stringify(body) });
    const client = (res: Response) => {
      const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
      return async (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    };
    send = client(await auth("/api/auth/sign-up/email", { email: "me@example.com", password: "a-very-secure-password", name: "Me", setupCode: "test-setup-code-0001" }));
    await send("POST", "/api/auth/admin/create-user", { email: "other@example.com", password: "another-secure-password", name: "Other" });
    other = client(await auth("/api/auth/sign-in/email", { email: "other@example.com", password: "another-secure-password" }));
  });

  it("imports the export after a dry run, adds new reference dates and skips known ones", async () => {
    const file = csv(statutory("31.12.2025", "1.000,00"), priv("01.04.2026"));
    const dry = await json<PensionImportDto>(send("POST", "/api/budget/pensions/import", { csv: file }));
    expect(dry).toEqual({
      dryRun: true,
      skipped: 0,
      rows: [
        { provider: "Muster Rentenkasse", product: "Regelaltersrente", reference: "A 1", asOf: "2025-12-31", status: "new" },
        { provider: "Beispiel Leben AG", product: "MUSTERRENTE", reference: "12-345678-9", asOf: "2026-04-01", status: "new" },
      ],
    });
    expect((await json<PensionsDto>(send("GET", "/api/budget/pensions"))).claims).toEqual([]);

    await send("POST", "/api/budget/pensions/import", { csv: file, dryRun: false });
    let list = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(list.claims.map((c) => [c.pillar, c.provider, c.values.length])).toEqual([
      ["statutory", "Muster Rentenkasse", 1],
      ["private", "Beispiel Leben AG", 1],
    ]);
    expect(list.claims[1]!.values[0]).toMatchObject({ asOf: "2026-04-01", pensionGuaranteedReached: 1000, pensionProjectedReachable: 15000, currentCapital: 300000, lumpSumGuaranteedReached: null });
    expect(list.claims[1]!.flags).toMatchObject({ tax: true });
    expect(list.totals.pension).toEqual({ guaranteedReached: 101000, projectedReached: 0, guaranteedReachable: 0, projectedReachable: 215000 });

    // A year later: the statutory claim has a new date (the reference spelled otherwise), the private one is known
    const next = await json<PensionImportDto>(send("POST", "/api/budget/pensions/import", { csv: csv(statutory("31.12.2026", "1.100,00").replace("A 1", "A1"), priv("01.04.2026")), dryRun: false }));
    expect(next.rows.map((r) => r.status)).toEqual(["update", "known"]);
    list = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(list.claims[0]!.values.map((v) => [v.asOf, v.pensionGuaranteedReached])).toEqual([
      ["2026-12-31", 110000],
      ["2025-12-31", 100000],
    ]);
    expect(list.totals.pension.guaranteedReached).toBe(111000);

    // Another user sees none of it; another file is refused
    expect((await json<PensionsDto>(other("GET", "/api/budget/pensions"))).claims).toEqual([]);
    const wrong = await send("POST", "/api/budget/pensions/import", { csv: "Datum;Betrag\n01.01.2026;5,00" });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: "pension_csv_unknown" });
  });

  it("suggests the contract under the same number and links it", async () => {
    const created = await json<ContractDto>(send("POST", "/api/budget/contracts", { name: "Rentenversicherung", kind: "insurance", amount: 12000, interval: 3, contractNumber: "12345678-9" }));
    await send("POST", "/api/budget/pensions/import", { csv: csv(priv("01.04.2026")), dryRun: false });
    let claim = (await json<PensionsDto>(send("GET", "/api/budget/pensions"))).claims[0]!;
    expect(claim.suggestedContract).toEqual({ id: created.id, name: "Rentenversicherung" });
    expect(claim.contract).toBeNull();

    const { id, values: _, contract: __, suggestedContract: ___, flags: ____, ...fields } = claim;
    claim = await json<PensionClaimDto>(send("PUT", `/api/budget/pensions/${id}`, { ...fields, contractId: created.id }));
    expect(claim.contract).toEqual({ id: created.id, name: "Rentenversicherung", monthly: 4000 });
    expect(claim.suggestedContract).toBeNull();
    // Another user's contract or claim stays out of reach
    expect((await other("PUT", `/api/budget/pensions/${id}`, { ...fields, contractId: created.id })).status).toBe(404);
  });

  it("sets the pension against today's fixed costs without the linked contributions", async () => {
    const pension = await json<ContractDto>(send("POST", "/api/budget/contracts", { name: "Rentenversicherung", kind: "insurance", amount: 12000, interval: 3, contractNumber: "12345678-9" }));
    await send("POST", "/api/budget/contracts", { name: "Miete", kind: "housing", amount: 90000 });
    await send("POST", "/api/budget/pensions/import", { csv: csv(statutory("01.06.2026", "500,00"), priv("01.04.2026")), dryRun: false });
    let data = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(data.coverage).toMatchObject({ fixedCosts: 94000, contributions: 0, expenses: null, expenseMonths: 0 });
    // Paid into until the start: today's money is below the nominal projection
    expect(data.coverage.projectedToday).toBeGreaterThan(0);
    expect(data.coverage.projectedToday).toBeLessThan(data.totals.pension.projectedReachable);

    const { id, values: _, contract: __, suggestedContract: ___, flags: ____, ...fields } = data.claims.find((c) => c.pillar === "private")!;
    const saved = await json<PensionClaimDto>(send("PUT", `/api/budget/pensions/${id}`, { ...fields, contractId: pension.id, paperlessQuery: "tag:rente" }));
    expect(saved.paperlessQuery).toBe("tag:rente");
    data = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(data.coverage).toMatchObject({ fixedCosts: 90000, contributions: 4000 });
    expect(data.coverage.retirement).toMatchObject({ from: "2058-04-01", fixedCosts: 90000, changes: [] });

    // In retirement: a loan ending before the first pension drops out, the rent is entered lower
    const loan = await json<ContractDto>(send("POST", "/api/budget/contracts", { name: "Autokredit", kind: "loan", amount: 30000, endDate: "2040-12-31" }));
    const rent = (await json<{ contracts: ContractDto[] }>(send("GET", "/api/budget/contracts"))).contracts.find((c) => c.name === "Miete")!;
    const { id: rentId, prices: _p, bookings: _b, bookingCount: _c, status: _s, ...rentFields } = rent;
    expect((await send("PUT", `/api/budget/contracts/${rentId}`, { ...rentFields, retirementMonthly: 60000 })).status).toBe(200);
    data = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(data.coverage.fixedCosts).toBe(120000);
    expect(data.coverage.retirement.fixedCosts).toBe(60000);
    expect(data.coverage.retirement.changes).toEqual(
      expect.arrayContaining([
        { id: loan.id, name: "Autokredit", endDate: "2040-12-31", today: 30000, retirement: 0 },
        { id: rentId, name: "Miete", endDate: null, today: 90000, retirement: 60000 },
      ]),
    );
  });

  it("takes the expected deductions off the compared pensions, per pillar where set", async () => {
    await send("POST", "/api/budget/pensions/import", { csv: csv(statutory("01.06.2026", "500,00"), priv("01.04.2026")), dryRun: false });
    let data = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(data.coverage.net).toBeNull();
    const gross = (pillar: string) => data.claims.find((c) => c.pillar === pillar)!.values[0]!.pensionGuaranteedReachable ?? 0;

    const saved = await send("PUT", "/api/budget/pensions/deductions", { healthInsurance: "private", rate: 20, pillars: { statutory: null, occupational: null, private: 10 } });
    expect(saved.status).toBe(200);
    data = await json<PensionsDto>(send("GET", "/api/budget/pensions"));
    expect(data.coverage.deductions).toEqual({ healthInsurance: "private", rate: 20, pillars: { statutory: null, occupational: null, private: 10 } });
    expect(data.coverage.net!.guaranteedReachable).toBe(Math.round(gross("statutory") * 0.8) + Math.round(gross("private") * 0.9));
    expect(data.coverage.net!.projectedToday).toBeLessThan(data.coverage.projectedToday);
    expect((await send("PUT", "/api/budget/pensions/deductions", { rate: 120 })).status).toBe(400);
  });

  it("keeps a claim entered by hand with value sets per date", async () => {
    const created = await send("POST", "/api/budget/pensions", { provider: "Versorgungswerk Muster", pillar: "statutory", pensionStart: "2059-01-01" });
    expect(created.status).toBe(201);
    const claim = await json<PensionClaimDto>(Promise.resolve(created));
    await send("POST", `/api/budget/pensions/${claim.id}/values`, { asOf: "2026-01-01", pensionGuaranteedReached: 50000 });
    const changed = await json<PensionClaimDto>(send("POST", `/api/budget/pensions/${claim.id}/values`, { asOf: "2026-01-01", pensionGuaranteedReached: 52000, currentCapital: 100 }));
    expect(changed.values).toHaveLength(1);
    expect(changed.values[0]).toMatchObject({ pensionGuaranteedReached: 52000, currentCapital: 100, pensionProjectedReachable: null });
    const left = await json<PensionClaimDto>(send("DELETE", `/api/budget/pensions/${claim.id}/values/${changed.values[0]!.id}`));
    expect(left.values).toEqual([]);
    expect((await other("DELETE", `/api/budget/pensions/${claim.id}`)).status).toBe(404);
    expect((await send("DELETE", `/api/budget/pensions/${claim.id}`)).status).toBe(204);
  });
});
