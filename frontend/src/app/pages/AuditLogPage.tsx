import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Filter, Activity, TrendingUp, Eye, User, Clock, FileText, MapPin, RefreshCw } from "lucide-react";
import api from "../../lib/api";
import { AnimatedNumber, EmptyState, ErrorState, PageHeader, SkeletonBlock, SkeletonRows } from "../components/ui/page";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";

interface AuditEntry {
  id: string;
  rawAction?: string;
  createdAt?: string;
  timestamp: string;
  user: string;
  role: string;
  action: string;
  details: string;
  fullDetails?: {
    userAgent?: string;
    requestId?: string; // human-friendly/short display
    requestIdRaw?: string; // raw UUID or canonical id
    requestIdAltRaw?: string; // alternate id present in details if different
    requestIdAlt?: string; // short display for alternate id
    requestStartDateTime?: string;
    requestEndDateTime?: string;
    requestEventName?: string;
    requestPurpose?: string;
    requestAttendees?: number;
    requestStatus?: string;
    requestMinistry?: string;
    requesterName?: string;
    venue?: string;
    previousValue?: string;
    newValue?: string;
    affectedUsers?: string[];
    systemNotes?: string;
  };
}

type AuditRole = "REQUESTER" | "PARISH_SECRETARY" | "PARISH_PRIEST" | "ADMIN";

type AuditLogItem = {
  id: string;
  action: string;
  createdAt: string;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
  performedBy?: {
    id: string;
    name: string;
    email: string;
    role: AuditRole;
  } | null;
  venueRequest?: {
    id: string;
    eventName?: string;
    purpose?: string;
    startDateTime?: string;
    endDateTime?: string;
    attendees?: number;
    status?: string;
    venue?: { id: string; name: string } | null;
    requester?: { id: string; name: string; email: string } | null;
    ministry?: { id: string; name: string } | null;
  } | null;
};

