import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "crypto";
import { z } from "zod";
import { pool } from "../config/database";
import { manilaDateAtTime, type SignatureState } from "../dss/rules";
import { getDefaultApproverId, resolveMinistry, validateSubmission } from "../services/requestValidation";
const { AppError } = require("../middleware/errorHandler") as typeof import("../middleware/errorHandler");

// z.coerce.date() would turn null into 1970-01-01; reject null/undefined before coercing.
const dateTimeSchema = z.preprocess(
	(value) => (value === null ? undefined : value),
	z.coerce.date(),
);

const endAfterStart = (value: { startDateTime?: Date; endDateTime?: Date }) =>
	!value.startDateTime || !value.endDateTime || value.endDateTime > value.startDateTime;
const endAfterStartIssue = { message: "endDateTime must be later than startDateTime", path: ["endDateTime"] };

const createRequestFields = z.object({
	venueId: z.string().trim().min(1),
	ministryId: z.string().trim().min(1).optional(),
	eventName: z.string().trim().min(1).max(200),
	purpose: z.string().trim().min(1).max(2000),
	startDateTime: dateTimeSchema,
	startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
	endDateTime: dateTimeSchema,
	endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
	attendees: z.coerce.number().int().positive().max(100000),
	specialRequirements: z.string().trim().max(2000).optional(),
	attachments: z.array(z.object({
		id: z.string().trim(),
		name: z.string().trim(),
		type: z.string().trim(),
		size: z.string().trim(),
		uploadedDate: z.string().trim(),
		dataUrl: z.string().trim(),
	})).max(5).optional(),
	signatures: z.array(z.object({
		role: z.string().trim(),
		signatory: z.string().trim(),
		required: z.boolean(),
		status: z.enum(["pending", "signed"]),
		priestId: z.string().trim().optional(),
		priestName: z.string().trim().optional(),
		signedDate: z.string().trim().optional(),
	})).optional(),
});

const createRequestSchema = createRequestFields.refine(endAfterStart, endAfterStartIssue);

const draftRequestSchema = z.object({
	venueId: z.string().trim().min(1).optional(),
	ministryId: z.string().trim().min(1).optional(),
	eventName: z.string().trim().max(200).optional(),
	purpose: z.string().trim().max(2000).optional(),
	startDateTime: dateTimeSchema.optional(),
	startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
	endDateTime: dateTimeSchema.optional(),
	endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
	attendees: z.coerce.number().int().positive().max(100000).optional(),
	specialRequirements: z.string().trim().max(2000).optional(),
	attachments: createRequestFields.shape.attachments,
	signatures: createRequestFields.shape.signatures,
}).refine(endAfterStart, endAfterStartIssue);

const listQuerySchema = z.object({
	page: z.coerce.number().int().positive().optional(),
	limit: z.coerce.number().int().positive().max(100).optional(),
});

const requestIdParamsSchema = z.object({
	id: z.string().min(1),
});

function sanitizeCreateRequestInput(input: z.infer<typeof createRequestSchema>) {
	// Trim user-provided strings before persistence so the database never stores accidental whitespace.
	return {
		...input,
		venueId: input.venueId.trim(),
		ministryId: input.ministryId?.trim(),
		eventName: input.eventName.trim(),
		purpose: input.purpose.trim(),
		specialRequirements: input.specialRequirements?.trim(),
		attachments: input.attachments?.map((attachment) => ({
			...attachment,
			id: attachment.id.trim(),
			name: attachment.name.trim(),
			type: attachment.type.trim(),
			size: attachment.size.trim(),
			uploadedDate: attachment.uploadedDate.trim(),
			dataUrl: attachment.dataUrl.trim(),
		})) ?? [],
		startTime: input.startTime?.trim(),
		endTime: input.endTime?.trim(),
		signatures: input.signatures?.map((signature) => ({
			...signature,
			role: signature.role.trim(),
			signatory: signature.signatory.trim(),
			priestId: signature.priestId?.trim(),
			priestName: signature.priestName?.trim(),
			signedDate: signature.signedDate?.trim(),
		})) ?? [],
	};
}

