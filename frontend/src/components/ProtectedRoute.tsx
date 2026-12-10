import { Navigate, Outlet, useLocation } from "react-router";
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
    <div className="flex min-h-screen items-center justify-center">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-300 border-t-slate-900" />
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
    return <Navigate to={roleDashboards[user.role] ?? "/login"} replace />;
  }

  return <Outlet />;
}

export default ProtectedRoute;
