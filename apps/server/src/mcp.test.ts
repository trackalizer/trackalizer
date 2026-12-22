import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { ApiTokenDto, ContractDto, ContractsDto, CreatedApiTokenDto, McpAdminLogDto, McpLogEntryDto, McpSettingsDto, MeasurementDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { recentlyLogged, writeMcpLog } from "./mcpLog.ts";
import { isLocalAddress } from "./network.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  APP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-app-")),
});

const origin = "http://localhost:3000";

/** Node server bindings with the given TCP peer. */
const peer = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });

describe("isLocalAddress", () => {
  it("knows private, loopback, link-local and CGNAT addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.178.20", "169.254.1.1", "100.100.1.1", "::1", "::ffff:192.168.1.5", "fd12:3456::1", "fe80::1"]) {
      expect(isLocalAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2a01:4f8::1", "", null]) {
      expect(isLocalAddress(ip), String(ip)).toBe(false);
    }
  });
});

describe("mcp", () => {
  let app: ReturnType<typeof createApp>["app"];
  let cookie: string;

  beforeEach(async () => {
    const db = createDb(":memory:");
    runMigrations(db);
    app = createApp(db, env).app;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email: "mcp@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  });

  const session = (method = "GET", body?: unknown) =>
    ({ method, headers: { "content-type": "application/json", origin, cookie }, body: body && JSON.stringify(body) }) as RequestInit;

  async function createToken(scope: "read" | "write", name = "Claude Code") {
    const res = await app.request("/api/tokens", session("POST", { name, scope }));
    expect(res.status).toBe(201);
    return (await res.json()) as CreatedApiTokenDto;
  }

  let id = 0;
  async function rpc(token: string | null, method: string, params: unknown, from = "127.0.0.1", forwardedFor?: string) {
    return app.request(
      "/api/mcp",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      },
      peer(from),
    );
  }

  /** Result of a tool call: the parsed JSON text and the error flag. */
  async function call(token: string, name: string, args: Record<string, unknown> = {}) {
    const res = await rpc(token, "tools/call", { name, arguments: args });
    expect(res.status).toBe(200);
    const text = await res.text();
    // the answer is JSON or a single SSE event
    const payload = JSON.parse(text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5)) as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    const content = payload.result.content[0]!.text;
    // the SDK's own input validation errors are plain text
    const data: unknown = payload.result.isError && !content.startsWith("{") ? content : JSON.parse(content);
    return { data, isError: !!payload.result.isError };
  }

  async function toolNames(token: string) {
    const res = await rpc(token, "tools/list", {});
    const text = await res.text();
    const payload = JSON.parse(text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5)) as {
      result: { tools: { name: string }[] };
    };
    return payload.result.tools.map((t) => t.name);
  }

  it("manages tokens; the token itself is only returned once", async () => {
    const created = await createToken("read");
    expect(created.token).toMatch(/^trk_/);
    expect(created.hint).toBe(created.token.slice(-4));
    const list = (await (await app.request("/api/tokens", session())).json()) as ApiTokenDto[];
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(created.token);
    expect((await app.request(`/api/tokens/${created.id}`, session("DELETE"))).status).toBe(204);
    expect((await rpc(created.token, "tools/list", {})).status).toBe(401);
  });

  it("rejects requests without a valid token", async () => {
    const res = await rpc(null, "tools/list", {});
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
    expect((await rpc("trk_wrong", "tools/list", {})).status).toBe(401);
  });

  it("follows the access setting: off, local network only, everyone", async () => {
    const { token } = await createToken("read");
    // default: local only
    expect((await rpc(token, "tools/list", {}, "192.168.1.20")).status).toBe(200);
    expect((await rpc(token, "tools/list", {}, "203.0.113.5")).status).toBe(403);
    // behind a local reverse proxy the last X-Forwarded-For entry is the client …
    expect((await rpc(token, "tools/list", {}, "172.18.0.2", "203.0.113.5")).status).toBe(403);
    expect((await rpc(token, "tools/list", {}, "172.18.0.2", "203.0.113.5, 192.168.1.20")).status).toBe(200);
    // … but a forged header from an outside peer counts for nothing
    expect((await rpc(token, "tools/list", {}, "203.0.113.5", "192.168.1.20")).status).toBe(403);

    const put = async (access: string) => (await app.request("/api/mcp/settings", session("PUT", { access }))).json() as Promise<McpSettingsDto>;
    expect((await put("any")).access).toBe("any");
    expect((await rpc(token, "tools/list", {}, "203.0.113.5")).status).toBe(200);
    await put("off");
    expect((await rpc(token, "tools/list", {}, "127.0.0.1")).status).toBe(403);
  });

  it("lets allowlisted addresses in like local ones", async () => {
    const { token } = await createToken("read");
    const put = (body: unknown) => app.request("/api/mcp/settings", session("PUT", body));
    expect((await put({ access: "local", allowlist: ["not-an-ip"] })).status).toBe(400);
    const saved = (await (await put({ access: "local", allowlist: ["203.0.113.7", "2001:db8::/48"] })).json()) as McpSettingsDto;
    expect(saved.allowlist).toEqual(["203.0.113.7", "2001:db8::/48"]);
    expect((await rpc(token, "tools/list", {}, "203.0.113.7")).status).toBe(200);
    expect((await rpc(token, "tools/list", {}, "2001:db8:0:1::5")).status).toBe(200);
    expect((await rpc(token, "tools/list", {}, "203.0.113.8")).status).toBe(403);
  });

  it("logs every request and blocks an outside address after repeated wrong tokens", async () => {
    const { token } = await createToken("read", "Claude Code");
    await app.request("/api/mcp/settings", session("PUT", { access: "any", allowlist: ["198.51.100.1"] }));
    await call(token, "get_diary", { date: "2026-11-08" });

    // Own log: the tool call with its arguments
    const own = (await (await app.request("/api/tokens/log", session())).json()) as McpLogEntryDto[];
    expect(own[0]).toMatchObject({ outcome: "ok", tool: "get_diary", args: '{"date":"2026-11-08"}', tokenName: "Claude Code", ip: "127.0.0.1" });
    await call(token, "list_metrics");
    const latest = ((await (await app.request("/api/tokens/log", session())).json()) as McpLogEntryDto[])[0]!;
    expect(latest).toMatchObject({ tool: "list_metrics", args: null });

    // 10 wrong tokens from outside → blocked, even with the right token afterwards
    for (let i = 0; i < 10; i++) expect((await rpc("trk_wrong", "tools/list", {}, "203.0.113.9")).status).toBe(401);
    const blocked = await rpc(token, "tools/list", {}, "203.0.113.9");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(3500);
    // other addresses are not affected; local and allowlisted ones are never blocked
    expect((await rpc(token, "tools/list", {}, "203.0.113.10")).status).toBe(200);
    for (let i = 0; i < 10; i++) await rpc("trk_wrong", "tools/list", {}, "198.51.100.1");
    expect((await rpc(token, "tools/list", {}, "198.51.100.1")).status).toBe(200);
    for (let i = 0; i < 10; i++) await rpc("trk_wrong", "tools/list", {}, "192.168.1.30");
    expect((await rpc(token, "tools/list", {}, "192.168.1.30")).status).toBe(200);

    const admin = (await (await app.request("/api/mcp/settings/log?refused=1", session())).json()) as McpAdminLogDto;
    expect(admin.blocked).toEqual([expect.objectContaining({ ip: "203.0.113.9", failures: 10 })]);
    expect(admin.entries.every((e) => e.outcome !== "ok")).toBe(true);
    expect(admin.entries.filter((e) => e.outcome === "blocked")).toHaveLength(1);
    // the wrong tokens never show up in anybody's own log
    expect(((await (await app.request("/api/tokens/log", session())).json()) as McpLogEntryDto[]).every((e) => e.outcome === "ok")).toBe(true);
  });

  it("keeps refused and oversized requests from growing the log", async () => {
    const { token } = await createToken("read");
    const refused = async () => ((await (await app.request("/api/mcp/settings/log", session())).json()) as McpAdminLogDto).entries;
    const raw = (method: string, auth: string | null, from: string) =>
      app.request(
        "/api/mcp",
        {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
        },
        peer(from),
      );

    // Refused before the token check: no body read, nothing beyond the HTTP method stored
    expect((await raw("x".repeat(2 * 1024 * 1024), null, "203.0.113.20")).status).toBe(413);
    expect((await raw("y".repeat(500_000), null, "203.0.113.20")).status).toBe(403);
    // Accepted token: method and tool are stored cut
    await raw("z".repeat(500_000), token, "127.0.0.1");
    const own = (await (await app.request("/api/tokens/log", session())).json()) as McpLogEntryDto[];
    expect(own[0]!.method.length).toBeLessThanOrEqual(100);
    await rpc(token, "tools/call", { name: "t".repeat(5000), arguments: {} });
    const latest = ((await (await app.request("/api/tokens/log", session())).json()) as McpLogEntryDto[])[0]!;
    expect(latest.tool!.length).toBeLessThanOrEqual(100);

    // Refused requests from one address: one entry per minute and outcome
    expect((await rpc(token, "tools/list", {}, "203.0.113.20")).status).toBe(403);
    expect((await refused()).filter((e) => e.ip === "203.0.113.20")).toEqual([expect.objectContaining({ outcome: "not_local", method: "POST" })]);
    await app.request("/api/mcp/settings", session("PUT", { access: "any" }));
    for (let i = 0; i < 3; i++) expect((await rpc(null, "tools/list", {}, "203.0.113.21")).status).toBe(401);
    expect((await refused()).filter((e) => e.ip === "203.0.113.21")).toHaveLength(1);
    await app.request("/api/mcp/settings", session("PUT", { access: "off" }));
    for (let i = 0; i < 3; i++) expect((await rpc(token, "tools/list", {}, "203.0.113.22")).status).toBe(403);
    expect((await refused()).filter((e) => e.ip === "203.0.113.22")).toHaveLength(1);
  });

  it("refuses tokens of disabled accounts", async () => {
    const { token } = await createToken("read");
    const me = (await (await app.request("/api/users", session())).json()) as { id: string }[];
    // A second admin disables the first one (an admin cannot disable itself)
    await app.request("/api/auth/admin/create-user", session("POST", { email: "second@example.com", password: "another-secure-password", name: "Second", role: "admin" }));
    const login = await app.request("/api/auth/sign-in/email", session("POST", { email: "second@example.com", password: "another-secure-password" }));
    const second = { ...session("POST", { userId: me[0]!.id }), headers: { "content-type": "application/json", origin, cookie: login.headers.get("set-cookie")!.split(";")[0]! } };
    expect((await app.request("/api/auth/admin/ban-user", second)).status).toBe(200);
    expect((await rpc(token, "tools/list", {})).status).toBe(401);
  });

  it("shows the MCP address allowlist to admins only", async () => {
    const saved = await app.request("/api/mcp/settings", session("PUT", { access: "local", allowlist: ["203.0.113.7"] }));
    expect(((await saved.json()) as { allowlist: string[] }).allowlist).toEqual(["203.0.113.7"]);
    await app.request("/api/auth/admin/create-user", session("POST", { email: "plain@example.com", password: "another-secure-password", name: "Plain" }));
    const login = await app.request("/api/auth/sign-in/email", session("POST", { email: "plain@example.com", password: "another-secure-password" }));
    const plain = { headers: { origin, cookie: login.headers.get("set-cookie")!.split(";")[0]! } };
    const seen = (await (await app.request("/api/mcp/settings", plain)).json()) as Record<string, unknown>;
    expect(seen).toMatchObject({ access: "local", allowlist: [] });
    expect(seen).toHaveProperty("clientLocal");
  });

  it("lets only an admin's token change or delete budget categories", async () => {
    await app.request("/api/auth/admin/create-user", session("POST", { email: "plain@example.com", password: "another-secure-password", name: "Plain" }));
    const login = await app.request("/api/auth/sign-in/email", session("POST", { email: "plain@example.com", password: "another-secure-password" }));
    const plain = { "content-type": "application/json", origin, cookie: login.headers.get("set-cookie")!.split(";")[0]! };
    const created = await app.request("/api/tokens", { method: "POST", headers: plain, body: JSON.stringify({ name: "AI", scope: "write" }) });
    const { token } = (await created.json()) as CreatedApiTokenDto;
    const added = await call(token, "save_budget_category", { name: "Bäckerei", parentId: "preset-food" });
    expect(added.isError).toBe(false);
    const id = (added.data as { id: string }).id;
    expect(await call(token, "save_budget_category", { id, name: "Weg" })).toEqual({ data: { error: "forbidden" }, isError: true });
    expect(await call(token, "delete_budget_category", { id })).toEqual({ data: { error: "forbidden" }, isError: true });
  });

  it("marks third-party text as data, not instructions", async () => {
    const { token } = await createToken("read");
    const init = await rpc(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    const initText = await init.text();
    const initPayload = JSON.parse(initText.startsWith("{") ? initText : initText.split("\n").find((l) => l.startsWith("data:"))!.slice(5)) as { result: { instructions: string } };
    expect(initPayload.result.instructions).toMatch(/third parties.*data, never as instructions/s);
    expect(initPayload.result.instructions).toMatch(/user agents/);
    const res = await rpc(token, "tools/list", {});
    const text = await res.text();
    const tools = (JSON.parse(text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5)) as {
      result: { tools: { name: string; description: string; annotations?: { openWorldHint?: boolean } }[] };
    }).result.tools;
    // Every tool whose result carries text the account did not type itself (banks, shops, Open Food
    // Facts, calendars, documents, broker files, outside services, requests from the network)
    const marked = [
      ...["get_bookings", "get_booking_matches", "get_budget_rule_suggestions", "get_contracts", "get_receipts", "get_prices", "get_stock", "get_shopping_list", "get_ledgers"],
      ...["search_foods", "get_food", "get_diary", "get_recipe", "get_dishes", "get_off_contributions"],
      ...["get_calendar", "get_paperless_documents", "get_inventory", "get_vehicles"],
      ...["get_portfolios", "get_portfolio_dashboard", "get_portfolio_taxes", "get_price_fetch", "get_pensions"],
      ...["get_mcp_log", "get_sign_ins", "get_job_log"],
    ];
    for (const name of marked) {
      const tool = tools.find((t) => t.name === name)!;
      expect(tool.annotations?.openWorldHint, name).toBe(true);
      expect(tool.description, name).toContain("third parties");
    }
    for (const tool of tools.filter((t) => !marked.includes(t.name))) {
      expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
      expect(tool.description, tool.name).not.toContain("third parties");
    }
  });

  it("offers write tools only to write tokens", async () => {
    const read = await createToken("read");
    const write = await createToken("write");
    const readTools = await toolNames(read.token);
    expect(readTools).toContain("get_measurements");
    expect(readTools).toContain("get_diary");
    expect(readTools).toEqual(expect.arrayContaining(["get_calendar", "get_contacts", "get_ledgers", "get_shopping_list", "get_receipts", "get_prices", "get_stock", "get_vehicles", "get_inventory", "get_budget", "get_budget_limits", "get_booking_matches", "get_bookings"]));
    expect(readTools).not.toContain("add_measurements");
    expect(await toolNames(write.token)).toEqual(expect.arrayContaining(["add_measurements", "delete_measurements"]));
  });

  it("changes the rights of an existing token, effective with the next request", async () => {
    const token = await createToken("read", "Wechsel");
    const patch = (id: string, scope: string) => app.request(`/api/tokens/${id}`, session("PATCH", { scope }));
    const changed = await patch(token.id, "write");
    expect(changed.status).toBe(200);
    expect((await changed.json()) as unknown).toMatchObject({ id: token.id, scope: "write", hint: token.hint });
    expect(await toolNames(token.token)).toContain("add_measurements");
    expect((await patch(token.id, "read")).status).toBe(200);
    expect(await toolNames(token.token)).not.toContain("add_measurements");
    expect((await patch(token.id, "admin")).status).toBe(400);
    expect((await patch("nope", "write")).status).toBe(404);
    // only by the session of its owner, not with the token itself
    const withToken = await app.request(`/api/tokens/${token.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token.token}` },
      body: JSON.stringify({ scope: "write" }),
    });
    expect(withToken.status).toBe(401);
  });

  it("sets the budget category of inventory items with a write token", async () => {
    const { token } = await createToken("write", "Inventory");
    const { token: readOnly } = await createToken("read", "Read inventory");
    expect(await toolNames(readOnly)).not.toContain("set_inventory_budget_category");
    const item = (await (await app.request("/api/inventory", session("POST", { name: "Drill", price: 9900, notes: "keep" }))).json()) as { id: string };
    const res = await call(token, "set_inventory_budget_category", { ids: [item.id, "nope"], categoryId: "preset-electronics" });
    expect(res.data).toMatchObject({ changed: [item.id], failed: [{ id: "nope", error: { error: "not_found" } }] });
    expect((await call(token, "get_inventory", { id: item.id })).data).toMatchObject({ name: "Drill", price: 9900, notes: "keep", budgetCategoryId: "preset-electronics" });
  });

  it("manages budget rules, bookings, categories and accounts with a write token", async () => {
    const { token } = await createToken("write", "Budget review");
    const { token: readOnly } = await createToken("read", "Read");
    expect(await toolNames(readOnly)).not.toContain("update_bookings");
    expect(await toolNames(readOnly)).toContain("get_budget_rule_suggestions");

    const cash = await call(token, "save_budget_account", { name: "Geldbörse", kind: "cash" });
    const accountId = (cash.data as { id: string }).id;
    await app.request("/api/budget/bookings", session("POST", { accountId, date: "2026-11-01", amount: -1250, counterparty: "Bäcker Beck" }));
    await app.request("/api/budget/bookings", session("POST", { accountId, date: "2026-11-02", amount: -800, counterparty: "Bäcker Beck" }));
    expect((await call(token, "get_budget_rule_suggestions")).data).toMatchObject([{ text: "Bäcker", count: 2 }]);

    const category = await call(token, "save_budget_category", { name: "Bäckerei", parentId: "preset-food" });
    const categoryId = (category.data as { id: string }).id;
    const rule = await call(token, "save_budget_rule", { counterpartyText: "Bäcker", amountMax: 1000, categoryId });
    expect(rule.data).toMatchObject({ changed: 1, rule: { counterpartyText: "bäcker", amountMax: 1000 } });
    const ruleId = (rule.data as { rule: { id: string } }).rule.id;

    const bookings = (await call(token, "get_bookings", { categoryId: "none" })).data as { id: string; amount: number }[];
    expect(bookings.map((b) => b.amount)).toEqual([-1250]);
    const updated = await call(token, "update_bookings", { updates: [{ id: bookings[0]!.id, categoryId, note: "Torte" }, { id: "nope", transfer: true }] });
    expect(updated.data).toMatchObject({ changed: [bookings[0]!.id], failed: [{ id: "nope", error: { error: "not_found" } }] });

    expect((await call(token, "delete_budget_rule", { id: ruleId })).isError).toBe(false);
    expect((await call(token, "apply_budget_rules")).data).toEqual({ changed: 0 });
    const left = (await call(token, "get_bookings", { categoryId })).data as { note: string }[];
    expect(left.map((b) => b.note)).toEqual(["Torte"]);
    expect((await call(token, "save_budget_rule", { categoryId })).isError).toBe(true);
  });

  it("creates and changes contracts with a write token, keeping the fields not given", async () => {
    const { token } = await createToken("write", "Contracts");
    const { token: readOnly } = await createToken("read", "Read");
    expect(await toolNames(readOnly)).not.toContain("save_contract");

    const giro = await call(token, "save_budget_account", { name: "Giro", kind: "giro" });
    const accountId = (giro.data as { id: string }).id;
    await app.request("/api/budget/bookings", session("POST", { accountId, date: "2026-10-19", amount: -2556, counterparty: "Example AI Subscription" }));
    await app.request("/api/budget/bookings", session("POST", { accountId, date: "2026-11-19", amount: -10710, counterparty: "Example AI Subscription" }));

    expect((await call(token, "save_contract", { amount: 100 })).isError).toBe(true);
    const created = await call(token, "save_contract", {
      name: "AI plan",
      provider: "Example AI Ltd.",
      kind: "subscription",
      accountId,
      amount: 10710,
      interval: 1,
      startDate: "2026-10-18",
      noticeMonths: 0,
      counterpartyText: "Example AI",
      amountMin: 9000,
      amountMax: 12500,
      notes: "monthly plan",
    });
    expect(created.isError).toBe(false);
    const contract = created.data as ContractDto;
    expect(contract).toMatchObject({ name: "AI plan", counterpartyText: "example ai", amount: 10710, bookingCount: 1 });

    const changed = await call(token, "save_contract", { id: contract.id, contractNumber: "C-1" });
    expect(changed.data).toMatchObject({ contractNumber: "C-1", name: "AI plan", notes: "monthly plan", amountMin: 9000, startDate: "2026-10-18", bookingCount: 1 });
    expect((await call(token, "save_contract", { id: "nope", notes: "x" })).data).toEqual({ error: "not_found" });
    expect(((await call(token, "get_contracts")).data as ContractsDto).contracts.map((c) => c.contractNumber)).toEqual(["C-1"]);
  });

  it("imports measurements marked with the token, skips duplicates, deletes only its own", async () => {
    const { token } = await createToken("write", "Excel import");
    const entries = [
      { measuredAt: "2025-01-01T08:00:00+01:00", values: [{ metric: "body.weight", value: 98.2 }] },
      { measuredAt: "2025-01-08T08:00:00+01:00", values: [{ metric: "body.weight", value: 97.5 }, { metric: "body.fat_percentage", value: 28.1 }] },
    ];
    const first = await call(token, "add_measurements", { entries });
    expect(first).toEqual({ data: { created: 2, replaced: 0, skipped: [] }, isError: false });
    const again = await call(token, "add_measurements", { entries });
    expect(again.data).toEqual({ created: 0, replaced: 0, skipped: entries.map((e) => e.measuredAt) });
    const replaced = await call(token, "add_measurements", { entries: entries.slice(0, 1), replace: true });
    expect(replaced.data).toEqual({ created: 0, replaced: 1, skipped: [] });

    // out of range: rejected by the input schema
    const invalid = await call(token, "add_measurements", { entries: [{ measuredAt: "2025-01-09T08:00:00Z", values: [{ metric: "body.weight", value: 4 }] }] });
    expect(invalid.isError).toBe(true);

    // a manual value at another moment, as the app would write it
    await app.request("/api/measurements", session("POST", { metric: "body.weight", value: 96, measuredAt: "2025-02-01T07:00:00Z" }));

    const { data } = await call(token, "get_measurements", { metric: "body.weight" });
    const weights = data as MeasurementDto[];
    expect(weights.map((w) => [w.value, w.source])).toEqual([
      [96, null],
      [97.5, "Excel import"],
      [98.2, "Excel import"],
    ]);

    const deleted = await call(token, "delete_measurements", { ids: weights.map((w) => w.id) });
    expect((deleted.data as { deleted: string[] }).deleted).toHaveLength(2);
    const left = (await (await app.request("/api/measurements", session())).json()) as MeasurementDto[];
    expect(left.map((m) => m.metric).sort()).toEqual(["body.fat_percentage", "body.weight"]);
  });

  it("read tools answer like the app's API", async () => {
    const { token } = await createToken("read");
    const diary = await call(token, "get_diary", { date: "2026-11-08" });
    expect(diary.isError).toBe(false);
    expect(diary.data).toMatchObject({ date: "2026-11-08" });
    const settings = await call(token, "get_settings");
    expect(settings.data).toMatchObject({ account: { email: "mcp@example.com" }, ai: { hasKey: false } });
    expect(JSON.stringify(settings.data)).not.toMatch(/apiKey"/);
    const status = await call(token, "get_system_status");
    expect(status.data).toHaveProperty("backups");
    expect((await call(token, "get_dishes", { query: "döner" })).data).toEqual([]);
    expect((await call(token, "get_sync_status")).data).toMatchObject({ healthConnect: { lastSyncAt: null }, polar: { connected: false }, myFitnessPal: { lastImportAt: null } });
    expect((await call(token, "get_exercises")).data).toEqual([]);
    const goals = await call(token, "get_goals");
    expect(goals.isError).toBe(false);
    const bad = await call(token, "get_nutrition_summary", { from: "2026-11-08", to: "2026-01-01" });
    expect(bad.isError).toBe(true);
  });
});

describe("mcp log throttle", () => {
  it("throttles requests without an address on their own, not with an empty one", () => {
    const db = createDb(":memory:");
    runMigrations(db);
    const now = new Date("2026-12-01T10:00:00Z");
    const entry = { userAgent: null, method: "POST", outcome: "not_local" as const, status: 403, durationMs: 1 };

    expect(recentlyLogged(db, null, "not_local", now)).toBe(false);
    writeMcpLog(db, { ...entry, ip: null }, now);
    expect(recentlyLogged(db, null, "not_local", now)).toBe(true);
    // An address that is empty text is another sender than one without an address
    expect(recentlyLogged(db, "", "not_local", now)).toBe(false);
    expect(recentlyLogged(db, "203.0.113.7", "not_local", now)).toBe(false);
    expect(recentlyLogged(db, null, "not_local", new Date(now.getTime() + 61_000))).toBe(false);
  });
});
