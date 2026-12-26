import { Request } from 'express';

export function getClientIp(req: Request): string {
  return (req.ip ?? req.socket.remoteAddress ?? 'unknown').toString().slice(0, 64);
}

export function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const appUrl = process.env.APP_URL;
  let hasValidAppUrl = false;
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
      hasValidAppUrl = true;
    } catch {
      // Ignore malformed env value (caught by validateEnvironment in production)
    }
  }
  const host = req.get('host');
  if (host) {
    allowed.add(`http://${host}`);
    allowed.add(`https://${host}`);
  }
  const trustProxy = Boolean(req.app?.get?.('trust proxy'));
  const forwardedHost = trustProxy ? req.get('x-forwarded-host') : undefined;
  if (forwardedHost) {
    const parts = forwardedHost
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanForwarded = parts[parts.length - 1];
    if (cleanForwarded) {
      if (!(process.env.NODE_ENV === 'production' && hasValidAppUrl)) {
        allowed.add(`http://${cleanForwarded}`);
      }
      allowed.add(`https://${cleanForwarded}`);
    }
  }
  return allowed;
}

export function normalizeApiPath(rawPath: string): string {
  const lowered = rawPath.toLowerCase();
  if (lowered.length > 1) {
    return lowered.replace(/\/+$/, '');
  }
  return lowered;
}

export function isApiPath(normalizedPath: string): boolean {
  return normalizedPath === '/api' || normalizedPath.startsWith('/api/');
}
