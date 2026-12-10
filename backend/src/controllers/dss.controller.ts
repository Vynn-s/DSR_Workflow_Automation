import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "crypto";
import { pool } from "../config/database";

const { z } = require("zod") as typeof import("zod");

const {
	evaluateRequest: runDssEvaluation,
} = require("../dss/rulesEngine") as typeof import("../dss/rulesEngine");
const { AppError } = require("../middleware/errorHandler") as typeof import("../middleware/errorHandler");
import { getManilaMonthWindow, manilaDateAtTime, toManilaTimeString } from "../dss/rules";
import { activeBookingStatusSql, findConflicts } from "../services/requestValidation";

const PARISH_TIME_ZONE = "Asia/Manila";

const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

const signatureSchema = z.object({
	required: z.boolean().optional(),
	status: z.preprocess(
		(value) => String(value ?? "pending").toLowerCase() === "signed" ? "signed" : "pending",
		z.enum(["pending", "signed"]),
	),
}).passthrough();

const evaluateRequestSchema = z.object({
	venueId: z.string().min(1).optional(),
	ministryId: z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional()),
	requestId: z.string().min(1).optional(),
	requestDate: z.coerce.date().optional(),
	startTime: z.string().regex(timePattern).optional(),
	endTime: z.string().regex(timePattern).optional(),
	attendees: z.coerce.number().int().positive().optional(),
	attachmentCount: z.coerce.number().int().nonnegative().optional(),
	signatures: z.preprocess(
		(value) => Array.isArray(value) ? value.filter((entry) => entry && typeof entry === "object") : [],
		z.array(signatureSchema),
	).optional(),
});

const recommendationQuerySchema = z.object({
	date: z.coerce.date(),
	venueId: z.string().min(1).optional(),
	ministryId: z.string().min(1).optional(),
});

const conflictQuerySchema = z.object({
	venueId: z.string().min(1),
	date: z.coerce.date(),
	startTime: z.string().regex(timePattern),
	endTime: z.string().regex(timePattern),
});

const combineDateAndTime = manilaDateAtTime;
const formatTimeForDss = toManilaTimeString;
const getMonthWindow = getManilaMonthWindow;

function formatCountList(entries: Array<{ name: string; total: number }>) {
	return entries.map((entry) => `${entry.name} (${entry.total})`);
}

function formatTimeForResponse(value: Date): string {
	return value.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: PARISH_TIME_ZONE });
}

function formatDateForResponse(value: Date): string {
	return value.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: PARISH_TIME_ZONE });
}

function buildNextAvailableSlot(
	requestedStartDateTime: Date,
	requestedEndDateTime: Date,
	conflicts: Array<{ endDateTime: Date }>,
) {
	if (conflicts.length === 0) {
		return null;
	}

	const durationMs = requestedEndDateTime.getTime() - requestedStartDateTime.getTime();
	const latestConflictEnd = conflicts.reduce((latest, conflict) => {
		return conflict.endDateTime > latest ? conflict.endDateTime : latest;
	}, conflicts[0].endDateTime);
	const nextStart = new Date(latestConflictEnd);
	const nextEnd = new Date(nextStart.getTime() + durationMs);
	const closingTime = manilaDateAtTime(requestedStartDateTime, "22:00");

	if (nextEnd > closingTime) {
		return null;
	}

	return {
		date: nextStart.toISOString(),
		dateLabel: formatDateForResponse(nextStart),
		startTime: toManilaTimeString(nextStart),
		endTime: toManilaTimeString(nextEnd),
		startTimeLabel: formatTimeForResponse(nextStart),
		endTimeLabel: formatTimeForResponse(nextEnd),
	};
}

function getSeasonalContext(monthName: string): string[] {
	const seasonalNotes: Record<string, string[]> = {
		January: [
			"Feast of the Santo Nino",
			"Jesus Nazareno",
			"Lector Recruitment",
			"Bible Month",
			"Bible Symposiums",
		],
		February: [],
		March: ["Lent Preparations", "Meetings", "Practices"],
		April: ["Holy Week", "Meetings", "Practices", "Gatherings", "Recollections", "Lectures", "Confessions"],
		May: ["Month of Ministry Recruitment", "Heavy Meetings and Practices"],
		June: ["Cathedral Fiesta Celebrations", "Meetings", "Practices"],
		July: ["Regular Schedules of Ministry Meetings"],
		August: ["Regular Schedules of Ministry Meetings"],
		September: ["Vocation Month"],
		October: ["Month of the Holy Rosary"],
		November: ["Advent Preparations"],
		December: ["Advent Recollections", "Confessions", "Christmas Celebrations", "Utilization of Facilities for Holding Areas", "Preparation rooms", "Meetings", "Practices"],
	};

	return seasonalNotes[monthName] ?? [];
}

