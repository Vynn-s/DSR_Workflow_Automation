import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { CheckCircle, XCircle, FileText, User, Calendar as CalendarIcon, Paperclip, Download, AlertCircle, CheckCircle2, Brain, TrendingUp, Shield, AlertTriangle, Sparkles, ArrowLeft } from "lucide-react";
import { formatRequestId } from "../../lib/requestId";
import { fetchVenues, type LiveVenue } from "../../lib/venues";
import api from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { AnimatedNumber, EmptyState, ErrorState, PageHeader, SkeletonBlock, SkeletonRows } from "../components/ui/page";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs";
import { statusBadgeClass, statusLabel } from "../../lib/status";

interface Attachment {
  id: string;
  name: string;
  type: string;
  size: string;
  uploadedDate: string;
  dataUrl: string;
}

interface Signature {
  role: string;
  signatory: string;
  status: "signed" | "pending";
  required?: boolean;
  priestId?: string;
  priestName?: string;
  signedDate?: string;
}

type EventReport = {
  id: string;
  requestId: string;
  report: string;
  submittedAt: string;
};

interface DSSRecommendation {
  decision: "approve" | "review" | "reject";
  confidence: number;
  reasons: string[];
  risks: string[];
  conflicts?: DssApiDecision["conflicts"];
}

type DssApiDecision = {
  allPassed: boolean;
  results: Array<{
    ruleName: string;
    passed: boolean;
    message: string;
  }>;
  recommendation: string;
  canProceed: boolean;
  conflicts?: Array<{
    id: string;
    eventName: string;
    purpose: string;
    requesterName: string;
    venueName: string;
    status: string;
    startDateTime: string;
    endDateTime: string;
    startTimeLabel: string;
    endTimeLabel: string;
    dateLabel: string;
  }>;
};

interface Request {
  id: string;
  venueId: string;
  ministryId: string;
  attendees: number;
  startDateTime: string;
  endDateTime: string;
  venue: string;
  date: string;
  time: string;
  purpose: string;
  requester: string;
  queueStatus: "PENDING" | "SECRETARY_REVIEW" | "APPROVED" | "REJECTED" | "REVISION_REQUESTED";
  status: "Approved" | "Rejected" | "Pending" | "Under Review";
  submittedDate: string;
  createdAt?: string;
  attachments?: Attachment[];
  signatures?: Signature[];
  dssRecommendation?: DSSRecommendation;
  approvedById?: string | null;
  approvedByName?: string | null;
  eventReport?: EventReport | null;
}

