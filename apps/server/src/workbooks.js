// Workbooks: users save interview questions into named collections and revise them later.
// A saved question is stored once per user (notes and revision progress are shared by every
// workbook it is in) and is removed when it is no longer in any workbook.
import crypto from 'node:crypto';
import express from 'express';
import { prisma, toJson, isUniqueViolation } from '@mockloop/db';
import { questionScore } from './interview/scoring.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['new', 'learning', 'mastered'];
const MAX_WORKBOOKS = 100;

const httpError = (status, message, extra) => Object.assign(new Error(message), { status, ...extra });
const isId = (v) => UUID.test(String(v));
/** User text for a text column: Postgres rejects NUL characters. */
const cleanText = (v) => String(v ?? '').replaceAll('\0', '');

// Snapshots -------------------------------------------------------------------------------

/** Identifies the same question across interviews (coding questions get a random lead-in, so the
 *  model prompt, not the spoken text, is hashed). */
const questionKey = (q) => crypto.createHash('sha256').update(`${q.kind}\n${(q.promptForModel || q.text).trim()}`).digest('hex');

/** The interviewer's private notes for a question, reworded for the candidate's own revision. */
function readableReference(hidden) {
  if (!hidden) return null;
  const scenario = hidden.match(/^Facts you can reveal[^\n]*\n([\s\S]*?)\nRoot cause \(do not reveal\): ([\s\S]*?)\nIdeal approach: ([\s\S]*)$/);
  if (scenario) return `Root cause: ${scenario[2].trim()}\n\nIdeal approach: ${scenario[3].trim()}\n\nWhat the signals showed: ${scenario[1].trim()}`;
  return hidden
    .replace(/^Reference: /, 'Approach: ')
    .replace(/\nGood follow-up variants to use once solved: (.*)$/, (_m, f) => (f.trim() ? `\n\nFollow-ups to practise: ${f}` : ''))
    .replace(/\nUse counter questions such as: .*$/, '')
    .replace(/\nExpected fix: /, '\n\nExpected fix: ')
    .trim();
}

/** Everything needed to revise a question, taken from the full (server-side) interview. */
function buildSnapshot(session, round, q) {
  const score = q.assessment ? questionScore(q) : null;
  return {
    roundName: round.name,
    roundType: round.type,
    display: q.display || null,
    thread: q.thread.filter((m) => m.text).map((m) => ({ from: m.from, text: m.text })),
    code: q.latestCode || null,
    language: q.latestLanguage || q.defaultLanguage || null,
    assessment: q.assessment ? { score, summary: q.assessment.summary, strengths: q.assessment.strengths, gaps: q.assessment.gaps } : null,
    reference: readableReference(q.hidden),
    questionStatus: q.status,
    interviewDate: session.createdAt,
  };
}

function locate(session, roundId, index) {
  const round = session.rounds.find((r) => r.id === roundId);
  const q = round?.questions[index];
  if (!q) throw httpError(404, 'Question not found in this interview.');
  return { round, q };
}

/** The live interviews behind a set of saved questions, keyed by id. */
async function liveSessions(rows) {
  const ids = [...new Set(rows.map((r) => r.sessionId).filter(Boolean))];
  if (!ids.length) return new Map();
  const sessions = await prisma.interview.findMany({ where: { id: { in: ids } }, select: { id: true, data: true } });
  return new Map(sessions.map((s) => [s.id, s.data]));
}

/** API shape. The snapshot is rebuilt from the interview while it exists, so answers and feedback
 *  given after saving show up. The reference answer stays hidden while the interview is running. */
function publicQuestion(row, sessions) {
  let snap = row.snapshot;
  let interviewActive = false;
  const session = row.sessionId && sessions.get(row.sessionId);
  if (session) {
    interviewActive = session.status === 'active';
    const round = session.rounds.find((r) => r.id === row.roundId);
    const q = round?.questions[row.questionIndex];
    if (q) snap = buildSnapshot(session, round, q);
  }
  const { reference, ...rest } = snap;
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    text: row.text,
    roleTitle: row.roleTitle,
    level: row.level,
    sessionId: row.sessionId,
    interviewActive,
    ...rest,
    reference: interviewActive ? null : reference,
    notes: row.notes,
    status: row.status,
    reviewCount: row.reviewCount,
    lastReviewedAt: row.lastReviewedAt,
    savedAt: row.createdAt,
    workbookIds: row.entries?.map((e) => e.workbookId) ?? [],
  };
}

async function questionsFor(userId, where = {}) {
  const rows = await prisma.savedQuestion.findMany({
    where: { userId, ...where },
    include: { entries: { select: { workbookId: true } } },
    orderBy: { createdAt: 'desc' },
  });
  const sessions = await liveSessions(rows);
  return rows.map((r) => publicQuestion(r, sessions));
}

