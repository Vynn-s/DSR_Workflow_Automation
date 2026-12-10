import type { NextFunction, Request, Response } from "express";

export class AppError extends Error {
	statusCode: number;
	isOperational: boolean;

	constructor(message: string, statusCode: number) {
		super(message);
		this.name = "AppError";
		this.statusCode = statusCode;
		this.isOperational = true;

		Object.setPrototypeOf(this, AppError.prototype);
	}
}

const pgErrors: Record<string, [number, string]> = {
	"23505": [409, "Already exists"],
	"23503": [409, "Referenced record conflict"],
	"22P02": [400, "Invalid input"],
	"22003": [400, "Invalid input"],
	"23502": [400, "Invalid input"],
};

export function errorHandler(
	err: Partial<Error> & { statusCode?: number; code?: string },
	_req: Request,
	res: Response,
	next: NextFunction,
) {
	if (res.headersSent) {
		return next(err);
	}

	console.error(err.stack ?? err.message ?? err);

	const pgError = !err.statusCode && typeof err.code === "string" ? pgErrors[err.code] : undefined;
	const corsBlocked = !err.statusCode && err.message === "CORS blocked";
	const statusCode = err.statusCode ?? pgError?.[0] ?? (corsBlocked ? 403 : 500);

	// 500s never expose internal messages.
	const message =
		statusCode >= 500
			? "Internal Server Error"
			: pgError?.[1] ?? err.message ?? "Request failed";

	res.status(statusCode).json({
		success: false,
		error: {
			message,
			statusCode,
		},
	});
}

export default errorHandler;
