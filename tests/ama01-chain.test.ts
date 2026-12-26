

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, describe, it } from 'node:test';
import http from 'node:http';
import { createApiApp } from '../server.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';
import {
  GENESIS_PREV_HASH,
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  verifyRecordIntegrityOnWrite,
} from '../src/lib/server-crypto.ts';
import { closeDbPool } from '../src/db/index.ts';
import {
  deleteAllUserDataForUid,
  insertEncryptedRecordForUid,
  listEncryptedRecordsForUid,
  updateEncryptedRecordForUid,
} from '../src/db/users.ts';

function makeSignedRecord(params: {
  recordCode: string;
  index: number;
  previousBlockHash: string;
  title?: string;
  summary?: string;
  sealedAt?: number;
}) {
  const category = 'Sample Household Record';
  const title = params.title ?? `Chain Record ${params.recordCode}`;
  const district = 'Demo District A';
  const summary = params.summary ?? 'Authentic testimony payload for hash-chain verification.';
  const salt = crypto.randomBytes(16).toString('hex');
  const sealedAt = params.sealedAt ?? Date.now();

  const commitmentHash = computeCanonicalCommitmentServer({
    category,
    title,
    district,
    summary,
    salt,
  });
  const blockHash = computeBlockHashServer(
    params.index,
    params.previousBlockHash,
    commitmentHash,
    sealedAt
  );

  return {
    recordCode: params.recordCode,
    category,
    payload: {
      title,
      district,
      custodianInitials: 'CH',
      summary,
      salt,
    },
    commitmentHash,
    sealedCommitmentHash: commitmentHash,
    previousBlockHash: params.previousBlockHash,
    blockHash,
    sealedBlockHash: blockHash,
    guardianThreshold: 2,
    guardianTotal: 3,
    sealedAtMs: sealedAt,
  };
}

