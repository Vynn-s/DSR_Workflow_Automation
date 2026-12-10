import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Missing required environment variable: DATABASE_URL");
}

// TIMESTAMP(3) columns hold parish wall-clock time (Asia/Manila, no DST), as the seed data does. pg reads and
// writes them in the process time zone, so pin it; otherwise a UTC host (Render) and a Manila laptop disagree by 8h.
process.env.TZ = "Asia/Manila";

export const pool = new Pool({
  connectionString,
  ssl: { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  // NOW() defaults must produce Manila wall-clock time too.
  options: "-c timezone=Asia/Manila",
});

// Idle-client errors would otherwise crash the process.
pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err);
});

const adapter = new PrismaPg(pool);
const prisma = global.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  global.prisma = prisma;
}

export default prisma;