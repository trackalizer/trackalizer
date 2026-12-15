import { describe, expect, it } from "vitest";
import { describeUserAgent, safeNextPath } from "./security.ts";

describe("describeUserAgent", () => {
  it("recognises common browsers, systems and the app", () => {
    expect(
      describeUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"),
    ).toEqual({ client: "Firefox", app: false, os: "Linux", mobile: false });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36",
      ),
    ).toEqual({ client: "Chrome", app: false, os: "Android", mobile: true });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0",
      ),
    ).toEqual({ client: "Edge", app: false, os: "Windows", mobile: false });
    expect(
      describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1"),
    ).toEqual({ client: "Safari", app: false, os: "iOS", mobile: true });
    expect(describeUserAgent("Trackalizer-App/0.1.0 (Android)")).toEqual({ client: null, app: true, os: "Android", mobile: true });
    expect(describeUserAgent(null)).toEqual({ client: null, app: false, os: null, mobile: false });
  });
});

describe("safeNextPath", () => {
  const origin = "https://track.example.org";
  it("accepts only paths of this site", () => {
    expect(safeNextPath("/\\evil.example/x", origin)).toBeNull();
    expect(safeNextPath("/\t/evil.example", origin)).toBeNull();
    expect(safeNextPath("/\n/evil.example", origin)).toBeNull();
    expect(safeNextPath("//evil.example", origin)).toBeNull();
    expect(safeNextPath("https://evil.example/", origin)).toBeNull();
    expect(safeNextPath("oauth/authorize", origin)).toBeNull();
    expect(safeNextPath("/oauth/authorize?client_id=x", origin)).toBe("/oauth/authorize?client_id=x");
    expect(safeNextPath("/finance/bookings?month=2026-11#top", origin)).toBe("/finance/bookings?month=2026-11#top");
    expect(safeNextPath("/budget?x=1#y", origin)).toBe("/budget?x=1#y");
    expect(safeNextPath("/oauth/authorize?client_id=c1&redirect_uri=https%3A%2F%2Fclient.example.com%2Fcb", origin)).toBe(
      "/oauth/authorize?client_id=c1&redirect_uri=https%3A%2F%2Fclient.example.com%2Fcb",
    );
  });

  it("never returns an address that leaves the site after dot segments are removed", () => {
    const inputs = [
      "/..//evil.example",
      "/x/..//evil.example",
      "/%2e//evil.example",
      "/%2E%2E//evil.example",
      "/./\\/evil.example",
      "/.//evil.example",
      "/a/../..//evil.example/x?y#z",
      "/%5cevil.example",
      "/%5c%5cevil.example",
    ];
    for (const next of inputs) {
      const result = safeNextPath(next, origin);
      expect(result === null || !result.startsWith("//"), next).toBe(true);
      // Whatever comes back is a fixed point: filtering it again changes nothing
      if (result !== null) expect(safeNextPath(result, origin), next).toBe(result);
    }
  });
});
