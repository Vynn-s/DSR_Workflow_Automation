const LABELS: Record<string, string> = {
  DRAFT: "Draft",
  PENDING: "Pending",
  SECRETARY_REVIEW: "Secretary Review",
  PRIEST_REVIEW: "Priest Review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  REVISION_REQUESTED: "Revision Requested",
};

const CLASSES: Record<string, string> = {
  DRAFT: "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
  PENDING: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/20",
  SECRETARY_REVIEW: "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/20",
  PRIEST_REVIEW: "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/20",
  APPROVED: "bg-[#00A859]/10 text-[#007a41] border-[#00A859]/25 dark:text-[#00A859] dark:border-[#00A859]/20",
  REJECTED: "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/20",
  REVISION_REQUESTED: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:border-orange-500/20",
};

// "Under Review" is the UI label for either review stage.
CLASSES.UNDER_REVIEW = CLASSES.SECRETARY_REVIEW;

const key = (status: string) => status.toUpperCase().replace(/\s+/g, "_");

export function statusLabel(status: string) {
  return LABELS[key(status)] ?? status;
}

export function statusBadgeClass(status: string) {
  return CLASSES[key(status)] ?? CLASSES.DRAFT;
}
