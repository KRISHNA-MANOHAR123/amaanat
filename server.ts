/**
 * Amaanat Hardened Express Backend
 * - Strict startup environment validation (fails safely in production)
 * - SSL/TLS enforcement headers (HSTS preload, strict CSP, nosniff, Referrer-Policy)
 * - Web Application Firewall (WAF) filtering & pluggable sliding-window rate limiting
 * - Heuristic upload pre-screening (magic-byte, MIME, double-extension, script checks)
 * - Server-side Firebase ID token / revocation checks & HttpOnly session cookies
 * - Independent server-side commitment & Merkle proof verification
 * - PII-free security event logging & admin-gated monitoring endpoints
 * - Authenticated PostgreSQL persistence with versioned AES-256-GCM encryption at rest
 */

import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { validateEnvironment } from './src/lib/env.ts';
import { defaultRateLimitStore, parseTrustProxyHops } from './src/lib/rate-limit.ts';
import { normalizeApiPath, isApiPath } from './src/server/http.ts';
import { isProduction } from './src/server/config.ts';
import { checkRootAnchoredOnChainRpc } from './src/server/chain.ts';
import { strictCorsAndCache, createSecurityHeaders, wafMiddleware, rateLimitWith } from './src/server/middleware.ts';
import { registerSystemRoutes } from './src/server/routes/system.ts';
import { registerSessionRoutes } from './src/server/routes/session.ts';
import { registerRecordsRoutes } from './src/server/routes/records.ts';
import { registerTimelineRoutes } from './src/server/routes/timeline.ts';
import { registerProofsRoutes } from './src/server/routes/proofs.ts';
import { registerGuardiansRoutes } from './src/server/routes/guardians.ts';
import { registerSyncRoutes } from './src/server/routes/sync.ts';

export { normalizeApiPath };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPort = process.env.PORT?.trim();
const defaultAppPort = process.env.DEFAULT_APP_PORT?.trim() || '3000';
const PORT = Number(
  isProduction
    ? envPort || defaultAppPort
    : envPort && envPort !== process.env.NGINX_PORT && envPort !== '8080'
      ? envPort
      : defaultAppPort
);

export function createApiApp(options?: {
  rateLimitStore?: typeof defaultRateLimitStore;
  isProductionEnv?: boolean;
  trustProxyHops?: number;
  checkRootAnchoredOnChain?: (rootHex: string) => Promise<boolean>;
}) {
  const prod = options?.isProductionEnv ?? isProduction;
  const store = options?.rateLimitStore ?? defaultRateLimitStore;
  const checkRootAnchored = options?.checkRootAnchoredOnChain ?? checkRootAnchoredOnChainRpc;
  const app = express();
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  app.set(
    'trust proxy',
    options?.trustProxyHops ?? parseTrustProxyHops(process.env.TRUST_PROXY_HOPS, prod ? 1 : 0)
  );
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb', strict: true }));
  app.use(createSecurityHeaders(prod));
  app.use(strictCorsAndCache);
  app.use(rateLimitWith(store));
  app.use(wafMiddleware);

  registerSystemRoutes(app, prod);
  registerSessionRoutes(app);
  registerRecordsRoutes(app);
  registerTimelineRoutes(app);
  registerProofsRoutes(app, checkRootAnchored);
  registerGuardiansRoutes(app);
  registerSyncRoutes(app);

  // Never leak stack traces on malformed JSON bodies
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    next(err);
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isApiPath(normalizeApiPath(req.path))) {
      res.status(404).json({ error: 'API endpoint not found.' });
      return;
    }
    next();
  });

  return app;
}

async function startServer() {
  const envCheck = validateEnvironment(process.env);
  for (const warning of envCheck.warnings) {
    console.warn(`[Amaanat config] ${warning}`);
  }
  if (!envCheck.ok) {
    console.error('[Amaanat config] Refusing to start in unsafe production configuration:');
    for (const err of envCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const app = createApiApp();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { dotfiles: 'deny' }));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Amaanat server listening on http://localhost:${PORT}`);
  });
  server.on('error', (err) => {
    console.error(`Failed to bind Amaanat server on port ${PORT}:`, err.message);
    process.exit(1);
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
}

const isMainEntry =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename;

if (isMainEntry) {
  startServer().catch((err) => {
    const message = err instanceof Error ? err.message : 'Startup error';
    console.error('Failed to start server:', message);
    process.exit(1);
  });
}