type ApiApprovalQueueItem = {
  id: string;
  venueId: string;
  ministryId: string;
  attendees: number;
  eventName: string;
  purpose: string;
  startDateTime: string;
  endDateTime: string;
  status: string;
  createdAt: string;
  requester: {
    name: string;
    email: string;
  };
  venue: {
    name: string;
  };
  ministry: {
    name: string;
  };
  approvalActions?: Array<{
    remarks?: string | null;
    createdAt: string;
    approver: {
      id: string;
      name: string;
      email: string;
    };
  }>;
  attachments?: Attachment[];
  signatures?: Signature[];
  eventReport?: EventReport | null;
};

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatTimeRange(startDateTime: string, endDateTime: string) {
  const start = new Date(startDateTime);
  const end = new Date(endDateTime);
  return `${start.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} - ${end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

function mapDssDecision(decision: DssApiDecision): DSSRecommendation {
  const passedRules = decision.results.filter((result) => result.passed).map((result) => result.message);
  const failedRules = decision.results.filter((result) => !result.passed).map((result) => result.message);
  const passedCount = decision.results.filter((result) => result.passed).length;
  const confidence = decision.results.length > 0 ? Math.round((passedCount / decision.results.length) * 100) : 0;
  const recommendation: DSSRecommendation["decision"] = decision.canProceed && confidence >= 85
    ? "approve"
    : confidence >= 70
      ? "review"
      : "reject";

  return {
    decision: recommendation,
    confidence,
    reasons: passedRules.length > 0 ? passedRules : [decision.recommendation],
    risks: failedRules,
    conflicts: decision.conflicts ?? [],
  };
}

function getDssTone(decision?: DSSRecommendation["decision"]) {
  switch (decision) {
    case "approve":
      return {
        panel: "border-emerald-300 bg-gradient-to-br from-emerald-50 via-emerald-100/40 to-emerald-50",
        icon: "bg-gradient-to-br from-emerald-500 to-emerald-600 shadow-emerald-500/40",
        badge: "bg-emerald-600 text-white dark:text-white shadow-emerald-600/30",
        accent: "text-emerald-700",
      };
    case "review":
      return {
        panel: "border-amber-300 bg-gradient-to-br from-amber-50 via-amber-100/40 to-amber-50",
        icon: "bg-gradient-to-br from-amber-500 to-amber-600 shadow-amber-500/40",
        badge: "bg-amber-600 text-white dark:text-white shadow-amber-600/30",
        accent: "text-amber-700",
      };
    case "reject":
    default:
      return {
        panel: "border-rose-300 bg-gradient-to-br from-rose-50 via-rose-100/40 to-rose-50",
        icon: "bg-gradient-to-br from-rose-500 to-rose-600 shadow-rose-500/40",
        badge: "bg-rose-600 text-white dark:text-white shadow-rose-600/30",
        accent: "text-rose-700",
      };
  }
}

function mapApprovalStatus(status: string): Request["status"] {
  switch (status) {
    case "APPROVED":
      return "Approved";
    case "REJECTED":
      return "Rejected";
    case "SECRETARY_REVIEW":
    case "PRIEST_REVIEW":
      return "Under Review";
    case "PENDING":
    default:
      return "Pending";
  }
}

function isActionableQueueStatus(status: Request["queueStatus"]) {
  return status === "PENDING" || status === "SECRETARY_REVIEW";
}

function oldestFirst(list: Request[]) {
  return [...list].sort((a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime());
}

function waitingLabel(createdAt?: string) {
  if (!createdAt) return "Waiting";
  const hours = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 3_600_000));
  return hours >= 24 ? `Waiting ${Math.floor(hours / 24)}d` : `Waiting ${hours}h`;
}

export function ApproverDashboard() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedReviewId = searchParams.get("requestId");
  const returnToAdmin = searchParams.get("from") === "admin";
  const [requests, setRequests] = useState<Request[]>([]);
  const [archivedRequests, setArchivedRequests] = useState<Request[]>([]);
  const [activeTab, setActiveTab] = useState<"queue" | "archive">("queue");
  const [selectedRequest, setSelectedRequest] = useState<Request | null>(null);
  const [remarks, setRemarks] = useState("");
  const [remarksError, setRemarksError] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<"approve" | "reject" | "revise" | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [venues, setVenues] = useState<LiveVenue[]>([]);
  const [venuesLoading, setVenuesLoading] = useState(true);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [archiveLoading, setArchiveLoading] = useState(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [dssLoading, setDssLoading] = useState(false);
  const [dssError, setDssError] = useState<string | null>(null);
  const [priests, setPriests] = useState<Array<{ id: string; name: string; email: string }>>([]);

  const { isLoading: authLoading } = useAuth();

  const handleDownloadAttachment = async (requestId: string, index: number, attachment: Attachment) => {
    // Lists omit file data to stay fast; fetch it for this one request.
    let dataUrl: string | undefined;
    try {
      const detail = await api.get<{ attachments?: Attachment[] }>(`/requests/${requestId}`);
      // Older seed rows link to a file instead of embedding it.
      dataUrl = detail.attachments?.[index]?.dataUrl ?? (detail.attachments?.[index] as { url?: string } | undefined)?.url;
    } catch {
      dataUrl = undefined;
    }
    if (!dataUrl) {
      setActionError(`Unable to download ${attachment.name}. Please try again.`);
      return;
    }
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = attachment.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  useEffect(() => {
    document.title = "Approvals — CathedralFlow";

    if (authLoading) return;
    let isMounted = true;

    async function loadRequests() {
      try {
        setRequestsLoading(true);
        setRequestsError(null);

        const response = await api.get<{ queue: ApiApprovalQueueItem[] }>("/approvals/queue");
        const liveRequests = (response.queue ?? []).map((request) => ({
          id: request.id,
          venueId: request.venueId,
          ministryId: request.ministryId,
          attendees: request.attendees,
          startDateTime: request.startDateTime,
          endDateTime: request.endDateTime,
          venue: request.venue.name,
          date: formatDateTime(request.startDateTime).split(",")[0],
          time: formatTimeRange(request.startDateTime, request.endDateTime),
          purpose: request.purpose || request.eventName,
          requester: request.requester.name,
          queueStatus: request.status as Request["queueStatus"],
          status: mapApprovalStatus(request.status),
          submittedDate: formatDateTime(request.createdAt),
          createdAt: request.createdAt,
          attachments: request.attachments ?? [],
          signatures: request.signatures ?? [],
          eventReport: request.eventReport ?? null,
          approvedById: [...(request.approvalActions ?? [])].reverse().find((action) => action.approver)?.approver?.id ?? null,
          approvedByName: [...(request.approvalActions ?? [])].reverse().find((action) => action.approver)?.approver?.name ?? null,
        } satisfies Request));

        if (isMounted) {
          setRequests(liveRequests);
          setSelectedRequest((currentSelected) => {
            if (requestedReviewId) {
              return liveRequests.find((request) => request.id === requestedReviewId) ?? oldestFirst(liveRequests)[0] ?? null;
            }

            if (!currentSelected) {
              return oldestFirst(liveRequests)[0] ?? null;
            }

            return liveRequests.find((request) => request.id === currentSelected.id) ?? oldestFirst(liveRequests)[0] ?? null;
          });
        }
      } catch (error) {
        console.warn("Failed to load approval queue");
        if (isMounted) {
          setRequests([]);
          setRequestsError("Unable to load approval queue right now.");
        }
      } finally {
        if (isMounted) {
          setRequestsLoading(false);
        }
      }
    }

    async function loadVenues() {
      try {
        setVenuesLoading(true);
        const liveVenues = await fetchVenues();

        if (isMounted) {
          setVenues(liveVenues);
        }
      } catch (error) {
        console.warn("Failed to load venues for approver dashboard");
        if (isMounted) {
          setVenues([]);
        }
      } finally {
        if (isMounted) {
          setVenuesLoading(false);
        }
      }
    }

    async function loadArchive() {
      try {
        setArchiveLoading(true);
        setArchiveError(null);

        const response = await api.get<{ archive: ApiApprovalQueueItem[] }>("/approvals/archive");
        const liveArchive = (response.archive ?? []).map((request) => ({
          id: request.id,
          venueId: request.venueId,
          ministryId: request.ministryId,
          attendees: request.attendees,
          startDateTime: request.startDateTime,
          endDateTime: request.endDateTime,
          venue: request.venue.name,
          date: formatDateTime(request.startDateTime).split(",")[0],
          time: formatTimeRange(request.startDateTime, request.endDateTime),
          purpose: request.purpose || request.eventName,
          requester: request.requester.name,
          queueStatus: request.status as Request["queueStatus"],
          status: mapApprovalStatus(request.status),
          submittedDate: formatDateTime(request.createdAt),
          createdAt: request.createdAt,
          attachments: request.attachments ?? [],
          signatures: request.signatures ?? [],
          eventReport: request.eventReport ?? null,
        } satisfies Request));

        if (isMounted) {
          setArchivedRequests(liveArchive);
        }
      } catch (error) {
        console.warn("Failed to load approval archive");
        if (isMounted) {
          setArchivedRequests([]);
          setArchiveError("Unable to load approval archive right now.");
        }
      } finally {
        if (isMounted) {
          setArchiveLoading(false);
        }
      }
    }

    void loadRequests();
    void loadVenues();
    void loadArchive();

    async function loadPriests() {
      try {
        const response = await api.get<{ priests: Array<{ id: string; name: string; email: string }> }>("/dss/priests");
        if (isMounted) {
          setPriests(response.priests ?? []);
        }
      } catch (error) {
        console.warn("Failed to load priest list for approver dashboard");
        if (isMounted) {
          setPriests([]);
        }
      }
    }

    void loadPriests();

    return () => {
      isMounted = false;
    };
  }, [authLoading, requestedReviewId, reloadKey]);

  useEffect(() => {
    let isMounted = true;

    async function evaluateSelectedRequest() {
      if (!selectedRequest || activeTab !== "queue") {
        setDssError(null);
        return;
      }

      setDssLoading(true);
      setDssError(null);

      try {
        const decision = await api.post<DssApiDecision>("/dss/evaluate", {
          requestId: selectedRequest.id,
        });

        if (isMounted) {
          const dssRecommendation = mapDssDecision(decision);
          setSelectedRequest((current) => (current?.id === selectedRequest.id ? { ...current, dssRecommendation } : current));
        }
      } catch (error) {
        const serverMessage = (error as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message;
        console.warn("Failed to evaluate DSS for selected request", serverMessage ?? error);
        if (isMounted) {
          setSelectedRequest((current) => (current?.id === selectedRequest.id ? { ...current, dssRecommendation: undefined } : current));
          setDssError(serverMessage ?? "Unable to load DSS guidance right now.");
        }
      } finally {
        if (isMounted) {
          setDssLoading(false);
        }
      }
    }

    void evaluateSelectedRequest();

    return () => {
      isMounted = false;
    };
  }, [activeTab, selectedRequest?.id]);

  const refreshQueue = async () => {
    const response = await api.get<{ queue: ApiApprovalQueueItem[] }>("/approvals/queue");
    const liveRequests = (response.queue ?? []).map((request) => ({
      id: request.id,
      venueId: request.venueId,
      ministryId: request.ministryId,
      attendees: request.attendees,
      startDateTime: request.startDateTime,
      endDateTime: request.endDateTime,
      venue: request.venue.name,
      date: formatDateTime(request.startDateTime).split(",")[0],
      time: formatTimeRange(request.startDateTime, request.endDateTime),
      purpose: request.purpose || request.eventName,
      requester: request.requester.name,
      queueStatus: request.status as Request["queueStatus"],
      status: mapApprovalStatus(request.status),
      submittedDate: formatDateTime(request.createdAt),
          createdAt: request.createdAt,
      attachments: request.attachments ?? [],
      signatures: request.signatures ?? [],
      eventReport: request.eventReport ?? null,
    } satisfies Request));

    setRequests(liveRequests);
    setSelectedRequest((currentSelected) => {
      if (!currentSelected) {
        return oldestFirst(liveRequests)[0] ?? null;
      }

      return liveRequests.find((request) => request.id === currentSelected.id) ?? oldestFirst(liveRequests)[0] ?? null;
    });
  };

  const handleDecision = async (kind: "approve" | "reject" | "revise") => {
    if (!selectedRequest || isActionLoading) {
      return;
    }

    if (!isActionableQueueStatus(selectedRequest.queueStatus)) {
      setActionError("This request has already been processed.");
      await refreshQueue();
      return;
    }

    const trimmedRemarks = remarks.trim();
    if (kind !== "approve" && !trimmedRemarks) {
      setRemarksError(kind === "reject" ? "Remarks are required to reject a request." : "Remarks are required to return a request for revision.");
      return;
    }

    const requestId = selectedRequest.id;
    const endpoint = kind === "revise" ? "revise" : kind;
    const doneLabel = kind === "approve" ? "Request approved" : kind === "reject" ? "Request rejected" : "Request returned for revision";

    try {
      setIsActionLoading(true);
      setActionError(null);
      setActionSuccess(null);
      setRemarksError(null);

      await api.post(`/approvals/${encodeURIComponent(requestId)}/${endpoint}`, {
        remarks: trimmedRemarks || undefined,
      });

      setRequests((currentRequests) => currentRequests.filter((request) => request.id !== requestId));
      setSelectedRequest((currentSelected) =>
        currentSelected?.id === requestId ? requests.find((request) => request.id !== requestId) ?? null : currentSelected,
      );
      setRemarks("");

      try {
        await refreshQueue();
      } catch (refreshError) {
        console.warn(`Failed to refresh approval queue after ${kind}`);
      }

      setActionSuccess(`${doneLabel}.`);
      toast.success(doneLabel);
    } catch (error) {
      console.warn(`Failed to ${kind} request`);
      const response = (error as { response?: { status?: number; data?: { error?: { message?: string } } } }).response;
      const message = response?.data?.error?.message ?? `Unable to ${kind === "revise" ? "return" : kind} this request right now.`;
      setActionError(message);
      toast.error(message);

      if (response?.status === 409) {
        try {
          await refreshQueue();
        } catch (refreshError) {
          console.warn("Failed to refresh approval queue after conflict");
        }
      }
    } finally {
      setIsActionLoading(false);
    }
  };

  const requestRemarksAction = (kind: "reject" | "revise") => {
    if (!remarks.trim()) {
      setRemarksError(kind === "reject" ? "Remarks are required to reject a request." : "Remarks are required to return a request for revision.");
      const field = document.getElementById("remarks");
      field?.focus();
      field?.scrollIntoView({ block: "center" });
      return;
    }

    setRemarksError(null);
    setConfirmKind(kind);
  };

  const displayRequests = activeTab === "queue" ? oldestFirst(requests) : archivedRequests;
  const allKnownRequests = [...requests, ...archivedRequests];
  const requesterHistory = selectedRequest
    ? allKnownRequests.filter((request) => request.requester === selectedRequest.requester && request.id !== selectedRequest.id)
    : [];
  const requesterApproved = requesterHistory.filter((request) => request.status === "Approved").length;
  const requesterRejected = requesterHistory.filter((request) => request.status === "Rejected").length;
  const requesterApprovalRate = requesterHistory.length > 0 ? Math.round((requesterApproved / requesterHistory.length) * 100) : null;
  const dssConflicts = selectedRequest?.dssRecommendation?.conflicts ?? [];
  const localApprovedConflict = selectedRequest
    ? archivedRequests.find((request) => {
        if (request.status !== "Approved" || request.venueId !== selectedRequest.venueId || request.id === selectedRequest.id) return false;
        const selectedStart = new Date(selectedRequest.startDateTime).getTime();
        const selectedEnd = new Date(selectedRequest.endDateTime).getTime();
        const requestStart = new Date(request.startDateTime).getTime();
        const requestEnd = new Date(request.endDateTime).getTime();
        return requestStart < selectedEnd && requestEnd > selectedStart;
      })
    : null;
  const conflictLabel = dssConflicts[0]
    ? `${dssConflicts[0].eventName} by ${dssConflicts[0].requesterName}, ${dssConflicts[0].startTimeLabel} - ${dssConflicts[0].endTimeLabel}`
    : localApprovedConflict
      ? `${localApprovedConflict.purpose} by ${localApprovedConflict.requester}, ${localApprovedConflict.time}`
      : null;
  const missingCompleteness = selectedRequest
    ? [
        !selectedRequest.purpose ? "Purpose" : null,
        !selectedRequest.attendees ? "Attendance Count" : null,
        (selectedRequest.attachments?.length ?? 0) === 0 ? "Authorization Letter" : null,
        (selectedRequest.signatures ?? []).some((signature) => signature.required !== false && signature.status !== "signed") ? "Required Signature" : null,
      ].filter((value): value is string => Boolean(value))
    : [];
  const recommendedAction = conflictLabel
    ? "reject"
    : missingCompleteness.length > 0
      ? "return"
      : selectedRequest?.dssRecommendation?.decision === "approve"
        ? "approve"
        : "review";
  const recommendationLabel = recommendedAction === "approve"
    ? "Recommended: Approve"
    : recommendedAction === "reject"
      ? "Recommended: Reject — scheduling conflict"
      : recommendedAction === "return"
        ? "Recommended: Return for completion"
        : "Needs careful review";
  const recommendationClass = recommendedAction === "approve"
    ? "bg-[#00A859]/10 text-[#007a41] border-[#00A859]/20 dark:text-[#00A859]"
    : recommendedAction === "reject"
      ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/20"
      : recommendedAction === "return"
        ? "bg-[#B45309]/10 text-[#92400E] border-[#B45309]/25 dark:text-amber-300"
        : "bg-[#0F3B8C]/10 text-[#0F3B8C] border-[#0F3B8C]/20 dark:text-blue-300";
  const decisionExplanation = conflictLabel
    ? `You should reject this request because it overlaps with ${conflictLabel}.`
    : missingCompleteness.length > 0
      ? `This request needs ${missingCompleteness.join(", ")} before a fair approval decision. You should return it for completion instead of rejecting it.`
      : recommendedAction === "approve"
        ? "You can approve this request because the key checks are complete and no scheduling conflict is visible."
        : "You should review this carefully because the available checks are mixed or incomplete.";
  const handleTabChange = (value: string) => {
    const tab = value === "archive" ? "archive" : "queue";
    setActiveTab(tab);
    setSelectedRequest(tab === "queue" ? oldestFirst(requests)[0] ?? null : null);
  };
  const selectRequest = (request: Request) => {
    setSelectedRequest(request);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader title="Pending Approvals" description="Pick a request, check the smart assistant's advice, then approve, return for changes, or reject." />
        {returnToAdmin && (
          <button
            type="button"
            onClick={() => navigate("/admin")}
            className="inline-flex w-fit items-center gap-2 rounded-xl border border-[#0F3B8C]/20 bg-[#0F3B8C]/10 px-4 py-2 text-xs font-black text-[#0F3B8C] hover:bg-[#0F3B8C] hover:text-white dark:text-blue-300 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Admin
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-4">
          {actionSuccess && (
            <div role="status" className="bg-[#00A859]/10 border border-[#00A859]/20 text-green-800 dark:text-green-300 rounded-xl px-4 py-3 text-xs font-bold">
              {actionSuccess}
            </div>
          )}

          {actionError && (
            <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-300 rounded-xl px-4 py-3 text-xs font-bold">
              {actionError}
            </div>
          )}
          <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 backdrop-blur-md p-5 space-y-4 shadow-sm">
            <Tabs value={activeTab} onValueChange={handleTabChange}>
              <TabsList className="w-full">
                <TabsTrigger value="queue">Queue ({requests.length})</TabsTrigger>
                <TabsTrigger value="archive">Decided ({archivedRequests.length})</TabsTrigger>
              </TabsList>
            </Tabs>

            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-black text-zinc-900 dark:text-zinc-100">{activeTab === "queue" ? "Pending Requests" : "Decided Requests"}</h3>
                <span className="text-xs font-black text-amber-700 dark:text-amber-300">{displayRequests.length} {activeTab === "queue" ? "pending" : "decided"}</span>
              </div>
              {(activeTab === "queue" && requestsLoading) || (activeTab === "archive" && archiveLoading) ? (
                <SkeletonRows rows={4} />
              ) : activeTab === "queue" && requestsError ? (
                <ErrorState message={requestsError} onRetry={() => setReloadKey((key) => key + 1)} />
              ) : activeTab === "archive" && archiveError ? (
                <ErrorState message={archiveError} onRetry={() => setReloadKey((key) => key + 1)} />
              ) : displayRequests.length > 0 ? (
                <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                  {displayRequests.map((request) => (
                    <button key={request.id} onClick={() => selectRequest(request)} aria-current={selectedRequest?.id === request.id ? "true" : undefined} className={`w-full text-left p-4 rounded-2xl border border-l-4 transition-colors duration-150 ${selectedRequest?.id === request.id ? "border-[#0F3B8C] ring-2 ring-[#0F3B8C]/25 bg-[#0F3B8C]/5 dark:bg-[#0F3B8C]/15" : "border-zinc-200 border-l-zinc-200 dark:border-zinc-800 dark:border-l-zinc-800 bg-transparent hover:border-[#0F3B8C]/30 hover:border-l-[#0F3B8C] hover:bg-zinc-50 dark:hover:bg-zinc-900/70"}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-mono font-black text-zinc-400 dark:text-zinc-500">{formatRequestId(request.id)}</p>
                          <p className="text-xs font-black truncate text-zinc-900 dark:text-zinc-100">{request.venue}</p>
                          <p className="text-[11px] truncate mt-1 text-zinc-500 dark:text-zinc-400">{request.purpose}</p>
                          <p className="text-[11px] truncate text-zinc-500 dark:text-zinc-400">{request.requester}</p>
                        </div>
                        {activeTab === "queue" ? (
                          <span className={`shrink-0 px-2.5 py-1 text-xs font-black rounded-full border ${statusBadgeClass(request.queueStatus)}`}>{waitingLabel(request.createdAt)}</span>
                        ) : (
                          <span className={`shrink-0 px-2.5 py-1 text-xs font-black rounded-full border ${statusBadgeClass(request.status)}`}>{statusLabel(request.status)}</span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2 mt-3 text-xs text-zinc-400 dark:text-zinc-500">
                        <span className="flex items-center gap-1"><CalendarIcon className="w-3 h-3" /> {request.date}</span>
                        <span className="flex items-center gap-1"><TrendingUp className="w-3 h-3" /> {request.time}</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : activeTab === "queue" ? (
                <EmptyState icon={CheckCircle2} title="No requests waiting" description="New requests will appear here automatically. Check the Decided tab for past decisions." />
              ) : (
                <EmptyState icon={CheckCircle2} title="No decided requests" description="Requests you approve, return, or reject will appear here." />
              )}
            </div>

            <div className="rounded-2xl p-4 border bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-zinc-900 dark:text-zinc-100">Live Venue Catalog</h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Venues available for booking</p>
                </div>
                <span className="text-2xl font-bold text-[#00A859]">{venuesLoading ? "..." : <AnimatedNumber value={venues.length} />}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3">
                {venues.slice(0, 4).map((venue) => (
                  <div key={venue.id} className="rounded-xl px-3 py-2 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/50">
                    <p className="text-xs font-black truncate text-zinc-900 dark:text-zinc-200">{venue.name}</p>
                    <p className="text-xs text-zinc-400 dark:text-zinc-500">{venue.capacity} seats</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div ref={detailRef} className="lg:col-span-8 space-y-4 scroll-mt-4">
          {selectedRequest ? (
            <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 backdrop-blur-md p-5 space-y-5 shadow-sm">
              <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-4">
                <div>
                  <p className="text-xs font-mono font-black text-zinc-400 dark:text-zinc-500">{formatRequestId(selectedRequest.id)}</p>
                  <h2 className="text-xl font-black text-zinc-900 dark:text-zinc-100">{selectedRequest.purpose}</h2>
                  <p className="text-xs mt-1 text-zinc-500 dark:text-zinc-400">{selectedRequest.venue} • {selectedRequest.requester}</p>
                </div>
                <span className={`px-2.5 py-1 text-xs font-black rounded-full border ${statusBadgeClass(selectedRequest.status)}`}>{statusLabel(selectedRequest.status)}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl border bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800"><p className="text-xs uppercase font-black text-zinc-400 dark:text-zinc-500">Schedule</p><p className="text-sm font-black mt-1 text-zinc-900 dark:text-zinc-100">{selectedRequest.date}</p><p className="text-xs text-zinc-400 dark:text-zinc-500">{selectedRequest.time}</p></div>
                <div className="p-4 rounded-2xl border bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800"><p className="text-xs uppercase font-black text-zinc-400 dark:text-zinc-500">Requester</p><p className="text-sm font-black mt-1 text-zinc-900 dark:text-zinc-100">{selectedRequest.requester}</p><p className="text-xs text-zinc-400 dark:text-zinc-500">Submitted {selectedRequest.submittedDate}</p></div>
                <div className="p-4 rounded-2xl border bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800"><p className="text-xs uppercase font-black text-zinc-400 dark:text-zinc-500">Approved By</p><p className="text-sm font-black mt-1 text-zinc-900 dark:text-zinc-100">{selectedRequest?.approvedByName ?? "Not yet approved"}</p></div>
              </div>

              {activeTab === "queue" && (
                <div className="rounded-2xl border border-[#0F3B8C]/30 bg-gradient-to-br from-[#0F3B8C]/10 to-[#00A859]/5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-bold flex items-center gap-2 text-zinc-900 dark:text-zinc-100"><Sparkles className="w-4 h-4 text-[#C99700]" /> Smart Decision Assistant</h3>
                    <span title="How sure the assistant is. Advisory only — you decide." className="rounded-full bg-white/80 px-3 py-1 text-xs font-black text-[#0F3B8C] ring-1 ring-[#0F3B8C]/15 dark:bg-zinc-950/60 dark:text-blue-300">
                      {dssLoading ? "Evaluating" : selectedRequest.dssRecommendation ? `${selectedRequest.dssRecommendation.confidence}% confidence` : "Not enough data yet"}
                    </span>
                  </div>
                  <div className="my-3 border-t border-zinc-200 dark:border-zinc-800" />
                  {dssLoading ? (
                    <div className="space-y-3" aria-busy="true">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <SkeletonBlock className="h-24" />
                        <SkeletonBlock className="h-24" />
                        <SkeletonBlock className="h-24" />
                      </div>
                      <SkeletonBlock className="h-16" />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {dssError && <ErrorState message={dssError} />}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <div className="rounded-xl border border-zinc-200 bg-white/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
                          <p className="text-xs font-black uppercase text-zinc-500 dark:text-zinc-400">Conflict Analysis</p>
                          <p className={`mt-1 text-xs font-bold ${conflictLabel ? "text-red-700 dark:text-red-300" : "text-[#007a41] dark:text-[#00A859]"}`}>{conflictLabel ? "Conflict detected" : "No scheduling conflict"}</p>
                          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{conflictLabel ?? `${selectedRequest.venue} is clear for ${selectedRequest.time}.`}</p>
                        </div>
                        <div className="rounded-xl border border-zinc-200 bg-white/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
                          <p className="text-xs font-black uppercase text-zinc-500 dark:text-zinc-400">Requester History</p>
                          <p className="mt-1 text-xs font-bold text-zinc-900 dark:text-zinc-100">{requesterHistory.length === 0 ? "First-time requester" : `${requesterHistory.length} past request${requesterHistory.length === 1 ? "" : "s"}`}</p>
                          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{requesterApprovalRate === null ? "Review carefully because no prior pattern is loaded." : `${requesterApproved} approved, ${requesterRejected} rejected — ${requesterApprovalRate}% approval rate.`}</p>
                        </div>
                        <div className="rounded-xl border border-zinc-200 bg-white/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
                          <p className="text-xs font-black uppercase text-zinc-500 dark:text-zinc-400">Completeness Score</p>
                          <p className={`mt-1 text-xs font-bold ${missingCompleteness.length === 0 ? "text-[#007a41] dark:text-[#00A859]" : "text-[#92400E] dark:text-amber-300"}`}>{missingCompleteness.length === 0 ? "Complete" : `Missing: ${missingCompleteness.join(", ")}`}</p>
                          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{missingCompleteness.length === 0 ? "Purpose, attendance, signatures, and attachments are ready for decision." : "You should return this for completion instead of rejecting it."}</p>
                        </div>
                      </div>
                      <div className="rounded-xl border border-zinc-200 bg-white/85 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                        <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold ${recommendationClass}`}>{recommendationLabel}</span>
                        <p className="mt-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{decisionExplanation}</p>
                      </div>
                    </div>
                  )}

                  <div className="mt-4">
                    <label htmlFor="remarks" className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-2">
                      Remarks for the requester <span className="font-normal text-zinc-500 dark:text-zinc-400">(required to return or reject)</span>
                    </label>
                    <textarea
                      id="remarks"
                      value={remarks}
                      onChange={(e) => {
                        setRemarks(e.target.value);
                        setRemarksError(null);
                      }}
                      aria-invalid={Boolean(remarksError)}
                      aria-describedby={remarksError ? "remarks-error" : undefined}
                      rows={3}
                      className="w-full bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#0F3B8C] resize-none"
                      placeholder="Add any notes or comments"
                    />
                    {remarksError && (
                      <p id="remarks-error" role="alert" className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{remarksError}</p>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {([
                      { action: "approve", note: "Confirms the booking", onClick: () => setConfirmKind("approve"), className: "bg-[#00A859] text-white hover:bg-[#009950] hover:text-white dark:hover:bg-[#00bf65] dark:hover:text-white", label: "Approve", icon: <CheckCircle className="w-4 h-4" /> },
                      { action: "return", note: "Requester edits and resubmits", onClick: () => requestRemarksAction("revise"), className: "bg-orange-500/15 text-orange-700 dark:text-orange-400 hover:bg-orange-500/25 border border-orange-500/20", label: "Return for changes", icon: null },
                      { action: "reject", note: "Closes the request", onClick: () => requestRemarksAction("reject"), className: "bg-red-500/15 text-red-700 hover:bg-red-500/25 hover:text-red-700 dark:bg-red-500/15 dark:text-red-400 dark:hover:bg-red-500/30 dark:hover:text-red-300 border border-red-500/20", label: "Reject", icon: <XCircle className="w-4 h-4" /> },
                    ] as const).map((item) => (
                      <div key={item.action} className="relative flex flex-col gap-1.5">
                        {recommendedAction === item.action && (
                          <span className="absolute -top-2 right-2 z-10 rounded-full bg-[#0F3B8C] px-2 py-0.5 text-xs font-bold text-white">Recommended</span>
                        )}
                        <button
                          type="button"
                          onClick={item.onClick}
                          disabled={isActionLoading || dssLoading}
                          className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 disabled:opacity-60 transition-all duration-150 active:scale-95 ${item.className} ${recommendedAction === item.action ? "ring-2 ring-[#0F3B8C]/25" : ""}`}
                        >
                          {item.icon}{isActionLoading ? "Processing..." : item.label}
                        </button>
                        <p className="text-xs text-center text-zinc-500 dark:text-zinc-400">{item.note}</p>
                      </div>
                    ))}
                  </div>
                  {dssLoading && <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Waiting for the smart assistant…</p>}
                </div>
              )}

                {/* Attachments */}
                {selectedRequest.attachments && selectedRequest.attachments.length > 0 && (
                  <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800">
                    <h3 className="text-sm font-black text-zinc-900 dark:text-zinc-100 mb-3 flex items-center gap-2">
                      <Paperclip className="w-4 h-4" />
                      Attached Documents ({selectedRequest.attachments.length})
                    </h3>
                    <div className="space-y-2">
                      {selectedRequest.attachments.map((attachment, attachmentIndex) => (
                        <div 
                          key={attachment.id} 
                          className="flex items-center justify-between p-3 bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors duration-150"
                        >
                          <div className="flex items-center gap-3 flex-1">
                            <div className="p-2 bg-[#0F3B8C]/20 rounded-lg">
                              <FileText className="w-4 h-4 text-blue-700 dark:text-blue-300" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-200 truncate">
                                {attachment.name}
                              </p>
                              <p className="text-xs text-zinc-400 dark:text-zinc-500">
                                {attachment.type} • {attachment.size}
                              </p>
                            </div>
                          </div>
                          <button 
                            onClick={() => void handleDownloadAttachment(selectedRequest.id, attachmentIndex, attachment)}
                            className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#00A859] hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 rounded-md transition-colors duration-150"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Signatures */}
                {selectedRequest.signatures && selectedRequest.signatures.length > 0 && (
                  <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800">
                    <h3 className="text-sm font-black text-zinc-900 dark:text-zinc-100 mb-3 flex items-center gap-2">
                      <Shield className="w-4 h-4" />
                      Required Signatures ({selectedRequest.signatures.filter(s => s.status === "signed").length}/{selectedRequest.signatures.length})
                    </h3>
                    <div className="space-y-2">
                      {selectedRequest.signatures.map((signature, index) => (
                        <div 
                          key={index}
                          className={`p-3 border rounded-lg ${
                            signature.status === "signed" 
                              ? "bg-[#00A859]/10 border-[#00A859]/20" 
                              : "bg-[#C99700]/10 border-[#C99700]/20"
                          }`}
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex items-start gap-2">
                              <div className={`p-1.5 rounded-full ${
                                signature.status === "signed" 
                                  ? "bg-emerald-500" 
                                  : "bg-amber-500"
                              }`}>
                                {signature.status === "signed" ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-900 dark:text-zinc-100" />
                                ) : (
                                  <AlertCircle className="w-3.5 h-3.5 text-zinc-900 dark:text-zinc-100" />
                                )}
                              </div>
                              <div>
                                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-200">
                                  {signature.signatory}
                                </p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                  {signature.role}
                                </p>
                                {signature.priestName && (
                                  <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
                                    Priest Signatory: {signature.priestName}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="text-right">
                              {signature.status === "signed" ? (
                                <div>
                                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                    Signed
                                  </p>
                                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                                    {signature.signedDate}
                                  </p>
                                </div>
                              ) : (
                                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                                  Awaiting Signature
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {new Date(selectedRequest.endDateTime).getTime() <= Date.now() && (
                  <details className="pt-5 border-t border-zinc-200 dark:border-zinc-800">
                    <summary className="cursor-pointer text-sm font-black text-zinc-900 dark:text-zinc-100">Post-Event Report</summary>
                    {selectedRequest.eventReport ? (
                      <div className="mt-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{selectedRequest.eventReport.report}</p>
                        <p className="mt-3 text-xs text-zinc-400 dark:text-zinc-500">Submitted on {formatDateTime(selectedRequest.eventReport.submittedAt)}</p>
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-zinc-500">No post-event report submitted yet.</p>
                    )}
                  </details>
                )}



            </div>
          ) : (
            <EmptyState icon={FileText} title="Select a request" description="Start with the one that has waited longest." />
          )}
        </div>
      </div>
      <AlertDialog open={confirmKind !== null} onOpenChange={(open) => { if (!open) setConfirmKind(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmKind === "approve" ? "Approve this request?" : confirmKind === "revise" ? "Return this request for changes?" : "Reject this request?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <p>
                  {confirmKind === "approve"
                    ? "The requester will be notified that their booking is confirmed. You can't change this decision from this screen."
                    : confirmKind === "revise"
                      ? "The requester will be asked to update and resubmit it."
                      : "The requester will be notified that the request was rejected. You can't change this decision from this screen."}
                </p>
                {remarks.trim() && (
                  <p className="mt-2 whitespace-pre-wrap rounded-md bg-zinc-100 p-2 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                    Remarks: {remarks.trim()}
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={confirmKind === "approve" ? "bg-[#007a41] text-white hover:bg-[#006635] dark:bg-[#007a41] dark:hover:bg-[#006635]" : confirmKind === "revise" ? "bg-orange-600 text-white hover:bg-orange-700 dark:bg-orange-600 dark:hover:bg-orange-700" : "bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700"} onClick={() => { if (confirmKind) void handleDecision(confirmKind); }}>
              {confirmKind === "approve" ? "Approve" : confirmKind === "revise" ? "Return for changes" : "Reject"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
