import crypto from 'node:crypto';
import { SESSION_COOKIE_NAME, SESSION_TTL_HOURS } from '../config.js';
import { mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import { generateId, nowIso } from '../utils/id.js';

export function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function getSessionCookieOptions(maxAgeSeconds = SESSION_TTL_HOURS * 3600) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    // Local LAN runs over plain HTTP by default; enable COOKIE_SECURE=true when behind HTTPS.
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: maxAgeSeconds,
  };
}

export async function createSession(user, options = {}) {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const createdAt = nowIso();
  const expiresAtDate = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);
  const expiresAt = expiresAtDate.toISOString();

  let sessionRecord = null;
  await mutateStore(
    'sessions',
    (store) => {
      const nowMs = Date.now();
      store.items = store.items.filter((s) => Date.parse(s.expiresAt) > nowMs);
      sessionRecord = {
        id: generateId('ses'),
        userId: user.id,
        tokenHash,
        role: user.role,
        createdAt,
        expiresAt,
        lastSeenAt: createdAt,
      };
      store.items.push(sessionRecord);
      return store;
    },
    options
  );

  return {
    token: rawToken,
    session: sessionRecord,
    cookieOptions: getSessionCookieOptions(),
  };
}

export async function validateSessionToken(rawToken, options = {}) {
  if (typeof rawToken !== 'string' || rawToken.length < 16) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const sessionsStore = await readStore('sessions', options);
  const nowMs = Date.now();

  const match = sessionsStore.items.find(
    (item) => item.tokenHash === tokenHash && Date.parse(item.expiresAt) > nowMs
  );

  if (!match) {
    return null;
  }

  const usersStore = await readStore('users', options);
  const user = usersStore.items.find((u) => u.id === match.userId && u.status === 'active');

  if (!user) {
    return null;
  }

  return {
    session: match,
    user: sanitizeUser(user),
  };
}

export async function revokeSessionToken(rawToken, options = {}) {
  if (typeof rawToken !== 'string' || rawToken.length < 16) {
    return false;
  }

  const tokenHash = hashSessionToken(rawToken);
  let removed = false;

  await mutateStore(
    'sessions',
    (store) => {
      const before = store.items.length;
      const nowMs = Date.now();
      store.items = store.items.filter(
        (item) => item.tokenHash !== tokenHash && Date.parse(item.expiresAt) > nowMs
      );
      removed = store.items.length < before;
      return store;
    },
    options
  );

  return removed;
}

export async function revokeSessionsForUser(userId, options = {}) {
  if (typeof userId !== 'string' || !userId.trim()) {
    return 0;
  }

  let removedCount = 0;
  await mutateStore(
    'sessions',
    (store) => {
      const before = store.items.length;
      const nowMs = Date.now();
      store.items = store.items.filter(
        (item) => item.userId !== userId && Date.parse(item.expiresAt) > nowMs
      );
      removedCount = before - store.items.length;
      return store;
    },
    options
  );

  return removedCount;
}

export function extractSessionTokenFromRequest(request) {
  if (!request || !request.cookies) return null;
  const cookie = request.cookies.get(SESSION_COOKIE_NAME);
  return cookie ? cookie.value : null;
}

export async function getSessionFromRequest(request, options = {}) {
  const token = extractSessionTokenFromRequest(request);
  if (!token) return null;
  return validateSessionToken(token, options);
}