export async function evaluateRequest(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const client = await pool.connect();
	try {
		const parsed = evaluateRequestSchema.safeParse(req.body);

		if (!parsed.success) {
			throw new AppError("Invalid request payload for DSS evaluation", 400);
		}

		if (!req.user?.id) {
			throw new AppError("Unauthorized", 401);
		}

		let { venueId, ministryId, requestId, requestDate, startTime, endTime, attendees } = parsed.data;
		let attachmentCount = parsed.data.attachmentCount ?? 0;
		let signatures = parsed.data.signatures ?? [];
		const userResult = await client.query(
			`SELECT id, "ministryId" FROM "User" WHERE email = $1 LIMIT 1`,
			[req.user.email],
		);

		if (userResult.rows.length === 0) {
			throw new AppError("User not found", 404);
		}

		const actorUserId = userResult.rows[0].id as string;

		if (requestId) {
			const requestResult = await client.query(
				`SELECT id, "requesterId", "venueId", "ministryId", "startDateTime", "endDateTime", attendees, attachments, signatures
				 FROM "VenueRequest"
				 WHERE id = $1
				 LIMIT 1`,
				[requestId],
			);

			if (requestResult.rows.length === 0) {
				throw new AppError("Request not found", 404);
			}

			const requestRecord = requestResult.rows[0] as {
				id: string;
				requesterId: string;
				venueId: string;
				ministryId: string;
				startDateTime: Date;
				endDateTime: Date;
				attendees: number;
				attachments?: unknown;
				signatures?: unknown;
			};

			if (req.user.role === "REQUESTER" && requestRecord.requesterId !== actorUserId) {
				throw new AppError("Insufficient permissions", 403);
			}

			venueId = requestRecord.venueId;
			ministryId = requestRecord.ministryId;
			requestDate = requestRecord.startDateTime;
			startTime = formatTimeForDss(requestRecord.startDateTime);
			endTime = formatTimeForDss(requestRecord.endDateTime);
			attendees = requestRecord.attendees;
			attachmentCount = Array.isArray(requestRecord.attachments) ? requestRecord.attachments.length : attachmentCount;

			const parsedSignatures = evaluateRequestSchema.shape.signatures.safeParse(requestRecord.signatures);
			signatures = parsedSignatures.success ? parsedSignatures.data ?? [] : [];
		}

		if (!venueId || !requestDate || !startTime || !endTime || !attendees) {
			throw new AppError("Invalid request payload for DSS evaluation", 400);
		}

		// Requesters book under their own ministry (as createRequest enforces), so preview with it too.
		if (!ministryId || (!requestId && req.user.role === "REQUESTER" && userResult.rows[0]?.ministryId)) {
			ministryId = userResult.rows[0]?.ministryId;
		}

		if (!ministryId) {
			throw new AppError("User ministry not found", 400);
		}

		const requestedStartDateTime = combineDateAndTime(requestDate, startTime);
		const requestedEndDateTime = combineDateAndTime(requestDate, endTime);

		if (requestedEndDateTime <= requestedStartDateTime) {
			throw new AppError("End time must be after start time", 400);
		}

		const venueResult = await client.query(
			`SELECT id, capacity FROM "Venue" WHERE id = $1`,
			[venueId],
		);

		if (venueResult.rows.length === 0) {
			throw new AppError("Venue not found", 404);
		}

		const venue = venueResult.rows[0] as { id: string; capacity: number };

		const authorizedMinistriesResult = await client.query(
			`SELECT "ministryId" FROM "VenueMinistry" WHERE "venueId" = $1`,
			[venueId],
		);

		const conflicts = await findConflicts(client, venueId, requestedStartDateTime, requestedEndDateTime, requestId);

		const decision = runDssEvaluation(
			{
				venueId,
				ministryId,
				requestId,
				requestDate,
				startTime,
				endTime,
				attendees,
				signatures,
				attachmentCount,
			},
			venue.capacity,
			authorizedMinistriesResult.rows.map((entry: { ministryId: string }) => entry.ministryId),
			conflicts.length > 0,
		);
		const conflictDetails = conflicts.map((row: {
			id: string;
			eventName?: string | null;
			purpose?: string | null;
			startDateTime: Date;
			endDateTime: Date;
			status: string;
			attendees?: number | null;
			requesterName?: string | null;
			venueName?: string | null;
		}) => ({
			id: row.id,
			eventName: row.eventName ?? row.purpose ?? "Existing booking",
			purpose: row.purpose ?? row.eventName ?? "Existing booking",
			requesterName: row.requesterName ?? "Requester",
			venueName: row.venueName ?? "Selected venue",
			status: row.status,
			attendees: row.attendees ?? null,
			startDateTime: row.startDateTime,
			endDateTime: row.endDateTime,
			startTimeLabel: formatTimeForResponse(row.startDateTime),
			endTimeLabel: formatTimeForResponse(row.endDateTime),
			dateLabel: formatDateForResponse(row.startDateTime),
		}));
		const nextAvailableSlot = buildNextAvailableSlot(requestedStartDateTime, requestedEndDateTime, conflicts);
		const enrichedDecision = {
			...decision,
			conflicts: conflictDetails,
			nextAvailableSlot,
		};

		// Previews (no requestId) are not audited, so live form checks do not flood the audit log.
		if (requestId) {
			const mres = await client.query(`SELECT name FROM "Ministry" WHERE id = $1`, [ministryId]);
			const ministryName: string | null = mres.rows[0]?.name ?? null;

			await client.query(
				`INSERT INTO "AuditLog" (id, "requestId", "performedById", action, details, "ipAddress", "createdAt")
				 VALUES ($1, $2, $3, $4, $5::jsonb, $6, NOW())`,
				[
					randomUUID(),
					requestId,
					actorUserId,
					"DSS_EVALUATION",
					JSON.stringify({
						venueId,
						ministryId,
						ministryName,
						requestId,
						hasConflict: conflicts.length > 0,
						attachmentCount,
						signatureCount: signatures.length,
						decision: enrichedDecision,
					}),
					req.ip,
				],
			);
		}

		return res.json(enrichedDecision);
	} catch (error) {
		if (!(error instanceof AppError)) {
			console.error("Failed to evaluate DSS request:", error);
		}
		return next(error);
	} finally {
		client.release();
	}
}

