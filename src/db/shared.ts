import crypto from 'crypto';

export interface DecryptedRecordPayload {
  title: string;
  district: string;
  custodianInitials: string;
  summary: string;
  fileSize?: number;
  fileDigest?: string;
  salt: string;
}

export interface TimelineEventRow {
  id: number;
  recordCode: string;
  eventType: string;
  status: string;
  actorRole: string;
  source: 'verified' | 'simulated';
  detail: string;
  createdAt: string;
}

export interface GuardianAttestationRow {
  id: number;
  inviteToken: string;
  recordCode: string;
  commitmentHash: string;
  guardianLabel: string;
  guardianRole: string;
  guardianContactHint: string | null;
  status: 'pending' | 'acknowledged' | 'revoked' | 'expired';
  source: 'verified' | 'simulated';
  note: string | null;
  expiresAt: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface QrProofTokenRow {
  id: number;
  publicToken: string;
  recordCode: string;
  commitmentHash: string;
  merkleRoot: string;
  merkleSteps: Array<{ siblingHash: string; position: 'left' | 'right' }>;
  merkleVersion: 1 | 2;
  chainTxHash: string | null;
  chainNetwork: string | null;
  sealedAtMs: number;
  revoked: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export function getPgConstraint(err: unknown): { code?: string; constraint?: string } {
  const e = err as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  return {
    code: e?.code ?? e?.cause?.code,
    constraint: e?.constraint ?? e?.cause?.constraint,
  };
}

export function isPgUniqueViolation(err: unknown): boolean {
  return getPgConstraint(err).code === '23505';
}

/**
 * AMA-14: Hash bearer capability tokens (QR public tokens & guardian invite tokens)
 * with SHA-256 before storing in PostgreSQL so a read-only DB dump cannot replay tokens.
 */
export function hashBearerToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim().toLowerCase(), 'utf8').digest('hex');
}

export function extractRecordCodeSeq(code: string): number | null {
  const match = /^AMN-(\d+)$/i.exec(code.trim());
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function formatMonotonicRecordCode(seq: number): string {
  return `AMN-${String(Math.max(1, seq)).padStart(4, '0')}`;
}
