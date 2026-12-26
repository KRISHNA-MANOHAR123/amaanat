import crypto from 'crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { guardianAttestations, qrProofTokens, timelineEvents, users, witnessRecords } from './schema.ts';
import { buildMerkleTreeServer, timingSafeEqualHex } from '../lib/server-crypto.ts';
import { type GuardianAttestationRow, type QrProofTokenRow, hashBearerToken } from './shared.ts';
import { getOrCreateUser } from './records.ts';
import { QrProofRootMismatchError } from './timeline.ts';

export async function createQrProofTokenForUid(
  uid: string,
  email: string,
  input: {
    recordCode: string;
    commitmentHash: string;
    merkleRoot: string;
    merkleSteps: Array<{ siblingHash: string; position: 'left' | 'right' }>;
    sealedAtMs: number;
    chainTxHash?: string;
    chainNetwork?: string;
    expiresInDays?: number;
  }
): Promise<QrProofTokenRow> {
  try {
    const user = await getOrCreateUser(uid, email);
    // Unpredictable 128-bit cryptographic public verification token (returned raw ONCE; stored as SHA-256 hash)
    const publicToken = crypto.randomBytes(16).toString('hex');
    const tokenHash = hashBearerToken(publicToken);
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    return await db.transaction(async (tx) => {
      // Server-authoritative Merkle root recomputation over the caller's stored verified records in chain order
      const verifiedRows = await tx
        .select({
          recordCode: witnessRecords.recordCode,
          sealedCommitmentHash: witnessRecords.sealedCommitmentHash,
          sealedAtMs: witnessRecords.sealedAtMs,
        })
        .from(witnessRecords)
        .where(
          and(
            eq(witnessRecords.userId, user.id),
            eq(witnessRecords.chainIntegrityStatus, 'verified')
          )
        )
        .orderBy(asc(witnessRecords.chainIndex), asc(witnessRecords.id));

      if (verifiedRows.length === 0) {
        throw new QrProofRootMismatchError(
          'No verified records found in your vault to compute an authoritative Merkle root.'
        );
      }

      const matched = verifiedRows.find(
        (r) =>
          r.recordCode === input.recordCode &&
          timingSafeEqualHex(r.sealedCommitmentHash, input.commitmentHash)
      );
      if (!matched) {
        throw new QrProofRootMismatchError(
          'Commitment does not match any verified record in your vault.'
        );
      }

      const treeLevels = buildMerkleTreeServer(
        verifiedRows.map((r) => r.sealedCommitmentHash)
      );
      const computedRoot = treeLevels[treeLevels.length - 1]?.[0] ?? '';
      if (!computedRoot || !timingSafeEqualHex(input.merkleRoot, computedRoot)) {
        throw new QrProofRootMismatchError(
          'Supplied Merkle root does not match the server-computed root over your stored verified records.'
        );
      }

      const [inserted] = await tx
        .insert(qrProofTokens)
        .values({
          publicToken: tokenHash,
          userId: user.id,
          recordCode: input.recordCode,
          commitmentHash: input.commitmentHash,
          merkleRoot: computedRoot,
          merkleStepsJson: JSON.stringify(input.merkleSteps),
          merkleVersion: 2,
          chainTxHash: input.chainTxHash ?? null,
          chainNetwork: input.chainNetwork ?? null,
          // The stored seal time, never the caller's: otherwise the public page can show a backdated record.
          sealedAtMs: matched.sealedAtMs,
          revoked: false,
          expiresAt,
        })
        .returning();

      await tx.insert(timelineEvents).values({
        userId: user.id,
        recordCode: input.recordCode,
        eventType: 'proof_generated',
        status: 'verified',
        actorRole: 'Record Owner',
        source: 'verified',
        detail: `Public QR proof link generated (Merkle v2, zero plaintext included).`,
      });

      return {
        id: inserted.id,
        publicToken,
        recordCode: inserted.recordCode,
        commitmentHash: inserted.commitmentHash,
        merkleRoot: inserted.merkleRoot,
        merkleSteps: input.merkleSteps,
        merkleVersion: inserted.merkleVersion === 1 ? 1 : 2,
        chainTxHash: inserted.chainTxHash,
        chainNetwork: inserted.chainNetwork,
        sealedAtMs: Number(inserted.sealedAtMs),
        revoked: inserted.revoked,
        expiresAt: inserted.expiresAt ? inserted.expiresAt.toISOString() : null,
        createdAt: inserted.createdAt.toISOString(),
      };
    });
  } catch (error) {
    if (error instanceof QrProofRootMismatchError) {
      throw error;
    }
    console.error('Database create QR proof token failed.');
    throw new Error('Could not generate public verification token.', { cause: error });
  }
}