/** Before an interview is deleted, stores the final state of its saved questions. */
export async function freezeSavedQuestions(sessionId, userId) {
  const rows = await prisma.savedQuestion.findMany({ where: { sessionId, userId }, select: { id: true, roundId: true, questionIndex: true } });
  if (!rows.length) return;
  const interview = await prisma.interview.findFirst({ where: { id: sessionId, userId }, select: { data: true } });
  if (!interview) return;
  const session = interview.data;
  await prisma.$transaction(rows.flatMap((r) => {
    const round = session.rounds.find((x) => x.id === r.roundId);
    const q = round?.questions[r.questionIndex];
    return q ? [prisma.savedQuestion.update({ where: { id: r.id }, data: { snapshot: toJson(buildSnapshot(session, round, q)) } })] : [];
  }));
}

const removeOrphans = (userId) => prisma.savedQuestion.deleteMany({ where: { userId, entries: { none: {} } } });

// Workbooks -------------------------------------------------------------------------------

function workbookInput(body, { partial = false } = {}) {
  const data = {};
  if (!partial || body?.name !== undefined) {
    const name = cleanText(body?.name).trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) throw httpError(400, 'Give the workbook a name.', { field: 'name' });
    data.name = name;
  }
  if (body?.description !== undefined) data.description = cleanText(body.description).trim().slice(0, 280);
  return data;
}

const nameTaken = () => httpError(409, 'You already have a workbook with this name.', { field: 'name' });

async function ownWorkbook(id, userId) {
  const wb = isId(id) && await prisma.workbook.findFirst({ where: { id, userId } });
  if (!wb) throw httpError(404, 'Workbook not found.');
  return wb;
}

async function workbookSummaries(userId) {
  const books = await prisma.workbook.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    include: { entries: { select: { question: { select: { status: true } } } } },
  });
  return books.map(({ entries, ...wb }) => ({
    ...wb,
    total: entries.length,
    mastered: entries.filter((e) => e.question.status === 'mastered').length,
    learning: entries.filter((e) => e.question.status === 'learning').length,
  }));
}

export const workbookRouter = express.Router();

workbookRouter.get('/', async (req, res) => {
  const [workbooks, savedTotal] = await Promise.all([
    workbookSummaries(req.user.id),
    prisma.savedQuestion.count({ where: { userId: req.user.id } }),
  ]);
  res.json({ workbooks, savedTotal });
});

workbookRouter.post('/', async (req, res) => {
  const data = workbookInput(req.body);
  if ((await prisma.workbook.count({ where: { userId: req.user.id } })) >= MAX_WORKBOOKS) throw httpError(400, `You can have up to ${MAX_WORKBOOKS} workbooks.`);
  try {
    const wb = await prisma.workbook.create({ data: { ...data, userId: req.user.id } });
    res.status(201).json({ workbook: { ...wb, total: 0, mastered: 0, learning: 0 } });
  } catch (e) {
    if (isUniqueViolation(e)) throw nameTaken();
    throw e;
  }
});

workbookRouter.get('/:id', async (req, res) => {
  const wb = await ownWorkbook(req.params.id, req.user.id);
  const questions = await questionsFor(req.user.id, { entries: { some: { workbookId: wb.id } } });
  res.json({ workbook: wb, questions });
});

workbookRouter.patch('/:id', async (req, res) => {
  const wb = await ownWorkbook(req.params.id, req.user.id);
  try {
    res.json({ workbook: await prisma.workbook.update({ where: { id: wb.id }, data: workbookInput(req.body, { partial: true }) }) });
  } catch (e) {
    if (isUniqueViolation(e)) throw nameTaken();
    throw e;
  }
});

workbookRouter.delete('/:id', async (req, res) => {
  const wb = await ownWorkbook(req.params.id, req.user.id);
  await prisma.$transaction([prisma.workbook.delete({ where: { id: wb.id } }), removeOrphans(req.user.id)]);
  res.json({ ok: true });
});

workbookRouter.delete('/:id/questions/:questionId', async (req, res) => {
  const wb = await ownWorkbook(req.params.id, req.user.id);
  if (!isId(req.params.questionId)) throw httpError(404, 'Question not found.');
  await prisma.$transaction([
    prisma.workbookEntry.deleteMany({ where: { workbookId: wb.id, questionId: req.params.questionId } }),
    removeOrphans(req.user.id),
  ]);
  res.json({ ok: true });
});

// Saved questions -------------------------------------------------------------------------

export const questionRouter = express.Router();

questionRouter.get('/', async (req, res) => res.json({ questions: await questionsFor(req.user.id) }));

async function ownQuestion(id, userId) {
  const q = isId(id) && await prisma.savedQuestion.findFirst({ where: { id, userId }, select: { id: true, status: true } });
  if (!q) throw httpError(404, 'Question not found.');
  return q;
}

/** Unsaves the question: removes it from every workbook. */
questionRouter.delete('/:id', async (req, res) => {
  const q = await ownQuestion(req.params.id, req.user.id);
  await prisma.savedQuestion.delete({ where: { id: q.id } });
  res.json({ ok: true });
});

