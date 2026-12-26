import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { logSecurityEvent } from '../lib/security-events.ts';

export const SESSION_COOKIE_NAME = 'amaanat_session';
export const SESSION_EXPIRES_IN_MS = 5 * 24 * 60 * 60 * 1000; // 5 days

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  authMethod?: 'bearer' | 'cookie';
  isAdmin?: boolean;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) return null;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return null;
}

export function isAdminIdentity(decoded: DecodedIdToken, env: NodeJS.ProcessEnv = process.env): boolean {
  if (decoded.admin === true || decoded.role === 'admin') {
    return true;
  }
  const email = (decoded.email ?? '').trim().toLowerCase();
  if (!email || decoded.email_verified !== true) return false;
  const allowlist = (env['ADMIN_EMAILS'] ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const actorHint = (req.ip ?? req.socket.remoteAddress ?? 'unknown').toString();
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length > 4096 || token.split('.').length !== 3) {
      logSecurityEvent({
        type: 'auth_failure',
        severity: 'medium',
        route: req.path,
        summary: 'Rejected malformed bearer token format.',
        actorHint,
      });
      res.status(401).json({ error: 'Unauthorized: Invalid token format' });
      return;
    }

    try {
      // Check both expiration and revocation where supported by Firebase Auth
      const decoded = await adminAuth.verifyIdToken(token, true);
      if (!decoded.uid || typeof decoded.uid !== 'string') {
        logSecurityEvent({
          type: 'auth_failure',
          severity: 'high',
          route: req.path,
          summary: 'Token missing valid user identity claim.',
          actorHint,
        });
        res.status(401).json({ error: 'Unauthorized: Invalid identity' });
        return;
      }
      req.user = decoded;
      req.authMethod = 'bearer';
      req.isAdmin = isAdminIdentity(decoded);
      next();
      return;
    } catch {
      logSecurityEvent({
        type: 'auth_failure',
        severity: 'medium',
        route: req.path,
        summary: 'Rejected invalid, expired, or revoked bearer token.',
        actorHint,
      });
      res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
      return;
    }
  }

  // Fallback to HttpOnly session cookie (iframe-safe SameSite=None; Secure; Partitioned)
  const sessionCookie = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (sessionCookie) {
    if (sessionCookie.length > 8192 || sessionCookie.split('.').length !== 3) {
      logSecurityEvent({
        type: 'auth_failure',
        severity: 'medium',
        route: req.path,
        summary: 'Rejected malformed session cookie format.',
        actorHint,
      });
      res.status(401).json({ error: 'Unauthorized: Invalid session cookie' });
      return;
    }
    try {
      const decoded = await adminAuth.verifySessionCookie(sessionCookie, true);
      if (!decoded.uid || typeof decoded.uid !== 'string') {
        res.status(401).json({ error: 'Unauthorized: Invalid session identity' });
        return;
      }
      req.user = decoded;
      req.authMethod = 'cookie';
      req.isAdmin = isAdminIdentity(decoded);
      next();
      return;
    } catch {
      logSecurityEvent({
        type: 'auth_failure',
        severity: 'medium',
        route: req.path,
        summary: 'Rejected expired or revoked session cookie.',
        actorHint,
      });
      res.status(401).json({ error: 'Unauthorized: Session expired' });
      return;
    }
  }

  logSecurityEvent({
    type: 'unauthorized_access',
    severity: 'low',
    route: req.path,
    summary: 'Unauthenticated request blocked on protected endpoint.',
    actorHint,
  });
  res.status(401).json({ error: 'Unauthorized: Missing credentials' });
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (!req.isAdmin && !isAdminIdentity(req.user)) {
    logSecurityEvent({
      type: 'unauthorized_access',
      severity: 'high',
      route: req.path,
      summary: 'Non-admin account denied access to administrative endpoint.',
      actorHint: req.user.uid,
    });
    res.status(403).json({ error: 'Forbidden: Administrator access required.' });
    return;
  }
  next();
};

