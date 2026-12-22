import { describe, expect, it } from "vitest";
import { redirectTarget } from "./mcp.ts";

describe("redirectTarget", () => {
  it("names the host of a web address", () => {
    expect(redirectTarget("https://app.example.com/oauth/callback?x=1")).toEqual({ kind: "web", host: "app.example.com" });
    expect(redirectTarget("http://localhost:8123/cb")).toEqual({ kind: "web", host: "localhost:8123" });
    expect(redirectTarget("http://[::1]:8123/cb")).toEqual({ kind: "web", host: "[::1]:8123" });
    expect(redirectTarget("HTTPS://App.Example.com/cb")).toEqual({ kind: "web", host: "app.example.com" });
  });

  it("names only the scheme of an app address, never what follows it", () => {
    const app = { kind: "app", scheme: "com.example.app" };
    expect(redirectTarget("com.example.app://trusted.example/cb")).toEqual(app);
    expect(redirectTarget("com.example.app:/cb")).toEqual(app);
    expect(redirectTarget("com.example.app:cb")).toEqual(app);
  });
});
