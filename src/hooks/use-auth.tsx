import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { clearSessionChoice, shouldEndEphemeralSession } from "@/lib/account/session-memory";
import { publishAppEvent } from "@/lib/events/bus";

interface AuthContextValue {
  user: User | null;
  ready: boolean;
  passwordRecovery: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    let mounted = true;
    if (shouldEndEphemeralSession()) {
      clearSessionChoice();
      void supabase.auth.signOut({ scope: "local" });
    }
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setUser(data.session?.user ?? null);
      setReady(true);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") {
        setUser(session?.user ?? null);
        setReady(true);
        return;
      }
      if (event === "PASSWORD_RECOVERY") {
        setPasswordRecovery(true);
        setUser(session?.user ?? null);
        setReady(true);
        return;
      }
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      setPasswordRecovery(false);
      setUser(session?.user ?? null);
      setReady(true);
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [queryClient, router]);

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error("You could not be signed out. Please try again.");
    clearSessionChoice();
    publishAppEvent({ key: "auth.session", type: "auth.signed_out", category: "auth", source: "AuthenticationService", title: "Signed out", state: "info" });
  };

  return <AuthContext.Provider value={{ user, ready, passwordRecovery, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}