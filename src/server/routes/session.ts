import { Request, Response, type Express } from 'express';
import { SESSION_COOKIE_NAME, SESSION_EXPIRES_IN_MS, requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { logSecurityEvent } from '../../lib/security-events.ts';
import { getClientIp } from '../http.ts';

export function registerSessionRoutes(app: Express): void {
  // HttpOnly Session Cookie Auth (iframe-safe SameSite=None; Secure; Partitioned)
  app.post('/api/session/login', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const bodyToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : bodyToken.trim();

    if (!token || token.length > 4096 || token.split('.').length !== 3) {
      logSecurityEvent({
        type: 'auth_failure',
        severity: 'medium',
        route: req.path,
        summary: 'Login attempted with malformed authentication token.',
        actorHint: getClientIp(req),
      });
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    try {
      const decoded = await adminAuth.verifyIdToken(token, true);
      if (!decoded.uid) {
        res.status(401).json({ error: 'Invalid identity.' });
        return;
      }
      const sessionCookie = await adminAuth.createSessionCookie(token, {
        expiresIn: SESSION_EXPIRES_IN_MS,
      });
      const maxAgeSeconds = Math.floor(SESSION_EXPIRES_IN_MS / 1000);
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionCookie)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAgeSeconds}`
      );
      res.json({ uid: decoded.uid, email: decoded.email ?? '' });
    } catch {
      logSecurityEvent({
        type: 'auth_failure',
        severity: 'medium',
        route: req.path,
        summary: 'Session login rejected invalid, expired, or revoked Firebase token.',
        actorHint: getClientIp(req),
      });
      res.status(401).json({ error: 'Could not establish verified session.' });
    }
  });

  app.post('/api/session/logout', (_req: Request, res: Response) => {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
    );
    res.json({ signedOut: true });
  });

  app.get('/api/session/me', requireAuth, (req: AuthRequest, res: Response) => {
    res.json({
      uid: req.user!.uid,
      email: req.user!.email ?? '',
      authMethod: req.authMethod ?? 'bearer',
      isAdmin: Boolean(req.isAdmin),
    });
  });
}
