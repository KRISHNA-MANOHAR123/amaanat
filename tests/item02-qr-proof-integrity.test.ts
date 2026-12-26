

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { createApiApp } from '../server.ts';
import { closeDbPool, db } from '../src/db/index.ts';
import { qrProofTokens } from '../src/db/schema.ts';
import {
  createQrProofTokenForUid,
  deleteAllUserDataForUid,
  insertEncryptedRecordForUid,
  listTimelineEventsForUid,
  resetPublicQrScanLogThrottleForTests,
  revokeQrProofTokenForUid,
} from '../src/db/users.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';
import {
  buildMerkleProofServer,
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';

const TEST_UID = `item02-qr-${crypto.randomBytes(6).toString('hex')}`;
const TEST_EMAIL = `${TEST_UID}@example.test`;

function makeRecord(recordCode: string, index: number, prevHash: string, summary: string) {
  const sealedAt = 1750000000000 + index * 1000;
  const payload = {
    title: `Record ${recordCode}`,
    district: 'Test District',
    custodianInitials: 'AB',
    summary,
    salt: crypto.randomBytes(16).toString('hex'),
  };
  const commitmentHash = computeCanonicalCommitmentServer({
    category: 'Sample Household Record',
    title: payload.title,
    district: payload.district,
    summary: payload.summary,
    salt: payload.salt,
  });
  const blockHash = computeBlockHashServer(index, prevHash, commitmentHash, sealedAt);
  return {
    recordCode,
    category: 'Sample Household Record',
    payload,
    commitmentHash,
    sealedCommitmentHash: commitmentHash,
    previousBlockHash: prevHash,
    blockHash,
    sealedBlockHash: blockHash,
    guardianThreshold: 2,
    guardianTotal: 3,
    sealedAtMs: sealedAt,
  };
}

describe('Item 2: Public QR proof root authenticity, honest anchor status, and revoked/expired non-leakage', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    process.env.DATA_ENCRYPTION_KEY = 'a'.repeat(64);
    resetPublicQrScanLogThrottleForTests();
    await deleteAllUserDataForUid(TEST_UID);
    const app = createApiApp({
      rateLimitStore: new MemoryRateLimitStore(),
      isProductionEnv: false,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    resetPublicQrScanLogThrottleForTests();
    await deleteAllUserDataForUid(TEST_UID);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDbPool();
  });

  it('rejects fabricated single-leaf Merkle root when caller has multiple stored verified records', async () => {
    const rec0 = makeRecord('AMN-QR-0001', 0, GENESIS_PREV_HASH, 'First sealed record');
    const rec1 = makeRecord('AMN-QR-0002', 1, rec0.blockHash, 'Second sealed record');
    const ins0 = await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec0);
    const ins1 = await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec1);
    assert.ok(ins0.id > 0 && ins1.id > 0);

    // Fabricate a single-leaf root for rec0 instead of the true 2-record tree root
    const fakeSingleLeafProof = buildMerkleProofServer([rec0.commitmentHash], 0)!;
    await assert.rejects(
      async () => {
        await createQrProofTokenForUid(TEST_UID, TEST_EMAIL, {
          recordCode: rec0.recordCode,
          commitmentHash: rec0.commitmentHash,
          merkleRoot: fakeSingleLeafProof.rootHash,
          merkleSteps: fakeSingleLeafProof.steps,
          sealedAtMs: rec0.sealedAtMs,
        });
      },
      /merkle root/i,
      'Fabricated single-leaf root must be rejected server-side'
    );
  });

  it('does not report self-reported fake tx hash as anchored and leaks nothing on revoked or expired links', async () => {
    await deleteAllUserDataForUid(TEST_UID);
    const rec0 = makeRecord('AMN-QR-0010', 0, GENESIS_PREV_HASH, 'Honest anchor check record');
    const ins0 = await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec0);
    assert.ok(ins0.id > 0);

    const realProof = buildMerkleProofServer([rec0.commitmentHash], 0)!;
    const fakeTxHash = `0x${'deadbeef'.repeat(8)}`;
    const created = await createQrProofTokenForUid(TEST_UID, TEST_EMAIL, {
      recordCode: rec0.recordCode,
      commitmentHash: rec0.commitmentHash,
      merkleRoot: realProof.rootHash,
      merkleSteps: realProof.steps,
      sealedAtMs: rec0.sealedAtMs,
      chainTxHash: fakeTxHash,
      chainNetwork: 'Sepolia',
    });

    // 1. Public verify must NOT claim "anchored" or "anchor metadata verified" for unconfirmed fake tx hash
    const res = await fetch(`${baseUrl}/api/public/verify/${created.publicToken}`);
    assert.equal(res.status, 200);
    // Repeated scans of the same link within an hour must write at most 1 Public QR Verifier timeline event
    await fetch(`${baseUrl}/api/public/verify/${created.publicToken}`);
    await fetch(`${baseUrl}/api/public/verify/${created.publicToken}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const eventsAfterScans = await listTimelineEventsForUid(TEST_UID, rec0.recordCode);
    const qrScanEvents = eventsAfterScans.filter((ev) => ev.actorRole === 'Public QR Verifier');
    assert.equal(
      qrScanEvents.length,
      1,
      'Repeated scans of the same QR link within 1 hour should log at most 1 timeline event'
    );
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.verificationStatus, 'VERIFIED');
    assert.notEqual(body.blockchainStatus, 'anchored', 'Fake tx hash must not be reported as anchored');
    assert.match(
      String(body.blockchainStatus),
      /self[-_]reported/i,
      'Unconfirmed tx metadata must be marked self-reported, unverified'
    );
    assert.doesNotMatch(
      String(body.reason),
      /anchor metadata verified/i,
      'Reason must not claim anchor metadata is verified'
    );

    // 2. Revoked link must return ONLY { verificationStatus, revoked, expired, reason }
    await revokeQrProofTokenForUid(TEST_UID, created.publicToken);
    const revRes = await fetch(`${baseUrl}/api/public/verify/${created.publicToken}`);
    assert.equal(revRes.status, 200);
    const revBody = (await revRes.json()) as Record<string, unknown>;
    assert.equal(revBody.verificationStatus, 'NOT VERIFIED');
    assert.equal(revBody.revoked, true);
    assert.equal('commitmentHash' in revBody, false, 'Revoked response must not leak commitmentHash');
    assert.equal('merkleRoot' in revBody, false, 'Revoked response must not leak merkleRoot');
    assert.equal('referenceId' in revBody, false, 'Revoked response must not leak recordCode/referenceId');
    assert.equal('sealedAt' in revBody, false, 'Revoked response must not leak sealedAt');
    assert.equal('chainTxHash' in revBody, false, 'Revoked response must not leak chainTxHash');
    assert.equal('chainNetwork' in revBody, false, 'Revoked response must not leak chainNetwork');

    // 3. Expired link must return ONLY { verificationStatus, revoked, expired, reason }
    const createdExp = await createQrProofTokenForUid(TEST_UID, TEST_EMAIL, {
      recordCode: rec0.recordCode,
      commitmentHash: rec0.commitmentHash,
      merkleRoot: realProof.rootHash,
      merkleSteps: realProof.steps,
      sealedAtMs: rec0.sealedAtMs,
      chainTxHash: fakeTxHash,
      chainNetwork: 'Sepolia',
    });
    await db
      .update(qrProofTokens)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(qrProofTokens.id, createdExp.id));

    const expRes = await fetch(`${baseUrl}/api/public/verify/${createdExp.publicToken}`);
    assert.equal(expRes.status, 200);
    const expBody = (await expRes.json()) as Record<string, unknown>;
    assert.equal(expBody.verificationStatus, 'NOT VERIFIED');
    assert.equal(expBody.expired, true);
    assert.equal('commitmentHash' in expBody, false, 'Expired response must not leak commitmentHash');
    assert.equal('merkleRoot' in expBody, false, 'Expired response must not leak merkleRoot');
    assert.equal('referenceId' in expBody, false, 'Expired response must not leak recordCode/referenceId');
    assert.equal('sealedAt' in expBody, false, 'Expired response must not leak sealedAt');
    assert.equal('chainTxHash' in expBody, false, 'Expired response must not leak chainTxHash');
    assert.equal('chainNetwork' in expBody, false, 'Expired response must not leak chainNetwork');
  });
});

