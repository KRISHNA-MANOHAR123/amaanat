import { Request, Response, NextFunction } from 'express';
import { evaluateWafPayload } from '../lib/security.ts';
import { type AuthRequest } from '../middleware/auth.ts';
import { buildCspHeader } from '../lib/csp.ts';
import { RATE_POLICIES, defaultRateLimitStore, incrementRateLimit, type RateLimitStore } from '../lib/rate-limit.ts';
import { logSecurityEvent } from '../lib/security-events.ts';
import { getClientIp, getAllowedOrigins, normalizeApiPath, isApiPath } from './http.ts';
import { isProduction } from './config.ts';

export function strictCorsAndCache(req: Request, res: Response, next: NextFunction): void {
  const normPath = normalizeApiPath(req.path);
  if (!isApiPath(normPath)) {
    next();
    return;
  }

  // Reject XML content types outright on JSON API routes (eliminates XXE surface)
  const contentType = (req.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('xml')) {
    logSecurityEvent({
      type: 'waf_blocked',
      severity: 'medium',
      route: normPath,
      summary: 'Rejected XML Content-Type on JSON API endpoint.',
      actorHint: getClientIp(req),
    });
    res.status(415).json({ error: 'Only JSON payloads are accepted.' });
    return;
  }

  const isPrivateRoute =
    normPath.startsWith('/api/records') ||
    normPath.startsWith('/api/session') ||
    normPath.startsWith('/api/admin') ||
    normPath.startsWith('/api/account') ||
    normPath.startsWith('/api/timeline') ||
    normPath.startsWith('/api/qr-proofs') ||
    normPath.startsWith('/api/attestations') ||
    normPath.startsWith('/api/public/attestations') ||
    normPath.startsWith('/api/sync');

  if (isPrivateRoute) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin, Authorization, Cookie');

    const allowed = getAllowedOrigins(req);
    const origin = req.get('origin');
    if (origin) {
      if (!allowed.has(origin)) {
        logSecurityEvent({
          type: 'unauthorized_access',
          severity: 'medium',
          route: req.path,
          summary: 'Blocked disallowed cross-origin request.',
          actorHint: getClientIp(req),
        });
        res.status(403).json({ error: 'Cross-origin request denied.' });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    // CSRF protection for state-changing requests
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const fetchSite = req.get('sec-fetch-site');
      if (fetchSite === 'cross-site') {
        logSecurityEvent({
          type: 'unauthorized_access',
          severity: 'high',
          route: req.path,
          summary: 'Blocked cross-site mutation request (Sec-Fetch-Site).',
          actorHint: getClientIp(req),
        });
        res.status(403).json({ error: 'Cross-site request blocked.' });
        return;
      }
      const referer = req.get('referer');
      if (referer && !origin) {
        try {
          if (!allowed.has(new URL(referer).origin)) {
            res.status(403).json({ error: 'Cross-site referer blocked.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid referer header.' });
          return;
        }
      }
      const hasCustomHeader = req.get('x-requested-with') === 'Amaanat-Client';
      const hasBearerAuth = (req.get('authorization') ?? '').startsWith('Bearer ');
      if (!hasCustomHeader && !hasBearerAuth) {
        logSecurityEvent({
          type: 'unauthorized_access',
          severity: 'medium',
          route: req.path,
          summary: 'Blocked mutation missing CSRF custom header or Bearer token.',
          actorHint: getClientIp(req),
        });
        res.status(403).json({ error: 'Missing required security header.' });
        return;
      }
    }
  }
  next();
}

async function applyLimit(
  store: RateLimitStore,
  req: Request,
  res: Response,
  policy: { name: string; max: number; windowMs: number },
  subjectKey?: string
): Promise<boolean> {
  const actor = subjectKey ?? getClientIp(req);
  const decision = await incrementRateLimit(
    store,
    `${policy.name}:${actor}`,
    policy.windowMs,
    policy.max
  );
  res.setHeader('X-RateLimit-Limit', String(decision.limit));
  res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
  if (!decision.allowed) {
    logSecurityEvent({
      type: 'rate_limited',
      severity: 'medium',
      route: req.path,
      summary: `Rate limit exceeded on policy "${policy.name}".`,
      actorHint: actor,
    });
    res.status(429).json({
      error: 'Too many requests. Please wait a minute and try again.',
    });
    return false;
  }
  return true;
}

export function limitByUser(policy: { name: string; max: number; windowMs: number }) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const uid = req.user?.uid;
    if (!uid) {
      next();
      return;
    }
    const store = (res.locals.rateLimitStore as RateLimitStore | undefined) ?? defaultRateLimitStore;
    const ok = await applyLimit(store, req, res, policy, `uid:${uid}`);
    if (!ok) return;
    next();
  };
}

