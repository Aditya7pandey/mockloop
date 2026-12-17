// Email + password authentication with short-lived access JWTs and rotating refresh cookies.
// Both tokens are HttpOnly cookies; refresh tokens are opaque and only their hashes are stored.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import { prisma, toJson, isUniqueViolation, claimOrphanInterviews } from '@mockloop/db';

const scrypt = promisify(crypto.scrypt);
const ACCESS_COOKIE = 'ml_access';
const REFRESH_COOKIE = 'ml_refresh';
const ACCESS_SECONDS = 15 * 60;
const REFRESH_DAYS = 30;
const ACCESS_ISSUER = 'mockloop';
const ACCESS_AUDIENCE = 'mockloop-api';
const ACCESS_SECRET = process.env.AUTH_ACCESS_TOKEN_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'local-development-only-change-before-deploy-32chars');
if (process.env.NODE_ENV === 'production' && Buffer.byteLength(ACCESS_SECRET) < 32) {
  throw new Error('AUTH_ACCESS_TOKEN_SECRET must be set to at least 32 bytes in production.');
}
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

// Cookie and token helpers ----------------------------------------------------------------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        // Ignore malformed cookie values instead of failing the entire request.
      }
    }
  }
  return out;
}

function cookieOptions(maxAgeSeconds, path = '/') {
  const sameSite = ['strict', 'lax', 'none'].includes(String(process.env.AUTH_COOKIE_SAME_SITE || '').toLowerCase())
    ? String(process.env.AUTH_COOKIE_SAME_SITE).toLowerCase()
    : 'lax';
  const secure = process.env.NODE_ENV === 'production' || sameSite === 'none';
  return `HttpOnly; SameSite=${sameSite[0].toUpperCase()}${sameSite.slice(1)}; Path=${path}; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

function setAuthCookies(res, accessToken, refreshToken) {
  res.append('Set-Cookie', `${ACCESS_COOKIE}=${accessToken}; ${cookieOptions(ACCESS_SECONDS)}`);
  res.append('Set-Cookie', `${REFRESH_COOKIE}=${refreshToken}; ${cookieOptions(REFRESH_DAYS * 86400)}`);
}

function clearAuthCookies(res) {
  res.append('Set-Cookie', `${ACCESS_COOKIE}=; ${cookieOptions(0)}`);
  res.append('Set-Cookie', `${REFRESH_COOKIE}=; ${cookieOptions(0)}`);
}

function signAccessToken(userId, familyId) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ sub: userId, sid: familyId, iss: ACCESS_ISSUER, aud: ACCESS_AUDIENCE, iat: now, exp: now + ACCESS_SECONDS });
  const input = `${header}.${payload}`;
  const signature = crypto.createHmac('sha256', ACCESS_SECRET).update(input).digest('base64url');
  return `${input}.${signature}`;
}

function verifyAccessToken(token) {
  try {
    const [header, payload, signature, extra] = String(token).split('.');
    if (!header || !payload || !signature || extra) return null;
    const headerClaims = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    if (headerClaims.alg !== 'HS256' || headerClaims.typ !== 'JWT') return null;
    const input = `${header}.${payload}`;
    const expected = crypto.createHmac('sha256', ACCESS_SECRET).update(input).digest();
    const supplied = Buffer.from(signature, 'base64url');
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== ACCESS_ISSUER || claims.aud !== ACCESS_AUDIENCE || typeof claims.sub !== 'string' || typeof claims.sid !== 'string' || !Number.isInteger(claims.exp) || claims.exp <= now) return null;
    return claims;
  } catch {
    return null;
  }
}

async function createRefreshToken(tx, req, userId, familyId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256(token);
  await tx.refreshToken.create({
    data: {
      tokenHash,
      familyId,
      userId,
      expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400e3),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    },
  });
  return { token, tokenHash };
}

async function startSession(req, res, userId) {
  const familyId = crypto.randomUUID();
  const { token } = await createRefreshToken(prisma, req, userId, familyId);
  setAuthCookies(res, signAccessToken(userId, familyId), token);
}

/** Attaches req.user when a valid access token and active refresh-token family are present. */
export async function loadUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[ACCESS_COOKIE];
  const claims = token && verifyAccessToken(token);
  if (claims) {
    const activeFamily = await prisma.refreshToken.findFirst({
      where: { familyId: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { user: true },
    });
    if (activeFamily) {
      req.user = activeFamily.user;
      req.authFamilyId = claims.sid;
    }
  }
  next();
}

/** Deletes expired refresh tokens. */
export const purgeExpiredRefreshTokens = () => prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });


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

authRouter.post('/refresh', async (req, res) => {
  const token = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
  if (!token) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Please log in to continue.', code: 'UNAUTHENTICATED' });
  }

  const tokenHash = sha256(token);
  const current = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!current || current.expiresAt <= new Date() || current.revokedAt) {
    if (current?.revokedAt) {
      // Reuse of a rotated token means the whole token family may be compromised.
      await prisma.refreshToken.updateMany({ where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Your session has expired. Please log in again.', code: 'UNAUTHENTICATED' });
  }

  const nextToken = crypto.randomBytes(32).toString('base64url');
  const nextHash = sha256(nextToken);
  const now = new Date();
  const rotated = await prisma.$transaction(async (tx) => {
    const result = await tx.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now, replacedByHash: nextHash },
    });
    if (result.count !== 1) {
      await tx.refreshToken.updateMany({ where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: now } });
      return false;
    }
    await tx.refreshToken.create({
      data: {
        tokenHash: nextHash,
        familyId: current.familyId,
        userId: current.userId,
        expiresAt: new Date(now.getTime() + REFRESH_DAYS * 86400e3),
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      },
    });
    return true;
  });

  if (!rotated) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Your session was used elsewhere. Please log in again.', code: 'UNAUTHENTICATED' });
  }
  setAuthCookies(res, signAccessToken(current.userId, current.familyId), nextToken);
  res.json({ ok: true });
});

authRouter.post('/logout', async (req, res) => {
  const refresh = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
  const refreshRecord = refresh ? await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refresh) }, select: { familyId: true } }) : null;
  const familyId = req.authFamilyId || refreshRecord?.familyId;
  if (familyId) await prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  clearAuthCookies(res);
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
    // Sign out every other device while preserving this token family.
    prisma.refreshToken.updateMany({ where: { userId: req.user.id, familyId: { not: req.authFamilyId }, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  res.json({ ok: true });
});

accountRouter.delete('/', async (req, res) => {
  if (!(await verifyPassword(String(req.body?.password || ''), req.user.passwordHash))) {
    return res.status(400).json({ error: 'Password is incorrect.', field: 'password' });
  }
  await prisma.user.delete({ where: { id: req.user.id } }); // cascades to refresh tokens + interviews
  clearAuthCookies(res);
  res.json({ ok: true });
});
