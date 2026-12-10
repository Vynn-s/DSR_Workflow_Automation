import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { Eye, EyeOff, Moon, Sun } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { isPathAllowedForRole, roleDashboards } from "../../components/ProtectedRoute";

function friendlyAuthError(err: unknown): string {
  const { code, status } = (err as { code?: string; status?: number }) ?? {};
  if (code === "invalid_credentials") return "Incorrect email or password.";
  if (code === "weak_password" || code === "same_password") return "That password does not meet the requirements. Try a longer, more complex one.";
  if (code === "over_request_rate_limit" || status === 429) return "Too many attempts. Please wait a moment and try again.";
  return "Unable to sign in right now. Please try again.";
}



export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, completeSignIn, setNewPassword: saveNewPassword, user, isLoading: authLoading } = useAuth();
  const [needsNewPassword, setNeedsNewPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "dark";
    return (localStorage.getItem("theme") as "light" | "dark" | null) ?? "dark";
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Login — CathedralFlow";
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  const resolveTarget = (role: string | null) => {
    const from = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;
    const dashboard = role ? roleDashboards[role] : undefined;
    if (!role || !dashboard) return null;
    return from?.pathname && isPathAllowedForRole(from.pathname, role)
      ? `${from.pathname}${from.search ?? ""}`
      : dashboard;
  };

  const goToDashboard = (role: string | null) => {
    const target = resolveTarget(role);
    if (target) navigate(target, { replace: true });
    else setError("Your account has no portal access. Please contact the parish office.");
  };

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const result = await login(email.trim(), password);

      if (result.status === "done") {
        goToDashboard(result.role);
      } else if (result.step === "NEW_PASSWORD_REQUIRED") {
        setNeedsNewPassword(true);
      } else {
        setError("This account needs an extra sign-in step that this portal does not support. Please contact the parish office.");
      }
    } catch (loginError) {
      setError(friendlyAuthError(loginError));
    } finally {
      setIsLoading(false);
    }
  };

  const handleNewPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      await saveNewPassword(newPassword);
      goToDashboard(await completeSignIn(email.trim()));
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  if (!authLoading && user && !needsNewPassword) {
    return <Navigate to={resolveTarget(user.role) ?? "/"} replace />;
  }

  return (
    <div className="min-h-screen bg-white dark:bg-[#030712] flex items-center justify-center p-4 text-zinc-900 dark:text-zinc-100">
      <button
        type="button"
        onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}
        className="fixed right-5 top-5 z-10 p-2 rounded-xl bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors duration-150"
        aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      >
        {theme === "dark" ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
      </button>
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 shadow-2xl max-w-4xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[500px]">
        <div className="md:col-span-5 bg-gradient-to-b from-[#0F3B8C] to-[#0d1e3d] p-8 flex flex-col justify-between relative border-r border-zinc-900 text-center overflow-hidden">
          <div className="absolute top-0 left-0 w-64 h-64 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />
          <div className="flex items-center justify-center gap-2">
            <img src="/logo.png" alt="San Pedro Cathedral Logo" className="w-5 h-5 object-contain" />
            <span className="text-xs font-black uppercase tracking-widest text-white dark:text-white">San Pedro Cathedral</span>
          </div>

          <div className="w-full max-w-[210px] mx-auto aspect-square bg-white rounded-full p-4 relative flex flex-col justify-center items-center shadow-2xl border-4 border-amber-400">
            <img src="/logo.png" alt="San Pedro Cathedral Logo" className="w-full h-full object-contain" />
          </div>

          <div className="space-y-1">
            <p className="text-xs font-bold text-amber-400">Archdiocese of Davao</p>
            <p className="text-xs text-blue-100">Parish venue booking and approvals</p>
          </div>
        </div>

        <div className="md:col-span-7 p-8 sm:p-12 flex flex-col justify-center bg-white dark:bg-zinc-950/60">
          <div className="max-w-sm w-full mx-auto space-y-6 text-left">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Welcome to San Pedro Cathedral Portal</h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Please sign in with your parish credentials to continue.</p>
            </div>

            {error ? (
              <p className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-semibold dark:bg-red-950/40 dark:border-red-500/20 dark:text-red-400" role="alert" id="login-error">
                {error}
              </p>
            ) : null}

            {needsNewPassword ? (
            <form onSubmit={handleNewPassword} className="space-y-4">
              <div>
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Set a new password</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Your account was created by an administrator. Choose a new password (at least 8 characters) to continue.</p>
              </div>
              <div>
                <label htmlFor="new-password" className="block text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">New password</label>
                <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} maxLength={256} required aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#0F3B8C]" />
              </div>
              <div>
                <label htmlFor="confirm-password" className="block text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">Confirm new password</label>
                <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={8} maxLength={256} required aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#0F3B8C]" />
              </div>
              <button type="submit" disabled={isLoading} className="w-full bg-[#0F3B8C] text-white hover:bg-[#0d3380] rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors duration-150 disabled:opacity-70 disabled:cursor-not-allowed">
                {isLoading ? "Saving..." : "Set password and continue"}
              </button>
            </form>
            ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="email" className="block text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  Email or Username
                </label>
                <div className="relative">
                  <input
                    id="email"
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={254}
                    className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#0F3B8C]"
                    placeholder="Email or username"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "login-error" : undefined}
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    maxLength={256}
                    className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl pl-4 pr-10 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#0F3B8C]"
                    placeholder="••••••••••••"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "login-error" : undefined}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors duration-150"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-[#0F3B8C] text-white hover:bg-[#0d3380] hover:text-white dark:hover:bg-[#1a4fab] dark:hover:text-white rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors duration-150 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isLoading ? "Verifying parish credentials..." : "Continue to Portal"}
              </button>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Forgot your password? Contact the parish office.</p>
            </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
