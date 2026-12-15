import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { budgetBooking, budgetImport, createDb, runMigrations } from "@trackalizer/db";
import { eq, like } from "drizzle-orm";
import type { BankStatementImportDto, BankStatementReadDto, BankStatementsDto, BudgetAccountDto, BudgetImportDto, PaperlessDocumentDto, PaperlessDocumentsDto, PaperlessSettingsDto, PortfolioDto, PortfolioStatementSyncDto, PortfolioTaxesDto, PortfolioTxDto } from "@trackalizer/shared";
import { describe, expect, it, vi } from "vitest";
import type { AnthropicFactory } from "./ai.ts";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

// Host names of the fake Paperless resolve to a documentation address (no DNS in tests)
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

const TOKEN = "paperless-token-0123456789";
const TEXT = "DKB AG Ertragsgutschrift ISIN IE00BKX55T58 Ausschüttung 35,10 EUR Kapitalertragsteuer 0,00 EUR";

const DEPOT = "512345678";
const head = (number: string) => `Depotnummer ${DEPOT}\nAbrechnungsnr. ${number}\n`;
/** A tax-effective fund merger, titled differently. */
const MERGER = {
  id: 25,
  title: "Kapitalmaßnahme Umbuchung",
  created: "2025-06-02",
  content:
    `Depotnummer ${DEPOT}\nBelegnummer 60000001\nSteuerwirksame Fondsverschmelzung\nIhren Depotbestand haben wir mit Valuta 02.06.2025 umgebucht:\n` +
    "Ausbuchung\nStück 10,0000- OLD FUND LU1931974692 (A2PBLJ)\nEinbuchung\nStück 10,0000 NEW FUND IE000QIF5N15 (ETF211)\nVeräußerung infolge Kapitalmaßnahme Kurswert 300,00 EUR\n",
};
const STATEMENTS = [
  {
    id: 21,
    title: "2026-01-15_Ertragsabrechnung_WKN_A12CX1",
    content:
      head("60000000001") +
      "Vorabpauschale Investmentfonds\nStück 10,0000 VANG.FTSE DEVELOP.WORLD U.ETF IE00BKX55T58 (A12CX1)\nZahlbarkeitstag 02.01.2026\n" +
      "Steuerpflichtige Vorabpauschale 10,00+ EUR\nKapitalertragsteuerpfl. Ertrag nach Teilfreistellung 7,00+ EUR\nVerrechneter Sparer-Pauschbetrag 7,00 - EUR\n" +
      "Verrechnungstöpfe 2026\nVorher 0,00 0,00 561,00 0,00 0,00\nNachher 0,00 0,00 554,00 0,00 0,00\n",
    created: "2026-01-14",
    correspondent: null,
    document_type: null,
    tags: [],
  },
  {
    id: 22,
    title: "2026-09-30_Ertragsabrechnung_WKN_A12CX1",
    content:
      head("70000000002") +
      "Ausschüttung Investmentfonds\nStück 10,0000 VANG.FTSE DEVELOP.WORLD U.ETF IE00BKX55T58 (A12CX1)\nZahlbarkeitstag 30.09.2026\n" +
      "Ausschüttung 50,00+ EUR\nKapitalertragsteuerpfl. Ertrag nach Teilfreistellung 35,00 EUR\nBerechnungsgrundlage für die Kapitalertragsteuer 35,00 EUR\n" +
      "Kapitalertragsteuer 25 % auf 35,00 EUR 8,75- EUR\nSolidaritätszuschlag 5,5 % auf 8,75 EUR 0,48- EUR\nAusmachender Betrag 40,77+ EUR\n" +
      "Verrechnungstöpfe 2026\nVorher 0,00 0,00 0,00 0,00 0,00\nNachher 0,00 0,00 0,00 0,00 35,00\n",
    created: "2026-09-30",
    correspondent: null,
    document_type: null,
    tags: [],
  },
  { id: 23, title: "Ertragsabrechnung of another depot", content: "Depotnummer 999\nAbrechnungsnr. 1\nAusschüttung Investmentfonds\nStück 1 X IE00BKX55T58\nZahlbarkeitstag 01.03.2026\nAusschüttung 1,00+ EUR\n", created: "2026-03-01", correspondent: null, document_type: null, tags: [] },
];

