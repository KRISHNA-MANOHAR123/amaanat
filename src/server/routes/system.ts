import { Request, Response, NextFunction, type Express } from 'express';
import { evaluateWafPayload, scanBytesForMalware, validateDeclaredMimeType } from '../../lib/security.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { checkDbHealth } from '../../db/index.ts';
import { sanitizePlainText } from '../../lib/validation.ts';
import { getSecurityEventSummary, logSecurityEvent, querySecurityEvents, type SecurityEventType } from '../../lib/security-events.ts';
import { verifyMerkleProofServer, type ProofStepInput } from '../../lib/server-crypto.ts';
import { getClientIp } from '../http.ts';
import { isProduction } from '../config.ts';

const VALID_EVENT_TYPES = new Set<SecurityEventType>([
  'auth_failure',
  'unauthorized_access',
  'rate_limited',
  'suspicious_upload',
  'invalid_proof',
  'integrity_failure',
  'waf_blocked',
  'admin_action',
]);

export function registerSystemRoutes(app: Express, prod: boolean = isProduction): void {
  // Public health check with live PostgreSQL connectivity probe (AMA-07)
  app.get('/api/health', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const dbOk = await checkDbHealth();
    if (!dbOk) {
      res.status(503).json({ status: 'degraded', database: 'unreachable' });
      return;
    }
    res.status(200).json({ status: 'ok', database: 'connected' });
  });

  // Public sanitized security activity counters (no PII, no IPs, no detailed logs)
  app.get('/api/security-events/summary', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getSecurityEventSummary());
  });

  // Admin-only detailed security event viewer with type/date filters
  app.get(
    '/api/admin/security-events',
    requireAuth,
    requireAdmin,
    (req: AuthRequest, res: Response) => {
      const rawType = typeof req.query.type === 'string' ? req.query.type.trim() : 'all';
      const typeFilter: SecurityEventType | 'all' =
        rawType !== 'all' && VALID_EVENT_TYPES.has(rawType as SecurityEventType)
          ? (rawType as SecurityEventType)
          : 'all';
      const fromIso = typeof req.query.from === 'string' ? req.query.from : undefined;
      const toIso = typeof req.query.to === 'string' ? req.query.to : undefined;
      const limit = Number(req.query.limit ?? 50);

      logSecurityEvent({
        type: 'admin_action',
        severity: 'low',
        route: req.path,
        summary: `Admin reviewed security event log (filter: ${typeFilter}).`,
        actorHint: req.user!.uid,
      });

      res.json({
        summary: getSecurityEventSummary(),
        events: querySecurityEvents({
          type: typeFilter,
          fromIso,
          toIso,
          limit: Number.isFinite(limit) ? limit : 50,
        }),
      });
    }
  );

  // Public cryptographic Merkle proof verifier (zero private record exposure)
  app.post('/api/verify-proof', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const commitmentHash = typeof body.commitmentHash === 'string' ? body.commitmentHash.trim() : '';
    const rootHash = typeof body.rootHash === 'string' ? body.rootHash.trim() : '';
    const checkpointLabel = sanitizePlainText(body.checkpointId, 64) || null;
    const rawSteps = Array.isArray(body.steps) ? (body.steps as ProofStepInput[]) : [];
    const merkleVersion: 1 | 2 = body.merkleVersion === 1 ? 1 : 2;

    const result = verifyMerkleProofServer(commitmentHash, rawSteps, rootHash, merkleVersion);
    if (!result.valid) {
      logSecurityEvent({
        type: 'invalid_proof',
        severity: 'low',
        route: req.path,
        summary: result.reason ?? 'Public proof verification returned INVALID.',
        actorHint: getClientIp(req),
      });
      res.json({
        status: 'INVALID',
        verified: false,
        checkpointId: checkpointLabel,
        expectedRoot: rootHash || null,
        computedRoot: result.computedRoot ?? null,
        merkleVersion,
        reason: result.reason ?? 'Proof does not match the provided checkpoint root.',
        verifiedOn: 'server-sha256-timing-safe',
      });
      return;
    }

    res.json({
      status: 'VERIFIED',
      verified: true,
      checkpointId: checkpointLabel,
      expectedRoot: rootHash.toLowerCase(),
      computedRoot: result.computedRoot,
      merkleVersion,
      verifiedOn: 'server-sha256-timing-safe',
      note: 'Mathematical inclusion verified against the supplied root. On-chain anchoring must be checked against a deployed AmaanatRegistry address.',
    });
  });

  // AMA-12: Gate diagnostic heuristic endpoints (disabled in production; authenticated only in dev/test)
  app.post('/api/waf/test', (req: Request, res: Response, next: NextFunction) => {
    if (prod) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    void requireAuth(req as AuthRequest, res, next);
  }, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const payload = typeof req.body?.payload === 'string' ? req.body.payload : '';
    if (payload.length > 4000) {
      res.status(400).json({ error: 'Test payload must be under 4,000 characters.' });
      return;
    }
    const result = evaluateWafPayload(payload);
    if (!result.safe) {
      logSecurityEvent({
        type: 'waf_blocked',
        severity: 'low',
        route: req.path,
        summary: `Simulated input filter test blocked (${result.triggeredRules[0]?.ruleId ?? 'RULE'}).`,
        actorHint: getClientIp(req),
        source: 'simulated',
      });
    }
    res.json(result);
  });

  // AMA-12: Browser-only file hashing does not require server uploads; gate heuristic endpoint in prod
  app.post('/api/scan-file', (req: Request, res: Response, next: NextFunction) => {
    if (prod) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    void requireAuth(req as AuthRequest, res, next);
  }, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawFileName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'sample.bin';
    const declaredMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : undefined;
    const base64Sample =
      typeof req.body?.sampleBase64 === 'string' ? req.body.sampleBase64 : '';
    if (base64Sample.length > 90_000) {
      res.status(413).json({ error: 'Scan sample exceeds 64 KB limit.' });
      return;
    }

    const bytes = Buffer.from(base64Sample, 'base64');
    const report = scanBytesForMalware(rawFileName, new Uint8Array(bytes));
    const mimeCheck = validateDeclaredMimeType(declaredMime, report.detectedSignature);

    if (!mimeCheck.ok) {
      report.riskLevel = 'blocked';
      report.allowedToSeal = false;
      report.findings.push(mimeCheck.reason ?? 'MIME type mismatch.');
    }

    if (!report.allowedToSeal) {
      logSecurityEvent({
        type: 'suspicious_upload',
        severity: 'high',
        route: req.path,
        summary: `Upload pre-screen blocked file: ${report.findings[0] ?? 'suspicious content'}.`,
        actorHint: getClientIp(req),
      });
    }

    res.json({
      ...report,
      sanitizedFileName: 'stripped',
      scannerScope: 'heuristic-pre-screen-not-full-av',
    });
  });
}
