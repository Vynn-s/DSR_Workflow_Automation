import type { NextFunction, Request, Response } from "express";
import { randomBytes, randomInt } from "crypto";
import { z } from "zod";
import { pool } from "../config/database";
import { supabaseAdmin } from "../config/supabase";
const { AppError } = require("../middleware/errorHandler") as typeof import("../middleware/errorHandler");

type AdminUserRole = "REQUESTER" | "PARISH_SECRETARY" | "PARISH_PRIEST" | "ADMIN";

type UserRow = {
	id: string;
	email: string;
	name: string;
	role: AdminUserRole;
	ministryId: string | null;
	ministryName: string | null;
	createdAt: string;
	updatedAt: string;
};

type AdminUserRecord = {
	id: string;
	email: string;
	name: string;
	role: AdminUserRole;
	ministryId: string | null;
	ministryName: string | null;
	createdAt: string;
	updatedAt: string;
};

type MinistryRecord = {
	id: string;
	name: string;
};

const adminUserRoleSchema = z.enum(["REQUESTER", "PARISH_SECRETARY", "PARISH_PRIEST", "ADMIN"]);

const createUserSchema = z.object({
	email: z.string().email(),
	name: z.string().min(1),
	role: adminUserRoleSchema,
	temporaryPassword: z.string().min(8).max(128).optional(),
	ministryId: z.string().min(1).nullable().optional(),
});

const updateRoleSchema = z.object({
	role: adminUserRoleSchema,
});

const updateMinistrySchema = z.object({
	ministryId: z.string().min(1).nullable(),
});

const deleteUserSchema = z.object({
	password: z.string().trim().max(256).optional(),
});