function parseListPagination(query: Request["query"]) {
	const parsed = listQuerySchema.safeParse(query);
	if (!parsed.success) {
		throw new AppError("Invalid pagination parameters", 400);
	}

	return {
		page: parsed.data.page ?? 1,
		limit: parsed.data.limit ?? 100,
	};
}

async function createNotification(
  client: import("pg").PoolClient,
  input: {
    userId: string;
    requestId?: string | null;
    type: string;
    title: string;
    message: string;
    details?: string | null;
  },
) {
  await client.query(
    `INSERT INTO "Notification" (id, "userId", "requestId", type, title, message, details, "createdAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
    [randomUUID(), input.userId, input.requestId ?? null, input.type, input.title, input.message, input.details ?? null],
  );
}

async function insertAuditLog(
	client: import("pg").PoolClient,
	input: { requestId: string; performedById: string; action: string; details: Record<string, unknown>; ipAddress?: string },
) {
	await client.query(
		`INSERT INTO "AuditLog" (id, "requestId", "performedById", action, details, "ipAddress", "createdAt")
		 VALUES ($1, $2, $3, $4, $5::jsonb, $6, NOW())`,
		[randomUUID(), input.requestId, input.performedById, input.action, JSON.stringify(input.details), input.ipAddress],
	);
}

async function notifyAssignedApprover(
	client: import("pg").PoolClient,
	input: { approverId: string; requesterId: string; requestId: string; eventName: string; ministryName: string | null },
) {
	if (input.approverId === input.requesterId) return;
	await createNotification(client, {
		userId: input.approverId,
		requestId: input.requestId,
		type: "submitted",
		title: "New DSR request awaiting review",
		message: `A request for ${input.eventName} is awaiting your review.`,
		details: input.ministryName ? `Ministry: ${input.ministryName}` : null,
	});
}

/** ApprovalAction row (joined with approver name/email) in the shape the request detail API returns. */
function mapApprovalAction(action: Record<string, any>) {
	return {
		id: action.id,
		requestId: action.requestId,
		approverId: action.approverId,
		action: action.action,
		remarks: action.remarks,
		createdAt: action.createdAt,
		approver: {
			id: action.approverId,
			name: action.approver_name,
			email: action.approver_email,
		},
	};
}

const EDITABLE_STATUSES = ["DRAFT", "REVISION_REQUESTED"];
const CANCELLABLE_STATUSES = ["PENDING", "REVISION_REQUESTED"];

function signaturesOf(value: unknown): SignatureState[] {
	return Array.isArray(value) ? value.filter((entry) => entry && typeof entry === "object") : [];
}

async function getDraftVenueId(client: import("pg").PoolClient, venueId?: string) {
	if (venueId) {
		const venueResult = await client.query(`SELECT id FROM "Venue" WHERE id = $1`, [venueId]);
		if (venueResult.rows.length === 0) {
			throw new AppError("Venue not found", 404);
		}

		return venueId;
	}

	const fallbackVenueResult = await client.query(`SELECT id FROM "Venue" WHERE status = 'ACTIVE' ORDER BY "createdAt" ASC LIMIT 1`);
	const fallbackVenueId = fallbackVenueResult.rows[0]?.id as string | undefined;
	if (!fallbackVenueId) {
		throw new AppError("No active venue configured", 500);
	}

	return fallbackVenueId;
}

function getDraftDateRange(startDateTime?: Date, endDateTime?: Date) {
	const start = startDateTime ?? manilaDateAtTime(new Date(), "09:00");
	const end = endDateTime && endDateTime > start
		? endDateTime
		: new Date(start.getTime() + 60 * 60 * 1000);

	return { start, end };
}

export async function createRequest(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user?.id) {
			throw new AppError("Unauthorized", 401);
		}

		const parsed = createRequestSchema.safeParse(req.body);

		if (!parsed.success) {
			console.error("Validation errors:", parsed.error.issues);
			throw new AppError(
				`Invalid request payload: ${parsed.error.issues.map((e: any) => `${e.path.join(".")}: ${e.message}`).join(", ")}`,
				400,
			);
		}

		const input = sanitizeCreateRequestInput(parsed.data);
		const attachments = input.attachments ?? [];
		const signatures = input.signatures ?? [];

		await client.query("BEGIN");

		const { ministryId, ministryName, dssDecision } = await validateSubmission(client, {
			userId: req.user.id,
			role: req.user.role,
			venueId: input.venueId,
			ministryId: input.ministryId,
			startDateTime: input.startDateTime,
			endDateTime: input.endDateTime,
			attendees: input.attendees,
			signatures,
			attachmentCount: attachments.length,
		});

		const secretaryId = await getDefaultApproverId(client);
		const requestId = randomUUID();

		await client.query(
			`INSERT INTO "VenueRequest" (
				id, "requesterId", "venueId", "ministryId", "eventName", purpose,
				"startDateTime", "endDateTime", attendees, "specialRequirements", attachments, signatures,
				status, "currentApproverId", "createdAt", "updatedAt"
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::"RequestStatus",$14,NOW(),NOW())`,
			[
				requestId,
				req.user.id,
				input.venueId,
				ministryId,
				input.eventName,
				input.purpose,
				input.startDateTime,
				input.endDateTime,
				input.attendees,
				input.specialRequirements ?? null,
				JSON.stringify(attachments),
				JSON.stringify(signatures),
				"PENDING",
				secretaryId,
			],
		);

		await insertAuditLog(client, {
			requestId,
			performedById: req.user.id,
			action: "REQUEST_CREATED",
			details: { requestId, dssDecision, ministryId, ministryName },
			ipAddress: req.ip,
		});

		await createNotification(client, {
			userId: req.user.id,
			requestId,
			type: "submitted",
			title: "DSR request submitted",
			message: `Your request for ${input.eventName} has been submitted and is awaiting review.`,
			details: `Venue request is now queued for approval${ministryName ? ` under ${ministryName}` : ""}.`,
		});
		await notifyAssignedApprover(client, { approverId: secretaryId, requesterId: req.user.id, requestId, eventName: input.eventName, ministryName });

		await client.query("COMMIT");

		return res.status(201).json({
			id: requestId,
			requesterId: req.user.id,
			venueId: input.venueId,
			ministryId,
			eventName: input.eventName,
			purpose: input.purpose,
			startDateTime: input.startDateTime,
			endDateTime: input.endDateTime,
			attendees: input.attendees,
			specialRequirements: input.specialRequirements ?? null,
			attachments,
			signatures,
			status: "PENDING",
			currentApproverId: secretaryId,
		});
	} catch (error) {
		await client.query("ROLLBACK").catch(() => undefined);
		console.error("createRequest failed:", error);
		return next(error);
	} finally {
		client.release();
	}
}

export async function createDraftRequest(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user?.id) {
			throw new AppError("Unauthorized", 401);
		}

		const parsed = draftRequestSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			throw new AppError("Invalid draft payload", 400);
		}

		const input = parsed.data;
		await client.query("BEGIN");
		const venueId = await getDraftVenueId(client, input.venueId?.trim());
		const { ministryId } = await resolveMinistry(client, req.user.id, req.user.role, input.ministryId?.trim());
		const { start, end } = getDraftDateRange(input.startDateTime, input.endDateTime);
		const requestId = randomUUID();
		const purpose = input.purpose?.trim() || input.eventName?.trim() || "Untitled draft";
		const eventName = input.eventName?.trim() || purpose;

		await client.query(
			`INSERT INTO "VenueRequest" (
				id, "requesterId", "venueId", "ministryId", "eventName", purpose,
				"startDateTime", "endDateTime", attendees, "specialRequirements", attachments, signatures,
				status, "currentApproverId", "createdAt", "updatedAt"
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'DRAFT'::"RequestStatus",NULL,NOW(),NOW())`,
			[
				requestId,
				req.user.id,
				venueId,
				ministryId,
				eventName,
				purpose,
				start,
				end,
				input.attendees ?? 1,
				input.specialRequirements?.trim() || null,
				JSON.stringify(input.attachments ?? []),
				JSON.stringify(input.signatures ?? []),
			],
		);

		await insertAuditLog(client, {
			requestId,
			performedById: req.user.id,
			action: "REQUEST_DRAFT_CREATED",
			details: { requestId, eventName, status: "DRAFT" },
			ipAddress: req.ip,
		});

		await client.query("COMMIT");
		return res.status(201).json({ id: requestId, status: "DRAFT" });
	} catch (error) {
		await client.query("ROLLBACK").catch(() => undefined);
		return next(error);
	} finally {
		client.release();
	}
}

export async function updateDraftRequest(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user?.id) {
			throw new AppError("Unauthorized", 401);
		}

		const parsedParams = requestIdParamsSchema.safeParse(req.params);
		if (!parsedParams.success) {
			throw new AppError("Invalid request id", 400);
		}

		const parsed = draftRequestSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			throw new AppError("Invalid draft payload", 400);
		}

		await client.query("BEGIN");
		const existingResult = await client.query(
			`SELECT id, status, "venueId", "ministryId", "eventName", purpose, "startDateTime", "endDateTime",
				attendees, "specialRequirements", attachments, signatures
			 FROM "VenueRequest" WHERE id = $1 AND "requesterId" = $2 FOR UPDATE`,
			[parsedParams.data.id, req.user.id],
		);
		if (existingResult.rows.length === 0) throw new AppError("Draft not found", 404);
		const existing = existingResult.rows[0];
		if (!EDITABLE_STATUSES.includes(existing.status)) {
			throw new AppError("Only draft or revision-requested requests can be updated", 400);
		}

		// Merge: fields omitted from the payload keep their stored values.
		const input = parsed.data;
		const venueId = input.venueId?.trim() ? await getDraftVenueId(client, input.venueId.trim()) : existing.venueId;
		const ministryId = input.ministryId?.trim()
			? (await resolveMinistry(client, req.user.id, req.user.role, input.ministryId.trim())).ministryId
			: existing.ministryId;
		const { start, end } = getDraftDateRange(
			input.startDateTime ?? existing.startDateTime,
			input.endDateTime ?? existing.endDateTime,
		);
		const purpose = input.purpose?.trim() || existing.purpose;
		const eventName = input.eventName?.trim() || existing.eventName;
		const specialRequirements = input.specialRequirements !== undefined
			? input.specialRequirements.trim() || null
			: existing.specialRequirements;

		await client.query(
			`UPDATE "VenueRequest"
			 SET "venueId" = $1, "ministryId" = $2, "eventName" = $3, purpose = $4,
				 "startDateTime" = $5, "endDateTime" = $6, attendees = $7, "specialRequirements" = $8,
				 attachments = $9, signatures = $10, "updatedAt" = NOW()
			 WHERE id = $11`,
			[
				venueId,
				ministryId,
				eventName,
				purpose,
				start,
				end,
				input.attendees ?? existing.attendees,
				specialRequirements,
				JSON.stringify(input.attachments ?? existing.attachments ?? []),
				JSON.stringify(input.signatures ?? existing.signatures ?? []),
				existing.id,
			],
		);

		await client.query("COMMIT");
		return res.json({ id: existing.id, status: existing.status });
	} catch (error) {
		await client.query("ROLLBACK").catch(() => undefined);
		return next(error);
	} finally {
		client.release();
	}
}

export async function submitDraftRequest(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user?.id) throw new AppError("Unauthorized", 401);

		const parsedParams = requestIdParamsSchema.safeParse(req.params);
		if (!parsedParams.success) throw new AppError("Invalid request id", 400);

		await client.query("BEGIN");
		const draftResult = await client.query(
			`SELECT id, status, "eventName", purpose, "startDateTime", "endDateTime", attendees, attachments, signatures, "venueId", "ministryId"
			 FROM "VenueRequest" WHERE id = $1 AND "requesterId" = $2 FOR UPDATE`,
			[parsedParams.data.id, req.user.id],
		);
		if (draftResult.rows.length === 0) throw new AppError("Draft not found", 404);
		const draft = draftResult.rows[0];
		if (!EDITABLE_STATUSES.includes(draft.status)) {
			throw new AppError("Only draft or revision-requested requests can be submitted", 400);
		}

		const { ministryId, ministryName, dssDecision } = await validateSubmission(client, {
			userId: req.user.id,
			role: req.user.role,
			venueId: draft.venueId,
			ministryId: draft.ministryId,
			startDateTime: new Date(draft.startDateTime),
			endDateTime: new Date(draft.endDateTime),
			attendees: draft.attendees,
			signatures: signaturesOf(draft.signatures),
			attachmentCount: Array.isArray(draft.attachments) ? draft.attachments.length : 0,
			excludeRequestId: draft.id,
		});

		const secretaryId = await getDefaultApproverId(client);
		const updated = await client.query(
			`UPDATE "VenueRequest"
			 SET status = 'PENDING', "ministryId" = $1, "currentApproverId" = $2, "updatedAt" = NOW()
			 WHERE id = $3 AND status IN ('DRAFT', 'REVISION_REQUESTED')
			 RETURNING id`,
			[ministryId, secretaryId, draft.id],
		);
		if (updated.rows.length === 0) throw new AppError("Request status changed; please refresh and try again", 409);

		const isResubmission = draft.status === "REVISION_REQUESTED";
		await insertAuditLog(client, {
			requestId: draft.id,
			performedById: req.user.id,
			action: isResubmission ? "REQUEST_RESUBMITTED" : "REQUEST_CREATED",
			details: { requestId: draft.id, eventName: draft.eventName, previousStatus: draft.status, status: "PENDING", dssDecision, ministryId, ministryName },
			ipAddress: req.ip,
		});

		await createNotification(client, {
			userId: req.user.id,
			requestId: draft.id,
			type: "submitted",
			title: isResubmission ? "DSR request resubmitted" : "Draft submitted",
			message: `Your ${isResubmission ? "revised request" : "draft"} for ${draft.eventName} has been submitted and is awaiting review.`,
			details: "Venue request is now queued for approval.",
		});
		await notifyAssignedApprover(client, { approverId: secretaryId, requesterId: req.user.id, requestId: draft.id, eventName: draft.eventName, ministryName });

		await client.query("COMMIT");
		return res.json({ id: draft.id, status: "PENDING", currentApproverId: secretaryId });
	} catch (error) {
		await client.query("ROLLBACK").catch(() => undefined);
		return next(error);
	} finally {
		client.release();
	}
}

export async function getRequests(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const { page, limit } = parseListPagination(req.query);
		const offset = (page - 1) * limit;

		const totalResult = await client.query(
			`SELECT COUNT(*)::int AS total FROM "VenueRequest" WHERE "requesterId" = $1`,
			[req.user.id],
		);

		const requestsResult = await client.query(
			`SELECT
				vr.id,
				vr."requesterId",
				vr."venueId",
				vr."ministryId",
				vr."eventName",
				vr.purpose,
				vr."startDateTime",
				vr."endDateTime",
				vr.attendees,
				vr."specialRequirements",
				-- List view: attachment metadata only; the base64 file data comes from GET /requests/:id.
				(SELECT COALESCE(jsonb_agg(a - 'dataUrl'), '[]'::jsonb)
				 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(vr.attachments) = 'array' THEN vr.attachments ELSE '[]'::jsonb END) a) AS attachments,
				vr.signatures,
				vr.status,
				vr."currentApproverId",
				vr."createdAt",
				vr."updatedAt",
				er.id AS report_id,
				er.report AS report_text,
				er."submittedAt" AS report_submitted_at,
				er."updatedAt" AS report_updated_at,
				v.name AS venue_name,
				m.name AS ministry_name
			 FROM "VenueRequest" vr
			 INNER JOIN "Venue" v ON v.id = vr."venueId"
			 INNER JOIN "Ministry" m ON m.id = vr."ministryId"
			 LEFT JOIN "EventReport" er ON er."requestId" = vr.id
			 WHERE vr."requesterId" = $1
			 ORDER BY vr."createdAt" DESC
			 LIMIT $2 OFFSET $3`,
			[req.user.id, limit, offset],
		);

		const approvalActionsResult = await client.query(
			`SELECT
				aa.id,
				aa."requestId",
				aa."approverId",
				aa.action,
				aa.remarks,
				aa."createdAt",
				u.name AS approver_name,
				u.email AS approver_email
			 FROM "ApprovalAction" aa
			 INNER JOIN "User" u ON u.id = aa."approverId"
			 WHERE aa."requestId" = ANY($1::text[])
			 ORDER BY aa."createdAt" ASC`,
			[requestsResult.rows.map((row) => row.id)],
		);
		const approvalActionsByRequestId = new Map<string, Array<ReturnType<typeof mapApprovalAction>>>();
		for (const action of approvalActionsResult.rows) {
			const requestActions = approvalActionsByRequestId.get(action.requestId) ?? [];
			requestActions.push(mapApprovalAction(action));
			approvalActionsByRequestId.set(action.requestId, requestActions);
		}

		const requests = requestsResult.rows.map((request) => ({
			...request,
			venue: {
				id: request.venueId,
				name: request.venue_name,
			},
			ministry: {
				id: request.ministryId,
				name: request.ministry_name,
			},
			approvalActions: approvalActionsByRequestId.get(request.id) ?? [],
				attachments: request.attachments ?? [],
				signatures: request.signatures ?? [],
			eventReport: request.report_id ? {
				id: request.report_id,
				requestId: request.id,
				report: request.report_text,
				submittedAt: request.report_submitted_at,
				updatedAt: request.report_updated_at,
			} : null,
		}));

		return res.json({
			requests,
			page,
			limit,
			total: totalResult.rows[0]?.total ?? 0,
			totalPages: Math.max(1, Math.ceil((totalResult.rows[0]?.total ?? 0) / limit)),
		});
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export async function getRequestById(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const parsedParams = requestIdParamsSchema.safeParse(req.params);

		if (!parsedParams.success) {
			throw new AppError("Invalid request id", 400);
		}

		const requestResult = await client.query(
			`SELECT
				vr.id,
				vr."requesterId",
				vr."venueId",
				vr."ministryId",
				vr."eventName",
				vr.purpose,
				vr."startDateTime",
				vr."endDateTime",
				vr.attendees,
				vr."specialRequirements",
				vr.attachments,
				vr.signatures,
				vr.status,
				vr."currentApproverId",
				vr."createdAt",
				vr."updatedAt",
				v.name AS venue_name,
				v.description AS venue_description,
				v.capacity AS venue_capacity,
				m.name AS ministry_name,
				u.name AS requester_name,
				u.email AS requester_email,
				ca.name AS current_approver_name,
				ca.email AS current_approver_email
			 FROM "VenueRequest" vr
			 INNER JOIN "Venue" v ON v.id = vr."venueId"
			 INNER JOIN "Ministry" m ON m.id = vr."ministryId"
			 INNER JOIN "User" u ON u.id = vr."requesterId"
			 LEFT JOIN "User" ca ON ca.id = vr."currentApproverId"
			 WHERE vr.id = $1`,
			[parsedParams.data.id],
		);

		if (requestResult.rows.length === 0) {
			throw new AppError("Request not found", 404);
		}

		const requestRecord = requestResult.rows[0];

		if (req.user.role === "REQUESTER" && requestRecord.requesterId !== req.user.id) {
			throw new AppError("Insufficient permissions", 403);
		}

		const approvalActionsResult = await client.query(
			`SELECT
				aa.id,
				aa."requestId",
				aa."approverId",
				aa.action,
				aa.remarks,
				aa."createdAt",
				u.name AS approver_name,
				u.email AS approver_email
			 FROM "ApprovalAction" aa
			 INNER JOIN "User" u ON u.id = aa."approverId"
			 WHERE aa."requestId" = $1
			 ORDER BY aa."createdAt" ASC`,
			[requestRecord.id],
		);

		return res.json({
			...requestRecord,
			venue: {
				id: requestRecord.venueId,
				name: requestRecord.venue_name,
				description: requestRecord.venue_description,
				capacity: requestRecord.venue_capacity,
			},
			ministry: {
				id: requestRecord.ministryId,
				name: requestRecord.ministry_name,
			},
			requester: {
				id: requestRecord.requesterId,
				name: requestRecord.requester_name,
				email: requestRecord.requester_email,
			},
			currentApprover: requestRecord.currentApproverId
				? {
					id: requestRecord.currentApproverId,
					name: requestRecord.current_approver_name,
					email: requestRecord.current_approver_email,
				}
				: null,
			approvalActions: approvalActionsResult.rows.map(mapApprovalAction),
				attachments: requestRecord.attachments ?? [],
				signatures: requestRecord.signatures ?? [],
		});
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export async function cancelRequest(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const parsedParams = requestIdParamsSchema.safeParse(req.params);

		if (!parsedParams.success) {
			throw new AppError("Invalid request id", 400);
		}

		await client.query("BEGIN");
		const existingRequestResult = await client.query(
			`SELECT id, "requesterId", status, "ministryId" FROM "VenueRequest" WHERE id = $1 FOR UPDATE`,
			[parsedParams.data.id],
		);

		if (existingRequestResult.rows.length === 0) {
			throw new AppError("Request not found", 404);
		}

		const existingRequest = existingRequestResult.rows[0];

		if (existingRequest.requesterId !== req.user.id) {
			throw new AppError("Insufficient permissions", 403);
		}

		if (!CANCELLABLE_STATUSES.includes(existingRequest.status)) {
			throw new AppError("Only PENDING or REVISION_REQUESTED requests can be cancelled", 400);
		}

		const updated = await client.query(
			`UPDATE "VenueRequest"
			 SET status = 'REJECTED', "currentApproverId" = NULL, "updatedAt" = NOW()
			 WHERE id = $1 AND status IN ('PENDING', 'REVISION_REQUESTED')
			 RETURNING id`,
			[existingRequest.id],
		);
		if (updated.rows.length === 0) {
			throw new AppError("Request status changed; please refresh and try again", 409);
		}

		let cancelMinistryName: string | null = null;
		if (existingRequest.ministryId) {
			const mres = await client.query(`SELECT name FROM "Ministry" WHERE id = $1`, [existingRequest.ministryId]);
			cancelMinistryName = mres.rows[0]?.name ?? null;
		}

		await insertAuditLog(client, {
			requestId: existingRequest.id,
			performedById: req.user.id,
			action: "REQUEST_CANCELLED",
			details: {
				previousStatus: existingRequest.status,
				nextStatus: "REJECTED",
				ministryId: existingRequest.ministryId ?? null,
				ministryName: cancelMinistryName,
			},
			ipAddress: req.ip,
		});

		await createNotification(client, {
			userId: req.user.id,
			requestId: existingRequest.id,
			type: "cancelled",
			title: "DSR request cancelled",
			message: "Your DSR request has been cancelled.",
			details: cancelMinistryName ? `Ministry: ${cancelMinistryName}` : null,
		});

		await client.query("COMMIT");
		return res.json({
			id: existingRequest.id,
			status: "REJECTED",
			currentApproverId: null,
		});
	} catch (error) {
		await client.query("ROLLBACK").catch(() => undefined);
		return next(error);
	} finally {
		client.release();
	}
}

export async function getAvailability(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const requestsResult = await client.query(
			`SELECT
				vr.id,
				vr."requesterId",
				vr."venueId",
				vr."ministryId",
				vr."eventName",
				vr.purpose,
				vr."startDateTime",
				vr."endDateTime",
				vr.attendees,
				vr.status,
				vr."createdAt",
				vr."updatedAt",
				v.name AS venue_name,
				m.name AS ministry_name,
				u.name AS requester_name,
				u.email AS requester_email
			 FROM "VenueRequest" vr
			 INNER JOIN "Venue" v ON v.id = vr."venueId"
			 INNER JOIN "Ministry" m ON m.id = vr."ministryId"
			 INNER JOIN "User" u ON u.id = vr."requesterId"
			 WHERE vr.status IN ('APPROVED', 'PENDING')
			 ORDER BY vr."startDateTime" ASC`,
		);

		const approvalActionsResult = await client.query(
			`SELECT
				aa."requestId",
				aa."approverId",
				aa.action,
				aa.remarks,
				aa."createdAt",
				u.name AS approver_name,
				u.email AS approver_email
			 FROM "ApprovalAction" aa
			 INNER JOIN "User" u ON u.id = aa."approverId"
			 WHERE aa."requestId" = ANY($1::text[])
			 ORDER BY aa."createdAt" ASC`,
			[requestsResult.rows.map((row) => row.id)],
		);

		// Requesters see the shared calendar, but not other requesters' emails or approver remarks.
		const ownerIdByRequestId = new Map(requestsResult.rows.map((row) => [row.id as string, row.requesterId as string]));
		const canSeeDetails = (requestId: string) => req.user!.role !== "REQUESTER" || ownerIdByRequestId.get(requestId) === req.user!.id;

		const approvalActionsByRequestId = new Map<string, Array<Record<string, unknown>>>();
		for (const action of approvalActionsResult.rows) {
			const requestActions = approvalActionsByRequestId.get(action.requestId) ?? [];
			const visible = canSeeDetails(action.requestId);
			requestActions.push({
				remarks: visible ? action.remarks : undefined,
				createdAt: action.createdAt,
				approver: {
					id: action.approverId,
					name: action.approver_name,
					email: visible ? action.approver_email : undefined,
				},
				action: action.action,
			});
			approvalActionsByRequestId.set(action.requestId, requestActions);
		}

		const requests = requestsResult.rows.map((request) => ({
			id: request.id,
			eventName: request.eventName,
			purpose: request.purpose,
			startDateTime: request.startDateTime,
			endDateTime: request.endDateTime,
			status: request.status,
			attendees: request.attendees,
			createdAt: request.createdAt,
			updatedAt: request.updatedAt,
			requester: {
				name: request.requester_name,
				email: canSeeDetails(request.id) ? request.requester_email : undefined,
			},
			venue: {
				name: request.venue_name,
			},
			ministry: {
				name: request.ministry_name,
			},
			approvalActions: approvalActionsByRequestId.get(request.id) ?? [],
		}));

		return res.json({ requests });
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export default {
	createRequest,
	createDraftRequest,
	updateDraftRequest,
	submitDraftRequest,
	getRequests,
	getRequestById,
	cancelRequest,
	getAvailability,
};
