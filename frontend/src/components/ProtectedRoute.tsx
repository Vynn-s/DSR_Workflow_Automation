import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";

interface ProtectedRouteProps {
  allowedRoles: string[];
}

export const roleDashboards: Record<string, string> = {
  REQUESTER: "/requester",
  PARISH_SECRETARY: "/approver",
  PARISH_PRIEST: "/admin",
  ADMIN: "/admin",
};

const roleAreas: Record<string, string[]> = {
  "/requester": ["REQUESTER"],
  "/approver": ["PARISH_SECRETARY", "PARISH_PRIEST", "ADMIN"],
  "/admin": ["PARISH_PRIEST", "ADMIN"],
};

/** True when `path` is inside an area the role may open (used for post-login redirects). */
export function isPathAllowedForRole(path: string, role: string): boolean {
  const area = Object.keys(roleAreas).find((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  return Boolean(area && roleAreas[area].includes(role));
}

function LoadingSpinner() {
  return (
    <div role="status" className="flex min-h-screen items-center justify-center bg-white dark:bg-[#030712]">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-zinc-300 border-t-zinc-900 motion-reduce:animate-none dark:border-zinc-700 dark:border-t-zinc-100" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingSpinner />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <NoAccessRedirect to={roleDashboards[user.role] ?? "/login"} />;
  }

  return <Outlet />;
}

function NoAccessRedirect({ to }: { to: string }) {
  useEffect(() => {
    toast.info("That page isn't available for your role, so we brought you to your dashboard.", { id: "no-access" });
  }, []);
  return <Navigate to={to} replace />;
}

export default ProtectedRoute;