export async function getPublicQrProofByToken(token: string): Promise<{
  publicToken: string;
  userId: number;
  recordCode: string;
  commitmentHash: string;
  merkleRoot: string;
  merkleSteps: Array<{ siblingHash: string; position: 'left' | 'right' }>;
  merkleVersion: 1 | 2;
  chainTxHash: string | null;
  chainNetwork: string | null;
  sealedAtMs: number;
  serverReceivedAt: string;
  revoked: boolean;
  expired: boolean;
  expiresAt: string | null;
  createdAt: string;
} | null> {
  try {
    const rawLower = token.trim().toLowerCase();
    const tokenHash = hashBearerToken(rawLower);
    const [row] = await db
      .select()
      .from(qrProofTokens)
      .where(eq(qrProofTokens.publicToken, tokenHash));
    if (!row) return null;

    const [linkedRecord] = await db
      .select({ createdAt: witnessRecords.createdAt })
      .from(witnessRecords)
      .where(
        and(eq(witnessRecords.userId, row.userId), eq(witnessRecords.recordCode, row.recordCode))
      )
      .limit(1);

    let steps: Array<{ siblingHash: string; position: 'left' | 'right' }> = [];
    try {
      const parsed = JSON.parse(row.merkleStepsJson);
      if (Array.isArray(parsed)) steps = parsed;
    } catch {
      steps = [];
    }

    const expired = Boolean(row.expiresAt && row.expiresAt.getTime() < Date.now());
    const serverReceivedAt = (linkedRecord?.createdAt ?? row.createdAt).toISOString();
    return {
      publicToken: row.publicToken,
      userId: row.userId,
      recordCode: row.recordCode,
      commitmentHash: row.commitmentHash,
      merkleRoot: row.merkleRoot,
      merkleSteps: steps,
      merkleVersion: row.merkleVersion === 1 ? 1 : 2,
      chainTxHash: row.chainTxHash,
      chainNetwork: row.chainNetwork,
      sealedAtMs: Number(row.sealedAtMs),
      serverReceivedAt,
      revoked: row.revoked,
      expired,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Database lookup QR proof token failed.');
    throw new Error('Could not look up verification proof.', { cause: error });
  }
}

export const PUBLIC_QR_SCAN_LOG_WINDOW_MS = 60 * 60 * 1000;
const PUBLIC_QR_SCAN_LOG_MAX_ENTRIES = 10_000;
const lastPublicQrScanLogAt = new Map<string, number>();

export function shouldLogPublicQrScan(tokenHash: string, nowMs = Date.now()): boolean {
  const prev = lastPublicQrScanLogAt.get(tokenHash);
  if (prev !== undefined && nowMs - prev < PUBLIC_QR_SCAN_LOG_WINDOW_MS) {
    return false;
  }
  if (lastPublicQrScanLogAt.size >= PUBLIC_QR_SCAN_LOG_MAX_ENTRIES && !lastPublicQrScanLogAt.has(tokenHash)) {
    for (const [k, ts] of lastPublicQrScanLogAt) {
      if (nowMs - ts >= PUBLIC_QR_SCAN_LOG_WINDOW_MS) {
        lastPublicQrScanLogAt.delete(k);
      }
    }
    if (lastPublicQrScanLogAt.size >= PUBLIC_QR_SCAN_LOG_MAX_ENTRIES) {
      const oldestKey = lastPublicQrScanLogAt.keys().next().value;
      if (oldestKey !== undefined) {
        lastPublicQrScanLogAt.delete(oldestKey);
      }
    }
  }
  lastPublicQrScanLogAt.set(tokenHash, nowMs);
  return true;
}

export function resetPublicQrScanLogThrottleForTests(): void {
  lastPublicQrScanLogAt.clear();
}

export async function recordPublicVerificationTimeline(
  userId: number,
  recordCode: string,
  verified: boolean,
  detail: string
): Promise<void> {
  try {
    await db.insert(timelineEvents).values({
      userId,
      recordCode,
      eventType: verified ? 'record_verified' : 'verification_failed',
      status: verified ? 'verified' : 'failed',
      actorRole: 'Public QR Verifier',
      source: 'verified',
      detail,
    });
  } catch {
    // Non-blocking audit log on public verification
  }
}

export async function revokeQrProofTokenForUid(uid: string, publicToken: string): Promise<boolean> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return false;
    const rawLower = publicToken.trim().toLowerCase();
    const tokenHash = hashBearerToken(rawLower);
    const updated = await db
      .update(qrProofTokens)
      .set({ revoked: true })
      .where(
        and(
          eq(qrProofTokens.userId, user.id),
          eq(qrProofTokens.publicToken, tokenHash)
        )
      )
      .returning({ id: qrProofTokens.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Database revoke QR token failed.');
    throw new Error('Could not revoke QR proof link.', { cause: error });
  }
}

/* =========================== MULTI-GUARDIAN ATTESTATION =========================== */

export function normalizeAttestationRow(
  r: typeof guardianAttestations.$inferSelect
): GuardianAttestationRow {
  const isExpired =
    r.status === 'pending' && Boolean(r.expiresAt && r.expiresAt.getTime() < Date.now());
  return {
    id: r.id,
    inviteToken: r.inviteToken,
    recordCode: r.recordCode,
    commitmentHash: r.commitmentHash,
    guardianLabel: r.guardianLabel,
    guardianRole: r.guardianRole,
    guardianContactHint: r.guardianContactHint ?? null,
    status: isExpired
      ? 'expired'
      : (r.status as GuardianAttestationRow['status']),
    source: r.source === 'simulated' ? 'simulated' : 'verified',
    note: r.note ?? null,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    acknowledgedAt: r.acknowledgedAt ? r.acknowledgedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}
