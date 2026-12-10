import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { pool } from "../config/database";
import { supabaseAdmin } from "../config/supabase";
import { UserRole, type AuthUser } from "../types";

export const Role = UserRole;

declare global {
	namespace Express {
		interface Request {
			user?: AuthUser;
		}
	}
}

function mapRole(role?: string): UserRole {
	switch (role) {
		case UserRole.ADMIN:
			return UserRole.ADMIN;
		case UserRole.PARISH_PRIEST:
			return UserRole.PARISH_PRIEST;
		case UserRole.PARISH_SECRETARY:
			return UserRole.PARISH_SECRETARY;
		case UserRole.REQUESTER:
		default:
			return UserRole.REQUESTER;
	}
}

function sendError(res: Response, statusCode: number, message: string) {
	return res.status(statusCode).json({ error: { message, statusCode } });
}

function getBearerToken(req: Request): string | null {
	const authorizationHeader = req.headers.authorization;

	if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) {
		return null;
	}

	const token = authorizationHeader.slice("Bearer ".length).trim();
	return token || null;
}

export async function authenticate(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	try {
		const token = getBearerToken(req);

		if (!token) {
			return sendError(res, 401, "No token provided");
		}

		// shortcut: one Supabase Auth round-trip per request; switch to local JWKS verification if latency matters.
		const { data, error: authError } = await supabaseAdmin.auth.getUser(token);
		const authUser = data?.user;
		if (authError || !authUser) {
			return sendError(res, 401, "Invalid token");
		}

		const email = authUser.email ?? "";
		const metaName = typeof authUser.user_metadata?.name === "string" ? authUser.user_metadata.name.trim() : "";
		const name = metaName || email.split("@")[0];
		const lastSignIn = authUser.last_sign_in_at ? Date.parse(authUser.last_sign_in_at) : NaN;
		const authTime = Number.isNaN(lastSignIn) ? undefined : Math.floor(lastSignIn / 1000);

		if (!email) {
			return sendError(res, 401, "Invalid token");
		}

		// The DB "User" table is the source of truth for roles; first-time sign-ins start as REQUESTER.
		let role = UserRole.REQUESTER;
		let userId: string;

		try {
			const client = await pool.connect();
			try {
				let userResult = await client.query(`SELECT id, role FROM "User" WHERE lower(email) = lower($1)`, [email]);
				if (userResult.rows.length === 0) {
					// First login: provision the DB user so req.user.id is always a real User.id.
					await client.query(
						`INSERT INTO "User" (id, email, name, role, "ministryId", "createdAt", "updatedAt")
						 VALUES ($1, $2, $3, $4, NULL, NOW(), NOW())
						 ON CONFLICT (email) DO NOTHING`,
						[randomUUID(), email, name, role],
					);
					userResult = await client.query(`SELECT id, role FROM "User" WHERE lower(email) = lower($1)`, [email]);
				}
				if (userResult.rows.length === 0) {
					throw new Error("User provisioning failed");
				}
				userId = userResult.rows[0].id;
				role = mapRole(userResult.rows[0].role);
			} finally {
				client.release();
			}
		} catch (dbError) {
			console.error("User lookup failed:", dbError);
			return sendError(res, 503, "Service temporarily unavailable");
		}

		req.user = {
			id: userId,
			email,
			role,
			authUserId: authUser.id,
			authTime,
		};

		return next();
	} catch (error) {
		console.error("Token verification failed:", error);
		return sendError(res, 401, "Invalid token");
	}
}

export function requireRole(allowedRoles: UserRole[]) {
	return (req: Request, res: Response, next: NextFunction) => {
		if (!req.user || !allowedRoles.includes(req.user.role)) {
			console.warn(`[ROLE_GUARD] User ${req.user?.email} has role ${req.user?.role}, allowed: ${allowedRoles.join(", ")}`);
			return sendError(res, 403, "Insufficient permissions");
		}

		return next();
	};
}
