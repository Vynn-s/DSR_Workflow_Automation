import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { fetchAuthSession, fetchUserAttributes, getCurrentUser, signIn, signOut } from "aws-amplify/auth";
import api from "../lib/api";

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

function getRoleFromSessionGroups(session: Awaited<ReturnType<typeof fetchAuthSession>>): UserRole {
  const groups = session.tokens?.idToken?.payload["cognito:groups"];

  if (Array.isArray(groups)) {
    const names = groups.map(String);
    // Highest privilege wins; Cognito group order is not meaningful.
    for (const role of [UserRole.ADMIN, UserRole.PARISH_PRIEST, UserRole.PARISH_SECRETARY]) {
      if (names.includes(role)) return role;
    }
  }

  return UserRole.REQUESTER;
}

type MeUser = { id?: string; email?: string; name?: string; role?: string; ministryId?: string | null };

// DB role is the source of truth; fall back to Cognito groups only on non-401 failures.
async function fetchMe(): Promise<MeUser | null> {
  try {
    const res = await api.get<{ user: MeUser }>("/auth/me");
    return res.user ?? null;
  } catch (err) {
    if ((err as { response?: { status?: number } })?.response?.status === 401) throw err;
    return null;
  }
}

async function buildUser(fallbackEmail = ""): Promise<User | null> {
  const [session, currentUser, attributes] = await Promise.all([
    fetchAuthSession(),
    getCurrentUser(),
    fetchUserAttributes(),
  ]);
  if (isSessionExpired(session)) return null;

  const me = await fetchMe();
  const email = me?.email ?? attributes.email ?? fallbackEmail;
  return {
    id: me?.id ?? currentUser.userId,
    email,
    name: me?.name ?? attributes.name ?? currentUser.username ?? email,
    role: me?.role ? mapGroupToRole(me.role) : getRoleFromSessionGroups(session),
    ministryId: (me ? me.ministryId : attributes["custom:ministryId"]) || undefined,
  };
}

function isSessionExpired(session: Awaited<ReturnType<typeof fetchAuthSession>>): boolean {
  const expiresAt = session.tokens?.idToken?.payload.exp;
  return typeof expiresAt === "number" && expiresAt * 1000 <= Date.now();
}

function clearAuthStorage() {
  sessionStorage.clear();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const logout = useCallback(async () => {
    try {
      await signOut({ global: true });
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
        await getCurrentUser();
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
        const session = await fetchAuthSession();
        if (isSessionExpired(session)) {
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

    try {
      await signOut();
    } catch {
      // No active session to clear before sign-in.
    }

    const result = await signIn({ username: trimmedEmail, password });
    const step = result.nextStep?.signInStep;

    if (!result.isSignedIn && step && step !== "DONE") {
      return { status: "challenge", step };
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

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        login,
        completeSignIn,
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
