import { describe, expect, it } from "vitest";
import { updatesOriginMismatch } from "./android.ts";

describe("update origin of the Android app", () => {
  it("matches when code updates come from the server the app signs in to", () => {
    expect(updatesOriginMismatch("https://track.example.com/api/updates/manifest", "https://track.example.com")).toBe(false);
    expect(updatesOriginMismatch("https://TRACK.example.com:443/api/updates/manifest", "https://track.example.com/")).toBe(false);
  });

  it("flags another host, scheme or port", () => {
    expect(updatesOriginMismatch("https://other.example.org/api/updates/manifest", "https://track.example.com")).toBe(true);
    expect(updatesOriginMismatch("http://track.example.com/api/updates/manifest", "https://track.example.com")).toBe(true);
    expect(updatesOriginMismatch("https://track.example.com:8443/api/updates/manifest", "https://track.example.com")).toBe(true);
    expect(updatesOriginMismatch("not a url", "https://track.example.com")).toBe(true);
  });

  it("does not check when updates are off", () => {
    expect(updatesOriginMismatch(null, "https://track.example.com")).toBe(false);
    expect(updatesOriginMismatch(undefined, "http://localhost:3000")).toBe(false);
  });
});
