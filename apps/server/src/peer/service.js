// Peer interviews: matchmaking, live presence, the half-by-half state machine and what each
// participant may see.
//
// Real-time traffic uses Server-Sent Events (server -> browser) plus ordinary POSTs
// (browser -> server), so it needs no extra dependency and passes through the Vite proxy.
// Waiting in the queue *is* holding the queue stream open: closing the tab leaves the queue.
// Being in a room is holding its event stream open, which is also what "partner online" means.
// WebRTC offers, answers and ICE candidates are relayed over the same streams.
//
// The queue, presence and timers live in this process: run a single server instance (or move
// them to Redis pub/sub before scaling out). Session state itself is always read from Postgres.
import { prisma } from '@mockloop/db';
import { getRole, LEVELS } from '../roles/index.js';
import { questionsFor } from './questions.js';

const ACTIVE = ['preparing', 'ready', 'half1', 'half2'];
const LIVE = ['half1', 'half2'];
/** After this long in the queue, a partner of any level is accepted. */
const RELAX_LEVEL_MS = 45_000;
const HEARTBEAT_MS = 20_000;

const httpError = (status, message) => Object.assign(new Error(message), { status });

// SSE helpers -----------------------------------------------------------------------------

function openStream(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  const beat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  req.on('close', () => clearInterval(beat));
}

const emit = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

// Matchmaking -----------------------------------------------------------------------------

/** userId -> { userId, roleId, level, joinedAt, blocked: Set<userId>, res } */
const waiting = new Map();

const levelGap = (a, b) => Math.abs(LEVELS.indexOf(a) - LEVELS.indexOf(b));

function compatible(a, b, now = Date.now()) {
  if (a.userId === b.userId || a.roleId !== b.roleId) return false;
  if (a.blocked.has(b.userId) || b.blocked.has(a.userId)) return false;
  const relaxed = now - a.joinedAt > RELAX_LEVEL_MS || now - b.joinedAt > RELAX_LEVEL_MS;
  return relaxed || levelGap(a.level, b.level) <= 1;
}

function broadcastQueueSizes() {
  const byRole = {};
  for (const w of waiting.values()) byRole[w.roleId] = (byRole[w.roleId] || 0) + 1;
  for (const w of waiting.values()) emit(w.res, 'waiting', { inQueue: byRole[w.roleId], since: w.joinedAt });
}

let matching = false;
/** Pairs everyone who can be paired, longest-waiting first. */
async function runMatching() {
  if (matching) return;
  matching = true;
  try {
    const queue = [...waiting.values()].sort((x, y) => x.joinedAt - y.joinedAt);
    const taken = new Set();
    for (const a of queue) {
      if (taken.has(a.userId)) continue;
      const b = queue.find((o) => !taken.has(o.userId) && compatible(a, o));
      if (!b) continue;
      taken.add(a.userId).add(b.userId);
      waiting.delete(a.userId);
      waiting.delete(b.userId);
      try {
        const session = await createPeerSession(a, b);
        for (const w of [a, b]) {
          emit(w.res, 'matched', { sessionId: session.id });
          w.res.end();
        }
      } catch (e) {
        console.error('[peer] could not create a session:', e);
        for (const w of [a, b]) {
          emit(w.res, 'failed', { error: 'Could not start the session. Please try again.' });
          w.res.end();
        }
      }
    }
    broadcastQueueSizes();
  } finally {
    matching = false;
  }
}
// Re-check periodically so level matching relaxes for people who have waited long enough.
setInterval(() => waiting.size > 1 && runMatching(), 5_000).unref();

