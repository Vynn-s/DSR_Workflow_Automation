import { useEffect, useState } from "react";
import { Outlet, NavLink, useLocation, useNavigate } from "react-router";
import { LogOut, LayoutDashboard, Calendar, FileText, BarChart3, Bell, Moon, Sun, Plus, ShieldCheck, type LucideIcon } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import api from "../../lib/api";

interface LayoutProps {
  role: "requester" | "approver" | "admin";
}

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };

const ROLE_LABELS: Record<string, string> = {
  REQUESTER: "Requester",
  PARISH_SECRETARY: "Parish Secretary",
  PARISH_PRIEST: "Parish Priest",
  ADMIN: "Administrator",
};

function navItems(role: LayoutProps["role"], userRole?: string): NavItem[] {
  const canAdmin = userRole === "ADMIN" || userRole === "PARISH_PRIEST";
  if (role === "requester") {
    return [
      { to: "/requester", label: "My Requests", icon: LayoutDashboard, end: true },
      { to: "/requester/new-request", label: "New Request", icon: Plus },
      { to: "/requester/availability", label: "Availability", icon: Calendar },
    ];
  }
  if (role === "approver") {
    return [
      { to: "/approver", label: "Approvals", icon: FileText, end: true },
      { to: "/approver/availability", label: "Availability", icon: Calendar },
      ...(canAdmin ? [{ to: "/admin", label: "Admin", icon: ShieldCheck, end: true }] : []),
    ];
  }
  return [
    { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/approver", label: "Approvals", icon: FileText, end: true },
    { to: "/admin/audit-log", label: "Audit Log", icon: BarChart3 },
    { to: "/admin/availability", label: "Availability", icon: Calendar },
  ];
}

export function Layout({ role }: LayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout, user } = useAuth();
  const [unread, setUnread] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "dark";
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  // Refresh the unread badge on every navigation (e.g. after reading items in the Notification Center).
  useEffect(() => {
    let active = true;
    api
      .get<{ unreadCount?: number }>("/notifications", { params: { limit: 1 } })
      .then((res) => { if (active) setUnread(res.unreadCount ?? 0); })
      .catch(() => { /* badge is optional; the Notifications page shows its own error */ });
    return () => { active = false; };
  }, [location.pathname]);

  const navLinkClassName = ({ isActive }: { isActive: boolean }) =>
    `relative flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 sm:px-4 ${
      isActive
        ? "border-brand bg-brand text-white shadow-sm"
        : "border-zinc-300 bg-transparent text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
    }`;

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const roleLabel = (user && ROLE_LABELS[user.role]) ?? role;

  return (
    <div className="min-h-screen flex flex-col bg-white text-zinc-900 dark:bg-[#030712] dark:text-zinc-100" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white">
        Skip to content
      </a>

      {/* Header and nav stay together; sticky from sm up (on phones the 3-row nav would eat the screen) */}
      <div className="relative z-50 border-b sm:sticky sm:top-0 border-zinc-200 bg-white/90 backdrop-blur-md dark:border-zinc-900 dark:bg-[#030712]/85">
        <header className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="rounded-full bg-gradient-to-tr from-[#0F3B8C] via-[#00A859] to-[#C99700] p-0.5 flex-shrink-0">
                <div className="w-9 h-9 rounded-full bg-white flex items-center justify-center overflow-hidden dark:bg-[#030712]">
                  <img src="/logo.png" alt="San Pedro Cathedral Logo" className="w-8 h-8 object-contain" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                </div>
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm tracking-wide text-zinc-900 dark:text-zinc-100">San Pedro Cathedral</p>
                <p className="hidden sm:block text-xs text-zinc-600 font-medium dark:text-zinc-400">Venue & Facilities Management</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="min-w-0 text-right" title={user?.email}>
                <p className="max-w-[7rem] truncate text-xs font-semibold text-zinc-900 sm:max-w-[12rem] dark:text-zinc-100">{user?.name || user?.email}</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                title={theme === "dark" ? "Light mode" : "Dark mode"}
              >
                {theme === "dark" ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                aria-label="Log out"
                className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-zinc-300 px-3 text-sm text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 transition-colors sm:px-4 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Log out</span>
              </button>
            </div>
          </div>
        </header>

        <nav aria-label="Main" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-3">
          {/* Wraps instead of scrolling so every destination stays visible at 375px */}
          <div className="flex flex-wrap gap-2">
            {navItems(role, user?.role).map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={navLinkClassName}>
                <Icon className="w-4 h-4" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
            <NavLink
              to={`/${role}/notifications`}
              className={navLinkClassName}
              aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              Notifications
              {unread > 0 && (
                <span className="ml-0.5 min-w-5 rounded-full bg-red-600 px-1.5 text-center text-xs font-bold leading-5 text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </NavLink>
          </div>
        </nav>
      </div>

      <main id="main" tabIndex={-1} className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 focus:outline-none">
        <Outlet />
      </main>

      <footer className="bg-white border-t border-zinc-200 text-zinc-600 mt-auto dark:bg-[#030712] dark:border-zinc-900 dark:text-zinc-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <p className="text-sm text-center">San Pedro Cathedral Venue Management System © 2026</p>
        </div>
      </footer>
    </div>
  );
}