export async function checkConflicts(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const client = await pool.connect();
	try {
		const parsed = conflictQuerySchema.safeParse(req.query);

		if (!parsed.success) {
			throw new AppError("Invalid conflict query parameters", 400);
		}

		const { venueId, date, startTime, endTime } = parsed.data;

		const requestedStartDateTime = combineDateAndTime(date, startTime);
		const requestedEndDateTime = combineDateAndTime(date, endTime);

		if (requestedEndDateTime <= requestedStartDateTime) {
			throw new AppError("End time must be after start time", 400);
		}

		const conflicts = await findConflicts(client, venueId, requestedStartDateTime, requestedEndDateTime);

		return res.json({
			conflicts: conflicts.map(({ id, eventName, purpose, startDateTime, endDateTime, status, attendees }) => (
				{ id, eventName, purpose, startDateTime, endDateTime, status, attendees }
			)),
		});
	} catch (error) {
		if (!(error instanceof AppError)) {
			console.error("Failed to check scheduling conflicts:", error);
		}
		return next(error);
	} finally {
		client.release();
	}
}

export async function getBookingRecommendations(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const client = await pool.connect();
	try {
		const parsed = recommendationQuerySchema.safeParse(req.query);

		if (!parsed.success) {
			throw new AppError("Invalid recommendation query parameters", 400);
		}

		const { date, venueId, ministryId } = parsed.data;
		const { start, end } = getMonthWindow(date);
		const monthLabel = date.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: PARISH_TIME_ZONE });
		const monthName = date.toLocaleDateString("en-US", { month: "long", timeZone: PARISH_TIME_ZONE });
		const seasonalContext = getSeasonalContext(monthName);

		const [venuesResult, ministriesResult, purposesResult, selectedVenueResult, selectedMinistryResult] = await Promise.all([
			client.query(
				`SELECT v.name, COUNT(*)::int AS total
				 FROM "VenueRequest" vr
				 INNER JOIN "Venue" v ON v.id = vr."venueId"
				 WHERE vr."startDateTime" >= $1
				   AND vr."startDateTime" < $2
				   AND ${activeBookingStatusSql("vr")}
				 GROUP BY v.name
				 ORDER BY total DESC, v.name ASC
				 LIMIT 3`,
				[start, end],
			),
			client.query(
				`SELECT COALESCE(m.name, 'Unassigned') AS name, COUNT(*)::int AS total
				 FROM "VenueRequest" vr
				 LEFT JOIN "Ministry" m ON m.id = vr."ministryId"
				 WHERE vr."startDateTime" >= $1
				   AND vr."startDateTime" < $2
				   AND ${activeBookingStatusSql("vr")}
				 GROUP BY COALESCE(m.name, 'Unassigned')
				 ORDER BY total DESC, name ASC
				 LIMIT 3`,
				[start, end],
			),
			client.query(
				`SELECT COALESCE(NULLIF(BTRIM(vr.purpose), ''), NULLIF(BTRIM(vr."eventName"), ''), 'Unspecified') AS name, COUNT(*)::int AS total
				 FROM "VenueRequest" vr
				 WHERE vr."startDateTime" >= $1
				   AND vr."startDateTime" < $2
				   AND ${activeBookingStatusSql("vr")}
				 GROUP BY COALESCE(NULLIF(BTRIM(vr.purpose), ''), NULLIF(BTRIM(vr."eventName"), ''), 'Unspecified')
				 ORDER BY total DESC, name ASC
				 LIMIT 3`,
				[start, end],
			),
			venueId
				? client.query(
					`SELECT COUNT(*)::int AS total
					 FROM "VenueRequest"
					 WHERE "venueId" = $1
					   AND "startDateTime" >= $2
					   AND "startDateTime" < $3
					   AND ${activeBookingStatusSql()}`,
					[venueId, start, end],
				)
				: Promise.resolve({ rows: [] as Array<{ total: number }> }),
			ministryId
				? client.query(
					`SELECT COUNT(*)::int AS total
					 FROM "VenueRequest"
					 WHERE "ministryId" = $1
					   AND "startDateTime" >= $2
					   AND "startDateTime" < $3
					   AND ${activeBookingStatusSql()}`,
					[ministryId, start, end],
				)
				: Promise.resolve({ rows: [] as Array<{ total: number }> }),
		]);

		const totalRequestsResult = await client.query(
			`SELECT COUNT(*)::int AS total
			 FROM "VenueRequest"
			 WHERE "startDateTime" >= $1
			   AND "startDateTime" < $2
			   AND ${activeBookingStatusSql()}`,
			[start, end],
		);

		const topVenues = venuesResult.rows.map((row) => ({ name: row.name as string, total: row.total as number }));
		const topMinistries = ministriesResult.rows.map((row) => ({ name: row.name as string, total: row.total as number }));
		const topPurposes = purposesResult.rows.map((row) => ({ name: row.name as string, total: row.total as number }));
		const totalRequests = totalRequestsResult.rows[0]?.total ?? 0;

		const recommendations: string[] = [];
		recommendations.push(
			totalRequests > 0
				? `${monthLabel} already has ${totalRequests} live booking${totalRequests === 1 ? "" : "s"}.`
				: `No live bookings were found for ${monthLabel} yet.`,
		);

		if (topVenues.length > 0) {
			recommendations.push(`Most active venues this month: ${formatCountList(topVenues).join(", ")}.`);
		}

		if (topMinistries.length > 0) {
			recommendations.push(`Most active ministries this month: ${formatCountList(topMinistries).join(", ")}.`);
		}

		if (topPurposes.length > 0) {
			recommendations.push(`Common live activities this month: ${formatCountList(topPurposes).join(", ")}.`);
		}

		if (selectedVenueResult.rows[0]?.total) {
			recommendations.push(`The selected venue has ${selectedVenueResult.rows[0].total} booking${selectedVenueResult.rows[0].total === 1 ? "" : "s"} in ${monthLabel}.`);
		}

		if (selectedMinistryResult.rows[0]?.total) {
			recommendations.push(`The selected ministry has ${selectedMinistryResult.rows[0].total} booking${selectedMinistryResult.rows[0].total === 1 ? "" : "s"} in ${monthLabel}.`);
		}

		return res.json({
			monthLabel,
			monthName,
			totalRequests,
			seasonalContext,
			topVenues,
			topMinistries,
			topPurposes,
			recommendations,
		});
	} catch (error) {
		if (!(error instanceof AppError)) {
			console.error("Failed to build booking recommendations:", error);
		}
		return next(error);
	} finally {
		client.release();
	}
}

export async function getPriests(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	const client = await pool.connect();
	try {
		const result = await client.query(
			`SELECT id, name, email
			 FROM "User"
			 WHERE role = 'PARISH_PRIEST'
			 ORDER BY name ASC, email ASC`,
		);

		return res.json({
			priests: result.rows.map((row) => ({
				id: row.id,
				name: row.name,
				email: row.email,
			})),
		});
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export default {
	evaluateRequest,
	checkConflicts,
	getBookingRecommendations,
	getPriests,
};
