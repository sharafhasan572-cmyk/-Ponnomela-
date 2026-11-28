import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export const SESSION_COOKIE_NAME = 'ponnomela_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  role: 'customer' | 'admin' | 'vendor';
  vendor_status: 'none' | 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authToken?: string;
  authViaCookie?: boolean;
}

export function isStrongPassword(password: string): boolean {
  if (typeof password !== 'string') return false;
  if (password.length < 8 || password.length > 128) return false;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password);
  return hasLetter && hasNumberOrSymbol;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 1000 * SESSION_MAX_AGE_SECONDS).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt
  );
  return token;
}

export function revokeSession(token: string) {
  const tokenHash = hashToken(token);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function invalidateUserSessions(userId: number, keepToken?: string) {
  if (keepToken) {
    const keepHash = hashToken(keepToken);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, keepHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

function shouldUseSecureCookie(req?: Request): boolean {
  if (!req) return true;
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  return process.env.NODE_ENV === 'production' && !String(req.headers.host || '').startsWith('localhost');
}

export function setSessionCookie(res: Response, token: string, req?: Request) {
  const flags = shouldUseSecureCookie(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; ${flags}`
  );
}

export function clearSessionCookie(res: Response, req?: Request) {
  const flags = shouldUseSecureCookie(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${flags}`
  );
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function isSameOriginMutationAllowed(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;

  const customHeader = req.headers['x-requested-with'];
  const originHeader = req.headers.origin;
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;

  if (typeof originHeader === 'string' && originHeader) {
    try {
      const originHost = new URL(originHeader).host;
      if (hostHeader && originHost === hostHeader.split(',')[0].trim()) {
        return true;
      }
      if (process.env.APP_URL) {
        const appHost = new URL(process.env.APP_URL).host;
        if (originHost === appHost) return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  return customHeader === 'Ponnomela-Web';
}

function getUserFromRequest(req: Request): {
  user?: AuthUser;
  token?: string;
  viaCookie?: boolean;
} {
  let token = '';
  let viaCookie = false;

  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  }

  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      viaCookie = true;
    }
  }

  if (!token) return {};

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.vendor_status, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { expires_at: string }) | undefined;

  if (!row) return {};
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return {};
  }

  return {
    token,
    viaCookie,
    user: {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      phone: row.phone,
      role: row.role,
      vendor_status: row.vendor_status,
      created_at: row.created_at,
    },
  };
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const { user, token, viaCookie } = getUserFromRequest(req);
  if (user && !(viaCookie && !isSameOriginMutationAllowed(req))) {
    req.user = user;
    req.authToken = token;
    req.authViaCookie = viaCookie;
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const { user, token, viaCookie } = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (viaCookie && !isSameOriginMutationAllowed(req)) {
    res.status(403).json({ error: 'Cross-origin mutation blocked.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  req.authViaCookie = viaCookie;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const { user, token, viaCookie } = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Owner authentication required.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Access denied. Owner permissions required.' });
    return;
  }
  if (viaCookie && !isSameOriginMutationAllowed(req)) {
    res.status(403).json({ error: 'Cross-origin admin mutation blocked.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  req.authViaCookie = viaCookie;
  next();
}

export function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((ts) => now - ts < options.windowMs);

    if (recent.length >= options.max) {
      res.status(429).json({ error: options.message });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) {
      hits.clear();
    }
    next();
  };
}
