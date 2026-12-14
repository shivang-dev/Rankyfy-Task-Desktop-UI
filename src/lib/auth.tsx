import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { hasSession, onSignedOut, request, signIn, signOut } from "./api";

export interface Me {
  id: string;
  owner_id: string | null;
  email: string;
  full_name: string | null;
  is_active: boolean;
}

type AuthState =
  | { status: "loading" }
  | { status: "signed-out"; notice?: string }
  | { status: "signed-in"; me: Me };

interface Auth {
  state: AuthState;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => (hasSession() ? { status: "loading" } : { status: "signed-out" }));

  const loadMe = useCallback(async () => {
    try {
      const me = await request<Me>("GET", "/auth/me");
      setState({ status: "signed-in", me });
    } catch (err) {
      if (hasSession()) {
        // Offline or a server hiccup: keep the session and try again shortly.
        window.setTimeout(() => void loadMe(), 5000);
        setState({ status: "loading" });
      } else {
        setState({ status: "signed-out", notice: err instanceof Error ? err.message : undefined });
      }
    }
  }, []);

  useEffect(() => {
    if (hasSession()) void loadMe();
    return onSignedOut(() => setState({ status: "signed-out", notice: "Your session ended. Sign in again." }));
  }, [loadMe]);

  const value: Auth = {
    state,
    signIn: async (email, password) => {
      await signIn(email, password);
      await loadMe();
    },
    signOut: async () => {
      await signOut();
      setState({ status: "signed-out" });
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth outside AuthProvider");
  return auth;
}
