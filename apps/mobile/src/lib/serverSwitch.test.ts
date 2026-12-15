import { describe, expect, it } from "vitest";
import { keepsSignInData } from "./serverSwitch.ts";

describe("stored sign-in data on a server change", () => {
  it("keeps cookie and session for the same server", () => {
    expect(keepsSignInData("https://track.example.com", "https://track.example.com")).toBe(true);
    expect(keepsSignInData("https://track.example.com/", "https://TRACK.example.com")).toBe(true);
  });

  it("clears them for another server or when the stored one is unknown", () => {
    expect(keepsSignInData("https://track.example.com", "https://other.example.org")).toBe(false);
    expect(keepsSignInData("https://track.example.com", "https://track.example.com:8443")).toBe(false);
    expect(keepsSignInData(null, "https://track.example.com")).toBe(false);
    expect(keepsSignInData("garbage", "https://track.example.com")).toBe(false);
  });
});
