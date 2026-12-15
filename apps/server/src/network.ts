import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import type { Context } from "hono";
import { Agent, fetch as undiciFetch } from "undici";

/** The TCP peer of the request (Node server), or null (tests, other runtimes). */
function peerAddress(c: Context): string | null {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return env?.incoming?.socket?.remoteAddress ?? null;
}

/** The proxies of `TRUSTED_PROXIES` (IP addresses or CIDR networks, checked by the env schema); null when unset. */
export function proxyList(entries: string[]): BlockList | null {
  if (!entries.length) return null;
  const list = new BlockList();
  for (const entry of entries) {
    const [ip, prefix] = entry.split("/") as [string, string | undefined];
    const type = isIP(ip) === 6 ? "ipv6" : "ipv4";
    if (prefix === undefined) list.addAddress(ip, type);
    else list.addSubnet(ip, Number(prefix), type);
  }
  return list;
}

const listed = (list: BlockList, ip: string) => isIP(ip) > 0 && list.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

/**
 * The client's address. `X-Forwarded-For` is only trusted from a proxy: the peers listed in
 * `TRUSTED_PROXIES`, or without that setting any local address (the reverse proxy in the same
 * network or Docker network). Its last entry – the one the proxy added – is the client; earlier
 * entries can be forged by the client. An entry that is not a valid address, and with
 * `TRUSTED_PROXIES` a missing header, leave the client unknown (null), never the proxy itself.
 */
export function clientAddress(c: Context): string | null {
  const peer = normalize(peerAddress(c));
  const forwarded = c.req.header("x-forwarded-for");
  const proxies = (c.var as { trustedProxies?: BlockList | null }).trustedProxies;
  const fromProxy = peer === null || (proxies ? listed(proxies, peer) : isLocalAddress(peer));
  if (!fromProxy) return peer;
  if (forwarded === undefined) return proxies ? null : peer;
  const last = normalize(forwarded.split(",").at(-1)?.trim() ?? null);
  return last && isIP(last) ? last : null;
}

/**
 * The request's headers with `X-Forwarded-For` set to the client's address only (or removed when
 * it is unknown), so Better Auth's rate limit and sign-in records see the same address as the
 * rest of the server.
 */
export function clientHeaders(c: Context): Headers {
  const headers = new Headers(c.req.raw.headers);
  const ip = clientAddress(c);
  if (ip) headers.set("x-forwarded-for", ip);
  else headers.delete("x-forwarded-for");
  return headers;
}

/** The request with the headers of `clientHeaders` (takes over its body). */
export const withClientAddress = (c: Context): Request => new Request(c.req.raw, { headers: clientHeaders(c) });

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

// ---------------------------------------------------------------------------------------------
// Outbound requests to addresses a user entered (Paperless, calendar subscriptions)

/** Special-purpose IPv4 networks: never public. */
const SPECIAL_V4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
/** Special-purpose IPv6 networks: never public (IPv4-mapped and -compatible ones are unwrapped first). */
const SPECIAL_V6: [string, number][] = [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
];
const special = new BlockList();
for (const [net, bits] of SPECIAL_V4) special.addSubnet(net, bits, "ipv4");
for (const [net, bits] of SPECIAL_V6) special.addSubnet(net, bits, "ipv6");
/** Link-local networks (cloud metadata service): refused for everyone. */
const linkLocal = new BlockList();
linkLocal.addSubnet("169.254.0.0", 16, "ipv4");
linkLocal.addSubnet("fe80::", 10, "ipv6");

/** The 16 bytes of an IPv6 address in any spelling, or null. */
function ipv6Bytes(ip: string): number[] | null {
  if (isIP(ip) !== 6) return null;
  let text = ip.toLowerCase().replace(/%.*$/, "");
  // A trailing dotted IPv4 part ("::ffff:1.2.3.4") → two hex groups
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number) as [number, number, number, number];
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === null ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  if (groups.length !== 8) return null;
  return groups.flatMap((g) => {
    const n = parseInt(g, 16);
    return [n >> 8, n & 0xff];
  });
}

/**
 * The address to check: an IPv4 address inside IPv6 (mapped `::ffff:0:0/96` or compatible
 * `::/96`, any spelling) becomes the IPv4 address.
 */
function unwrap(ip: string): { address: string; type: "ipv4" | "ipv6" } {
  const bytes = ipv6Bytes(ip);
  if (!bytes) return { address: ip, type: "ipv4" };
  const zeros = bytes.slice(0, 10).every((b) => b === 0);
  const mapped = zeros && bytes[10] === 0xff && bytes[11] === 0xff;
  const compatible = zeros && bytes[10] === 0 && bytes[11] === 0 && bytes.slice(12).some((b) => b !== 0) && !(bytes[15] === 1 && bytes.slice(12, 15).every((b) => b === 0));
  return mapped || compatible ? { address: bytes.slice(12).join("."), type: "ipv4" } : { address: ip, type: "ipv6" };
}