questionRouter.patch('/:id', async (req, res) => {
  const q = await ownQuestion(req.params.id, req.user.id);
  const data = {};
  if (req.body?.notes !== undefined) data.notes = cleanText(req.body.notes).slice(0, 20_000);
  if (req.body?.status !== undefined) {
    if (!STATUSES.includes(req.body.status)) throw httpError(400, 'Unknown status.');
    data.status = req.body.status;
  }
  const row = await prisma.savedQuestion.update({ where: { id: q.id }, data, select: { id: true, notes: true, status: true } });
  res.json({ question: row });
});

/** Result of one flashcard review: "again" keeps it in rotation, "got_it" marks it mastered. */
questionRouter.post('/:id/review', async (req, res) => {
  const q = await ownQuestion(req.params.id, req.user.id);
  const result = req.body?.result;
  if (!['again', 'got_it'].includes(result)) throw httpError(400, 'result must be "again" or "got_it".');
  const row = await prisma.savedQuestion.update({
    where: { id: q.id },
    data: { status: result === 'got_it' ? 'mastered' : 'learning', reviewCount: { increment: 1 }, lastReviewedAt: new Date() },
    select: { id: true, status: true, reviewCount: true, lastReviewedAt: true },
  });
  res.json({ question: row });
});

// Saving from an interview (mounted under /api/sessions/:id/saved) ------------------------

export const sessionSavedRouter = express.Router({ mergeParams: true });

async function ownInterview(id, userId) {
  const row = isId(id) && await prisma.interview.findFirst({ where: { id, userId }, select: { id: true, data: true } });
  if (!row) throw httpError(404, 'Interview not found');
  return row.data;
}

/** Which of this interview's questions are saved: { "roundId:index": { questionId, workbookIds } }.
 *  A question saved from another interview counts too, since it is the same question. */
sessionSavedRouter.get('/', async (req, res) => {
  const session = await ownInterview(req.params.id, req.user.id);
  const asked = session.rounds.flatMap((r) => r.questions.map((q) => ({ key: `${r.id}:${q.index}`, hash: questionKey(q) })));
  const rows = await prisma.savedQuestion.findMany({
    where: { userId: req.user.id, questionKey: { in: asked.map((a) => a.hash) } },
    select: { id: true, questionKey: true, entries: { select: { workbookId: true } } },
  });
  const byHash = new Map(rows.map((r) => [r.questionKey, r]));
  const saved = {};
  for (const a of asked) {
    const r = byHash.get(a.hash);
    if (r) saved[a.key] = { questionId: r.id, workbookIds: r.entries.map((e) => e.workbookId) };
  }
  res.json({ saved });
});

/** Sets exactly which workbooks hold this question. An empty list unsaves it. */
sessionSavedRouter.put('/', async (req, res) => {
  const userId = req.user.id;
  const session = await ownInterview(req.params.id, userId);
  const { roundId, index } = req.body || {};
  const { round, q } = locate(session, String(roundId), Number(index));
  const workbookIds = [...new Set(Array.isArray(req.body?.workbookIds) ? req.body.workbookIds.map(String) : [])];
  if (workbookIds.length) {
    const owned = await prisma.workbook.count({ where: { userId, id: { in: workbookIds.filter(isId) } } });
    if (owned !== workbookIds.length) throw httpError(404, 'Workbook not found.');
  }

  const key = questionKey(q);
  const existing = await prisma.savedQuestion.findUnique({ where: { userId_questionKey: { userId, questionKey: key } }, select: { id: true } });
  if (!workbookIds.length) {
    if (existing) await prisma.savedQuestion.delete({ where: { id: existing.id } });
    return res.json({ questionId: null, workbookIds: [] });
  }

  const content = {
    sessionId: session.id,
    roundId: round.id,
    questionIndex: q.index,
    kind: q.kind,
    title: q.title || null,
    text: q.text,
    roleTitle: session.roleTitle,
    level: session.level,
    snapshot: toJson(buildSnapshot(session, round, q)),
  };
  const questionId = await prisma.$transaction(async (tx) => {
    const row = await tx.savedQuestion.upsert({
      where: { userId_questionKey: { userId, questionKey: key } },
      create: { userId, questionKey: key, ...content },
      update: content, // the latest attempt at this question becomes its source
      select: { id: true },
    });
    await tx.workbookEntry.deleteMany({ where: { questionId: row.id, workbookId: { notIn: workbookIds } } });
    await tx.workbookEntry.createMany({ data: workbookIds.map((workbookId) => ({ workbookId, questionId: row.id })), skipDuplicates: true });
    await tx.workbook.updateMany({ where: { id: { in: workbookIds } }, data: { updatedAt: new Date() } });
    return row.id;
  });
  res.json({ questionId, workbookIds });
});
