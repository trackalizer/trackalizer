import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { createDb, runMigrations, userSetting } from "@trackalizer/db";
import type { AiBodyDto, AiEstimateDto, AiLabelDto, AiSettingsDto, AiTestResultDto } from "@trackalizer/shared";
import { beforeEach, describe, expect, it } from "vitest";
import type { AnthropicFactory } from "./ai.ts";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { SecretBox } from "./secrets.ts";

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  AUTH_SECRET: "a-test-secret-that-is-long-enough-123456", // gitleaks:allow (test value)
});

const KEY = "sk-ant-test-key-0000000000001234";

describe("SecretBox", () => {
  it("round-trips and rejects tampering or another secret", () => {
    const box = new SecretBox("secret-one");
    const stored = box.encrypt("hello");
    expect(stored).not.toContain("hello");
    expect(box.decrypt(stored)).toBe("hello");
    expect(box.encrypt("hello")).not.toBe(stored); // random IV
    expect(new SecretBox("secret-two").decrypt(stored)).toBeNull();
    expect(box.decrypt(stored.slice(0, -2) + "AA")).toBeNull();
  });
});

describe("ai settings api", () => {
  let app: ReturnType<typeof createApp>["app"];
  let db: ReturnType<typeof createDb>;
  let headers: Record<string, string>;
  let usedKeys: string[];
  /** Requests the fake client received, and what it answers next. */
  let requests: Record<string, unknown>[];
  let reply: { stop_reason: string; parsed_output: unknown };

  /** Fake client: knows the key KEY and the model claude-opus-5-5. */
  const factory: AnthropicFactory = (apiKey) => {
    usedKeys.push(apiKey);
    return {
      models: {
        retrieve: async (id: string) => {
          const headers = new Headers();
          if (apiKey !== KEY) throw new Anthropic.AuthenticationError(401, { type: "error" }, "invalid x-api-key", headers);
          if (id !== "claude-opus-5-5") throw new Anthropic.NotFoundError(404, { type: "error" }, "not found", headers);
          return { id, display_name: "Claude Opus 5.5" };
        },
      },
      beta: {
        messages: {
          parse: async (params: Record<string, unknown>) => {
            if (apiKey !== KEY) throw new Anthropic.AuthenticationError(401, { type: "error" }, "invalid x-api-key", new Headers());
            requests.push(params);
            return reply;
          },
        },
      },
    } as unknown as ReturnType<AnthropicFactory>;
  };

  beforeEach(async () => {
    usedKeys = [];
    requests = [];
    reply = { stop_reason: "end_turn", parsed_output: null };
    db = createDb(":memory:");
    runMigrations(db);
    app = createApp(db, env, { anthropic: factory }).app;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ email: "me@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
    });
    headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json" };
  });

  const settings = { enabled: true, provider: "anthropic", model: "claude-opus-5-5", effort: "medium", promptCaching: true, refusalFallback: true };
  const put = (body: unknown) => app.request("/api/ai/settings", { method: "PUT", headers, body: JSON.stringify(body) });
  const test = async () => (await (await app.request("/api/ai/test", { method: "POST", headers })).json()) as AiTestResultDto;

  it("stores the key encrypted and never returns it", async () => {
    const initial = (await (await app.request("/api/ai/settings", { headers })).json()) as AiSettingsDto;
    expect(initial).toMatchObject({
      enabled: false,
      model: "claude-sonnet-5-6",
      features: { estimate: { model: null, effort: null }, label: { model: "claude-haiku-5-5", effort: "low" },
        body: { model: "claude-haiku-5-5", effort: "low" },
        dates: { model: "claude-sonnet-5-6", effort: "low" },
      },
      hasKey: false,
    });
    expect(await test()).toEqual({ ok: false, error: "no_key" });

    const saved = (await (await put({ ...settings, apiKey: KEY })).json()) as AiSettingsDto;
    expect(saved).toMatchObject({ enabled: true, hasKey: true, keyHint: "…1234" });
    expect(JSON.stringify(saved)).not.toContain(KEY);

    const row = db.select().from(userSetting).get()!;
    expect(JSON.stringify(row.value)).not.toContain(KEY);

    // saving without apiKey keeps it, null removes it
    expect(((await (await put({ ...settings, effort: "low" })).json()) as AiSettingsDto).hasKey).toBe(true);
    expect(await test()).toEqual({ ok: true, model: "Claude Opus 5.5" });
    expect(usedKeys).toEqual([KEY]);
    expect(((await (await put({ ...settings, apiKey: null })).json()) as AiSettingsDto).hasKey).toBe(false);
  });

  it("reports wrong keys and unknown models as codes", async () => {
    await put({ ...settings, apiKey: "sk-ant-wrong-key-000000" });
    expect(await test()).toEqual({ ok: false, error: "invalid_key" });
    await put({ ...settings, model: "claude-haiku-5-5", apiKey: KEY });
    expect(await test()).toEqual({ ok: false, error: "model_not_found" });
    expect((await put({ ...settings, model: "gpt-something" })).status).toBe(400);
  });

  const post = (path: string, body: unknown) =>
    app.request(`/api/ai/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const image = { mediaType: "image/jpeg", data: "aGVsbG8=" };
  const nutrients = { energyKcal: 612.4, fat: 21.25, saturatedFat: 8, carbs: 75, sugar: 9, fiber: 6, protein: 28, salt: 2.456 };

  it("estimates a meal and passes the settings to the request", async () => {
    expect((await post("estimate", { text: "Spaghetti Bolognese" })).status).toBe(409);
    await put({ ...settings, effort: "low", apiKey: KEY });
    expect((await post("estimate", { lang: "de" })).status).toBe(400); // neither image nor text

    reply = {
      stop_reason: "end_turn",
      parsed_output: {
        items: [
          { name: " Spaghetti Bolognese ", grams: 349.6, ...nutrients },
          { name: "Parmesan", grams: 0, ...nutrients }, // dropped: no amount
        ],
        note: " Portion geschätzt. ",
      },
    };
    const res = await post("estimate", { image, text: "große Portion", lang: "de" });
    expect(res.status).toBe(200);
    expect((await res.json()) as AiEstimateDto).toEqual({
      items: [
        {
          name: "Spaghetti Bolognese",
          grams: 350,
          nutrients: { ...nutrients, energyKcal: 612, salt: 2.46 },
        },
      ],
      note: "Portion geschätzt.",
    });

    const sent = requests[0]!;
    expect(sent).toMatchObject({
      model: "claude-opus-5-5",
      output_config: { effort: "low" },
      cache_control: { type: "ephemeral" },
      fallbacks: "default",
      betas: ["server-side-fallback-2026-07-01"],
    });
    const content = (sent.messages as { content: { type: string; text?: string }[] }[])[0]!.content;
    expect(content.map((b) => b.type)).toEqual(["image", "text"]);
    expect(content[1]!.text).toContain("große Portion");
  });

  const putFeature = (feature: string, body: unknown) =>
    app.request(`/api/ai/features/${feature}`, { method: "PUT", headers, body: JSON.stringify(body) });

  it("uses model and effort chosen per function", async () => {
    await put({ ...settings, apiKey: KEY });
    reply = { stop_reason: "end_turn", parsed_output: { readable: false } };
    await post("label", { image }); // defaults: Haiku, low
    expect((await putFeature("estimate", { model: "claude-sonnet-5-5", effort: "high" })).status).toBe(200);
    const saved = (await (await putFeature("label", { model: null, effort: null })).json()) as AiSettingsDto;
    expect(saved.features.estimate).toEqual({ model: "claude-sonnet-5-5", effort: "high" });
    expect(saved.hasKey).toBe(true);
    reply = { stop_reason: "end_turn", parsed_output: { items: [], note: "" } };
    await post("estimate", { text: "Apfel" });
    reply = { stop_reason: "end_turn", parsed_output: { readable: false } };
    await post("label", { image });
    expect(requests.map((r) => [r.model, (r.output_config as { effort: string }).effort])).toEqual([
      ["claude-haiku-5-5", "low"],
      ["claude-sonnet-5-5", "high"],
      ["claude-opus-5-5", "medium"],
    ]);

    // saving the general settings keeps the per-function ones
    await put({ ...settings, effort: "low" });
    expect(((await (await app.request("/api/ai/settings", { headers })).json()) as AiSettingsDto).features.estimate.model).toBe(
      "claude-sonnet-5-5",
    );
    expect((await putFeature("estimate", { model: "gpt-x", effort: null })).status).toBe(400);
    expect((await putFeature("other", { model: null, effort: null })).status).toBe(404);
  });

  it.each(["claude-opus-5-6", "claude-sonnet-5-6"])("offers %s with the refusal fallback", async (model) => {
    await put({ ...settings, apiKey: KEY });
    expect((await putFeature("estimate", { model, effort: "medium" })).status).toBe(200);
    reply = { stop_reason: "end_turn", parsed_output: { items: [], note: "" } };
    expect((await post("estimate", { text: "Apfel" })).status).toBe(200);
    expect(requests.at(-1)).toMatchObject({ model, fallbacks: "default" });
  });

  it("leaves out fallback and caching when they are off or unsupported", async () => {
    await put({ ...settings, model: "claude-haiku-5-5", promptCaching: false, apiKey: KEY });
    reply = { stop_reason: "end_turn", parsed_output: { items: [], note: "" } };
    expect((await post("estimate", { text: "Apfel" })).status).toBe(200);
    expect(requests[0]).not.toHaveProperty("fallbacks");
    expect(requests[0]).not.toHaveProperty("betas");
    expect(requests[0]).not.toHaveProperty("cache_control");
  });

  it("reads a nutrition label", async () => {
    await put({ ...settings, apiKey: KEY });
    const label = {
      readable: true,
      name: "Müsliriegel",
      brand: "Beispiel",
      unit: "g",
      ...nutrients,
      fiber: null,
      servingLabel: "1 Riegel",
      servingAmount: 25,
    };
    reply = { stop_reason: "end_turn", parsed_output: label };
    const res = await post("label", { image, lang: "de" });
    expect(res.status).toBe(200);
    expect((await res.json()) as AiLabelDto).toEqual({
      name: "Müsliriegel",
      brand: "Beispiel",
      unit: "g",
      nutrients: { ...nutrients, energyKcal: 612, salt: 2.46, fiber: null },
      serving: { label: "1 Riegel", amount: 25 },
    });

    reply = { stop_reason: "end_turn", parsed_output: { ...label, readable: false } };
    expect(await (await post("label", { image })).json()).toEqual({ error: "ai_unreadable" });
    expect((await post("label", { image: { ...image, data: "not base64!" } })).status).toBe(400);
  });

  it("reads a scale result image", async () => {
    await put({ ...settings, apiKey: KEY });
    const answer = {
      readable: true,
      date: "2026-11-08",
      time: "09:57",
      weight: 92.3,
      fatPercentage: 29,
      skeletalMuscleMass: 35.3,
      muscleMass: null,
      fatFreeMass: 65.5,
      waterPercentage: 47.4,
      proteinPercentage: 20,
      boneMass: 3.37,
      visceralFat: 16,
      bmr: 1834,
      heartRate: 100,
    };
    reply = { stop_reason: "end_turn", parsed_output: answer };
    const res = await post("body", { image });
    expect(res.status).toBe(200);
    const body = (await res.json()) as AiBodyDto;
    expect(body).toEqual({
      date: "2026-11-08",
      time: "09:57",
      values: {
        "body.weight": 92.3,
        "body.fat_percentage": 29,
        "body.skeletal_muscle_mass": 35.3,
        "body.lean_mass": 65.5,
        "body.water_percentage": 47.4,
        "body.protein_percentage": 20,
        "body.bone_mass": 3.37,
        "body.visceral_fat": 16,
        "body.bmr": 1834,
        "vitals.heart_rate": 100,
      },
    });
    // Order of the review form
    expect(Object.keys(body.values)[0]).toBe("body.weight");
    expect(requests.at(-1)).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });

    // Implausible values and malformed dates are dropped
    reply = { stop_reason: "end_turn", parsed_output: { ...answer, date: "8. Nov", weight: 923 } };
    const dropped = (await (await post("body", { image })).json()) as AiBodyDto;
    expect(dropped.date).toBeNull();
    expect(dropped.values).not.toHaveProperty("body.weight");

    reply = { stop_reason: "end_turn", parsed_output: { ...answer, readable: false } };
    expect(await (await post("body", { image })).json()).toEqual({ error: "ai_unreadable" });
  });

  it("reads the total odometer and converts miles", async () => {
    await put({ ...settings, apiKey: KEY });
    reply = { stop_reason: "end_turn", parsed_output: { readable: true, value: 48_212, unit: "km" } };
    expect(await (await post("odometer", { image })).json()).toEqual({ km: 48_212, shown: 48_212, unit: "km" });
    expect(requests.at(-1)).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
    reply = { stop_reason: "end_turn", parsed_output: { readable: true, value: 10_000, unit: "mi" } };
    expect(await (await post("odometer", { image })).json()).toEqual({ km: 16_093, shown: 10_000, unit: "mi" });
    reply = { stop_reason: "end_turn", parsed_output: { readable: false, value: null, unit: "km" } };
    expect(await (await post("odometer", { image })).json()).toEqual({ error: "ai_unreadable" });
  });

  it("reads a fuel stop from the pump display, filling in a missing value", async () => {
    await put({ ...settings, apiKey: KEY });
    const pump = { readable: true, amount: 75.38, quantity: 41.9, unitPrice: 1.799, unit: "l", product: "Super E10" };
    reply = { stop_reason: "end_turn", parsed_output: pump };
    expect(await (await post("pump", { image })).json()).toEqual({ amount: 7538, quantity: 41.9, unitPrice: 1799, unit: "l", product: "Super E10" });
    reply = { stop_reason: "end_turn", parsed_output: { ...pump, quantity: null, product: null } };
    expect(await (await post("pump", { image })).json()).toMatchObject({ amount: 7538, quantity: 41.9, product: null });
    reply = { stop_reason: "end_turn", parsed_output: { ...pump, readable: false } };
    expect(await (await post("pump", { image })).json()).toEqual({ error: "ai_unreadable" });
  });

  it("reads dates from an image or PDF", async () => {
    await put({ ...settings, apiKey: KEY });
    reply = {
      stop_reason: "end_turn",
      parsed_output: {
        readable: true,
        items: [
          { date: "2027-02-03", time: null, title: " Blaue Tonne " },
          { date: "2027-01-06", time: "7:00", title: "Blaue Tonne" },
          { date: "2027-01-06", time: null, title: "Blaue Tonne" },
          { date: "2027-02-30", time: null, title: "Blaue Tonne" },
        ],
        note: "Jahr aus dem Brief",
      },
    };
    const pdf = { mediaType: "application/pdf", data: "JVBERi0xLjQK" };
    const res = await post("dates", { file: pdf, text: "nur Blaue Tonne", year: 2027 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        { date: "2027-01-06", time: null, title: "Blaue Tonne" },
        { date: "2027-02-03", time: null, title: "Blaue Tonne" },
      ],
      note: "Jahr aus dem Brief",
    });
    const sent = requests.at(-1) as { model: string; messages: { content: { type: string }[] }[] };
    expect(sent.model).toBe("claude-sonnet-5-6");
    expect(sent.messages[0]!.content[0]!.type).toBe("document");
    expect((await post("dates", { file: image, year: 2027 })).status).toBe(200);
    reply = { stop_reason: "end_turn", parsed_output: { readable: false, items: [], note: "" } };
    expect(await (await post("dates", { file: image, year: 2027 })).json()).toEqual({ error: "ai_unreadable" });
  });

  it("maps refusals and provider errors to codes", async () => {
    await put({ ...settings, apiKey: KEY });
    reply = { stop_reason: "refusal", parsed_output: null };
    const refused = await post("estimate", { text: "x" });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: "ai_refused" });

    reply = { stop_reason: "max_tokens", parsed_output: null };
    expect(await (await post("estimate", { text: "x" })).json()).toEqual({ error: "ai_failed" });

    // the answer broke off outside the schema: never used, even if something could be parsed
    reply = { stop_reason: "schema_enforcement_failed", parsed_output: { items: [], note: "" } };
    const broken = await post("estimate", { text: "x" });
    expect(broken.status).toBe(502);
    expect(await broken.json()).toEqual({ error: "ai_failed" });

    await put({ ...settings, apiKey: "sk-ant-wrong-key-000000" });
    const wrong = await post("estimate", { text: "x" });
    expect(wrong.status).toBe(502);
    expect(await wrong.json()).toEqual({ error: "ai_invalid_key" });
  });
});
