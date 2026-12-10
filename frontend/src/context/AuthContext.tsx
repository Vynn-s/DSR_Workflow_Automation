import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import api from "../lib/api";
import { supabase } from "../lib/supabase";

export enum UserRole {
  REQUESTER = "REQUESTER",
  PARISH_SECRETARY = "PARISH_SECRETARY",
  PARISH_PRIEST = "PARISH_PRIEST",
  ADMIN = "ADMIN",
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  ministryId?: string;
}

export type LoginResult =
  | { status: "done"; role: UserRole | null }
  | { status: "challenge"; step: string };

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  /** Load the signed-in user after sign-in (or after completing a sign-in challenge). */
  completeSignIn: (fallbackEmail?: string) => Promise<UserRole | null>;
  /** Finish the first-login challenge for admin-created accounts by setting a new password. */
  setNewPassword: (password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapGroupToRole(group?: string): UserRole {
  switch (group) {
    case UserRole.ADMIN:
      return UserRole.ADMIN;
    case UserRole.PARISH_PRIEST:
      return UserRole.PARISH_PRIEST;
    case UserRole.PARISH_SECRETARY:
      return UserRole.PARISH_SECRETARY;
    case UserRole.REQUESTER:
    default:
      return UserRole.REQUESTER;
  }
}

type MeUser = { id?: string; email?: string; name?: string; role?: string; ministryId?: string | null };

// DB role is the source of truth; if /auth/me is unreachable the user gets the least-privileged role.
async function fetchMe(): Promise<MeUser | null> {
  try {
    const res = await api.get<{ user: MeUser }>("/auth/me");
    return res.user ?? null;
  } catch (err) {
    if ((err as { response?: { status?: number } })?.response?.status === 401) throw err;
    return null;
  }
}

async function getSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

function mustChangePassword(session: Session | null): boolean {
  return Boolean(session?.user.user_metadata?.must_change_password);
}

async function buildUser(fallbackEmail = ""): Promise<User | null> {
  const session = await getSession();
  if (!session || isSessionExpired(session)) return null;

  const me = await fetchMe();
  const meta = session.user.user_metadata ?? {};
  const email = me?.email ?? session.user.email ?? fallbackEmail;
  return {
    id: me?.id ?? session.user.id,
    email,
    name: me?.name || (typeof meta.name === "string" ? meta.name : "") || email,
    role: me?.role ? mapGroupToRole(me.role) : UserRole.REQUESTER,
    ministryId: me?.ministryId || undefined,
  };
}

function isSessionExpired(session: Session): boolean {
  return typeof session.expires_at === "number" && session.expires_at * 1000 <= Date.now();
}

function clearAuthStorage() {
  sessionStorage.clear();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const logout = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore logout failures; local auth state must still be cleared.
    } finally {
      setUser(null);
      clearAuthStorage();
      window.location.assign("/login");
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadCurrentUser() {
      try {
        // A pending first-login password change must be finished from the login page.
        const session = await getSession();
        if (!session || mustChangePassword(session)) {
          if (session) await supabase.auth.signOut();
          if (isMounted) setUser(null);
          return;
        }
        const nextUser = await buildUser();
        if (!nextUser) {
          await logout();
          return;
        }

        if (isMounted) {
          setUser(nextUser);
        }
      } catch {
        if (isMounted) {
          setUser(null);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadCurrentUser();

    return () => {
      isMounted = false;
    };
  }, [logout]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const intervalId = window.setInterval(async () => {
      try {
        // supabase-js refreshes tokens itself; a missing session means it could not.
        const session = await getSession();
        if (!session || isSessionExpired(session)) {
          await logout();
        }
      } catch {
        await logout();
      }
    }, 60_000);

    return () => window.clearInterval(intervalId);
  }, [logout, user]);

  const login = async (email: string, password: string): Promise<LoginResult> => {
    clearAuthStorage();
    const trimmedEmail = email.trim();

    const { data, error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
    if (error) throw error;

    if (mustChangePassword(data.session)) {
      return { status: "challenge", step: "NEW_PASSWORD_REQUIRED" };
    }

    return { status: "done", role: await completeSignIn(trimmedEmail) };
  };

  const completeSignIn = async (fallbackEmail = "") => {
    const nextUser = await buildUser(fallbackEmail);
    if (!nextUser) {
      await logout();
      return null;
    }

    setUser(nextUser);
    return nextUser.role;
  };

  const setNewPassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    if (error) throw error;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        login,
        completeSignIn,
        setNewPassword,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
}