/**
 * Whether an outbound request may go to this address for anyone: not loopback, private,
 * link-local, CGNAT, unspecified, multicast or another special-purpose network. Stricter than
 * isLocalAddress, which decides inbound trust.
 */
export function isPublicAddress(ip: string): boolean {
  if (!isIP(ip)) return false;
  const { address, type } = unwrap(ip);
  return !special.check(address, type);
}

function isLinkLocal(ip: string): boolean {
  const { address, type } = unwrap(ip);
  return linkLocal.check(address, type);
}

export type OutboundErrorCode = "address_not_allowed" | "unreachable" | "too_large";

export class OutboundError extends Error {
  code: OutboundErrorCode;
  constructor(code: OutboundErrorCode) {
    super(code);
    this.code = code;
  }
}

/**
 * A response whose body ends with OutboundError("too_large") once more than `maxBytes` (after
 * decompression) arrived, instead of being buffered whole.
 */
export function limitBody(res: Response, maxBytes: number): Response {
  const source = res.body;
  if (!source) return res;
  // The source is only locked once the body is read (an unread redirect answer stays untouched)
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let seen = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      reader ??= source.getReader();
      const { done, value } = await reader.read();
      if (done) return controller.close();
      seen += value.byteLength;
      if (seen > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return controller.error(new OutboundError("too_large"));
      }
      controller.enqueue(value);
    },
    // Best effort: a source that is gone already needs no cancelling
    cancel: (reason) => (reader ? reader.cancel(reason) : source.cancel(reason)).catch(() => undefined),
  });
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

export interface SafeFetchOptions {
  /** "public": public addresses only; "local": also the local network (admins). Link-local never. */
  allow: "public" | "local";
  /** Upper limit for the (decompressed) response body. */
  maxBytes: number;
  /** Redirects followed, each checked again. */
  maxRedirects?: number;
  /** Replaced in tests: called with the checked address instead of a connection pinned to it. */
  fetch?: typeof fetch;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** Headers that carry credentials: sent to the first origin only. */
const CREDENTIAL_HEADERS = ["authorization", "cookie", "proxy-authorization"];

/**
 * GET (or another request without a body) to an address a user entered: http/https only, every
 * resolved address checked, the connection pinned to the checked address (no second DNS answer),
 * redirects followed by hand and checked per hop, the body capped. Throws OutboundError for a
 * refused address or too many redirects; network errors are passed on. Once a redirect leaves the
 * first origin, credential headers are no longer sent, also when a later hop comes back.
 */
export async function safeFetch(input: string | URL, init: RequestInit, options: SafeFetchOptions): Promise<Response> {
  let url = new URL(input);
  const origin = url.origin;
  for (let hop = 0; ; hop++) {
    if (url.origin !== origin && CREDENTIAL_HEADERS.some((h) => new Headers(init.headers).has(h))) {
      const headers = new Headers(init.headers);
      for (const h of CREDENTIAL_HEADERS) headers.delete(h);
      init = { ...init, headers };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new OutboundError("address_not_allowed");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const family = isIP(host);
    const addresses = family ? [{ address: host, family }] : await lookup(host, { all: true }).catch(() => []);
    if (addresses.length === 0) throw new OutboundError("unreachable");
    const allowed = (ip: string) => (options.allow === "public" ? isPublicAddress(ip) : !isLinkLocal(ip));
    if (!addresses.every((a) => allowed(a.address))) throw new OutboundError("address_not_allowed");

    let res: Response;
    if (options.fetch) {
      res = await options.fetch(url, { ...init, redirect: "manual" });
    } else {
      const pinned = addresses[0]!;
      const dispatcher = new Agent({
        keepAliveTimeout: 1000,
        connect: {
          lookup: (_hostname, opts, callback) =>
            (opts as { all?: boolean }).all
              ? (callback as (err: null, addresses: { address: string; family: number }[]) => void)(null, [pinned])
              : callback(null, pinned.address, pinned.family),
        },
      });
      res = (await undiciFetch(url, { ...(init as object), redirect: "manual", dispatcher })) as unknown as Response;
    }
    const location = REDIRECTS.has(res.status) ? res.headers.get("location") : null;
    if (!location) return limitBody(res, options.maxBytes);
    await res.body?.cancel().catch(() => undefined);
    if (hop >= (options.maxRedirects ?? 3)) throw new OutboundError("unreachable");
    url = new URL(location, url);
  }
}
