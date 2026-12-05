// Aggregates a user's interview history into profile statistics.
import { userInterviews } from './store.js';

const avg = (xs) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : null);
const day = (iso) => iso.slice(0, 10);

function practiceMinutes(s) {
  let ms = 0;
  for (const r of s.rounds || []) {
    if (!r.startedAt) continue;
    const end = r.endedAt ? new Date(r.endedAt) : new Date(s.updatedAt || s.createdAt);
    ms += Math.max(0, Math.min(end - new Date(r.startedAt), (r.minutes || 45) * 2 * 60e3)); // cap abandoned rounds
  }
  return Math.round(ms / 60e3);
}

function streak(dates) {
  const set = new Set(dates);
  let n = 0;
  const d = new Date();
  if (!set.has(day(d.toISOString()))) d.setUTCDate(d.getUTCDate() - 1); // today not practiced yet - count from yesterday
  while (set.has(day(d.toISOString()))) {
    n += 1;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}

export async function profileStats(userId) {
  const all = await userInterviews(userId);
  const completed = all.filter((s) => s.status === 'completed');
  const reported = completed.filter((s) => s.report?.overall != null);

  const trend = reported.map((s) => ({
    id: s.id,
    date: s.completedAt || s.updatedAt || s.createdAt,
    overall: s.report.overall,
    communication: s.report.communication?.score ?? null,
    roleTitle: s.roleTitle,
    level: s.level,
  }));

  const byType = {};
  for (const s of reported) for (const r of s.report.rounds || []) if (r.score != null) (byType[r.type] ||= []).push(r.score);

  const byRole = {};
  for (const s of all) {
    const e = (byRole[s.roleId] ||= { roleId: s.roleId, roleTitle: s.roleTitle, interviews: 0, scores: [] });
    e.interviews += 1;
    if (s.report?.overall != null) e.scores.push(s.report.overall);
  }

  const comm = reported.map((s) => s.report.communication?.metrics).filter(Boolean);
  const answers = all.reduce((n, s) => n + (s.rounds || []).reduce((m, r) => m + (r.questions || []).reduce((k, q) => k + (q.answers?.length || 0), 0), 0), 0);

  // Most common improvement themes from the latest reports.
  const focus = [];
  for (const s of [...reported].reverse().slice(0, 4)) {
    for (const item of s.report.narrative?.improvements || []) if (focus.length < 5 && !focus.includes(item)) focus.push(item);
  }

  const scores = reported.map((s) => s.report.overall);
  const recent = scores.slice(-3);
  const earlier = scores.slice(-6, -3);

  return {
    totals: {
      interviews: all.length,
      completed: completed.length,
      inProgress: all.filter((s) => s.status === 'active').length,
      answers,
      practiceMinutes: all.reduce((n, s) => n + practiceMinutes(s), 0),
      streakDays: streak(all.map((s) => day(s.createdAt))),
      activeDays: new Set(all.map((s) => day(s.createdAt))).size,
    },
    scores: {
      average: avg(scores),
      best: scores.length ? Math.max(...scores) : null,
      latest: scores.at(-1) ?? null,
      change: recent.length && earlier.length ? +(avg(recent) - avg(earlier)).toFixed(1) : null,
      communicationAverage: avg(trend.map((t) => t.communication).filter((x) => x != null)),
      wpmAverage: avg(comm.map((m) => m.wpm).filter(Boolean)),
      fillerRateAverage: comm.length ? +(comm.reduce((n, m) => n + (m.fillerRate || 0), 0) / comm.length).toFixed(3) : null,
    },
    trend,
    roundTypes: Object.entries(byType).map(([type, xs]) => ({ type, average: avg(xs), rounds: xs.length })).sort((a, b) => b.average - a.average),
    roles: Object.values(byRole).map((r) => ({ roleId: r.roleId, roleTitle: r.roleTitle, interviews: r.interviews, average: avg(r.scores), best: r.scores.length ? Math.max(...r.scores) : null })),
    focusAreas: focus,
  };
}
