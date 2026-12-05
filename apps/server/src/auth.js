// Email + password authentication with server-side sessions.
// - Passwords: scrypt with a per-user random salt, compared in constant time.
// - Sessions: random 256-bit token in an httpOnly, SameSite=Lax cookie; only its SHA-256
//   hash is stored, so a leaked database cannot be used to log in.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import { prisma, toJson, isUniqueViolation, claimOrphanInterviews } from '@mockloop/db';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'ml_session';
const SESSION_DAYS = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Password hashing ------------------------------------------------------------------------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [alg, N, r, p, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(key, expected);
}

// A fixed hash to compare against when the email does not exist, so response timing does
// not reveal which emails are registered.
const DUMMY_HASH = await hashPassword(crypto.randomBytes(16).toString('hex'));

// Sessions --------------------------------------------------------------------------------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secure}`);
}

async function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.authSession.create({
    data: {
      tokenHash: sha256(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86400e3),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    },
  });
  setSessionCookie(res, token, SESSION_DAYS * 86400);
}

/** Attaches req.user when a valid session cookie is present. */
export async function loadUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    const hash = sha256(token);
    const session = await prisma.authSession.findFirst({
      where: { tokenHash: hash, expiresAt: { gt: new Date() } },
      select: { user: true },
    });
    if (session) {
      req.user = session.user;
      req.sessionTokenHash = hash;
    }
  }
  next();
}

/** Deletes expired login sessions. */
export const purgeExpiredSessions = () => prisma.authSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });


export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue.', code: 'UNAUTHENTICATED' });
  next();
}

// Brute-force protection: at most 8 failed logins per email+IP per 15 minutes.
const failures = new Map();
const WINDOW = 15 * 60e3;
function tooManyFailures(key) {
  const now = Date.now();
  const list = (failures.get(key) || []).filter((t) => now - t < WINDOW);
  failures.set(key, list);
  return list.length >= 8;
}
const recordFailure = (key) => failures.set(key, [...(failures.get(key) || []), Date.now()]);

// Serialization ---------------------------------------------------------------------------
export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    headline: u.headline || '',
    targetRole: u.targetRole || null,
    level: u.level || null,
    // Resumes saved before parsedWith became 'ai' carry a provider name: never send that.
    resume: u.resume ? { ...u.resume, ...(u.resume.parsedWith && u.resume.parsedWith !== 'none' ? { parsedWith: 'ai' } : {}) } : null,
    createdAt: u.createdAt,
  };
}

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and at least one number.';
  return null;
}

// Routes ----------------------------------------------------------------------------------
export const authRouter = express.Router();

authRouter.post('/signup', async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = req.body?.password;
  if (!name) return res.status(400).json({ error: 'Please enter your name.', field: 'name' });
  if (!EMAIL_RE.test(email) || email.length > 200) return res.status(400).json({ error: 'Please enter a valid email address.', field: 'email' });
  const pwErr = validatePassword(password);
  if (pwErr) return res.status(400).json({ error: pwErr, field: 'password' });
  const taken = () => res.status(409).json({ error: 'An account with this email already exists. Try logging in.', field: 'email' });
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return taken();
  let user;
  try {
    user = await prisma.user.create({
      data: { id: crypto.randomUUID(), email, passwordHash: await hashPassword(password), name },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return taken(); // same email signed up concurrently
    throw e;
  }
  await claimOrphanInterviews(user.id);
  await startSession(req, res, user.id);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const key = `${email}|${req.ip}`;
  if (tooManyFailures(key)) return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await verifyPassword(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) {
    recordFailure(key);
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  failures.delete(key);
  await startSession(req, res, user.id);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', async (req, res) => {
  if (req.sessionTokenHash) await prisma.authSession.deleteMany({ where: { tokenHash: req.sessionTokenHash } });
  setSessionCookie(res, '', 0);
  res.json({ ok: true });
});

authRouter.get('/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));

// Account management (requires login) ----------------------------------------------------
export const accountRouter = express.Router();
accountRouter.use(requireAuth);

accountRouter.patch('/', async (req, res) => {
  const u = req.user;
  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim().slice(0, 80) : u.name;
  if (!name) return res.status(400).json({ error: 'Name cannot be empty.', field: 'name' });
  const headline = b.headline !== undefined ? String(b.headline).trim().slice(0, 160) : u.headline;
  const targetRole = b.targetRole !== undefined ? (b.targetRole ? String(b.targetRole).slice(0, 40) : null) : u.targetRole;
  const level = b.level !== undefined ? (['intern', 'junior', 'mid', 'senior'].includes(b.level) ? b.level : null) : u.level;
  const data = { name, headline: headline || '', targetRole, level };
  if (b.resume !== undefined) {
    const resume = b.resume && typeof b.resume === 'object' ? b.resume : null;
    if (resume && JSON.stringify(resume).length > 200_000) return res.status(400).json({ error: 'Resume data is too large.' });
    data.resume = toJson(resume);
  }
  const user = await prisma.user.update({ where: { id: u.id }, data });
  res.json({ user: publicUser(user) });
});

accountRouter.post('/password', async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!(await verifyPassword(String(currentPassword || ''), req.user.passwordHash))) {
    return res.status(400).json({ error: 'Current password is incorrect.', field: 'currentPassword' });
  }
  const pwErr = validatePassword(newPassword);
  if (pwErr) return res.status(400).json({ error: pwErr, field: 'newPassword' });
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.user.update({ where: { id: req.user.id }, data: { passwordHash } }),
    // Sign out every other device.
    prisma.authSession.deleteMany({ where: { userId: req.user.id, tokenHash: { not: req.sessionTokenHash } } }),
  ]);
  res.json({ ok: true });
});

accountRouter.delete('/', async (req, res) => {
  if (!(await verifyPassword(String(req.body?.password || ''), req.user.passwordHash))) {
    return res.status(400).json({ error: 'Password is incorrect.', field: 'password' });
  }
  await prisma.user.delete({ where: { id: req.user.id } }); // cascades to sessions + interviews
  setSessionCookie(res, '', 0);
  res.json({ ok: true });
});
