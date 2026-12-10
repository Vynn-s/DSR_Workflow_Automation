import { useCallback, useEffect, useState } from "react";
import { MapPin, Clock, CheckCircle2, Calendar, List, ChevronLeft, ChevronRight, X, User, UserCheck, RefreshCw } from "lucide-react";
import api from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { statusBadgeClass } from "../../lib/status";
import { fetchVenues } from "../../lib/venues";
import { formatRequestId } from "../../lib/requestId";
import { EmptyState, PageHeader, SkeletonRows } from "../components/ui/page";

interface BookedSlot {
  date: string;
  time: string;
  purpose: string;
  status: "Approved" | "Pending";
  requester: string;
  requesterEmail?: string;
  approver?: string;
  approvedDate?: string;
  requestId: string;
  attendees?: number;
}

function formatTimeFromDateTime(startDateTime: string, endDateTime: string): string {
  try {
    const start = new Date(startDateTime);
    const end = new Date(endDateTime);
    const startHour = start.getHours().toString().padStart(2, '0');
    const startMin = start.getMinutes().toString().padStart(2, '0');
    const endHour = end.getHours().toString().padStart(2, '0');
    const endMin = end.getMinutes().toString().padStart(2, '0');
    return `${startHour}:${startMin} - ${endHour}:${endMin}`;
  } catch {
    return "N/A";
  }
}

function formatDate(dateTime: string): string {
  try {
    const date = new Date(dateTime);
    const year = date.getFullYear();
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    return `${year}-${month}-${day}`;
  } catch {
    return "N/A";
  }
}

function getLastApprovalAction(approvalActions: any[]): { approver?: string; approvedDate?: string } {
  if (!approvalActions || approvalActions.length === 0) return {};
  const lastAction = approvalActions[approvalActions.length - 1];
  return {
    approver: lastAction.approver?.name,
    approvedDate: formatDate(lastAction.createdAt),
  };
}

interface ApiResponse {
  requests: Array<{
    id: string;
    eventName: string;
    purpose: string;
    startDateTime: string;
    endDateTime: string;
    status: "APPROVED" | "PENDING";
    attendees: number;
    requester: { name: string; email?: string };
    venue: { name: string };
    approvalActions: any[];
  }>;
}

function convertToBookedSlot(request: ApiResponse['requests'][0]): BookedSlot {
  const approvalInfo = getLastApprovalAction(request.approvalActions);
  return {
    requestId: request.id,
    date: formatDate(request.startDateTime),
    time: formatTimeFromDateTime(request.startDateTime, request.endDateTime),
    purpose: request.purpose,
    status: request.status === "APPROVED" ? "Approved" : "Pending",
    requester: request.requester.name,
    requesterEmail: request.requester.email ?? undefined,
    approver: approvalInfo.approver,
    approvedDate: approvalInfo.approvedDate,
    attendees: request.attendees,
  };
}

const ALL_VENUES_VALUE = "__all__";

function dashboardPath(role?: string) {
  if (role === "ADMIN") return "/admin";
  if (role === "PARISH_SECRETARY" || role === "PARISH_PRIEST") return "/approver";
  return "/requester";
}