describe('AMA-01: Server-side hash chain enforcement', () => {
  const testUid = `ama01_test_${crypto.randomBytes(6).toString('hex')}`;
  const testEmail = `${testUid}@example.test`;

  after(async () => {
    await deleteAllUserDataForUid(testUid);
    await closeDbPool();
  });

  it('rejects omitted expectedIndex or mismatched expectedPreviousBlockHash in verifyRecordIntegrityOnWrite', () => {
    const rec = makeSignedRecord({
      recordCode: 'AMN-1001',
      index: 0,
      previousBlockHash: GENESIS_PREV_HASH,
    });

    // Forged blockHash (equal to sealedBlockHash, but computed for wrong index/prev)
    const forgedBlock = 'f'.repeat(64);
    const resWithoutIndex = verifyRecordIntegrityOnWrite({
      category: rec.category,
      title: rec.payload.title,
      district: rec.payload.district,
      summary: rec.payload.summary,
      salt: rec.payload.salt,
      commitmentHash: rec.commitmentHash,
      sealedCommitmentHash: rec.sealedCommitmentHash,
      previousBlockHash: rec.previousBlockHash,
      blockHash: forgedBlock,
      sealedBlockHash: forgedBlock,
      sealedAt: rec.sealedAtMs,
    });
    assert.equal(
      resWithoutIndex.ok,
      false,
      'verifyRecordIntegrityOnWrite must not accept forged blockHash when expectedIndex is omitted'
    );

    // Wrong expectedPreviousBlockHash
    const wrongPrev = verifyRecordIntegrityOnWrite({
      category: rec.category,
      title: rec.payload.title,
      district: rec.payload.district,
      summary: rec.payload.summary,
      salt: rec.payload.salt,
      commitmentHash: rec.commitmentHash,
      sealedCommitmentHash: rec.sealedCommitmentHash,
      previousBlockHash: rec.previousBlockHash,
      blockHash: rec.blockHash,
      sealedBlockHash: rec.sealedBlockHash,
      sealedAt: rec.sealedAtMs,
      expectedIndex: 0,
      expectedPreviousBlockHash: 'a'.repeat(64),
    } as Parameters<typeof verifyRecordIntegrityOnWrite>[0]);
    assert.equal(wrongPrev.ok, false, 'Must reject mismatched previousBlockHash');
  });

  it('enforces valid sequential chain, rejects wrong previousHash/index/modified/replay, and prevents concurrent forks', async () => {
    process.env['DATA_ENCRYPTION_KEY'] = 'd'.repeat(64);

    // 1. Valid genesis insert (index 0)
    const r0 = makeSignedRecord({
      recordCode: 'AMN-0001',
      index: 0,
      previousBlockHash: GENESIS_PREV_HASH,
    });
    const ins0 = await insertEncryptedRecordForUid(testUid, testEmail, r0);
    assert.equal(ins0.duplicate, undefined);
    assert.equal((ins0 as { chainError?: string }).chainError, undefined);
    assert.equal((ins0 as { chainIndex?: number }).chainIndex, 0);

    // 2. Wrong previousBlockHash for index 1 (passing genesis again instead of r0.blockHash)
    const badPrev = makeSignedRecord({
      recordCode: 'AMN-0002',
      index: 1,
      previousBlockHash: GENESIS_PREV_HASH,
    });
    const resBadPrev = await insertEncryptedRecordForUid(testUid, testEmail, badPrev);
    assert.ok(
      (resBadPrev as { chainError?: string }).chainError,
      'Server must reject insert with wrong previousBlockHash'
    );

    // 3. Wrong index for index 1 (client signed index 5 against r0.blockHash)
    const badIdx = makeSignedRecord({
      recordCode: 'AMN-0002',
      index: 5,
      previousBlockHash: r0.blockHash,
    });
    const resBadIdx = await insertEncryptedRecordForUid(testUid, testEmail, badIdx);
    assert.ok(
      (resBadIdx as { chainError?: string }).chainError,
      'Server must reject insert whose blockHash was computed for the wrong chain index'
    );

    // 4. Modified record (summary altered after commitment computed)
    const modified = makeSignedRecord({
      recordCode: 'AMN-0002',
      index: 1,
      previousBlockHash: r0.blockHash,
    });
    modified.payload.summary = 'Tampered after seal';
    const resMod = await insertEncryptedRecordForUid(testUid, testEmail, modified);
    assert.ok(
      (resMod as { chainError?: string }).chainError,
      'Server must reject record whose payload does not match commitmentHash'
    );

    // 5. Valid second block (index 1 chained to r0.blockHash)
    const r1 = makeSignedRecord({
      recordCode: 'AMN-0002',
      index: 1,
      previousBlockHash: r0.blockHash,
    });
    const ins1 = await insertEncryptedRecordForUid(testUid, testEmail, r1);
    assert.equal((ins1 as { chainError?: string }).chainError, undefined);
    assert.equal((ins1 as { chainIndex?: number }).chainIndex, 1);

    // 6. Replay of AMN-0002 rejected as duplicate or chainError
    const replay = await insertEncryptedRecordForUid(testUid, testEmail, r1);
    assert.ok(replay.duplicate || (replay as { chainError?: string }).chainError);

    // 7. Two concurrent writes both targeting index 2 with previousBlockHash = r1.blockHash
    const r2a = makeSignedRecord({
      recordCode: 'AMN-0003',
      index: 2,
      previousBlockHash: r1.blockHash,
      title: 'Concurrent A',
    });
    const r2b = makeSignedRecord({
      recordCode: 'AMN-0004',
      index: 2,
      previousBlockHash: r1.blockHash,
      title: 'Concurrent B',
    });

    const [resA, resB] = await Promise.all([
      insertEncryptedRecordForUid(testUid, testEmail, r2a),
      insertEncryptedRecordForUid(testUid, testEmail, r2b),
    ]);

    const succeeded = [resA, resB].filter(
      (r) => !r.duplicate && !(r as { chainError?: string }).chainError && r.id > 0
    );
    const rejected = [resA, resB].filter(
      (r) => Boolean((r as { chainError?: string }).chainError) || Boolean(r.duplicate)
    );
    assert.equal(succeeded.length, 1, 'Exactly one concurrent fork attempt may succeed');
    assert.equal(rejected.length, 1, 'The second concurrent fork attempt must be rejected');

    // Verify stored chain has exactly 3 records with indices 0, 1, 2
    const stored = await listEncryptedRecordsForUid(testUid);
    assert.equal(stored.length, 3);

    // 8. AMA-15: Attempt to mutate historical block 0 (AMN-0001) while blocks 1 and 2 depend on it
    const mutatedR0 = makeSignedRecord({
      recordCode: 'AMN-0001',
      index: 0,
      previousBlockHash: GENESIS_PREV_HASH,
      summary: 'Attempted historical rewrite of block 0',
    });
    const updateRes = await updateEncryptedRecordForUid(testUid, 'AMN-0001', mutatedR0);
    assert.ok(
      updateRes && 'chainError' in updateRes && updateRes.chainError,
      'Server must refuse in-place mutation of historical verified chain records'
    );

    // 9. Sealed records are immutable: even the latest chain head cannot be rewritten in place
    const headRecord = stored.reduce((best, r) =>
      (r.chainIndex ?? -1) > (best.chainIndex ?? -1) ? r : best
    );
    const mutatedHead = makeSignedRecord({
      recordCode: headRecord.id,
      index: headRecord.chainIndex ?? 2,
      previousBlockHash: headRecord.previousBlockHash,
      summary: 'Attempted rewrite of the latest sealed chain head',
    });
    const headUpdateRes = await updateEncryptedRecordForUid(testUid, headRecord.id, mutatedHead);
    assert.ok(
      headUpdateRes && 'chainError' in headUpdateRes && headUpdateRes.chainError,
      'Server must refuse in-place mutation even on the latest chain head'
    );
    const afterHeadAttempt = await listEncryptedRecordsForUid(testUid);
    const storedHeadAfter = afterHeadAttempt.find((r) => r.id === headRecord.id);
    assert.equal(
      storedHeadAfter?.sealedCommitmentHash,
      headRecord.sealedCommitmentHash,
      'Chain head commitment must remain unchanged after refused edit attempt'
    );

    // 10. HTTP PUT /api/records/:code on the latest chain head must return 409
    const app = createApiApp({
      rateLimitStore: new MemoryRateLimitStore(),
      isProductionEnv: false,
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const origVerifyIdToken = adminAuth.verifyIdToken.bind(adminAuth);
    (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = async () =>
      ({ uid: testUid, email: testEmail, email_verified: true }) as Awaited<
        ReturnType<typeof adminAuth.verifyIdToken>
      >;
    try {
      const putRes = await fetch(`${baseUrl}/api/records/${encodeURIComponent(headRecord.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer a.b.c',
        },
        body: JSON.stringify({
          category: mutatedHead.category,
          title: mutatedHead.payload.title,
          district: mutatedHead.payload.district,
          custodianInitials: mutatedHead.payload.custodianInitials,
          summary: mutatedHead.payload.summary,
          salt: mutatedHead.payload.salt,
          commitmentHash: mutatedHead.commitmentHash,
          sealedCommitmentHash: mutatedHead.sealedCommitmentHash,
          previousBlockHash: mutatedHead.previousBlockHash,
          blockHash: mutatedHead.blockHash,
          sealedBlockHash: mutatedHead.sealedBlockHash,
          guardianThreshold: mutatedHead.guardianThreshold,
          guardianTotal: mutatedHead.guardianTotal,
          sealedAt: mutatedHead.sealedAtMs,
        }),
      });
      assert.equal(putRes.status, 409, 'HTTP PUT on latest chain head must return 409');
    } finally {
      (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = origVerifyIdToken;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

