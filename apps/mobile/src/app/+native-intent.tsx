// Deep links of shared content ("Send to" → Trackalizer) are no routes; the share handler in the root
// layout picks the content up from the native module and opens /share. The share screen takes its
// image only from that handler, so a link never opens it and never hands a route a "uri".
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.includes("dataUrl=")) return "/";
  const route = path.replace(/^[a-z][\w+.-]*:\/\//i, "").replace(/^\/+/, "");
  if (/^share(?:[/?#]|$)/i.test(route)) return "/";
  const query = route.split("?")[1]?.split("#")[0] ?? "";
  if (query.split("&").some((p) => p.split("=")[0]?.toLowerCase() === "uri")) return "/";
  return path;
}