/** Fake Paperless-ngx: records the calls and answers like its REST API. */
function fakePaperless(calls: URL[]) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url);
    if (new Headers(init?.headers).get("authorization") !== `Token ${TOKEN}`) return Response.json({ detail: "Invalid token." }, { status: 401 });
    const doc = { id: 7, title: "Ertragsabrechnung Vanguard", content: TEXT, created: "2026-10-01T00:00:00+02:00", added: "2026-10-02T08:00:00Z", correspondent: 1, document_type: 2, tags: [3], original_file_name: "dkb.pdf" };
    const statement = { id: 31, title: "Kontoauszug 012/2023", content: "Kontoauszug Nummer 012 / 2023\nKontonummer 12345678 / IBAN DE12 1203 0000 0012 3456 78", created: "2023-12-29", correspondent: null, document_type: null, tags: [] };
    if (url.pathname === "/api/documents/" && url.searchParams.get("content__icontains") === "12345678") {
      const other = { ...statement, id: 33, title: "Kontoauszug other", content: `Kontoauszug Nummer 001 / 2023\nKontonummer 99999999\n${"Buchung\n".repeat(80)}IBAN: DE12120300000012345678` };
      return Response.json({ count: 3, next: null, results: [statement, other, { ...STATEMENTS[0], content: `${STATEMENTS[0]!.content} Konto 12345678` }] });
    }
    // 32: the same statement filed twice; 33: another account's statement
    const docs: Record<string, typeof statement> = {
      "31": statement,
      "32": { ...statement, id: 32 },
      // Another account's statement with a transfer to this one further down
      "33": { ...statement, id: 33, title: "Kontoauszug other", content: `Kontoauszug Nummer 001 / 2023\nKontonummer 99999999 / IBAN DE99 1203 0000 0099 9999 99\n${"Buchung\n".repeat(80)}Dauerauftrag Me Myself IBAN: DE12120300000012345678` },
    };
    const single = /^\/api\/documents\/(3[123])\/(download\/)?$/.exec(url.pathname);
    if (single) return single[2] ? new Response(Buffer.from("%PDF-1.4 statement"), { headers: { "content-type": "application/pdf" } }) : Response.json(docs[single[1]!]);
    switch (url.pathname) {
      case "/api/documents/":
        if (url.searchParams.get("title__icontains") === "Ertragsabrechnung") return Response.json({ count: STATEMENTS.length, next: null, results: STATEMENTS });
        if (url.searchParams.get("content__icontains") === "Steuerwirksame Fondsverschmelzung") return Response.json({ count: 1, next: null, results: [MERGER] });
        return Response.json({ count: 1, results: [doc] });
      case "/api/documents/7/":
        return Response.json(doc);
      case "/api/correspondents/":
        return Response.json({ results: [{ id: 1, name: "DKB" }] });
      case "/api/document_types/":
        return Response.json({ results: [{ id: 2, name: "Abrechnung" }] });
      case "/api/tags/":
        return Response.json({ results: [{ id: 3, name: "Depot" }] });
    }
    return Response.json({ detail: "Not found." }, { status: 404 });
  }) as typeof fetch;
}