type AuditLogsResponse = {
  success: boolean;
  data: {
    items: AuditLogItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

type AuditStats = {
  totalRequestsThisMonth: number;
  totalApprovedRequests: number;
  totalRejectedRequests: number;
  averageApprovalTimeHours: number;
  totalConflictsDetected: number;
  rejectionRate: number;
  requestsByMinistry: Array<{
    ministryId: string;
    ministryName: string;
    total: number;
  }>;
  weeklyRequestVolume: Array<{
    weekStart: string;
    weekEnd: string;
    total: number;
  }>;
};

type RoleFilter = "All" | "REQUESTER" | "APPROVER" | "ADMIN";

function formatRole(role?: AuditRole): string {
  switch (role) {
    case "REQUESTER":
      return "Requester";
    case "ADMIN":
      return "Administrator";
    case "PARISH_SECRETARY":
    case "PARISH_PRIEST":
      return "Approver";
    default:
      return "System";
  }
}

function roleBadgeClass(role: string): string {
  if (role === "Administrator") return "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20";
  if (role === "Approver") return "bg-[#0F3B8C]/20 text-[#0F3B8C] dark:text-blue-300 border-[#0F3B8C]/30";
  return "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800";
}

function formatAction(action: string): string {
  switch (action) {
    case "REQUEST_CREATED":
      return "Submitted Request";
    case "REQUEST_RESUBMITTED":
      return "Resubmitted Request";
    case "REQUEST_APPROVED":
      return "Approved Request";
    case "REQUEST_REJECTED":
      return "Rejected Request";
    case "REQUEST_REVISION_REQUESTED":
      return "Requested Revision";
    case "DSS_EVALUATION":
      return "DSS Evaluation";
    case "EVENT_REPORT_SUBMITTED":
      return "Submitted Event Report";
    case "EVENT_REPORT_UPDATED":
      return "Updated Event Report";
    default:
      return action.replace(/_/g, " ");
  }
}

function isVisibleAuditAction(action: string): boolean {
  return action !== "DSS_EVALUATION";
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function formatTimeOnly(value?: string): string {
  if (!value) {
    return "N/A";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDateTime(value?: string): string {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  } catch {
    toast.error("Unable to copy to clipboard");
  }
}

function getRoleQueryValue(role: RoleFilter): string | undefined {
  switch (role) {
    case "REQUESTER":
    case "APPROVER":
    case "ADMIN":
      return role;
    default:
      return undefined;
  }
}

function mapAuditEntry(item: AuditLogItem): AuditEntry {
  const details = item.details ?? {};
  const rawPrimary = item.venueRequest?.id ?? undefined;
  const rawDetailsId = getString((details as any).requestId);
  let requestIdDisplay: string | undefined = undefined;
  let requestIdAltRaw: string | undefined = undefined;
  let requestIdAltDisplay: string | undefined = undefined;

  function shortId(id?: string) {
    if (!id) return undefined;
    // If UUID-like, use first segment as an easy lookup token
    const parts = id.split("-");
    if (parts.length > 1) return `REQ-${parts[0].toUpperCase()}`;
    return id;
  }

  if (rawPrimary && rawDetailsId) {
    if (rawPrimary === rawDetailsId) {
      requestIdDisplay = shortId(rawPrimary);
    } else {
      requestIdDisplay = shortId(rawPrimary);
      requestIdAltRaw = rawDetailsId;
      requestIdAltDisplay = shortId(rawDetailsId);
    }
  } else if (rawPrimary) {
    requestIdDisplay = shortId(rawPrimary);
  } else if (rawDetailsId) {
    requestIdDisplay = shortId(rawDetailsId);
  }
  const venue = item.venueRequest?.venue?.name ?? getString(details.venue) ?? getString(details.venueName);
  const previousValue = getString(details.previousStatus) ?? getString(details.previousValue);
  const newValue = getString(details.nextStatus) ?? getString(details.newValue) ?? getString(details.decision);
  const systemNotes = getString(details.remarks) ?? getString(details.systemNotes) ?? getString(details.decision);
  const affectedUsers = Array.isArray(details.affectedUsers)
    ? details.affectedUsers.filter((value): value is string => typeof value === "string")
    : undefined;
  const requestStartDateTime = item.venueRequest?.startDateTime;
  const requestEndDateTime = item.venueRequest?.endDateTime;
  const requestEventName = item.venueRequest?.eventName ?? getString(details.eventName);
  const requestPurpose = item.venueRequest?.purpose ?? getString(details.purpose);
  const requestAttendees = typeof item.venueRequest?.attendees === "number"
    ? item.venueRequest.attendees
    : undefined;
  const requestStatus = item.venueRequest?.status ?? getString(details.requestStatus);
  let requestMinistry = item.venueRequest?.ministry?.name ?? getString(details.ministry) ?? getString(details.ministryName);

  // If the ministry value is a UUID, make it more readable by showing a short token.
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (requestMinistry && uuidRegex.test(requestMinistry)) {
    const short = requestMinistry.split("-")[0];
    requestMinistry = `Ministry ${short.toUpperCase()}`;
  }
  const requesterName = item.venueRequest?.requester?.name ?? getString(details.requesterName);

  return {
    id: item.id,
    rawAction: item.action,
    createdAt: item.createdAt,
    timestamp: item.createdAt,
    user: item.performedBy?.name ?? "System",
    role: formatRole(item.performedBy?.role),
    action: formatAction(item.action),
    details: venue
      ? `${formatAction(item.action)}${requestIdDisplay ? ` ${requestIdDisplay}` : ""} at ${venue}`
      : requestIdDisplay
      ? `${formatAction(item.action)} ${requestIdDisplay}`
      : formatAction(item.action),
    fullDetails: {
      userAgent: getString(details.userAgent),
      requestId: requestIdDisplay,
      requestIdRaw: rawPrimary ?? rawDetailsId,
      requestIdAltRaw,
      requestIdAlt: requestIdAltDisplay,
      requestStartDateTime,
      requestEndDateTime,
      requestEventName,
      requestPurpose,
      requestAttendees,
      requestStatus,
      requestMinistry,
      requesterName,
      venue,
      previousValue,
      newValue,
      affectedUsers,
      systemNotes,
    },
  };
}

export function AuditLogPage() {
  const [filterRole, setFilterRole] = useState<RoleFilter>("All");
  const [filterAction, setFilterAction] = useState<string>("All");
  const [filterDate, setFilterDate] = useState<string>("");
  const [selectedEntry, setSelectedEntry] = useState<AuditEntry | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [auditStats, setAuditStats] = useState<AuditStats | null>(null);
  const [auditTotal, setAuditTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    document.title = "Audit Log — CathedralFlow";

    let mounted = true;

    async function loadAuditData(showSkeleton = false) {
      if (showSkeleton) setLoading(true);

      const params: Record<string, string> = {};

      const roleQueryValue = getRoleQueryValue(filterRole);

      if (roleQueryValue) {
        params.role = roleQueryValue;
      }

      if (filterAction !== "All") {
        params.action = filterAction;
      }

      if (filterDate) {
        // Parish day bounds in Asia/Manila (UTC+8, no DST).
        const start = new Date(`${filterDate}T00:00:00+08:00`);
        const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
        params.dateFrom = start.toISOString();
        params.dateTo = end.toISOString();
      }

      const [logsResult, statsResult] = await Promise.allSettled([
        api.get<AuditLogsResponse>("/audit", { params: { ...params, page: String(page), limit: "50" } }),
        api.get<AuditStats>("/audit/stats", { params }),
      ]);

      if (!mounted) {
        return;
      }

      if (logsResult.status === "fulfilled") {
        const visibleEntries = (logsResult.value.data.items ?? [])
          .filter((item) => isVisibleAuditAction(item.action))
          .map(mapAuditEntry);

        setError(null);
        setAuditTotal(logsResult.value.data.total ?? 0);
        setTotalPages(Math.max(1, logsResult.value.data.totalPages ?? 1));
        setAuditLogs(visibleEntries);
      } else {
        console.warn("Failed to load audit logs");
        setAuditTotal(0);
        setTotalPages(1);
        setAuditLogs([]);
        setError("Unable to load audit logs right now.");
      }

      if (statsResult.status === "fulfilled") {
        setAuditStats(statsResult.value);
      } else {
        console.warn("Failed to load audit stats");
        setAuditStats(null);
      }

      setLoading(false);
    }

    void loadAuditData(true);

    const refreshOnFocus = () => {
      if (document.visibilityState === "visible") {
        void loadAuditData();
      }
    };

    const refreshInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadAuditData();
      }
    }, 30000);

    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);

    return () => {
      mounted = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, [filterAction, filterDate, filterRole, page, reloadKey]);

  const requestsSubmitted = auditLogs.filter((entry) => entry.rawAction === "REQUEST_CREATED").length;
  const approvalsMade = auditLogs.filter((entry) => entry.rawAction === "REQUEST_APPROVED").length;
  const averageTurnaround = auditStats ? `${auditStats.averageApprovalTimeHours.toFixed(1)} hours` : "N/A";

  return (
    <div>
      <div className="mb-8">
        <PageHeader
          title="Audit Log & Reports"
          description="Who did what, and when. Filter by role, action, or date."
          breadcrumbs={[{ label: "Dashboard", to: "/admin" }, { label: "Audit Log" }]}
        />
      </div>

      <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400" aria-live="polite">
        {loading ? "Loading entries…" : `${auditTotal.toLocaleString()} ${auditTotal === 1 ? "entry" : "entries"} match the current filters.`}
      </p>

      {/* Filters */}
      <div className="bg-white dark:bg-zinc-950/60 backdrop-blur-sm border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Filter className="w-5 h-5 text-zinc-400 dark:text-zinc-500" />
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Filters</h2>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="role-filter"
              className="block text-xs font-black uppercase text-zinc-500 dark:text-zinc-400 mb-2"
            >
              Filter by Role
            </label>
            <select
              id="role-filter"
              value={filterRole}
              onChange={(e) => { setFilterRole(e.target.value as RoleFilter); setPage(1); }}
              className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:border-brand"
            >
              <option value="All">All Roles</option>
              <option value="REQUESTER">Requester</option>
              <option value="APPROVER">Approver</option>
              <option value="ADMIN">Administrator</option>
            </select>
          </div>

          <div className="flex-1">
            <label
              htmlFor="action-filter"
              className="block text-xs font-black uppercase text-zinc-500 dark:text-zinc-400 mb-2"
            >
              Filter by Action
            </label>
            <select
              id="action-filter"
              value={filterAction}
              onChange={(e) => { setFilterAction(e.target.value); setPage(1); }}
              className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:border-brand"
            >
              <option value="All">All Actions</option>
              <option value="REQUEST_CREATED">Submitted Request</option>
              <option value="REQUEST_RESUBMITTED">Resubmitted Request</option>
              <option value="REQUEST_APPROVED">Approved Request</option>
              <option value="REQUEST_REJECTED">Rejected Request</option>
              <option value="REQUEST_REVISION_REQUESTED">Requested Revision</option>
            </select>
          </div>

          <div className="flex-1">
            <label
              htmlFor="date-filter"
              className="block text-xs font-black uppercase text-zinc-500 dark:text-zinc-400 mb-2"
            >
              Filter by Date
            </label>
            <input
              id="date-filter"
              type="date"
              value={filterDate}
              onChange={(e) => { setFilterDate(e.target.value); setPage(1); }}
              className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:border-brand"
            />
          </div>

          <button
            onClick={() => {
              setFilterRole("All");
              setFilterAction("All");
              setFilterDate("");
              setPage(1);
            }}
            className="px-4 py-2.5 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl text-xs font-black transition-colors duration-150"
          >
            Clear Filters
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        </div>
      )}

      {/* Audit Log Table */}
      <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-transparent overflow-hidden mb-8">
        <div className="px-6 py-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2">
          <Activity className="w-5 h-5 text-zinc-400 dark:text-zinc-500" />
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Activity Log
          </h2>
          <span className="ml-auto px-3 py-1 bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 text-xs font-black rounded-full">
            {auditTotal} entries
          </span>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[800px]">
            <thead className="sticky top-0 z-10 bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800">
              <tr>
                <th className="px-6 py-4 text-left text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                  Timestamp
                </th>
                <th className="px-6 py-4 text-left text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                  User
                </th>
                <th className="px-6 py-4 text-left text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                  Role
                </th>
                <th className="px-6 py-4 text-left text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                  Action
                </th>
                <th className="px-6 py-4 text-left text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                  Details
                </th>
                <th className="px-6 py-4 text-center text-xs font-black text-zinc-600 dark:text-zinc-400 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-900">
              {!loading && auditLogs.map((entry) => (
                <tr key={entry.id} className="even:bg-zinc-50 dark:even:bg-zinc-900/40 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition-colors duration-150">
                  <td className="px-6 py-4 text-sm text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                    {formatDateTime(entry.timestamp)}
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-zinc-900 dark:text-zinc-200">
                    {entry.user}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex items-center px-3 py-1 text-xs font-medium rounded-full border ${roleBadgeClass(entry.role)}`}
                    >
                      {entry.role}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm font-semibold text-zinc-900 dark:text-zinc-200">
                    {entry.action}
                  </td>
                  <td className="px-6 py-4 text-sm text-zinc-500 dark:text-zinc-400">
                    {entry.details}
                  </td>
                  <td className="px-6 py-4 text-center">
                    <button
                      onClick={() => setSelectedEntry(entry)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#00A859] hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 rounded-md transition-colors duration-150"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!loading && auditLogs.length > 0 && (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-900 md:hidden">
            {auditLogs.map((entry) => (
              <li key={entry.id} className="space-y-2 px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-200">{entry.action}</p>
                  <span
                    className={`inline-flex shrink-0 items-center px-3 py-1 text-xs font-medium rounded-full border ${roleBadgeClass(entry.role)}`}
                  >
                    {entry.role}
                  </span>
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-300">{formatDateTime(entry.timestamp)} · {entry.user}</p>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 break-words">{entry.details}</p>
                <button
                  onClick={() => setSelectedEntry(entry)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 -ml-3 text-xs font-bold text-[#00A859] hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 rounded-md transition-colors duration-150"
                >
                  <Eye className="w-3.5 h-3.5" />
                  View Details
                </button>
              </li>
            ))}
          </ul>
        )}

        {loading && (
          <div className="p-4"><SkeletonRows rows={4} /></div>
        )}

        {auditLogs.length === 0 && !loading && (
          <div className="p-6"><EmptyState icon={Activity} title="No audit entries found" description="Try adjusting your filters or check back after new workflow activity." /></div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-zinc-200 px-6 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          <p>Showing {auditLogs.length} of {auditTotal} results · Page {page} of {totalPages}</p>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 disabled:pointer-events-none dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">Prev</button>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 disabled:pointer-events-none dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">Next</button>
          </div>
        </div>
      </div>

      {/* Summary Statistics */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <TrendingUp className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Utilization Reports
          </h2>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6">
            <p className="text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Total Actions Logged</p>
            {loading ? <SkeletonBlock className="h-9 w-20" /> : <p className="text-3xl font-semibold text-zinc-900 dark:text-zinc-100"><AnimatedNumber value={auditTotal} /></p>}
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6">
            <p className="text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Requests Submitted</p>
            {loading ? <SkeletonBlock className="h-9 w-20" /> : <p className="text-3xl font-semibold text-zinc-900 dark:text-zinc-100"><AnimatedNumber value={auditStats?.totalRequestsThisMonth ?? requestsSubmitted} /></p>}
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6">
            <p className="text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Approvals Made</p>
            {loading ? <SkeletonBlock className="h-9 w-20" /> : <p className="text-3xl font-semibold text-zinc-900 dark:text-zinc-100"><AnimatedNumber value={auditStats?.totalApprovedRequests ?? approvalsMade} /></p>}
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6">
            <p className="text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Average Turnaround</p>
            {loading ? <SkeletonBlock className="h-9 w-24" /> : <p className="text-3xl font-semibold text-zinc-900 dark:text-zinc-100">{averageTurnaround}</p>}
          </div>
        </div>

        {auditStats && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6">
              <p className="text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-4">Requests by Ministry</p>
              <div className="space-y-4">
                {auditStats.requestsByMinistry.length > 0 ? auditStats.requestsByMinistry.map((ministry) => (
                  <div key={ministry.ministryId}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="font-medium text-zinc-900 dark:text-zinc-200">{ministry.ministryName}</span>
                      <span className="text-zinc-500 dark:text-zinc-400">{ministry.total}</span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-500"
                        style={{
                          width:
                            ministry.total > 0
                              ? `${Math.max(8, (ministry.total / Math.max(1, auditStats.totalRequestsThisMonth)) * 100)}%`
                              : "0%",
                        }}
                      />
                    </div>
                  </div>
                )) : (
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">No ministry activity yet.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6">
              <p className="text-xs text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-4">Weekly Request Volume</p>
              <div className="space-y-4">
                {auditStats.weeklyRequestVolume.map((week) => (
                  <div key={week.weekStart}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="font-medium text-zinc-900 dark:text-zinc-200">{new Date(week.weekStart).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                      <span className="text-zinc-500 dark:text-zinc-400">{week.total}</span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${week.total > 0 ? Math.max(8, Math.min(100, week.total * 12)) : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <Dialog open={selectedEntry !== null} onOpenChange={(open) => { if (!open) setSelectedEntry(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {selectedEntry && (
            <>
              <DialogHeader>
                <DialogTitle>Activity Details</DialogTitle>
                <DialogDescription>Entry ID: {selectedEntry.id}</DialogDescription>
              </DialogHeader>
              <div className="space-y-6">
              {/* Basic Info */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <User className="w-3.5 h-3.5" />
                    User
                  </p>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{selectedEntry.user}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    Timestamp
                  </p>
                  <p className="text-sm text-zinc-900 dark:text-zinc-100">{formatDateTime(selectedEntry.timestamp)}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2">Role</p>
                  <span
                    className={`inline-flex items-center px-3 py-1 text-xs font-medium rounded-full border ${
                      selectedEntry.role === "Administrator"
                        ? "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/10 dark:text-purple-300 dark:border-purple-500/20"
                        : selectedEntry.role === "Approver"
                        ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/20"
                        : "bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800"
                    }`}
                  >
                    {selectedEntry.role}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2">Action Type</p>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{selectedEntry.action}</p>
                </div>
              </div>

              {/* Description */}
              <div>
                <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" />
                  Action Description
                </p>
                <p className="text-sm text-zinc-900 dark:text-zinc-100 bg-zinc-50 dark:bg-zinc-900 p-3 rounded-lg">
                  {selectedEntry.details}
                </p>
              </div>

              {selectedEntry.fullDetails && (
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-6">
                  <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-4">Request Snapshot</h4>

                  <div className="grid grid-cols-2 gap-4 text-sm">
                    {selectedEntry.fullDetails.requestId && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Request ID</p>
                        <p className="font-mono text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestId}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestStatus && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Status</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestStatus}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestEventName && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Specific Event</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestEventName}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requesterName && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Requester</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requesterName}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestMinistry && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Ministry</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestMinistry}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestStartDateTime && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Start Time</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{formatTimeOnly(selectedEntry.fullDetails.requestStartDateTime)}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestEndDateTime && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">End Time</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{formatTimeOnly(selectedEntry.fullDetails.requestEndDateTime)}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.venue && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Venue</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.venue}</p>
                      </div>
                    )}

                    {typeof selectedEntry.fullDetails.requestAttendees === "number" && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Attendees</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestAttendees}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestPurpose && (
                      <div className="col-span-2">
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-1">Purpose</p>
                        <p className="text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestPurpose}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Full Details */}
              {selectedEntry.fullDetails && (
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-6">
                  <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-4">Technical Details</h4>
                  
                  <div className="space-y-4">
                    {selectedEntry.fullDetails.userAgent && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2">User Agent</p>
                        <p className="text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-900 p-3 rounded-lg break-all">
                          {selectedEntry.fullDetails.userAgent}
                        </p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.requestIdRaw && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2">Request ID</p>
                        <div className="flex items-center gap-3">
                          <p className="text-sm font-mono text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.requestId ?? selectedEntry.fullDetails.requestIdRaw}</p>
                          <button
                            onClick={() => void copyText(selectedEntry.fullDetails?.requestIdRaw ?? "")}
                            className="px-3 py-1 text-xs bg-zinc-100 dark:bg-zinc-900 rounded-md hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors duration-150"
                          >
                            Copy
                          </button>
                        </div>

                        {selectedEntry.fullDetails.requestIdAltRaw && (
                          <div className="mt-2">
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-1">Alternate ID</p>
                            <div className="flex items-center gap-3">
                              <p className="text-xs font-mono text-zinc-700 dark:text-zinc-300">{selectedEntry.fullDetails.requestIdAlt ?? selectedEntry.fullDetails.requestIdAltRaw}</p>
                              <button
                                onClick={() => void copyText(selectedEntry.fullDetails?.requestIdAltRaw ?? "")}
                                className="px-2 py-0.5 text-xs bg-zinc-100 dark:bg-zinc-900 rounded-md hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors duration-150"
                              >
                                Copy
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {selectedEntry.fullDetails.venue && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          Venue
                        </p>
                        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{selectedEntry.fullDetails.venue}</p>
                      </div>
                    )}

                    {selectedEntry.fullDetails.previousValue && selectedEntry.fullDetails.newValue && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                          <RefreshCw className="w-3.5 h-3.5" />
                          Value Change
                        </p>
                        <div className="flex items-center gap-3">
                          <div className="flex-1 bg-rose-50 border border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/20 px-3 py-2 rounded-lg">
                            <p className="text-xs text-rose-600 dark:text-rose-300 mb-1">Previous</p>
                            <p className="text-sm font-semibold text-rose-900 dark:text-rose-100">{selectedEntry.fullDetails.previousValue}</p>
                          </div>
                          <div className="text-zinc-400 dark:text-zinc-500">→</div>
                          <div className="flex-1 bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20 px-3 py-2 rounded-lg">
                            <p className="text-xs text-emerald-600 dark:text-emerald-300 mb-1">New</p>
                            <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">{selectedEntry.fullDetails.newValue}</p>
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedEntry.fullDetails.affectedUsers && selectedEntry.fullDetails.affectedUsers.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2">Affected Users</p>
                        <div className="flex flex-wrap gap-2">
                          {selectedEntry.fullDetails.affectedUsers.map((user, index) => (
                            <span key={index} className="px-3 py-1 bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/20 rounded-full text-xs">
                              {user}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEntry.fullDetails.systemNotes && (
                      <div>
                        <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider mb-2">System Notes</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300 bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20 p-3 rounded-lg">
                          {selectedEntry.fullDetails.systemNotes}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
              <DialogFooter>
                <button
                  type="button"
                  onClick={() => setSelectedEntry(null)}
                  className="w-full rounded-xl border border-zinc-300 px-4 py-2 text-sm text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  Close
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
