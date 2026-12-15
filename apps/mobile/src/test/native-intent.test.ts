import { describe, expect, it } from "vitest";
import { redirectSystemPath } from "../app/+native-intent.tsx";

const redirect = (path: string) => redirectSystemPath({ path, initial: true });

describe("system deep links", () => {
  it("never opens the share screen from a link", () => {
    expect(redirect("/share?uri=https://example.org/a.jpg")).toBe("/");
    expect(redirect("/share")).toBe("/");
    expect(redirect("share?uri=file:///data/x.jpg")).toBe("/");
    expect(redirect("trackalizer://share?uri=https://example.org/a.jpg")).toBe("/");
    expect(redirect("/SHARE/?uri=x")).toBe("/");
  });

  it("drops any path carrying a uri parameter", () => {
    expect(redirect("/measure?uri=content://x")).toBe("/");
    expect(redirect("/add?date=2026-01-01&uri=https://example.org/a.jpg")).toBe("/");
  });

  it("keeps shared content out of routing and passes other links on", () => {
    expect(redirect("/?dataUrl=trackalizerShareKey")).toBe("/");
    expect(redirect("/calendar")).toBe("/calendar");
    expect(redirect("/event?id=abc")).toBe("/event?id=abc");
    expect(redirect("/shares-overview")).toBe("/shares-overview");
  });
});
