import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { loadProviders, providerStatus, resetCooldowns } from './llm/router.js';
import { extractResumeText, parseResume } from './resume/parse.js';
import { publicRoles } from './roles/index.js';
import { createSession, handleAnswer, skipQuestion, skipRound, endInterview, pauseInterview, resumeInterview, buildReport, publicSession } from './interview/engine.js';
import { getSession, listSessions, deleteSession } from './store.js';
import { prisma, describeDatabase } from '@mockloop/db';
import { authRouter, accountRouter, loadUser, requireAuth, purgeExpiredRefreshTokens } from './auth.js';
import { profileStats } from './profile.js';
import { workbookRouter, questionRouter, sessionSavedRouter, freezeSavedQuestions } from './workbooks.js';

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
// The UI is served from the same origin (Vite proxy in dev, express.static in prod), so CORS is
// only opened when CLIENT_ORIGIN is set explicitly.
if (process.env.CLIENT_ORIGIN) app.use(cors({ origin: process.env.CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(loadUser);

// Reject cross-site state-changing requests (defence in depth on top of SameSite cookies).
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.headers.origin || (req.headers.referer ? (() => { try { return new URL(req.headers.referer).origin; } catch { return ''; } })() : '');
  let sameHost = false;
  try {
    sameHost = new URL(origin).host === req.headers.host;
  } catch {
    /* "null" or malformed origin */
  }
  const hasAuthCookie = /(?:^|;\s*)(?:ml_access|ml_refresh)=/.test(req.headers.cookie || '');
  if ((origin && process.env.CLIENT_ORIGIN !== origin && !sameHost) || (!origin && hasAuthCookie)) {
    return res.status(403).json({ error: 'Cross-site request blocked' });
  }
  next();
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

loadProviders();

// One in-flight model call per session; a second click while waiting gets a 409.
const busy = new Set();
const withSession = (fn) => async (req, res) => {
  const session = await getSession(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Interview not found' });
  if (busy.has(session.id)) return res.status(409).json({ error: 'Still processing the previous answer' });
  busy.add(session.id);
  try {
    await fn(req, res, session);
  } finally {
    busy.delete(session.id);
  }
};

app.get('/api/health', async (_req, res) => {
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'unreachable';
  }
  res.status(database === 'ok' ? 200 : 503).json({ ok: database === 'ok', database, providers: providerStatus().length });
});
app.get('/api/roles', (_req, res) => res.json({ roles: publicRoles() }));
app.use('/api/auth', authRouter);
app.use('/api/me', accountRouter);
app.get('/api/me/stats', requireAuth, async (req, res) => res.json({ stats: await profileStats(req.user.id) }));

// Everything below requires a logged-in user.
app.use('/api', requireAuth);

// Which AI providers and models are in use is operator information: in production it is
// only in the server logs, never sent to users.
const exposeProviders = process.env.NODE_ENV !== 'production';
app.use('/api/llm', (_req, res, next) => (exposeProviders ? next() : res.status(404).json({ error: 'Not found' })));
app.get('/api/llm/status', (_req, res) => res.json({ providers: providerStatus() }));
app.post('/api/llm/reset', (_req, res) => {
  resetCooldowns();
  res.json({ providers: providerStatus() });
});

app.post('/api/resume', upload.single('resume'), async (req, res) => {
  let text = '';
  if (req.file) text = await extractResumeText(req.file.buffer, req.file.originalname, req.file.mimetype);
  else if (req.body?.text) text = String(req.body.text);
  if (text.trim().length < 50) return res.status(400).json({ error: 'Could not read enough text from the resume. If it is a scanned image PDF, paste the text instead.' });
  const profile = await parseResume(text);
  res.json({ profile, characters: text.length });
});

app.use('/api/workbooks', workbookRouter);
app.use('/api/questions', questionRouter);
app.use('/api/sessions/:id/saved', sessionSavedRouter);

app.get('/api/sessions', async (req, res) => res.json({ sessions: await listSessions(req.user.id) }));

app.post('/api/sessions', async (req, res) => {
  const { profile, roleId, level, roundIds, candidateName, questionsMode } = req.body || {};
  const session = await createSession({ userId: req.user.id, profile, roleId, level, roundIds, candidateName: candidateName || req.user.name, questionsMode });
  res.status(201).json({ session: publicSession(session) });
});

app.get('/api/sessions/:id', async (req, res) => {
  const session = await getSession(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Interview not found' });
  res.json({ session: publicSession(session) });
});

app.delete('/api/sessions/:id', async (req, res) => {
  await freezeSavedQuestions(req.params.id, req.user.id); // saved questions keep the final answer and feedback
  if (!(await deleteSession(req.params.id, req.user.id))) return res.status(404).json({ error: 'Interview not found' });
  res.json({ ok: true });
});

// Answering and skipping wait until a paused interview is resumed.
const notPaused = (fn) => async (req, res, session) => {
  if (session.pausedAt) return res.status(409).json({ error: 'The interview is paused. Resume it to continue.' });
  return fn(req, res, session);
};

app.post('/api/sessions/:id/pause', withSession(async (_req, res, session) => {
  await pauseInterview(session);
  res.json({ session: publicSession(session) });
}));

app.post('/api/sessions/:id/resume', withSession(async (_req, res, session) => {
  await resumeInterview(session);
  res.json({ session: publicSession(session) });
}));

app.post('/api/sessions/:id/answer', withSession(notPaused(async (req, res, session) => {
  const { text, code, language, meta } = req.body || {};
  const { newMessages } = await handleAnswer(session, { text, code, language, meta });
  res.json({ newMessages, session: publicSession(session) });
})));

app.post('/api/sessions/:id/skip-question', withSession(notPaused(async (_req, res, session) => {
  const result = await skipQuestion(session);
  res.json({ ...result, session: publicSession(session) });
})));

app.post('/api/sessions/:id/skip-round', withSession(notPaused(async (_req, res, session) => {
  const result = await skipRound(session);
  res.json({ ...result, session: publicSession(session) });
})));

app.post('/api/sessions/:id/end', withSession(async (_req, res, session) => {
  await endInterview(session);
  res.json({ session: publicSession(session) });
}));

app.get('/api/sessions/:id/report', withSession(async (req, res, session) => {
  if (session.status !== 'completed') return res.status(409).json({ error: 'Interview is still in progress' });
  const report = await buildReport(session, { force: req.query.refresh === '1' });
  const { provider: _provider, ...narrative } = report.narrative || {}; // which model wrote it stays server-side
  res.json({ report: { ...report, narrative: report.narrative ? narrative : null } });
}));

// Serve the built React app in production (pnpm build && pnpm start).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  if (err.code === 'LLM_UNAVAILABLE' || err.code === 'BAD_JSON') {
    console.warn('[api]', err.message);
    return res.status(503).json({ error: 'The interviewer is busy right now. Your answer was not lost - please retry in a moment.', code: err.code });
  }
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.message });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Internal error', field: err.field });
});

// Start: make sure the database is reachable, then listen. Migrations are applied by
// `pnpm db:migrate` (run automatically before `pnpm dev` and `pnpm start`).
try {
  await prisma.$queryRaw`SELECT 1`;
} catch (e) {
  console.error(`[db] cannot use Postgres at ${describeDatabase()}: ${e.message}`);
  console.error('[db] start it with `pnpm db:up`, or set DATABASE_URL in packages/db/.env.');
  process.exit(1);
}

// Housekeeping: drop expired refresh tokens hourly.
setInterval(() => purgeExpiredRefreshTokens().catch((e) => console.warn('[db] token purge failed:', e.message)), 3600e3).unref();

const port = Number(process.env.PORT) || 4000;
const server = app.listen(port, () => console.log(`[server] interview platform API on http://localhost:${port} · db ${describeDatabase()}`));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    server.close(() => prisma.$disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
