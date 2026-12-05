// Interview persistence. Each interview is one row: the full state as JSON plus a few plain
// columns used for listing and profile statistics. Every request reads the row fresh, so several
// server instances can share one database.
import { prisma, toJson } from '@mockloop/db';

const SAFE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveSession(session) {
  const summary = {
    status: session.status,
    overall: session.report?.overall ?? null,
    recommendation: session.report?.recommendation?.level ?? null,
    data: toJson(session),
    updatedAt: new Date(),
  };
  await prisma.interview.upsert({
    where: { id: session.id },
    create: {
      id: session.id,
      userId: session.userId ?? null,
      roleId: session.roleId,
      roleTitle: session.roleTitle,
      level: session.level,
      createdAt: session.createdAt ? new Date(session.createdAt) : undefined,
      ...summary,
    },
    update: summary,
  });
}

/** The interview, only if it belongs to userId; otherwise null. */
export async function getSession(id, userId) {
  if (!SAFE_ID.test(String(id))) return null;
  const row = await prisma.interview.findFirst({ where: { id, userId }, select: { data: true, userId: true } });
  if (!row) return null;
  return { ...row.data, userId: row.userId };
}

export async function listSessions(userId, limit = 100) {
  return prisma.interview.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, roleId: true, roleTitle: true, level: true, status: true, overall: true, recommendation: true, createdAt: true },
  });
}

export async function deleteSession(id, userId) {
  if (!SAFE_ID.test(String(id))) return false;
  const { count } = await prisma.interview.deleteMany({ where: { id, userId } });
  return count > 0;
}

/** Full interview documents for a user, oldest first (used for profile analytics). */
export async function userInterviews(userId) {
  const rows = await prisma.interview.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { data: true } });
  return rows.map((r) => r.data);
}