/** GET /api/peer/queue?roleId=&level= : the stream stays open while the user is waiting. */
export async function joinQueue(req, res) {
  const user = req.user;
  const roleId = String(req.query.roleId || '');
  const level = String(req.query.level || '');
  openStream(req, res);
  const fail = (error, extra = {}) => {
    emit(res, 'failed', { error, ...extra });
    res.end();
  };
  if (!getRole(roleId)) return fail('Choose a role.');
  if (!LEVELS.includes(level)) return fail('Choose a level.');
  if (!user.resume) return fail('Add your resume on the Practice page first: your partner prepares questions from it.', { code: 'NO_RESUME' });

  const active = await prisma.peerSession.findFirst({
    where: { status: { in: ACTIVE }, OR: [{ userAId: user.id }, { userBId: user.id }] },
    select: { id: true },
  });
  if (active) {
    emit(res, 'matched', { sessionId: active.id, resumed: true });
    return res.end();
  }

  const reports = await prisma.peerReport.findMany({
    where: { OR: [{ reporterId: user.id }, { reportedId: user.id }] },
    select: { reporterId: true, reportedId: true },
  });
  const blocked = new Set(reports.map((r) => (r.reporterId === user.id ? r.reportedId : r.reporterId)));

  // A second tab replaces the first one's place in the queue.
  const previous = waiting.get(user.id);
  if (previous) {
    emit(previous.res, 'failed', { error: 'You joined the queue in another tab.' });
    previous.res.end();
  }
  const entry = { userId: user.id, roleId, level, joinedAt: Date.now(), blocked, res };
  waiting.set(user.id, entry);
  req.on('close', () => {
    if (waiting.get(user.id) === entry) {
      waiting.delete(user.id);
      broadcastQueueSizes();
    }
  });
  await runMatching();
}

// Sessions --------------------------------------------------------------------------------

async function createPeerSession(a, b) {
  const role = getRole(a.roleId);
  const session = await prisma.peerSession.create({
    data: {
      roleId: role.id,
      roleTitle: role.title,
      userAId: a.userId,
      userBId: b.userId,
      levelA: a.level,
      levelB: b.level,
      firstInterviewerId: Math.random() < 0.5 ? a.userId : b.userId,
    },
  });
  prepareQuestions(session.id).catch(async (e) => {
    console.error('[peer] preparing questions failed:', e);
    await prisma.peerSession.updateMany({ where: { id: session.id, status: 'preparing' }, data: { status: 'abandoned', endedAt: new Date() } }).catch(() => {});
    await broadcastState(session.id).catch(() => {});
  });
  return session;
}

/** Writes 10 questions for each participant, then moves the session to "ready". */
async function prepareQuestions(sessionId) {
  const s = await prisma.peerSession.findUnique({ where: { id: sessionId }, include: { userA: true, userB: true } });
  const [forA, forB] = await Promise.all([
    questionsFor({ roleId: s.roleId, level: s.levelA, resume: s.userA.resume }),
    questionsFor({ roleId: s.roleId, level: s.levelB, resume: s.userB.resume }),
  ]);
  const rows = [
    ...forA.map((q, i) => ({ ...q, sessionId, candidateId: s.userAId, position: i })),
    ...forB.map((q, i) => ({ ...q, sessionId, candidateId: s.userBId, position: i })),
  ];
  await prisma.$transaction([
    prisma.peerQuestion.createMany({ data: rows }),
    prisma.peerSession.updateMany({ where: { id: sessionId, status: 'preparing' }, data: { status: 'ready' } }),
  ]);
  await broadcastState(sessionId);
}

const loadSession = (id) => prisma.peerSession.findUnique({
  where: { id },
  include: {
    userA: { select: { id: true, name: true, headline: true, resume: true } },
    userB: { select: { id: true, name: true, headline: true, resume: true } },
    questions: { orderBy: { position: 'asc' } },
  },
});

/** The session, if the user takes part in it; otherwise a 404. */
async function sessionFor(id, userId) {
  const s = /^[0-9a-f-]{36}$/i.test(id) ? await loadSession(id) : null;
  if (!s || (s.userAId !== userId && s.userBId !== userId)) throw httpError(404, 'Session not found');
  return s;
}

const partnerIdOf = (s, userId) => (s.userAId === userId ? s.userBId : s.userAId);
const interviewerOf = (s) => (s.status === 'half1' ? s.firstInterviewerId : s.status === 'half2' ? partnerIdOf(s, s.firstInterviewerId) : null);
const firstName = (name) => String(name || 'Partner').trim().split(/\s+/)[0];
const avg = (qs) => {
  const marked = qs.filter((q) => q.score != null);
  return marked.length ? Math.round((marked.reduce((t, q) => t + q.score, 0) / marked.length) * 10) / 10 : null;
};

