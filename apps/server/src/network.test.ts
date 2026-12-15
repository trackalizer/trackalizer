import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { clientAddress, isLocalAddress, isPublicAddress, proxyList } from "./network.ts";

/** The address `clientAddress` sees for a request from `peer` with the given X-Forwarded-For. */
async function seen(peer: string, forwarded: string | null, trustedProxies: string[] = []) {
  const app = new Hono();
  app.use(async (c, next) => {
    if (trustedProxies.length) c.set("trustedProxies" as never, proxyList(trustedProxies) as never);
    await next();
  });
  app.get("/", (c) => c.json({ ip: clientAddress(c) }));
  const headers: Record<string, string> = forwarded === null ? {} : { "x-forwarded-for": forwarded };
  const res = await app.request("/", { headers }, { incoming: { socket: { remoteAddress: peer } } });
  return ((await res.json()) as { ip: string | null }).ip;
}

describe("clientAddress", () => {
  it("takes the proxy's entry only when it is a valid address", async () => {
    expect(await seen("10.0.0.2", null)).toBe("10.0.0.2");
    expect(await seen("10.0.0.2", "garbage")).toBeNull();
    expect(await seen("10.0.0.2", "203.0.113.5:1234")).toBeNull();
    expect(await seen("10.0.0.2", "10.0.0.1, 203.0.113.5")).toBe("203.0.113.5");
    expect(isLocalAddress(await seen("10.0.0.2", "10.0.0.1, 203.0.113.5"))).toBe(false);
    // Direct access: the peer is the client, its header does not count
    expect(await seen("203.0.113.9", "10.0.0.1")).toBe("203.0.113.9");
    expect(await seen("100.64.0.7", null)).toBe("100.64.0.7");
  });

  it("with TRUSTED_PROXIES trusts only those proxies and needs their header", async () => {
    const proxies = ["10.0.0.2", "198.51.100.0/24"];
    expect(await seen("10.0.0.2", null, proxies)).toBeNull();
    expect(await seen("10.0.0.2", "garbage", proxies)).toBeNull();
    expect(await seen("10.0.0.2", "203.0.113.5", proxies)).toBe("203.0.113.5");
    expect(await seen("198.51.100.20", "203.0.113.6", proxies)).toBe("203.0.113.6");
    // Another local peer is not a proxy then: it is the client
    expect(await seen("10.0.0.3", "203.0.113.5", proxies)).toBe("10.0.0.3");
  });
});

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
