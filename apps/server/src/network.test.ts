import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./network.ts";

describe("isPublicAddress", () => {
  it("refuses special-purpose addresses in every spelling", () => {
    for (const ip of [
      "0.0.0.0",
      "::",
      "::ffff:7f00:1",
      "::ffff:127.0.0.1",
      "0:0:0:0:0:ffff:7f00:1",
      "::ffff:c0a8:101",
      "169.254.169.254",
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "100.64.0.1",
      "198.18.0.1",
      "224.0.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
      "64:ff9b::a9fe:a9fe",
      "not an address",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });

  it("accepts public addresses", () => {
    for (const ip of ["93.184.216.34", "203.0.113.10", "2001:db8::1", "::ffff:93.184.216.34"]) expect(isPublicAddress(ip), ip).toBe(true);
  });
});