function mapRow(row: Record<string, any>): AdminUserRecord {
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		role: row.role,
		ministryId: row.ministryId ?? null,
		ministryName: row.ministry_name ?? null,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

function generateTemporaryPassword(): string {
	const uppercase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
	const lowercase = "abcdefghijklmnopqrstuvwxyz";
	const numbers = "0123456789";
	const symbols = "!@#$%^&*()-_=+[]{}";
	const alphabet = `${uppercase}${lowercase}${numbers}${symbols}`;

	const pick = (source: string) => source[randomBytes(1)[0] % source.length];
	const chars = [pick(uppercase), pick(lowercase), pick(numbers), pick(symbols)];

	while (chars.length < 12) {
		chars.push(pick(alphabet));
	}

	for (let i = chars.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[chars[i], chars[j]] = [chars[j], chars[i]];
	}

	return chars.join("");
}

function mapAuthCreateUserError(error: any): InstanceType<typeof AppError> | null {
	const code = error?.code ?? "";
	if (code === "email_exists" || code === "user_already_exists") {
		return new AppError("A user with that email already exists", 409);
	}

	if (code === "weak_password" || code === "validation_failed") {
		return new AppError("Temporary password does not meet the password requirements", 400);
	}

	return null;
}

async function listMinistries(): Promise<MinistryRecord[]> {
	const result = await pool.query(
		`SELECT id, name
		 FROM "Ministry"
		 ORDER BY name ASC`,
	);

	return result.rows.map((row) => ({
		id: row.id,
		name: row.name,
	}));
}

export async function getMinistries(req: Request, res: Response, next: NextFunction) {
	try {
		const ministries = await listMinistries();
		return res.json({ ministries });
	} catch (error) {
		return next(error);
	}
}

// shortcut: reads auth.users directly (the backend DB role can see the auth schema); use the Admin API listUsers if that changes.
async function findAuthUserIdByEmail(email: string): Promise<string | null> {
	const result = await pool.query(`SELECT id FROM auth.users WHERE lower(email) = lower($1) LIMIT 1`, [email]);
	return (result.rows[0]?.id as string | undefined) ?? null;
}

async function deleteAuthUser(email: string) {
	const authUserId = await findAuthUserIdByEmail(email);
	if (!authUserId) {
		// Already gone from Supabase Auth: nothing left to delete.
		return;
	}

	const { error } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
	if (error) {
		throw error;
	}
}

async function rollbackAuthUser(authUserId: string) {
	const { error } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
	if (error) {
		console.error(`Failed to roll back auth user ${authUserId}:`, error);
	}
}

async function getDeleteUsageCounts(client: any, userId: string) {
	const result = await client.query(
		`SELECT
			(SELECT COUNT(*)::int FROM "VenueRequest" WHERE "requesterId" = $1) AS requester_count,
			(SELECT COUNT(*)::int FROM "VenueRequest" WHERE "currentApproverId" = $1) AS current_approver_count,
			(SELECT COUNT(*)::int FROM "ApprovalAction" WHERE "approverId" = $1) AS approval_action_count,
			(SELECT COUNT(*)::int FROM "AuditLog" WHERE "performedById" = $1) AS audit_log_count
		 FROM (SELECT 1) AS counts`,
		[userId],
	);

	return result.rows[0] as {
		requester_count: number;
		current_approver_count: number;
		approval_action_count: number;
		audit_log_count: number;
	};
}

export async function listAdminUsers(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const usersResult = await client.query(
			`SELECT
				u.id,
				u.email,
				u.name,
				u.role,
				u."ministryId",
				u."createdAt",
				u."updatedAt",
				m.name AS ministry_name
			 FROM "User" u
			 LEFT JOIN "Ministry" m ON u."ministryId" = m.id
			 ORDER BY u."createdAt" DESC, u.name ASC`,
		);

		return res.json({ users: usersResult.rows.map(mapRow) });
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export async function createAdminUser(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	let createdAuthUserId: string | null = null;
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const parsed = createUserSchema.safeParse(req.body);
		if (!parsed.success) {
			throw new AppError(
				`Invalid user payload: ${parsed.error.issues.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`).join(", ")}`,
				400,
			);
		}

		const { name, role, ministryId } = parsed.data;
		// Supabase Auth stores emails lowercased; keep the DB row in step.
		const email = parsed.data.email.trim().toLowerCase();
		const temporaryPassword = parsed.data.temporaryPassword?.trim() || generateTemporaryPassword();

		// A DB row without a sign-in account (e.g. users from before the move to Supabase Auth) gets one created.
		const existingUser = await client.query(`SELECT id FROM "User" WHERE lower(email) = $1`, [email]);
		const existingUserId = (existingUser.rows[0]?.id as string | undefined) ?? null;
		if (existingUserId && (await findAuthUserIdByEmail(email))) {
			throw new AppError("A user with that email already exists", 409);
		}

		if (ministryId) {
			const ministryResult = await client.query(`SELECT id FROM "Ministry" WHERE id = $1`, [ministryId]);
			if (ministryResult.rows.length === 0) {
				throw new AppError("Ministry not found", 400);
			}
		}

		// must_change_password makes the login page ask for a new password on first sign-in.
		const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
			email,
			password: temporaryPassword,
			email_confirm: true,
			user_metadata: { name, must_change_password: true },
		});
		if (createError || !created?.user) {
			throw createError ?? new Error("Auth user was not created");
		}
		createdAuthUserId = created.user.id;

		if (existingUserId) {
			await client.query(
				`UPDATE "User" SET name = $1, role = $2, "ministryId" = $3, "updatedAt" = NOW() WHERE id = $4`,
				[name, role, ministryId ?? null, existingUserId],
			);
		} else {
			await client.query(
				`INSERT INTO "User" (id, email, name, role, "ministryId", "createdAt", "updatedAt")
				 VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
				[createdAuthUserId, email, name, role, ministryId ?? null],
			);
		}

		const createdUserResult = await client.query(
			`SELECT
				u.id,
				u.email,
				u.name,
				u.role,
				u."ministryId",
				u."createdAt",
				u."updatedAt",
				m.name AS ministry_name
			 FROM "User" u
			 LEFT JOIN "Ministry" m ON u."ministryId" = m.id
			 WHERE lower(u.email) = $1`,
			[email],
		);

		return res.status(201).json({
			user: mapRow(createdUserResult.rows[0]),
			temporaryPassword,
		});
	} catch (error) {
		if (createdAuthUserId) {
			await rollbackAuthUser(createdAuthUserId);
		}
		return next(mapAuthCreateUserError(error) ?? error);
	} finally {
		client.release();
	}
}

