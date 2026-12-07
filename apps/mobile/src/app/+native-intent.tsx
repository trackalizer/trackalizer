// Deep links of shared content ("Send to" → Trackalizer) are no routes; the share handler in the root
// layout picks the content up from the native module and opens /share.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return path.includes("dataUrl=") ? "/" : path;
}
