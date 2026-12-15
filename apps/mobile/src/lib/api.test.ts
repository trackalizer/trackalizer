import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./auth.ts", () => ({ USER_AGENT: "Trackalizer-App/test (Android)" }));
const { ApiError, makeApi } = await import("./api.ts");

const server = "https://track.example.com";
const calls: string[] = [];

function respond(url: string, body: unknown = {}) {
  vi.stubGlobal("fetch", async (input: string) => {
    calls.push(input);
    return { ok: true, status: 200, url, json: async () => body } as unknown as Response;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  calls.length = 0;
});

describe("API client", () => {
  it("escapes ids in paths", async () => {
    respond(`${server}/api/diary/x`);
    const api = makeApi(server, async () => "");
    await api.deleteEntry("../goals?x=1#");
    await api.deleteMeasurement("a/b");
    await api.updateDish("a?b", {} as never);
    await api.deletePrice("%2e%2e");
    expect(calls).toEqual([
      `${server}/api/diary/..%2Fgoals%3Fx%3D1%23`,
      `${server}/api/measurements/a%2Fb`,
      `${server}/api/dishes/a%3Fb`,
      `${server}/api/receipts/prices/%252e%252e`,
    ]);
  });

  it("refuses a response that came from another origin", async () => {
    respond("https://other.example.org/api/goals", { secret: true });
    const api = makeApi(server, async () => "");
    await expect(api.goals("2026-01-01")).rejects.toBeInstanceOf(ApiError);
  });

  it("accepts a response from the own server", async () => {
    respond(`${server}/api/goals?date=2026-01-01`, { ok: 1 });
    const api = makeApi(server, async () => "");
    await expect(api.goals("2026-01-01")).resolves.toEqual({ ok: 1 });
  });
});
