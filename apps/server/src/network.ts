import { BlockList, isIP } from "node:net";
import type { Context } from "hono";

/** The TCP peer of the request (Node server), or null (tests, other runtimes). */
function peerAddress(c: Context): string | null {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return env?.incoming?.socket?.remoteAddress ?? null;
}

/**
 * The client's address. `X-Forwarded-For` is only trusted when the request comes from a local
 * address (the reverse proxy in the same network or Docker network); then its last entry – the
 * one the proxy added – is the client. Earlier entries can be forged by the client.
 */
export function clientAddress(c: Context): string | null {
  const peer = normalize(peerAddress(c));
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded && (peer === null || isLocalAddress(peer))) {
    const last = normalize(forwarded.split(",").at(-1)?.trim() ?? null);
    if (last && isIP(last)) return last;
  }
  return peer;
}

/** "::ffff:192.168.1.2" → "192.168.1.2". */
function normalize(ip: string | null): string | null {
  if (!ip) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return mapped ? mapped[1]! : ip;
}

/**
 * Loopback, private (RFC 1918), link-local, CGNAT (100.64/10, also used by Tailscale) and
 * IPv6 unique local / link-local addresses count as local.
 */
export function isLocalAddress(ip: string | null): boolean {
  const addr = normalize(ip);
  if (!addr) return false;
  if (isIP(addr) === 4) {
    const [a, b] = addr.split(".").map(Number) as [number, number];
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (isIP(addr) === 6) {
    const lower = addr.toLowerCase();
    return lower === "::1" || /^f[cd][0-9a-f]{0,2}:/.test(lower) || /^fe[89ab][0-9a-f]?:/.test(lower);
  }
  return false;
}

/** Whether an address is covered by an allowlist of IPs and networks (CIDR). */
export function isAllowedAddress(ip: string | null, allowlist: readonly string[]): boolean {
  const addr = normalize(ip);
  const family = addr ? isIP(addr) : 0;
  if (!addr || !family || allowlist.length === 0) return false;
  const list = new BlockList();
  for (const entry of allowlist) {
    const [net, bits] = entry.split("/");
    const type = isIP(net!) === 6 ? "ipv6" : "ipv4";
    if (bits === undefined) list.addAddress(net!, type);
    else list.addSubnet(net!, Number(bits), type);
  }
  return list.check(addr, family === 6 ? "ipv6" : "ipv4");
}

/** Local network or on the allowlist: may use "local" access and is never blocked. */
export function isTrustedAddress(ip: string | null, allowlist: readonly string[]): boolean {
  return isLocalAddress(ip) || isAllowedAddress(ip, allowlist);
}