/** What one participant may see. Marks are shown to the candidate only once the session is over. */
export function viewFor(s, userId) {
  const isA = s.userAId === userId;
  const me = isA ? s.userA : s.userB;
  const partner = isA ? s.userB : s.userA;
  const over = s.status === 'completed' || s.status === 'abandoned';
  const interviewerId = interviewerOf(s);
  const theirs = s.questions.filter((q) => q.candidateId === partner.id); // I ask these
  const mine = s.questions.filter((q) => q.candidateId === userId); // I answer these
  const myHalf = s.firstInterviewerId === userId ? 'half1' : 'half2';
  return {
    id: s.id,
    roleId: s.roleId,
    roleTitle: s.roleTitle,
    status: s.status,
    halfMinutes: s.halfMinutes,
    phaseEndsAt: s.phaseEndsAt,
    serverNow: new Date().toISOString(),
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    createdAt: s.createdAt,
    myRole: interviewerId ? (interviewerId === userId ? 'interviewer' : 'candidate') : null,
    myInterviewHalf: myHalf,
    // The one that starts the WebRTC negotiation politely; any fixed tie-break works.
    polite: userId < partner.id,
    me: { id: userId, name: me.name, level: isA ? s.levelA : s.levelB, ready: isA ? s.readyA : s.readyB },
    partner: {
      name: firstName(partner.name),
      headline: partner.headline || '',
      level: isA ? s.levelB : s.levelA,
      ready: isA ? s.readyB : s.readyA,
      online: isOnline(s.id, partner.id),
      // The resume is for preparing and running the interview; it is not kept on the report.
      resume: over ? null : partner.resume,
    },
    partnerQuestions: s.status === 'preparing' ? [] : theirs.map((q) => ({
      id: q.id, position: q.position, kind: q.kind, text: q.text, keyPoints: q.keyPoints, askedAt: q.askedAt, score: q.score, note: q.note,
    })),
    myQuestions: mine
      .filter((q) => over || q.askedAt)
      .map((q) => ({
        id: q.id, position: q.position, kind: q.kind, text: q.text, askedAt: q.askedAt,
        ...(over ? { keyPoints: q.keyPoints, score: q.score, note: q.note } : {}),
      })),
    summary: over ? { received: avg(mine), given: avg(theirs), questionsAsked: mine.filter((q) => q.askedAt).length } : null,
  };
}

/** Past and active sessions of a user, for the lobby. */
export async function listSessions(userId) {
  const rows = await prisma.peerSession.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    orderBy: { createdAt: 'desc' },
    take: 30,
    include: {
      userA: { select: { id: true, name: true } },
      userB: { select: { id: true, name: true } },
      questions: { where: { candidateId: userId }, select: { score: true } },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    roleId: s.roleId,
    roleTitle: s.roleTitle,
    status: s.status,
    createdAt: s.createdAt,
    partnerName: firstName((s.userAId === userId ? s.userB : s.userA).name),
    received: ACTIVE.includes(s.status) ? null : avg(s.questions),
  }));
}

// Presence and broadcasting ---------------------------------------------------------------

/** sessionId -> Map<userId, Set<res>> */
const rooms = new Map();

function isOnline(sessionId, userId) {
  return (rooms.get(sessionId)?.get(userId)?.size || 0) > 0;
}

function sendTo(sessionId, userId, event, data) {
  for (const res of rooms.get(sessionId)?.get(userId) || []) emit(res, event, data);
}

async function broadcastState(sessionId) {
  const room = rooms.get(sessionId);
  if (!room?.size) return;
  const s = await loadSession(sessionId);
  if (!s) return;
  for (const userId of room.keys()) sendTo(sessionId, userId, 'state', viewFor(s, userId));
}

/** GET /api/peer/sessions/:id/events */
export async function roomStream(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  const userId = req.user.id;
  const partnerId = partnerIdOf(s, userId);
  openStream(req, res);
  if (!rooms.has(s.id)) rooms.set(s.id, new Map());
  const room = rooms.get(s.id);
  if (!room.has(userId)) room.set(userId, new Set());
  const mine = room.get(userId);
  const cameOnline = mine.size === 0;
  mine.add(res);
  emit(res, 'state', viewFor(s, userId));
  if (cameOnline) sendTo(s.id, partnerId, 'presence', { online: true });

  req.on('close', () => {
    mine.delete(res);
    if (mine.size === 0) {
      room.delete(userId);
      sendTo(s.id, partnerId, 'presence', { online: false });
      if (!room.size) rooms.delete(s.id);
    }
  });
}

