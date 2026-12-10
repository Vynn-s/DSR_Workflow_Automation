import { CognitoJwtVerifier } from "aws-jwt-verify";
import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { pool } from "../config/database";
import { UserRole, type AuthUser } from "../types";

export const Role = UserRole;

declare global {
	namespace Express {
		interface Request {
			user?: AuthUser;
		}
	}
}

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | null = null;

function getVerifier() {
	if (verifier) {
		return verifier;
	}

	const userPoolId = process.env.COGNITO_USER_POOL_ID;
	const clientId = process.env.COGNITO_CLIENT_ID;

	if (!userPoolId || !clientId) {
		throw new Error("Missing COGNITO_USER_POOL_ID or COGNITO_CLIENT_ID environment variables");
	}

	verifier = CognitoJwtVerifier.create({
		userPoolId,
		tokenUse: "id",
		clientId,
	});

	return verifier;
}

function mapGroupToRole(group?: string): UserRole {
	switch (group) {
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

const rolePriority: UserRole[] = [UserRole.ADMIN, UserRole.PARISH_PRIEST, UserRole.PARISH_SECRETARY, UserRole.REQUESTER];

// Pick the highest-privilege group instead of trusting the first one.
function pickGroup(groups: unknown): string | undefined {
	if (!Array.isArray(groups)) {
		return undefined;
	}
	return rolePriority.find((role) => groups.includes(role));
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

		const payload = await getVerifier().verify(token);
		const group = pickGroup(payload["cognito:groups"]);

		const sub = payload.sub;
		const email = typeof payload.email === "string" ? payload.email : "";
		const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : email.split("@")[0];
		const cognitoUsername = typeof payload["cognito:username"] === "string" ? payload["cognito:username"] : email;
		const authTime = typeof payload.auth_time === "number" ? payload.auth_time : undefined;

		if (!sub || !email) {
			console.error("Token verified but missing required claims:", { sub, email, payload });
			return sendError(res, 401, "Invalid token");
		}

		let role = mapGroupToRole(group);
		let userId: string;

		try {
			const client = await pool.connect();
			try {
				let userResult = await client.query(`SELECT id, role FROM "User" WHERE email = $1`, [email]);
				if (userResult.rows.length === 0) {
					// First login: provision the DB user so req.user.id is always a real User.id.
					await client.query(
						`INSERT INTO "User" (id, email, name, role, "ministryId", "createdAt", "updatedAt")
						 VALUES ($1, $2, $3, $4, NULL, NOW(), NOW())
						 ON CONFLICT (email) DO NOTHING`,
						[randomUUID(), email, name, role],
					);
					userResult = await client.query(`SELECT id, role FROM "User" WHERE email = $1`, [email]);
				}
				if (userResult.rows.length === 0) {
					throw new Error("User provisioning failed");
				}
				userId = userResult.rows[0].id;
				role = mapGroupToRole(userResult.rows[0].role);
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
			cognitoUsername,
			cognitoSub: sub,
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