describe("paperless", () => {
  it("keeps the token write-only and reads documents with their OCR text", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const calls: URL[] = [];
    const { app } = createApp(db, env, { paperlessFetch: fakePaperless(calls) });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "paper@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;

    expect(await json(send("GET", "/api/paperless/settings"))).toEqual({ url: null, hasToken: false, tokenHint: null, tag: null });
    const notSet = await send("GET", "/api/paperless/documents");
    expect(notSet.status).toBe(409);
    expect(await notSet.json()).toEqual({ error: "paperless_not_configured" });

    // A trailing /api/ is dropped; the token is never sent back
    const saved = await json<PaperlessSettingsDto>(send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org/api/", token: TOKEN }));
    expect(saved).toEqual({ url: "https://paperless.example.org", hasToken: true, tokenHint: "…6789", tag: null });
    expect(JSON.stringify(db.$client.prepare("select value from user_setting where key = 'paperless'").get())).not.toContain(TOKEN);
    expect(await json(send("POST", "/api/paperless/test"))).toEqual({ documents: 1 });

    const list = await json<PaperlessDocumentsDto>(send("GET", "/api/paperless/documents?correspondent=DKB&from=2026-01-01&to=2026-12-31&contentChars=20"));
    expect(list.documents[0]).toEqual({
      id: 7,
      title: "Ertragsabrechnung Vanguard",
      created: "2026-10-01",
      added: "2026-10-02T08:00:00Z",
      correspondent: "DKB",
      documentType: "Abrechnung",
      tags: ["Depot"],
      originalFileName: "dkb.pdf",
      content: TEXT.slice(0, 20),
      truncated: true,
    });
    const query = calls.find((u) => u.pathname === "/api/documents/" && u.searchParams.has("correspondent__name__icontains"))!;
    expect(Object.fromEntries(query.searchParams)).toMatchObject({ correspondent__name__icontains: "DKB", created__gte: "2026-01-01", created__lt: "2027-01-01", ordering: "-created" });
    expect((await json<PaperlessDocumentDto>(send("GET", "/api/paperless/documents/7"))).content).toBe(TEXT);
    expect((await send("GET", "/api/paperless/documents/8")).status).toBe(404);

    // A release tag limits every query to its documents; an unknown one is reported
    expect(await json(send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", tag: "depot" }))).toMatchObject({ tag: "depot", hasToken: true });
    calls.length = 0;
    await send("GET", "/api/paperless/documents?q=Vanguard");
    expect(calls.find((u) => u.pathname === "/api/documents/")!.searchParams.get("tags__id__all")).toBe("3");
    expect((await send("GET", "/api/paperless/documents/7")).status).toBe(200);
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", tag: "Nope" });
    const unknown = await send("POST", "/api/paperless/test");
    expect([unknown.status, await unknown.json()]).toEqual([409, { error: "paperless_tag_not_found" }]);
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", tag: null });

    // Saving without a token keeps it; a wrong token is reported
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org" });
    expect(await json(send("GET", "/api/paperless/settings"))).toMatchObject({ hasToken: true });
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", token: "wrong-token-123456" });
    const wrong = await send("POST", "/api/paperless/test");
    expect([wrong.status, await wrong.json()]).toEqual([502, { error: "paperless_invalid_token" }]);
    expect((await send("PUT", "/api/paperless/settings", { url: "ftp://x", token: null })).status).toBe(400);
  });

  it("sends the token only to its own host when Paperless redirects", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const calls: URL[] = [];
    const tokens: string[] = [];
    let redirected = false;
    const redirecting = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      tokens.push(`${url.host} ${new Headers(init?.headers).get("authorization")}`);
      if (url.host === "paperless.example.org" && !redirected) {
        redirected = true;
        return new Response(null, { status: 302, headers: { location: `https://files.example.net${url.pathname}${url.search}` } });
      }
      return fakePaperless(calls)(input, init);
    }) as typeof fetch;
    const { app } = createApp(db, env, { paperlessFetch: redirecting });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "paper@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    await app.request("/api/paperless/settings", { method: "PUT", headers, body: JSON.stringify({ url: "https://paperless.example.org", token: TOKEN }) });
    await app.request("/api/paperless/test", { method: "POST", headers });
    expect(tokens.slice(0, 2)).toEqual([`paperless.example.org Token ${TOKEN}`, "files.example.net null"]);
  });

  it("keeps the token only for the address it was entered for", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const calls: URL[] = [];
    const tokens: string[] = [];
    const recording = (async (input: string | URL | Request, init?: RequestInit) => {
      tokens.push(`${new URL(String(input)).host} ${new Headers(init?.headers).get("authorization")}`);
      return fakePaperless(calls)(input, init);
    }) as typeof fetch;
    const { app } = createApp(db, env, { paperlessFetch: recording });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "paper@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", token: TOKEN });
    // Another host without a new token: refused, the stored setting stays
    const moved = await send("PUT", "/api/paperless/settings", { url: "https://other.example.net" });
    expect([moved.status, await moved.json()]).toEqual([400, { error: "paperless_token_required" }]);
    expect(await (await send("GET", "/api/paperless/settings")).json()).toMatchObject({ url: "https://paperless.example.org", hasToken: true });
    await send("POST", "/api/paperless/test");
    expect(tokens.every((t) => t.startsWith("paperless.example.org "))).toBe(true);
    // Same address with a path, or only a new tag: the token stays
    expect((await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org/archiv", tag: "depot" })).status).toBe(200);
    expect(await (await send("GET", "/api/paperless/settings")).json()).toMatchObject({ hasToken: true, tag: "depot" });
    // Another host with its own token is fine; removing the token too
    expect((await send("PUT", "/api/paperless/settings", { url: "https://other.example.net", token: "other-token-0123456789" })).status).toBe(200);
    expect(await (await send("PUT", "/api/paperless/settings", { url: "https://other.example.net", token: null })).json()).toMatchObject({ hasToken: false });
  });

  it("lets only admins reach Paperless at a local address", async () => {
    // A local listener standing in for a service in the home network
    const seen: string[] = [];
    const server = createServer((req, res) => {
      seen.push(req.url ?? "");
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ count: 7, next: null, results: [] }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const db = createDb(":memory:");
      runMigrations(db);
      const { app } = createApp(db, env);
      const auth = (path: string, body: unknown, cookie?: string) =>
        app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://track.example.org", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
      const cookieOf = (r: Response) => r.headers.get("set-cookie")!.split(";")[0]!;
      const admin = cookieOf(await auth("/api/auth/sign-up/email", { email: "admin@example.com", password: "a-very-secure-password", name: "Admin", setupCode: "test-setup-code-0001" }));
      await auth("/api/auth/admin/create-user", { email: "user@example.com", password: "another-secure-password", name: "User" }, admin);
      const user = cookieOf(await auth("/api/auth/sign-in/email", { email: "user@example.com", password: "another-secure-password" }));
      const send = (cookie: string, method: string, path: string, body?: unknown) =>
        app.request(path, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

      // Query, fragment and user info cannot end up in the address
      for (const url of [`${local}/x?x=`, `${local}/x#`, `http://me@127.0.0.1:1`]) {
        expect((await send(user, "PUT", "/api/paperless/settings", { url, token: TOKEN })).status, url).toBe(400);
      }
      // An account without admin rights: public addresses only, nothing is sent
      for (const url of [local, `http://0.0.0.0:${new URL(local).port}`, `http://[::ffff:7f00:1]:${new URL(local).port}`]) {
        expect((await send(user, "PUT", "/api/paperless/settings", { url, token: TOKEN })).status, url).toBe(200);
        const refused = await send(user, "POST", "/api/paperless/test");
        expect([refused.status, await refused.json()], url).toEqual([422, { error: "paperless_address_not_allowed" }]);
      }
      expect(seen).toEqual([]);
      // Link-local addresses (cloud metadata) are refused for admins too
      await send(admin, "PUT", "/api/paperless/settings", { url: "http://169.254.169.254", token: TOKEN });
      expect(await (await send(admin, "POST", "/api/paperless/test")).json()).toEqual({ error: "paperless_address_not_allowed" });
      // The admin may use the home network
      await send(admin, "PUT", "/api/paperless/settings", { url: local, token: TOKEN });
      expect(await (await send(admin, "POST", "/api/paperless/test")).json()).toEqual({ documents: 7 });
      expect(seen).toEqual(["/api/documents/?page_size=1&fields=id"]);
    } finally {
      server.close();
    }
  });

  it("reads the DKB income statements into the depot's taxes", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const { app } = createApp(db, env, { paperlessFetch: fakePaperless([]) });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "paper@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;

    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const depot = await json<PortfolioDto>(send("POST", "/api/budget/portfolios", { name: "DKB", broker: "dkb", accountNumber: DEPOT }));
    await send("POST", "/api/budget/bookings", {
      accountId: giro.id,
      date: "2026-09-08",
      amount: -100000,
      counterparty: "DKB AG",
      purpose: `Depot 0${DEPOT} Wertp.Abrechn. 05.09.2026 0001 WKN A12CX1 Gesch.Art KV VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58 Preis 100,00000000 EUR Stück 10,0000`,
    });
    await send("POST", "/api/budget/bookings", {
      accountId: giro.id,
      date: "2026-10-01",
      amount: 4077,
      counterparty: "DKB AG",
      purpose: `Depot 0${DEPOT} Wertpapierertrag 30.09.2026 000070000000002 WKN A12CX1 VANG.FTSE DEV.W.U.ETF DLD ISIN IE00BKX55T58`,
    });
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", token: TOKEN });
    await send("PUT", `/api/budget/portfolios/${depot.id}/exemptions/2026`, { amount: 56_100, used: null });

    expect(await json<PortfolioStatementSyncDto>(send("POST", "/api/paperless/statements/sync"))).toEqual({ documents: 4, saved: 3, otherDepot: 1, unreadable: 0 });
    // Again: the same statements are updated, not doubled
    expect(await json<PortfolioStatementSyncDto>(send("POST", "/api/paperless/statements/sync"))).toMatchObject({ saved: 3 });

    // The giro credit gets its tax from the statement with the same number
    const txs = await json<PortfolioTxDto[]>(send("GET", `/api/budget/portfolios/${depot.id}/transactions`));
    expect(txs.find((t) => t.type === "dividend")).toMatchObject({ amount: 4077, tax: 923 });
    // The merger: the old fund sold and the new one bought at the tax value
    expect(txs.filter((t) => t.date === "2025-06-02").map((t) => [t.type, t.isin, t.shares, t.amount]).sort((a, b) => String(b[0]).localeCompare(String(a[0])))).toEqual([
      ["sell", "LU1931974692", -10_000_000, 30000],
      ["buy", "IE000QIF5N15", 10_000_000, -30000],
    ]);

    const t = await json<PortfolioTaxesDto>(send("GET", "/api/budget/portfolios/taxes?year=2026"));
    const d = t.depots[0]!;
    // Gross 50 € (40,77 + 9,23 tax), a fund: 70 %
    expect(d).toMatchObject({ dividends: 3500, taxPaid: 923, usedStatement: { used: 56_100, date: "2026-09-30" } });
    expect(d.advance.statement).toEqual({ gross: 1000, taxable: 700, tax: 0 });
    expect(d.income).toBe(3500 + 700);
    expect(d.statements.map((x) => [x.kind, x.date, x.tax])).toEqual([["advance", "2026-01-02", 0], ["distribution", "2026-09-30", 923]]);
  });

  it("fills in an account's older bookings from its statements, read by the AI", async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    let reply: unknown = null;
    const pdfs: string[] = [];
    const anthropic: AnthropicFactory = () =>
      ({
        beta: {
          messages: {
            parse: async (params: { messages: { content: { type: string; source?: { data: string } }[] }[] }) => {
              pdfs.push(params.messages[0]!.content.find((b) => b.type === "document")?.source?.data ?? "");
              return { stop_reason: "end_turn", parsed_output: reply };
            },
          },
        },
      }) as unknown as ReturnType<AnthropicFactory>;
    const { app } = createApp(db, env, { paperlessFetch: fakePaperless([]), anthropic });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://track.example.org" },
      body: JSON.stringify({ email: "paper@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
    const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
    await send("PUT", "/api/paperless/settings", { url: "https://paperless.example.org", token: TOKEN });
    await send("PUT", "/api/ai/settings", { enabled: true, provider: "anthropic", model: "claude-opus-5-5", effort: "medium", promptCaching: false, refusalFallback: false, apiKey: "sk-ant-test-key-1234" });

    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro", iban: "DE12120300000012345678", openingBalance: 300_000 }));
    // The first booking of the CSV import: older ones are missing
    await send("POST", "/api/budget/bookings", { accountId: giro.id, date: "2024-01-08", amount: -1000, counterparty: "Shop", purpose: "Card" });

    // Another own account; a booking to it names the account holder
    const savings = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Savings", iban: "DE55120300000087654321" }));
    db.insert(budgetBooking).values({ accountId: savings.id, date: "2024-02-01", amount: 500, counterparty: "Me Myself", counterpartyIban: giro.iban, purpose: "Transfer", transfer: true }).run();

    const list = await json<BankStatementsDto>(send("GET", `/api/paperless/bank-statements/${giro.id}`));
    expect(list).toEqual({ before: "2024-01-08", accountNumber: "12345678", documents: [{ documentId: 31, title: "Kontoauszug 012/2023", created: "2023-12-29", imported: false }] });

    const statement = {
      readable: true,
      iban: "DE12 1203 0000 0012 3456 78",
      openingBalance: 2900,
      closingBalance: 3000,
      bookings: [
        { date: "2023-12-05", amount: -50, counterparty: "", counterpartyIban: "", purpose: "Wertpapierabrechnung Depot 0512345678" },
        { date: "2023-12-11", amount: 150, counterparty: "Me Myself", counterpartyIban: "", purpose: "Zahlungseingang Transfer" },
      ],
    };
    reply = statement;
    const read = await json<BankStatementReadDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/31/read`));
    expect(Buffer.from(pdfs[0]!, "base64").toString()).toBe("%PDF-1.4 statement");
    expect(read).toMatchObject({ documentId: 31, openingBalance: 290_000, closingBalance: 300_000, sum: 10_000, balanced: true });
    expect(read.bookings.map((b) => [b.date, b.amount, b.fresh])).toEqual([["2023-12-05", -5000, true], ["2023-12-11", 15_000, true]]);
    expect(read.bookings[0]!.counterpartyIban).toBeNull();

    const body = { documentId: 31, openingBalance: read.openingBalance, closingBalance: read.closingBalance, bookings: read.bookings.map(({ fresh: _, ...b }) => b) };
    const imported = await send("POST", `/api/paperless/bank-statements/${giro.id}/import`, body);
    expect(imported.status).toBe(201);
    expect(await imported.json()).toMatchObject({ added: 2, openingBalance: 290_000 });
    // Money from the account holder (no IBAN on old statements) counts as a transfer between own accounts
    const added = db.select().from(budgetBooking).where(like(budgetBooking.importKey, "paperless:31:%")).all();
    expect(added.map((b) => [b.counterparty, b.transfer]).sort()).toEqual([["", false], ["Me Myself", true]]);
    // Twice: nothing new; the balance today is unchanged
    expect(await json<BankStatementImportDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/import`, body))).toMatchObject({ added: 0 });
    const account = (await json<BudgetAccountDto[]>(send("GET", "/api/budget/accounts"))).find((a) => a.id === giro.id)!;
    expect(account).toMatchObject({ openingBalance: 290_000, balance: 299_000 });
    expect((await json<BankStatementsDto>(send("GET", `/api/paperless/bank-statements/${giro.id}`))).documents[0]!.imported).toBe(true);

    // A statement that does not add up, or of another account, is refused
    const unbalanced = await send("POST", `/api/paperless/bank-statements/${giro.id}/import`, { ...body, closingBalance: 1 });
    expect([unbalanced.status, await unbalanced.json()]).toEqual([422, { error: "statement_unbalanced" }]);
    // The AI misreading the IBAN does not matter; the statement's head decides
    reply = { ...statement, iban: "DE99120300000099999999" };
    expect((await send("POST", `/api/paperless/bank-statements/${giro.id}/31/read`)).status).toBe(200);
    const other = await send("POST", `/api/paperless/bank-statements/${giro.id}/33/read`);
    expect([other.status, await other.json()]).toEqual([422, { error: "statement_other_account" }]);
    // The same statement filed twice: its bookings are already there
    reply = statement;
    const twice = await json<BankStatementReadDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/32/read`));
    expect(twice.bookings.map((b) => b.fresh)).toEqual([false, false]);
    expect(await json<BankStatementImportDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/import`, { ...body, documentId: 32 }))).toMatchObject({ added: 0 });
    // The copy read with another day for a booking (the day in its purpose): still the same booking
    const shifted = { ...body, documentId: 32, bookings: body.bookings.map((b, i) => (i === 0 ? { ...b, date: "2023-12-04" } : b)) };
    expect(await json<BankStatementImportDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/import`, shifted))).toMatchObject({ added: 0 });
    // A copy that added nothing still counts as taken over (no new reading next time)
    expect(db.select().from(budgetImport).where(eq(budgetImport.documentId, 32)).all().map((i) => i.added)).toEqual([0, 0]);

    // Removing the import moves the opening balance forward again
    const imports = await json<BudgetImportDto[]>(send("GET", `/api/budget/accounts/${giro.id}/imports`));
    expect(imports[0]).toMatchObject({ format: "paperless", added: 2 });
    await send("DELETE", `/api/budget/imports/${imports[0]!.id}`);
    expect((await json<BudgetAccountDto[]>(send("GET", "/api/budget/accounts"))).find((a) => a.id === giro.id)).toMatchObject({ openingBalance: 300_000, balance: 299_000 });

    // The next statement sharing an amount two days off at its edge (a monthly debit): no copy, both stay
    expect(await json<BankStatementImportDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/import`, body))).toMatchObject({ added: 2 });
    const next = { documentId: 33, openingBalance: 300_000, closingBalance: 294_000, bookings: [
      { ...body.bookings[0]!, date: "2023-12-07", amount: -5000 },
      { ...body.bookings[0]!, date: "2023-12-20", amount: -1000 },
    ] };
    expect(await json<BankStatementImportDto>(send("POST", `/api/paperless/bank-statements/${giro.id}/import`, next))).toMatchObject({ added: 2 });
  });
});
