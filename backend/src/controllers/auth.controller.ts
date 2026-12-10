import type { NextFunction, Request, Response } from "express";
import { pool } from "../config/database";
import { AppError } from "../middleware/errorHandler";

export async function getMe(req: Request, res: Response, next: NextFunction) {
	try {
		if (!req.user) {
			throw new AppError("Unauthorized", 401);
		}

		const result = await pool.query(
			`SELECT id, email, name, role, "ministryId" FROM "User" WHERE id = $1`,
			[req.user.id],
		);
		const row = result.rows[0];
		if (!row) {
			throw new AppError("User not found", 404);
		}

		return res.json({
			user: { id: row.id, email: row.email, name: row.name, role: row.role, ministryId: row.ministryId ?? null },
		});
	} catch (error) {
		return next(error);
	}
}

export const authController = { getMe };