export async function updateAdminUserRole(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const parsedParams = z.object({ id: z.string().min(1) }).safeParse(req.params);
		if (!parsedParams.success) {
			throw new AppError("Invalid user id", 400);
		}

		const parsedBody = updateRoleSchema.safeParse(req.body);
		if (!parsedBody.success) {
			throw new AppError(
				`Invalid user payload: ${parsedBody.error.issues.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`).join(", ")}`,
				400,
			);
		}

		const userResult = await client.query(
			`SELECT id, email, role FROM "User" WHERE id = $1`,
			[parsedParams.data.id],
		);

		if (userResult.rows.length === 0) {
			throw new AppError("User not found", 404);
		}

		const user = userResult.rows[0] as { id: string; email: string; role: AdminUserRole };
		const nextRole = parsedBody.data.role;

		if (user.id === req.user.id || user.email === req.user.email) {
			throw new AppError("You cannot change your own role", 400);
		}

		if (user.role === "ADMIN" && nextRole !== "ADMIN") {
			const adminCount = await client.query(`SELECT COUNT(*)::int AS count FROM "User" WHERE role = 'ADMIN'`);
			if (Number(adminCount.rows[0]?.count ?? 0) <= 1) {
				throw new AppError("Cannot demote the last remaining admin", 400);
			}
		}

		try {
			await client.query(
				`UPDATE "User"
				 SET role = $1, "updatedAt" = NOW()
				 WHERE id = $2`,
				[nextRole, user.id],
			);
		} catch (error) {
			throw error;
		}

		const updatedResult = await client.query(
			`SELECT
				u.id,
				u.email,
				u.name,
				u.role,
				u."ministryId",
				u."createdAt",
				u."updatedAt",
				m.name AS ministry_name
			 FROM "User" u
			 LEFT JOIN "Ministry" m ON u."ministryId" = m.id
			 WHERE u.id = $1`,
			[user.id],
		);

		return res.json({ user: mapRow(updatedResult.rows[0]) });
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export async function updateAdminUserMinistry(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const parsedParams = z.object({ id: z.string().min(1) }).safeParse(req.params);
		if (!parsedParams.success) {
			throw new AppError("Invalid user id", 400);
		}

		const parsedBody = updateMinistrySchema.safeParse(req.body);
		if (!parsedBody.success) {
			throw new AppError(
				`Invalid user payload: ${parsedBody.error.issues.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`).join(", ")}`,
				400,
			);
		}

		const userResult = await client.query(
			`SELECT id, role FROM "User" WHERE id = $1`,
			[parsedParams.data.id],
		);

		if (userResult.rows.length === 0) {
			throw new AppError("User not found", 404);
		}

		const user = userResult.rows[0] as { id: string; role: AdminUserRole };
		if (user.role !== "REQUESTER") {
			throw new AppError("Only requester users can be assigned to a ministry", 400);
		}

		const ministryId = parsedBody.data.ministryId;
		if (ministryId) {
			const ministryResult = await client.query(`SELECT id FROM "Ministry" WHERE id = $1`, [ministryId]);
			if (ministryResult.rows.length === 0) {
				throw new AppError("Ministry not found", 404);
			}
		}

		await client.query(
			`UPDATE "User"
			 SET "ministryId" = $1, "updatedAt" = NOW()
			 WHERE id = $2`,
			[ministryId, user.id],
		);

		const updatedResult = await client.query(
			`SELECT
				u.id,
				u.email,
				u.name,
				u.role,
				u."ministryId",
				u."createdAt",
				u."updatedAt",
				m.name AS ministry_name
			 FROM "User" u
			 LEFT JOIN "Ministry" m ON u."ministryId" = m.id
			 WHERE u.id = $1`,
			[user.id],
		);

		return res.json({ user: mapRow(updatedResult.rows[0]) });
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export async function deleteAdminUser(req: Request, res: Response, next: NextFunction) {
	const client = await pool.connect();
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const parsedParams = z.object({ id: z.string().min(1) }).safeParse(req.params);
		if (!parsedParams.success) {
			throw new AppError("Invalid user id", 400);
		}

		const parsedBody = deleteUserSchema.safeParse(req.body);
		if (!parsedBody.success) {
			throw new AppError(
				`Invalid user payload: ${parsedBody.error.issues.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`).join(", ")}`,
				400,
			);
		}

		const userResult = await client.query(
			`SELECT id, email, name, role, "ministryId", "createdAt", "updatedAt" FROM "User" WHERE id = $1`,
			[parsedParams.data.id],
		);

		if (userResult.rows.length === 0) {
			throw new AppError("User not found", 404);
		}

		const userToDelete = userResult.rows[0] as {
			id: string;
			email: string;
			name: string;
			role: AdminUserRole;
			ministryId: string | null;
			createdAt: string;
			updatedAt: string;
		};

		if (userToDelete.email === req.user.email) {
			throw new AppError("You cannot delete your own account", 400);
		}

		const usageCounts = await getDeleteUsageCounts(client, userToDelete.id);
		const totalUsage = Object.values(usageCounts).reduce((sum, count) => sum + Number(count ?? 0), 0);
		if (totalUsage > 0) {
			throw new AppError("This user has activity history and cannot be deleted yet", 409);
		}

		await client.query("BEGIN");
		try {
			await client.query(`DELETE FROM "User" WHERE id = $1`, [userToDelete.id]);
			await client.query("COMMIT");
		} catch (error) {
			await client.query("ROLLBACK");
			if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23503") {
				throw new AppError("This user is still referenced by related records and cannot be deleted yet", 409);
			}
			throw error;
		}

		try {
			await deleteAuthUser(userToDelete.email);
		} catch (error) {
			await client.query(
				`INSERT INTO "User" (id, email, name, role, "ministryId", "createdAt", "updatedAt")
				 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
				[
					userToDelete.id,
					userToDelete.email,
					userToDelete.name,
					userToDelete.role,
					userToDelete.ministryId,
					userToDelete.createdAt,
					userToDelete.updatedAt,
				],
			);
			throw error;
		}

		return res.json({ userId: userToDelete.id });
	} catch (error) {
		return next(error);
	} finally {
		client.release();
	}
}

export default {
	listAdminUsers,
	createAdminUser,
	updateAdminUserRole,
	updateAdminUserMinistry,
	deleteAdminUser,
};
