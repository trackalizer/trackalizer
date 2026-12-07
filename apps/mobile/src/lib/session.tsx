import { createContext, useContext } from "react";
import type { Api } from "./api.ts";
import type { AuthClient } from "./auth.ts";

export interface Session {
  serverUrl: string;
  auth: AuthClient;
  api: Api;
  user: { email: string; name: string };
}

export const SessionContext = createContext<Session | null>(null);

/** The signed-in session; only used below the login gate. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession outside of the signed-in area");
  return session;
}