/** POST /api/peer/sessions/:id/signal : relays WebRTC negotiation to the partner. */
export async function relaySignal(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  if (!ACTIVE.includes(s.status)) throw httpError(409, 'This session has ended.');
  const { description, candidate } = req.body || {};
  if (!description && candidate === undefined) throw httpError(400, 'Nothing to relay.');
  if (JSON.stringify(req.body).length > 64_000) throw httpError(413, 'Signal too large.');
  sendTo(s.id, partnerIdOf(s, req.user.id), 'signal', { description: description || null, candidate: candidate ?? null });
  res.json({ ok: true });
}

// Phases ----------------------------------------------------------------------------------

const timers = new Map();

function schedule(sessionId, endsAt, from) {
  clearTimeout(timers.get(sessionId));
  const ms = Math.max(0, new Date(endsAt).getTime() - Date.now());
  // setTimeout overflows above ~24.8 days; halves are minutes long, so clamp defensively.
  timers.set(sessionId, setTimeout(() => {
    timers.delete(sessionId);
    advance(sessionId, from).catch((e) => console.error('[peer] advancing phase failed:', e));
  }, Math.min(ms, 2 ** 31 - 1)));
}

/** Moves a session from `from` to its next phase, only if it is still in `from`. */
async function advance(sessionId, from) {
  const now = new Date();
  let data;
  if (from === 'ready') data = { status: 'half1', startedAt: now };
  else if (from === 'half1') data = { status: 'half2' };
  else if (from === 'half2') data = { status: 'completed', endedAt: now, phaseEndsAt: null };
  else return false;
  const halfMinutes = (await prisma.peerSession.findUnique({ where: { id: sessionId }, select: { halfMinutes: true } }))?.halfMinutes ?? 30;
  if (data.status === 'half1' || data.status === 'half2') data.phaseEndsAt = new Date(now.getTime() + halfMinutes * 60e3);
  const { count } = await prisma.peerSession.updateMany({ where: { id: sessionId, status: from }, data });
  if (!count) return false;
  if (data.phaseEndsAt) schedule(sessionId, data.phaseEndsAt, data.status);
  else clearTimeout(timers.get(sessionId));
  await broadcastState(sessionId);
  return true;
}

/** POST /api/peer/sessions/:id/ready : the interview starts once both are ready. */
export async function markReady(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  if (s.status !== 'ready') throw httpError(409, s.status === 'preparing' ? 'Questions are still being prepared.' : 'The interview has already started.');
  const field = s.userAId === req.user.id ? 'readyA' : 'readyB';
  await prisma.peerSession.updateMany({ where: { id: s.id, status: 'ready' }, data: { [field]: true } });
  const fresh = await prisma.peerSession.findUnique({ where: { id: s.id }, select: { readyA: true, readyB: true } });
  if (!(fresh.readyA && fresh.readyB && (await advance(s.id, 'ready')))) await broadcastState(s.id);
  res.json({ ok: true });
}

/** POST /api/peer/sessions/:id/finish-half : the current interviewer ends their turn early. */
export async function finishHalf(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  if (!LIVE.includes(s.status)) throw httpError(409, 'No interview is running.');
  if (interviewerOf(s) !== req.user.id) throw httpError(403, 'Only the interviewer can end this half.');
  await advance(s.id, s.status);
  res.json({ ok: true });
}

/** Ends the session for both: completed if any interviewing happened, abandoned otherwise. */
async function endSession(s) {
  const status = LIVE.includes(s.status) ? 'completed' : 'abandoned';
  const { count } = await prisma.peerSession.updateMany({
    where: { id: s.id, status: { in: ACTIVE } },
    data: { status, endedAt: new Date(), phaseEndsAt: null },
  });
  if (count) {
    clearTimeout(timers.get(s.id));
    timers.delete(s.id);
    await broadcastState(s.id);
  }
}

/** POST /api/peer/sessions/:id/leave */
export async function leave(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  await endSession(s);
  res.json({ ok: true });
}

/** POST /api/peer/sessions/:id/report : reports the partner, ends the session and never pairs them again. */
export async function reportPartner(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  const reason = String(req.body?.reason || '').trim().slice(0, 1000);
  if (!reason) throw httpError(400, 'Tell us briefly what happened.');
  await prisma.peerReport.upsert({
    where: { sessionId_reporterId: { sessionId: s.id, reporterId: req.user.id } },
    create: { sessionId: s.id, reporterId: req.user.id, reportedId: partnerIdOf(s, req.user.id), reason },
    update: { reason },
  });
  console.warn(`[peer] report on session ${s.id}`);
  await endSession(s);
  res.json({ ok: true });
}

