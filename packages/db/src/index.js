// Shared database access for every app in the monorepo: one Prisma client over a pg pool.
// Configure with DATABASE_URL, e.g. postgres://user:pass@host:5432/db (add ?sslmode=require for
// hosted databases such as Neon, Supabase or RDS). Schema and migrations: packages/db/prisma.
import fs from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from './generated/prisma/client.ts';

export { Prisma };

// packages/db/.env fills in variables the environment does not already set.
const envFile = new URL('../.env', import.meta.url);
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const DEV_URL = 'postgres://mockloop:mockloop@localhost:5433/mockloop'; // docker-compose.yml

const connectionString = process.env.DATABASE_URL || (process.env.NODE_ENV === 'production' ? null : DEV_URL);
if (!connectionString) throw new Error('DATABASE_URL is not set.');

const adapter = new PrismaPg({
  connectionString,
  max: Number(process.env.PG_POOL_MAX) || 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const prisma = new PrismaClient({ adapter });

/** True for a unique-constraint violation (Prisma error P2002). */
export const isUniqueViolation = (e) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** A value for a Json column. Postgres rejects \u0000 in jsonb, so NUL characters are dropped; null becomes SQL NULL. */
export function toJson(value) {
  if (value == null) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'string' ? v.replaceAll('\0', '') : v)));
}

/** Where the connection points, without credentials (for logs). */
export function describeDatabase() {
  try {
    const u = new URL(connectionString);
    return `${u.hostname}:${u.port || 5432}${u.pathname}`;
  } catch {
    return 'postgres';
  }
}

/** Gives interviews that have no owner (imported from before accounts existed) to the first account. */
export async function claimOrphanInterviews(userId) {
  if ((await prisma.user.count()) !== 1) return;
  await prisma.interview.updateMany({ where: { userId: null }, data: { userId } });
}
