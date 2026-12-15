import type { BlockList } from "node:net";
import type { Db } from "@trackalizer/db";
import type { createAuth } from "./auth.ts";

type Session = NonNullable<Awaited<ReturnType<ReturnType<typeof createAuth>["api"]["getSession"]>>>;

export interface AppEnv {
  Variables: {
    db: Db;
    user: Session["user"] | null;
    /** `TRUSTED_PROXIES` (null when unset), read by `clientAddress`. */
    trustedProxies: BlockList | null;
  };
}

/** Bindings of internal requests: the MCP endpoint calls API routes as the token's user. */
export interface InternalBindings {
  internalUser: NonNullable<AppEnv["Variables"]["user"]>;
}