async function rateLimiter(
  store: RateLimitStore,
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const normPath = normalizeApiPath(req.path);
  if (!isApiPath(normPath)) {
    next();
    return;
  }

  if (!(await applyLimit(store, req, res, RATE_POLICIES.global))) return;

  if (normPath === '/api/session/login') {
    if (!(await applyLimit(store, req, res, RATE_POLICIES.auth))) return;
  } else if (normPath === '/api/scan-file' || normPath === '/api/waf/test') {
    if (!(await applyLimit(store, req, res, RATE_POLICIES.upload))) return;
  } else if (normPath === '/api/verify-proof' || normPath.startsWith('/api/public/')) {
    if (!(await applyLimit(store, req, res, RATE_POLICIES.verify))) return;
  } else if (normPath === '/api/admin' || normPath.startsWith('/api/admin/')) {
    if (!(await applyLimit(store, req, res, RATE_POLICIES.admin))) return;
  } else if (
    (normPath.startsWith('/api/records') ||
      normPath.startsWith('/api/account') ||
      normPath.startsWith('/api/timeline') ||
      normPath.startsWith('/api/qr-proofs') ||
      normPath.startsWith('/api/attestations') ||
      normPath.startsWith('/api/sync')) &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ) {
    if (!(await applyLimit(store, req, res, RATE_POLICIES.write))) return;
  }

  next();
}

export function createSecurityHeaders(prod: boolean) {
  return function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
    res.removeHeader('X-Powered-By');
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    // Required so Google Sign-In popup can post auth results back to the opener window
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)'
    );
    res.setHeader(
      'Content-Security-Policy',
      buildCspHeader({
        isProduction: prod,
        rpcUrl: process.env.VITE_RPC_URL,
      })
    );
    res.setHeader('CDN-Cache-Control', 'public, max-age=0, must-revalidate');
    next();
  };
}

export const securityHeaders = createSecurityHeaders(isProduction);

function safeDecodeUrl(raw: string): string {
  let current = raw;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

// Plain-text user prose fields are sanitized, parameterized in Drizzle SQL, encrypted at rest,
// and rendered as React-escaped text nodes — never interpolated into HTML, SQL, URLs, or shell commands.
const FREE_TEXT_BODY_FIELDS = new Set([
  'title',
  'summary',
  'district',
  'note',
  'detail',
  'guardianLabel',
  'guardianContactHint',
]);

export function wafMiddleware(req: Request, res: Response, next: NextFunction): void {
  const normPath = normalizeApiPath(req.path);
  if (!isApiPath(normPath)) {
    next();
    return;
  }
  const rawUrl = req.originalUrl ?? '';
  const decodedUrl = safeDecodeUrl(rawUrl);
  const queryCheck = evaluateWafPayload(`${rawUrl}\n${decodedUrl}`);
  if (!queryCheck.safe) {
    logSecurityEvent({
      type: 'waf_blocked',
      severity: 'high',
      route: normPath,
      summary: `WAF rule ${queryCheck.triggeredRules[0]?.ruleId ?? 'UNKNOWN'} blocked URL/query payload.`,
      actorHint: getClientIp(req),
    });
    res.status(403).json({
      error: 'Request blocked by security filter.',
    });
    return;
  }

  if (req.body && typeof req.body === 'object' && normPath !== '/api/waf/test') {
    const serialized = JSON.stringify(req.body);
    if (serialized.length > 100_000) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    // Scan keys and non-prose values individually so benign free-text testimony cannot trigger false positives.
    const texts: string[] = [];
    JSON.stringify(req.body, (key, value) => {
      if (key) texts.push(key);
      if (typeof value === 'string' && !FREE_TEXT_BODY_FIELDS.has(key)) {
        texts.push(value);
      }
      return value;
    });
    for (const text of texts) {
      if (!text) continue;
      const bodyCheck = evaluateWafPayload(text);
      if (!bodyCheck.safe) {
        logSecurityEvent({
          type: 'waf_blocked',
          severity: 'high',
          route: normPath,
          summary: `WAF rule ${bodyCheck.triggeredRules[0]?.ruleId ?? 'UNKNOWN'} blocked request body.`,
          actorHint: getClientIp(req),
        });
        res.status(403).json({
          error: 'Request content blocked by security filter.',
        });
        return;
      }
    }
  }
  next();
}


/** Runs the global rate limiter against the store chosen by this app instance. */
export function rateLimitWith(store: RateLimitStore) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.locals.rateLimitStore = store;
    void rateLimiter(store, req, res, next);
  };
}