export function VenueAvailability() {
  const { user } = useAuth();
  const [selectedVenue, setSelectedVenue] = useState<string>(ALL_VENUES_VALUE);
  const [venues, setVenues] = useState<string[]>([]);
  const [bookingsByVenue, setBookingsByVenue] = useState<Record<string, BookedSlot[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDayBookings, setSelectedDayBookings] = useState<BookedSlot[] | null>(null);

  const loadAvailability = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    try {
      if (mode === "initial") {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }

      setError(null);

      const [availabilityResponse, liveVenues] = await Promise.all([
        api.get<ApiResponse>("/requests/availability"),
        fetchVenues(),
      ]);

      const grouped: Record<string, BookedSlot[]> = {};
      const venueSet = new Set<string>();

      for (const venue of liveVenues) {
        if (venue.name) {
          venueSet.add(venue.name);
        }
      }

      for (const request of availabilityResponse.requests || []) {
        const slot = convertToBookedSlot(request);
        const venueName = request.venue.name;

        if (!grouped[venueName]) {
          grouped[venueName] = [];
        }

        grouped[venueName].push(slot);
        venueSet.add(venueName);
      }

      Object.keys(grouped).forEach((venue) => {
        grouped[venue].sort((a, b) => {
          const left = new Date(`${a.date}T${a.time.slice(0, 5)}:00`).getTime();
          const right = new Date(`${b.date}T${b.time.slice(0, 5)}:00`).getTime();
          return left - right;
        });
      });

      const sortedVenues = Array.from(venueSet).sort((a, b) => a.localeCompare(b));

      setBookingsByVenue(grouped);
      setVenues(sortedVenues);
      setSelectedVenue((previous) => {
        if (previous === ALL_VENUES_VALUE) {
          return ALL_VENUES_VALUE;
        }

        if (previous && sortedVenues.includes(previous)) {
          return previous;
        }
        return sortedVenues[0] ?? ALL_VENUES_VALUE;
      });
      setSelectedDayBookings(null);
    } catch (err) {
      console.warn("Failed to load availability");
      setError("Unable to load venue availability. Please try again later.");
      setVenues([]);
      setBookingsByVenue({});
      setSelectedVenue(ALL_VENUES_VALUE);
      setSelectedDayBookings(null);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedDayBookings) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setSelectedDayBookings(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedDayBookings]);

  useEffect(() => {
    document.title = "Venue Availability — CathedralFlow";

    void loadAvailability("initial");

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void loadAvailability("refresh");
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [loadAvailability]);

  if (isLoading) {
    return (
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950/60">
        <SkeletonRows rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader title="Venue Availability" description="View current bookings and available time slots (read-only)." breadcrumbs={[{ label: "Dashboard", to: dashboardPath(user?.role) }, { label: "Venue Availability" }]} />
        <div role="alert" className="flex flex-col items-center gap-3 rounded-3xl border border-red-200 bg-red-50 p-8 text-center dark:border-red-500/20 dark:bg-red-500/10">
          <p className="font-medium text-red-700 dark:text-red-300">{error}</p>
          <button
            type="button"
            onClick={() => void loadAvailability("initial")}
            className="rounded-xl bg-[#0F3B8C] px-4 py-2 text-xs font-black !text-white hover:bg-[#0d3380] dark:hover:bg-[#1a4fab]"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const allBookedSlots = Object.entries(bookingsByVenue)
    .flatMap(([venueName, slots]) => slots.map((slot) => ({ ...slot, venueName })))
    .sort((left, right) => {
      const leftTime = new Date(`${left.date}T${left.time.slice(0, 5)}:00`).getTime();
      const rightTime = new Date(`${right.date}T${right.time.slice(0, 5)}:00`).getTime();
      if (leftTime !== rightTime) {
        return leftTime - rightTime;
      }

      return left.venueName.localeCompare(right.venueName);
    });

  const bookedSlots = selectedVenue === ALL_VENUES_VALUE
    ? allBookedSlots
    : (bookingsByVenue[selectedVenue] || []).map((slot) => ({ ...slot, venueName: selectedVenue }));

  // Helper function to get days in month
  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    return new Date(year, month + 1, 0).getDate();
  };

  // Helper function to get first day of month (0 = Sunday, 1 = Monday, etc.)
  const getFirstDayOfMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    return new Date(year, month, 1).getDay();
  };

  // Helper function to check if a date has bookings
  const getBookingsForDate = (day: number) => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth() + 1;
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return bookedSlots.filter(slot => slot.date === dateStr);
  };

  // Navigate to previous month
  const previousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  // Navigate to next month
  const nextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  // Get month name
  const monthNames = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  const currentMonthName = monthNames[currentDate.getMonth()];
  const currentYear = currentDate.getFullYear();

  // Build calendar grid
  const daysInMonth = getDaysInMonth(currentDate);
  const firstDay = getFirstDayOfMonth(currentDate);
  const calendarDays = [];

  // Add empty cells for days before the first day of the month
  for (let i = 0; i < firstDay; i++) {
    calendarDays.push(null);
  }

  // Add days of the month
  for (let day = 1; day <= daysInMonth; day++) {
    calendarDays.push(day);
  }

  return (
    <div>
      <div className="mb-10">
        <PageHeader title="Venue Availability" description="View current bookings and available time slots (read-only)." breadcrumbs={[{ label: "Dashboard", to: dashboardPath(user?.role) }, { label: "Venue Availability" }]} />
      </div>

      {/* Controls: Venue Selector and View Toggle */}
      <div className="mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6 rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/60">
        {/* Venue Selector */}
        <div className="flex-1">
          <label
            htmlFor="venue-select"
            className="block text-[10px] font-black uppercase text-zinc-400 dark:text-zinc-500 mb-2"
          >
            Select Venue
          </label>
          <div className="flex items-center gap-3">
            <MapPin className="w-5 h-5 shrink-0 text-zinc-400 dark:text-zinc-500" />
            <select
              id="venue-select"
              value={selectedVenue || ""}
              onChange={(e) => setSelectedVenue(e.target.value)}
              className="min-w-0 flex-1 sm:flex-none bg-zinc-50 dark:bg-[#18181b] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:ring-1 focus:ring-[#0F3B8C]"
            >
              <option value={ALL_VENUES_VALUE}>All Venues</option>
              {venues.map((venue) => (
                <option key={venue} value={venue}>
                  {venue}
                </option>
              ))}
            </select>
            <button
              onClick={() => void loadAvailability("refresh")}
              disabled={isRefreshing}
              className="px-4 py-2.5 bg-[#0F3B8C] !text-white hover:bg-[#0d3380] hover:!text-white dark:hover:bg-[#1a4fab] dark:hover:!text-white rounded-xl transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed inline-flex shrink-0 items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 !text-white ${isRefreshing ? "animate-spin" : ""}`} />
              <span className="text-xs font-black !text-white">
                {isRefreshing ? "Refreshing" : "Refresh"}
              </span>
            </button>
          </div>
        </div>

        {/* View Toggle */}
        <div className="flex gap-2 bg-zinc-100 dark:bg-zinc-950 p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
            className={`px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors duration-150 flex items-center gap-2 ${
              viewMode === "list"
                ? "bg-[#0F3B8C] text-white hover:bg-[#0d3380] hover:text-white dark:hover:bg-[#1a4fab] dark:hover:text-white"
                : "text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            }`}
          >
            <List className="w-4 h-4" />
            List View
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "calendar"}
            onClick={() => setViewMode("calendar")}
            className={`px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors duration-150 flex items-center gap-2 ${
              viewMode === "calendar"
                ? "bg-[#0F3B8C] text-white hover:bg-[#0d3380] hover:text-white dark:hover:bg-[#1a4fab] dark:hover:text-white"
                : "text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            }`}
          >
            <Calendar className="w-4 h-4" />
            Calendar View
          </button>
        </div>
      </div>

      {/* List View */}
      {viewMode === "list" && (
        <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 overflow-hidden shadow-sm">
          <div className="px-8 py-6 border-b border-zinc-200 dark:border-zinc-800">
            <h2 className="font-black text-zinc-900 dark:text-zinc-100 text-xl">
              Schedule for {selectedVenue === ALL_VENUES_VALUE ? "All Venues" : selectedVenue}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {selectedVenue === ALL_VENUES_VALUE ? "All bookings across every venue" : "All bookings for this venue"}
            </p>
          </div>

          {bookedSlots.length > 0 ? (
            <div className="p-8">
              <div className="space-y-4">
                {bookedSlots.map((slot, index) => (
                  <div
                    key={index}
                    className={`rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-6 transition-colors duration-150 border-l-4 shadow-sm hover:bg-zinc-50 dark:hover:bg-zinc-900/70 ${slot.status === "Approved" ? "border-l-[#00A859]" : "border-l-[#C99700]"}`}
                  >
                    {/* Header with Request ID and Status */}
                    <div className="flex items-center justify-between mb-5 pb-4 border-b border-zinc-200 dark:border-zinc-800">
                      <span className="text-sm font-bold text-zinc-400 dark:text-zinc-500">
                        {formatRequestId(slot.requestId)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-2 px-4 py-1.5 text-xs font-bold rounded-full border ${statusBadgeClass(slot.status)}`}
                      >
                        {slot.status === "Approved" && <CheckCircle2 className="w-4 h-4" />}
                        {slot.status === "Pending" && <Clock className="w-4 h-4" />}
                        {slot.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6 mb-5">
                      <div>
                        <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Date</p>
                        <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                          {slot.date}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Time</p>
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-zinc-400 dark:text-zinc-500" />
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {slot.time}
                          </p>
                        </div>
                      </div>
                      {slot.attendees && (
                        <div>
                          <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Attendees</p>
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {slot.attendees} people
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="mb-5 pb-5 border-b border-zinc-200 dark:border-zinc-800">
                        <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Purpose</p>
                      <p className="text-sm text-zinc-900 dark:text-zinc-100 font-medium">{slot.purpose}</p>
                    </div>

                    {selectedVenue === ALL_VENUES_VALUE && (
                      <div className="mb-5 pb-5 border-b border-zinc-200 dark:border-zinc-800">
                        <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Venue</p>
                        <p className="text-sm text-zinc-900 dark:text-zinc-100 font-medium">{slot.venueName}</p>
                      </div>
                    )}

                    {/* Requester and Approver */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Requested By</p>
                        <div className="flex items-start gap-2 bg-white dark:bg-zinc-950/60 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                          <User className="w-4 h-4 text-blue-600 mt-0.5" />
                          <div>
                            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {slot.requester}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {slot.requesterEmail}
                            </p>
                          </div>
                        </div>
                      </div>

                      {slot.status === "Approved" && slot.approver && (
                        <div>
                          <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Approved By</p>
                          <div className="flex items-start gap-2 bg-white dark:bg-zinc-950/60 p-3 rounded-lg border border-[#00A859]/20">
                            <UserCheck className="w-4 h-4 text-emerald-600 mt-0.5" />
                            <div>
                              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {slot.approver}
                              </p>
                              {slot.approvedDate && (
                                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                                  {slot.approvedDate}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {slot.status === "Pending" && (
                        <div>
                          <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Status</p>
                          <div className="bg-[#C99700]/10 border border-[#C99700]/20 rounded-lg p-3">
                            <p className="text-xs text-[#C99700] dark:text-amber-300 font-medium">
                              Awaiting approval
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Legend */}
              <div className="mt-8 pt-6 border-t border-zinc-200 dark:border-zinc-800">
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-4">Legend:</p>
                <div className="flex gap-8 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 bg-emerald-100 border-2 border-emerald-400 rounded-full"></span>
                    <span className="text-zinc-500 dark:text-zinc-400 font-medium">Booked (Approved)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 bg-amber-100 border-2 border-amber-400 rounded-full"></span>
                    <span className="text-zinc-500 dark:text-zinc-400 font-medium">Pending Approval</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
              <div className="p-16 text-center">
              <div className="inline-flex items-center justify-center w-20 h-20 bg-zinc-100 dark:bg-zinc-900 rounded-full mb-6">
                <Calendar className="w-10 h-10 text-zinc-500 dark:text-zinc-400" />
              </div>
              <p className="text-zinc-900 dark:text-zinc-100 font-semibold text-lg">
                No bookings found for {selectedVenue}
              </p>
              <p className="text-zinc-500 dark:text-zinc-400 mt-2">
                All time slots are currently available
              </p>
            </div>
          )}
        </div>
      )}

      {/* Calendar View */}
      {viewMode === "calendar" && (
          <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 overflow-hidden shadow-sm">
          {/* Calendar Header */}
          <div className="px-8 py-6 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <h2 className="font-black text-zinc-900 dark:text-zinc-100 text-xl">
                {selectedVenue === ALL_VENUES_VALUE ? "All Venues" : selectedVenue} - {currentMonthName} {currentYear}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Click on a date to see booking details</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={previousMonth}
                className="p-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors duration-150"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={nextMonth}
                className="p-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors duration-150"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="p-8">
            {/* Day Headers */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-3">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <div key={day} className="text-center py-3 font-black text-[10px] text-zinc-500 dark:text-zinc-400 uppercase tracking-wider bg-zinc-100 dark:bg-zinc-950 rounded-xl">
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar Grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {calendarDays.map((day, index) => {
                if (day === null) {
                  return <div key={`empty-${index}`} className="aspect-square" />;
                }

                const bookings = getBookingsForDate(day);
                const hasBookings = bookings.length > 0;
                const hasApproved = bookings.some(b => b.status === "Approved");
                const hasPending = bookings.some(b => b.status === "Pending");

                return (
                  <button
                    type="button"
                    key={day}
                    aria-label={`${currentMonthName} ${day}, ${currentYear}: ${bookings.length} event${bookings.length === 1 ? "" : "s"}`}
                    disabled={!hasBookings}
                    onClick={() => hasBookings && setSelectedDayBookings(bookings)}
                    className={`aspect-square rounded-2xl p-1 sm:p-3 text-left transition-colors duration-150 group relative border bg-white dark:bg-zinc-950/60 shadow-sm ${
                      hasBookings
                        ? hasApproved && hasPending
                          ? "border-zinc-200 dark:border-zinc-800 border-l-4 border-l-[#C99700] cursor-pointer"
                          : hasApproved
                          ? "border-zinc-200 dark:border-zinc-800 border-l-4 border-l-[#00A859] cursor-pointer"
                          : "border-zinc-200 dark:border-zinc-800 border-l-4 border-l-[#C99700] cursor-pointer"
                        : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    }`}
                  >
                    <div className="flex flex-col h-full">
                      <span className={`text-sm font-bold mb-1 ${
                         hasBookings ? "text-zinc-900 dark:text-zinc-100" : "text-zinc-400 dark:text-zinc-500"
                      }`}>
                        {day}
                      </span>
                      {hasBookings && (
                        <div className="flex-1 flex flex-col justify-center items-center">
                          <div className="flex gap-1 mb-1">
                            {hasApproved && (
                              <div className="w-2 h-2 bg-emerald-500 rounded-full"></div>
                            )}
                            {hasPending && (
                              <div className="w-2 h-2 bg-amber-500 rounded-full"></div>
                            )}
                          </div>
                          <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                            {bookings.length} event{bookings.length > 1 ? 's' : ''}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Tooltip on hover */}
                    {hasBookings && (
                      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
                          <div className="bg-zinc-950 text-zinc-100 text-xs rounded-lg p-3 shadow-xl min-w-[200px]">
                          <p className="font-bold mb-2 border-b border-slate-700 pb-2">
                            {currentMonthName} {day}, {currentYear}
                          </p>
                          {bookings.map((booking, idx) => (
                            <div key={idx} className={`${idx > 0 ? 'mt-2 pt-2 border-t border-slate-700' : ''}`}>
                              <p className="font-semibold">{booking.time}</p>
                              <p className="text-slate-300 mt-0.5">{booking.purpose}</p>
                              <span className={`inline-block mt-1 px-2 py-0.5 text-xs rounded-full ${
                                booking.status === "Approved"
                                  ? "bg-emerald-500"
                                  : "bg-amber-500"
                              }`}>
                                {booking.status}
                              </span>
                            </div>
                          ))}
                          <div className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-l-transparent border-r-transparent border-t-slate-900"></div>
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Calendar Legend */}
            <div className="mt-8 pt-6 border-t border-zinc-200 dark:border-zinc-800">
              <p className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mb-4">Legend:</p>
              <div className="flex gap-8 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-4 h-4 bg-emerald-50 border-2 border-emerald-300 rounded"></span>
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium">Approved Booking</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-4 bg-amber-50 border-2 border-amber-300 rounded"></span>
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium">Pending Approval</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-4 bg-zinc-200 dark:bg-zinc-900 border-2 border-zinc-200 dark:border-zinc-800 rounded"></span>
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium">Available</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Booking Details Modal */}
      {selectedDayBookings && selectedDayBookings.length > 0 && (
        <div role="dialog" aria-modal="true" aria-label="Event details" className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-6">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl max-w-3xl w-full overflow-hidden max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="bg-white dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 px-8 py-6 flex items-center justify-between sticky top-0 z-10">
              <div>
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-xl">Event Details</h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                  {selectedDayBookings[0].date} • {selectedVenue}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSelectedDayBookings(null)}
                className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150"
              >
                <X className="w-6 h-6 text-zinc-600 dark:text-zinc-300" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-8">
              <div className="space-y-6">
                {selectedDayBookings.map((booking, index) => (
                  <div
                    key={index}
                    className={`border rounded-2xl p-6 ${
                      booking.status === "Approved"
                        ? "border-[#00A859]/20 bg-[#00A859]/10"
                        : "border-[#C99700]/20 bg-[#C99700]/10"
                    } ${index > 0 ? 'mt-6' : ''}`}
                  >
                    {/* Status Badge */}
                    <div className="flex items-center justify-between mb-6">
                      <span
                        className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-full border ${statusBadgeClass(booking.status)}`}
                      >
                        {booking.status === "Approved" && <CheckCircle2 className="w-4 h-4" />}
                        {booking.status === "Pending" && <Clock className="w-4 h-4" />}
                        {booking.status}
                      </span>
                    </div>

                    {/* Details Grid */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 mb-6">
                      <div>
                        <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Time</p>
                        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{booking.time}</p>
                      </div>
                      {booking.attendees && (
                        <div>
                          <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Attendees</p>
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{booking.attendees} people</p>
                        </div>
                      )}
                    </div>

                    <div className="mb-6 pb-6 border-b border-zinc-200 dark:border-zinc-800">
                      <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Purpose</p>
                      <p className="text-sm text-zinc-900 dark:text-zinc-100">{booking.purpose}</p>
                    </div>

                    {selectedVenue === ALL_VENUES_VALUE && (
                      <div className="mb-6 pb-6 border-b border-zinc-200 dark:border-zinc-800">
                        <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">Venue</p>
                        <p className="text-sm text-zinc-900 dark:text-zinc-100">{(booking as BookedSlot & { venueName?: string }).venueName}</p>
                      </div>
                    )}

                    {/* Requester Info */}
                    <div className="flex items-start gap-3 p-4 bg-zinc-50 dark:bg-[#18181b] rounded-xl border border-zinc-200 dark:border-zinc-800">
                      <User className="w-4 h-4 text-blue-600 mt-1" />
                      <div>
                        <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">Requested By</p>
                        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{booking.requester}</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{booking.requesterEmail}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
