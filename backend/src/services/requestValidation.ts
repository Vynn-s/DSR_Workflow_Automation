import type { PoolClient } from "pg";
import type { SignatureState } from "../dss/rules";
import { toManilaTimeString } from "../dss/rules";

const { evaluateRequest: runDssEvaluation } = require("../dss/rulesEngine") as typeof import("../dss/rulesEngine");
const { AppError } = require("../middleware/errorHandler") as typeof import("../middleware/errorHandler");

/** Statuses that hold a venue slot: everything except rejected/cancelled and unsubmitted drafts. */
export function activeBookingStatusSql(alias = "") {
	return `${alias ? `${alias}.` : ""}status NOT IN ('REJECTED', 'DRAFT')`;
}

export interface ConflictRow {
	id: string;
	eventName: string | null;
	purpose: string | null;
	startDateTime: Date;
	endDateTime: Date;
	status: string;
	attendees: number | null;
	requesterName: string;
	venueName: string | null;
}

/** Active bookings overlapping [start, end) at the venue (back-to-back allowed). */
export async function findConflicts(
	client: PoolClient,
	venueId: string,
	start: Date,
	end: Date,
	excludeRequestId?: string,
): Promise<ConflictRow[]> {
	const result = await client.query(
		`SELECT vr.id, vr."eventName", vr.purpose, vr."startDateTime", vr."endDateTime", vr.status, vr.attendees,
				COALESCE(u.name, 'Requester') AS "requesterName",
				v.name AS "venueName"
			 FROM "VenueRequest" vr
			 LEFT JOIN "User" u ON u.id = vr."requesterId"
			 LEFT JOIN "Venue" v ON v.id = vr."venueId"
			 WHERE vr."venueId" = $1
			 AND ${activeBookingStatusSql("vr")}
			 AND vr."startDateTime" < $2
			 AND vr."endDateTime" > $3
			 AND ($4::text IS NULL OR vr.id <> $4::text)
			 ORDER BY vr."startDateTime" ASC`,
		[venueId, end, start, excludeRequestId ?? null],
	);
	return result.rows as ConflictRow[];
}

/** Locks the venue row so concurrent bookings for the same venue are serialized until COMMIT. */
export async function lockVenue(client: PoolClient, venueId: string) {
	const result = await client.query(`SELECT id, capacity, status FROM "Venue" WHERE id = $1 FOR UPDATE`, [venueId]);
	if (result.rows.length === 0) {
		throw new AppError("Venue not found", 404);
	}
	return result.rows[0] as { id: string; capacity: number; status: string };
}

/**
 * Requesters book under their own ministry; the body value is only a fallback when the
 * user has none, and must exist. Other roles may pick a ministry explicitly.
 */
export async function resolveMinistry(client: PoolClient, userId: string, role: string, inputMinistryId?: string | null) {
	const userResult = await client.query(`SELECT "ministryId" FROM "User" WHERE id = $1`, [userId]);
	const ownMinistryId = (userResult.rows[0]?.ministryId as string | null | undefined) ?? undefined;
	const candidate = role === "REQUESTER" ? ownMinistryId ?? inputMinistryId : inputMinistryId ?? ownMinistryId;
	if (!candidate) {
		throw new AppError("User ministry not found. Please contact an administrator.", 400);
	}

	const ministryResult = await client.query(`SELECT name FROM "Ministry" WHERE id = $1`, [candidate]);
	if (ministryResult.rows.length === 0) {
		throw new AppError("Ministry not found", 400);
	}

	return { ministryId: candidate, ministryName: (ministryResult.rows[0].name as string | null) ?? null };
}

export async function getDefaultApproverId(client: PoolClient) {
	const result = await client.query(`SELECT id FROM "User" WHERE role = 'PARISH_SECRETARY' ORDER BY "createdAt" ASC LIMIT 1`);
	if (result.rows.length === 0) {
		throw new AppError("No PARISH_SECRETARY approver configured", 500);
	}
	return result.rows[0].id as string;
}

export interface SubmissionInput {
	userId: string;
	role: string;
	venueId: string;
	ministryId?: string | null;
	startDateTime: Date;
	endDateTime: Date;
	attendees: number;
	signatures: SignatureState[];
	attachmentCount: number;
	/** The request's own id when (re)submitting an existing row, so it never conflicts with itself. */
	excludeRequestId?: string;
}

/**
 * Full server-side validation for a request entering PENDING. Must run inside a transaction:
 * it locks the venue row before the conflict check.
 */
export async function validateSubmission(client: PoolClient, input: SubmissionInput) {
	if (input.endDateTime <= input.startDateTime) {
		throw new AppError("endDateTime must be later than startDateTime", 400);
	}

	const { ministryId, ministryName } = await resolveMinistry(client, input.userId, input.role, input.ministryId);

	const venue = await lockVenue(client, input.venueId);
	if (venue.status !== "ACTIVE") {
		throw new AppError("Venue is not available for booking", 400);
	}

	const authorizedMinistriesResult = await client.query(
		`SELECT "ministryId" FROM "VenueMinistry" WHERE "venueId" = $1`,
		[input.venueId],
	);

	const conflicts = await findConflicts(client, input.venueId, input.startDateTime, input.endDateTime, input.excludeRequestId);

	const dssDecision = runDssEvaluation(
		{
			venueId: input.venueId,
			ministryId,
			requestId: input.excludeRequestId,
			requestDate: input.startDateTime,
			// Business hours are judged on the stored datetimes in parish time, not client-supplied strings.
			startTime: toManilaTimeString(input.startDateTime),
			endTime: toManilaTimeString(input.endDateTime),
			attendees: input.attendees,
			signatures: input.signatures,
			attachmentCount: input.attachmentCount,
		},
		venue.capacity,
		authorizedMinistriesResult.rows.map((entry: { ministryId: string }) => entry.ministryId),
		conflicts.length > 0,
	);

	if (!dssDecision.canProceed) {
		console.error("DSS evaluation failed - decision:", dssDecision);
		// Show requesters the failed checks in plain words, not internal rule names or ids.
		const reasons = dssDecision.results
			.filter((result) => result.required && !result.passed)
			.map((result) =>
				result.ruleName === "checkMinistryAuthorization"
					? "Your ministry is not authorized to book this venue."
					: result.message,
			);
		throw new AppError(`This request can't be submitted yet. ${reasons.join(" ")}`, 400);
	}

	return { ministryId, ministryName, dssDecision };
}
