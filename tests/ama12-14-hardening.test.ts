

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { closeDbPool, db } from '../src/db/index.ts';
import { guardianAttestations, qrProofTokens, users } from '../src/db/schema.ts';
import {
  acknowledgeAttestationByInviteToken,
  createGuardianAttestationForUid,
  createQrProofTokenForUid,
  deleteAllUserDataForUid,
  getPublicQrProofByToken,
  insertEncryptedRecordForUid,
  listAttestationsForUid,
  revokeQrProofTokenForUid,
} from '../src/db/users.ts';
import { evaluateWafPayload } from '../src/lib/security.ts';
import {
  buildMerkleProofServer,
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';
import {
  UpstashRedisRateLimitStore,
  parseTrustProxyHops,
} from '../src/lib/rate-limit.ts';

const TEST_UID = `ama12-14-${crypto.randomBytes(6).toString('hex')}`;
const TEST_EMAIL = `${TEST_UID}@example.test`;

function makeRecord(recordCode: string, index: number, prevHash: string, summary: string) {
  const sealedAt = 1750000000000 + index * 1000;
  const payload = {
    title: `Sample Record ${recordCode}`,
    district: 'Demo District',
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

describe('AMA-12, AMA-13, AMA-14 + Offline Sync & QR Hardening', () => {
  before(async () => {
    process.env.DATA_ENCRYPTION_KEY = 'f'.repeat(64);
    await deleteAllUserDataForUid(TEST_UID);
  });

  after(async () => {
    await deleteAllUserDataForUid(TEST_UID);
    await closeDbPool();
  });

  it('AMA-12: avoids false positives on legitimate prose while blocking real exploit patterns', () => {
    // Benign user testimonies MUST be allowed
    assert.equal(
      evaluateWafPayload('Notes from JavaScript: workshop at school lab').safe,
      true,
      'Prose mentioning "JavaScript:" should not false-block'
    );
    assert.equal(
      evaluateWafPayload('Tested backup router at http://localhost:3000 and 10.0.0.1').safe,
      true,
      'Prose mentioning local IP/localhost should not false-block'
    );

    // Real exploit payloads MUST still be blocked
    assert.equal(evaluateWafPayload('<script>alert(1)</script>').safe, false);
    assert.equal(evaluateWafPayload('javascript:alert(document.cookie)').safe, false);
    assert.equal(evaluateWafPayload('http://169.254.169.254/latest/meta-data').safe, false);
    assert.equal(evaluateWafPayload("' OR 1=1 --").safe, false);
  });

  it('AMA-13: provides configurable TRUST_PROXY_HOPS and UpstashRedisRateLimitStore adapter', async () => {
    assert.equal(parseTrustProxyHops(undefined), 1);
    assert.equal(parseTrustProxyHops('2'), 2);
    assert.equal(parseTrustProxyHops('0'), 0);
    assert.equal(parseTrustProxyHops('invalid'), 1);

    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount += 1;
      return new Response(JSON.stringify([{ result: callCount }, { result: 1 }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const store = new UpstashRedisRateLimitStore(
      'https://redis.example.test',
      'test-token',
      mockFetch
    );
    const r1 = await store.incrementAsync('user:u1', 60_000, 2);
    const r2 = await store.incrementAsync('user:u1', 60_000, 2);
    const r3 = await store.incrementAsync('user:u1', 60_000, 2);
    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
  });

  it('AMA-14: hashes QR and guardian tokens in PostgreSQL, hides tokens on list, and cleans security.txt', async () => {
    const securityTxt = fs.readFileSync(
      path.resolve(process.cwd(), 'public/.well-known/security.txt'),
      'utf8'
    );
    assert.equal(
      securityTxt.includes('ais-pre-'),
      false,
      'security.txt must not hardcode ephemeral AI Studio preview URLs'
    );

    const rec0 = makeRecord('AMN-TOK-0001', 0, GENESIS_PREV_HASH, 'Initial token hashing check');
    const ins = await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec0);
    assert.ok(ins.id > 0);

    // 1. QR Proof Token stored hashed in DB, returned raw ONCE on create
    const proof = buildMerkleProofServer([rec0.commitmentHash], 0)!;
    const createdQr = await createQrProofTokenForUid(TEST_UID, TEST_EMAIL, {
      recordCode: rec0.recordCode,
      commitmentHash: rec0.commitmentHash,
      merkleRoot: proof.rootHash,
      merkleSteps: proof.steps,
      sealedAtMs: rec0.sealedAtMs,
    });
    assert.equal(createdQr.publicToken.length, 32, 'Raw 128-bit hex token returned once on create');

    const [dbQr] = await db
      .select({ publicToken: qrProofTokens.publicToken })
      .from(qrProofTokens)
      .where(eq(qrProofTokens.id, createdQr.id));
    const expectedQrHash = crypto
      .createHash('sha256')
      .update(createdQr.publicToken.toLowerCase())
      .digest('hex');
    assert.equal(
      dbQr.publicToken,
      expectedQrHash,
      'AMA-14: DB must store SHA-256 hash of QR public token, not raw secret'
    );

    // Lookup by raw token succeeds
    const fetched = await getPublicQrProofByToken(createdQr.publicToken);
    assert.ok(fetched);
    assert.equal(fetched?.commitmentHash, rec0.commitmentHash);
    assert.equal(fetched?.revoked, false);

    // Revoke by raw token succeeds
    const revoked = await revokeQrProofTokenForUid(TEST_UID, createdQr.publicToken);
    assert.equal(revoked, true);
    const afterRevoke = await getPublicQrProofByToken(createdQr.publicToken);
    assert.equal(afterRevoke?.revoked, true);

    // 2. Guardian inviteToken stored hashed in DB, hidden from listAttestationsForUid
    const inv = await createGuardianAttestationForUid(TEST_UID, TEST_EMAIL, {
      recordCode: rec0.recordCode,
      commitmentHash: rec0.commitmentHash,
      guardianLabel: 'Dr. Hashed Token',
      guardianRole: 'Teacher',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv.row && inv.row.inviteToken.length === 32);

    const [dbAtt] = await db
      .select({ inviteToken: guardianAttestations.inviteToken })
      .from(guardianAttestations)
      .where(eq(guardianAttestations.id, inv.row.id));
    const expectedInvHash = crypto
      .createHash('sha256')
      .update(inv.row.inviteToken.toLowerCase())
      .digest('hex');
    assert.equal(
      dbAtt.inviteToken,
      expectedInvHash,
      'AMA-14: DB must store SHA-256 hash of guardian invite token, not raw secret'
    );

    // List endpoint MUST NOT leak raw or hashed invite tokens
    const listed = await listAttestationsForUid(TEST_UID, rec0.recordCode);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].inviteToken, '', 'listAttestationsForUid must not expose invite tokens');

    // Public invite acknowledgement with raw token works once for an independent verified guardian
    const ack = await acknowledgeAttestationByInviteToken(
      inv.row.inviteToken,
      {
        uid: `guardian-${crypto.randomBytes(4).toString('hex')}`,
        email: 'guardian-ama14@example.test',
        emailVerified: true,
      },
      'Verified independently'
    );
    assert.equal(ack.ok, true);
    assert.equal(ack.row?.status, 'acknowledged');

    // Concurrent / duplicate offline sync of same recordCode does not corrupt chain
    const rec1 = makeRecord('AMN-SYNC-0002', 1, rec0.blockHash, 'Offline prepared testimony');
    const [s1, s2] = await Promise.all([
      insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, { ...rec1, fromOfflineSync: true }),
      insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, { ...rec1, fromOfflineSync: true }),
    ]);
    const insertedCount = [s1, s2].filter((r) => r.id > 0).length;
    const dupCount = [s1, s2].filter((r) => r.duplicate).length;
    assert.equal(insertedCount, 1, 'Exactly one concurrent offline sync insert should succeed');
    assert.equal(dupCount, 1, 'Second concurrent sync of identical code should be flagged duplicate');

    // Stale previousBlockHash sync is rejected with expectedPreviousBlockHash hint
    const staleRec = makeRecord('AMN-SYNC-0003', 2, GENESIS_PREV_HASH, 'Stale offline head');
    const staleRes = await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, {
      ...staleRec,
      fromOfflineSync: true,
    });
    assert.ok(staleRes.chainError);
    assert.equal(staleRes.expectedIndex, 2);
    assert.equal(staleRes.expectedPreviousBlockHash, rec1.blockHash);

    // Confirm user row exists cleanly
    const [u] = await db.select().from(users).where(eq(users.uid, TEST_UID));
    assert.ok(u);
  });
});

