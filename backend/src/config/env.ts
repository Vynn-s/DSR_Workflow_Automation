import dotenv from "dotenv";

dotenv.config();

interface EnvConfig {
	port: string;
	nodeEnv: string;
	databaseUrl: string;
	supabaseUrl: string;
	supabaseServiceRoleKey: string;
	frontendUrl: string;
}

function requireEnv(name: string): string {
	const value = process.env[name];

	if (!value) {
		throw new Error(`Missing required environment variable: ${name}`);
	}

	return value;
}

export const config: EnvConfig = {
	port: process.env.PORT || "3000",
	nodeEnv: process.env.NODE_ENV || "development",
	databaseUrl: requireEnv("DATABASE_URL"),
	supabaseUrl: requireEnv("SUPABASE_URL"),
	supabaseServiceRoleKey: requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
	frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
};

export default config;
