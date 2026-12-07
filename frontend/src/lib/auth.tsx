import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { apiGet } from "@/lib/api";
import { endSession } from "@/lib/session";
import type { AuthSession, UserPublic } from "@/lib/types";
import AuthScreen from "@/pages/AuthScreen";

interface AuthContextValue {
  user: UserPublic;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: () => apiGet<AuthSession>("/auth/session"),
    retry: false,
    staleTime: 0,
  });

  // Activation links must work even when the invitation is opened in a browser
  // that currently has another user's authenticated session.
  if (location.pathname === "/activate") {
    return <AuthScreen setupRequired={false} onAuthenticated={() => undefined} />;
  }

  if (sessionQuery.isPending) {
    return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Checking your session…</div>;
  }
  if (sessionQuery.isError || !sessionQuery.data) {
    return (
      <div className="grid min-h-screen place-items-center bg-background p-6">
        <div className="max-w-sm space-y-3 text-center">
          <p className="text-sm text-muted-foreground">The CRM server could not be reached.</p>
          <button className="rounded-md border border-border px-4 py-2 text-sm" onClick={() => void sessionQuery.refetch()}>Try again</button>
        </div>
      </div>
    );
  }

  if (!sessionQuery.data.user) {
    return (
      <AuthScreen
        setupRequired={sessionQuery.data.setup_required}
        onAuthenticated={async (user) => {
          // Keep the active session query mounted. Clearing the whole client here can
          // remove the query observed by this provider and leave the login screen up.
          await queryClient.cancelQueries({ queryKey: ["auth-session"] });
          queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth-session" });
          queryClient.setQueryData<AuthSession>(["auth-session"], { setup_required: false, user });
        }}
      />
    );
  }

  return (
    <AuthContext.Provider value={{ user: sessionQuery.data.user, signOut: () => endSession() }}>
      {children}
    </AuthContext.Provider>
  );
}