// Questions -------------------------------------------------------------------------------

/** The partner's question, which only the current interviewer may act on. */
async function questionToAsk(req) {
  const s = await sessionFor(req.params.id, req.user.id);
  const q = s.questions.find((x) => x.id === req.params.qid);
  if (!q || q.candidateId !== partnerIdOf(s, req.user.id)) throw httpError(404, 'Question not found');
  return { s, q };
}

/** POST /api/peer/sessions/:id/questions/:qid/ask : shows the question to the candidate. */
export async function askQuestion(req, res) {
  const { s, q } = await questionToAsk(req);
  if (interviewerOf(s) !== req.user.id) throw httpError(409, 'You can ask questions during your half as interviewer.');
  if (!q.askedAt) await prisma.peerQuestion.update({ where: { id: q.id }, data: { askedAt: new Date() } });
  await broadcastState(s.id);
  res.json({ ok: true });
}

/**
 * PUT /api/peer/sessions/:id/questions/:qid/mark { score: 0-10 | null, note }
 * Allowed from the start of the interviewer's half until the session ends, so marks can be
 * finished during the partner's half too.
 */
export async function markQuestion(req, res) {
  const { s, q } = await questionToAsk(req);
  const started = s.status === 'half2' || (s.status === 'half1' && s.firstInterviewerId === req.user.id);
  if (!started) throw httpError(409, s.status === 'half1' ? 'You can mark once your half as interviewer starts.' : 'Marking is closed for this session.');
  const data = { markedAt: new Date() };
  if (req.body?.score !== undefined) {
    const score = req.body.score;
    if (score !== null && !(Number.isInteger(score) && score >= 0 && score <= 10)) throw httpError(400, 'Score must be a whole number from 0 to 10.');
    data.score = score;
  }
  if (req.body?.note !== undefined) data.note = String(req.body.note).slice(0, 2000);
  if (data.score != null && !q.askedAt) data.askedAt = new Date(); // marked without pressing "Ask"
  await prisma.peerQuestion.update({ where: { id: q.id }, data });
  // Marks are private to the interviewer until the end, so only they need the new state.
  const fresh = await loadSession(s.id);
  sendTo(s.id, req.user.id, 'state', viewFor(fresh, req.user.id));
  if (data.askedAt && !q.askedAt) sendTo(s.id, q.candidateId, 'state', viewFor(fresh, q.candidateId));
  res.json({ ok: true });
}

/** GET /api/peer/sessions/:id */
export async function getSessionView(req, res) {
  const s = await sessionFor(req.params.id, req.user.id);
  res.json({ session: viewFor(s, req.user.id) });
}

// Startup ---------------------------------------------------------------------------------

/**
 * After a restart: sessions whose questions were being written are lost (nobody can be waiting
 * on them any more), and running halves get their timers back.
 */
export async function restorePeerSessions() {
  await prisma.peerSession.updateMany({ where: { status: 'preparing' }, data: { status: 'abandoned', endedAt: new Date() } });
  const live = await prisma.peerSession.findMany({ where: { status: { in: LIVE } }, select: { id: true, status: true, phaseEndsAt: true } });
  for (const s of live) schedule(s.id, s.phaseEndsAt || new Date(), s.status);
  // Matches nobody started within a day are abandoned.
  await prisma.peerSession.updateMany({
    where: { status: 'ready', createdAt: { lt: new Date(Date.now() - 86400e3) } },
    data: { status: 'abandoned', endedAt: new Date() },
  });
}

/** ICE servers for WebRTC: public STUN, plus a TURN relay when configured. */
export function iceServers() {
  const servers = [{ urls: (process.env.PEER_STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302').split(',').map((u) => u.trim()).filter(Boolean) }];
  if (process.env.PEER_TURN_URL) {
    servers.push({
      urls: process.env.PEER_TURN_URL.split(',').map((u) => u.trim()),
      username: process.env.PEER_TURN_USERNAME || undefined,
      credential: process.env.PEER_TURN_CREDENTIAL || undefined,
    });
  }
  return servers;
}
