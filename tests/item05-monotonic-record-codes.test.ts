

/**
 * Item 5 regression test — Prevent record code reuse after deleting the newest record.
 *
 * Ensures:
 * 1. Deleting the newest record revokes its pending guardian attestations (old invite links cannot be acknowledged).
 * 2. Creating a new record after deleting the newest record never reuses the deleted record's code
 *    (even if the client naively submits the deleted code again).
 * 3. The new record receives a fresh monotonic code and inherits zero timeline events or guardian
 *    attestations from the deleted record.
 * 4. Monotonic nextRecordCode advances past deleted codes and buildNextRecordCode honors it.
 */

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'node:http';
import { createApiApp } from '../server.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';
import {
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';
import {
  acknowledgeAttestationByInviteToken,
  createGuardianAttestationForUid,
  deleteAllUserDataForUid,
  deleteRecordForUid,
  getNextRecordCodeForUid,
  insertEncryptedRecordForUid,
  listAttestationsForUid,
  listTimelineEventsForUid,
} from '../src/db/users.ts';
import { buildNextRecordCode } from '../src/lib/offline-vault.ts';
import { closeDbPool } from '../src/db/index.ts';

function makeRecord(recordCode: string, index: number, previousBlockHash: string, summary: string) {
  const category = 'Sample Household Record';
  const title = `Record ${recordCode}`;
  const district = 'Jaipur';
  const salt = crypto.randomBytes(16).toString('hex');
  const sealedAt = Date.now() - 1000 + index;
  const commitmentHash = computeCanonicalCommitmentServer({
    category,
    title,
    district,
    summary,
    salt,
  });
  const blockHash = computeBlockHashServer(index, previousBlockHash, commitmentHash, sealedAt);
  return {
    recordCode,
    category,
    payload: {
      title,
      district,
      custodianInitials: 'MK',
      summary,
      salt,
    },
    commitmentHash,
    sealedCommitmentHash: commitmentHash,
    previousBlockHash,
    blockHash,
    sealedBlockHash: blockHash,
    guardianThreshold: 2,
    guardianTotal: 3,
    sealedAtMs: sealedAt,
  };
}

describe('Item 5: Monotonic record codes and clean deletion of guardian invites', () => {
  const uid = `item05-uid-${crypto.randomBytes(6).toString('hex')}`;
  const email = `${uid}@example.test`;

  after(async () => {
    await deleteAllUserDataForUid(uid);
    await closeDbPool();
  });

  it('never reuses deleted record codes, revokes pending guardian invites on delete, and isolates timeline & attestations', async () => {
    const rec1 = makeRecord('AMN-0001', 0, GENESIS_PREV_HASH, 'First sealed testimony');
    const saved1 = await insertEncryptedRecordForUid(uid, email, rec1);
    assert.equal(saved1.chainError, undefined);
    assert.equal(saved1.recordCode, 'AMN-0001');

    const rec2 = makeRecord('AMN-0002', 1, rec1.blockHash, 'Second sealed testimony (to be deleted)');
    const saved2 = await insertEncryptedRecordForUid(uid, email, rec2);
    assert.equal(saved2.chainError, undefined);
    assert.equal(saved2.recordCode, 'AMN-0002');

    // Attach a pending guardian attestation to AMN-0002
    const createdAtt = await createGuardianAttestationForUid(uid, email, {
      recordCode: 'AMN-0002',
      commitmentHash: rec2.commitmentHash,
      guardianLabel: 'Dr. Kavita Rao',
      guardianRole: 'Community Witness',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(createdAtt.row?.inviteToken, 'Guardian invite token must be created');
    const oldInviteToken = createdAtt.row!.inviteToken;

    // Delete newest record (chain head AMN-0002)
    const delRes = await deleteRecordForUid(uid, 'AMN-0002');
    assert.equal(delRes.deleted, true, 'Deleting the chain head must succeed');

    // Old pending guardian invite for deleted AMN-0002 must now be revoked and unusable
    const ackAfterDelete = await acknowledgeAttestationByInviteToken(
      oldInviteToken,
      {
        uid: `guardian-${crypto.randomBytes(4).toString('hex')}`,
        email: 'guardian-item05@example.test',
        emailVerified: true,
      },
      'Trying to acknowledge deleted record'
    );
    assert.equal(ackAfterDelete.ok, false, 'Guardian invite for deleted record must not be acknowledgeable');
    assert.equal(ackAfterDelete.reason, 'revoked');

    // Server nextRecordCode must already be AMN-0003 even though only AMN-0001 remains active
    assert.equal(await getNextRecordCodeForUid(uid), 'AMN-0003');
    assert.equal(buildNextRecordCode(['AMN-0001'], 'AMN-0003'), 'AMN-0003');

    // Create a new record while naively re-submitting AMN-0002 (as a stale client would)
    const rec3 = makeRecord('AMN-0002', 1, rec1.blockHash, 'Brand new testimony after deletion');
    const saved3 = await insertEncryptedRecordForUid(uid, email, rec3);
    assert.equal(saved3.chainError, undefined);
    assert.equal(saved3.duplicate, undefined);
    assert.notEqual(
      saved3.recordCode,
      'AMN-0002',
      'Server must never reuse the deleted record code AMN-0002'
    );
    assert.equal(saved3.recordCode, 'AMN-0003', 'Server must assign the next monotonic record code AMN-0003');

    // New record must not inherit deleted AMN-0002 timeline events or guardian attestations
    const newTimeline = await listTimelineEventsForUid(uid, saved3.recordCode);
    assert.equal(newTimeline.length, 2, 'New record should only have its own create + seal timeline events');
    assert.ok(
      newTimeline.every((ev) => ev.recordCode === 'AMN-0003'),
      'Timeline events for the new record must only belong to AMN-0003'
    );

    const newAttestations = await listAttestationsForUid(uid, saved3.recordCode);
    assert.equal(
      newAttestations.length,
      0,
      'New record must not inherit guardian attestations from deleted AMN-0002'
    );

    // Next code after creating AMN-0003 must be AMN-0004
    assert.equal(await getNextRecordCodeForUid(uid), 'AMN-0004');

    // HTTP POST /api/sync/records must report the server-assigned record code and reassigned mapping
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
      ({
        uid,
        email,
        email_verified: true,
      }) as Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;

    try {
      const rec4 = makeRecord('AMN-0002', 2, rec3.blockHash, 'Offline record with retired code AMN-0002');
      const syncPayload = {
        records: [
          {
            id: rec4.recordCode,
            category: rec4.category,
            title: rec4.payload.title,
            district: rec4.payload.district,
            custodianInitials: rec4.payload.custodianInitials,
            summary: rec4.payload.summary,
            salt: rec4.payload.salt,
            commitmentHash: rec4.commitmentHash,
            sealedCommitmentHash: rec4.sealedCommitmentHash,
            previousBlockHash: rec4.previousBlockHash,
            blockHash: rec4.blockHash,
            sealedBlockHash: rec4.sealedBlockHash,
            guardianThreshold: rec4.guardianThreshold,
            guardianTotal: rec4.guardianTotal,
            sealedAt: rec4.sealedAtMs,
          },
        ],
      };
      const syncRes = await fetch(`${baseUrl}/api/sync/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer a.b.c',
        },
        body: JSON.stringify(syncPayload),
      });
      assert.equal(syncRes.status, 200);
      const syncBody = (await syncRes.json()) as {
        synced: string[];
        reassigned?: Array<{ clientRecordCode: string; recordCode: string }>;
        skipped: string[];
        conflicts: Array<{ recordCode: string; reason: string }>;
        nextRecordCode?: string;
      };
      assert.deepEqual(syncBody.synced, ['AMN-0004']);
      assert.deepEqual(syncBody.reassigned, [
        { clientRecordCode: 'AMN-0002', recordCode: 'AMN-0004' },
      ]);
      assert.equal(syncBody.nextRecordCode, 'AMN-0005');

      // Retrying the exact same offline upload after renumbering must be idempotent (no false conflict)
      const retryRes = await fetch(`${baseUrl}/api/sync/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer a.b.c',
        },
        body: JSON.stringify(syncPayload),
      });
      assert.equal(retryRes.status, 200);
      const retryBody = (await retryRes.json()) as {
        synced: string[];
        reassigned?: Array<{ clientRecordCode: string; recordCode: string }>;
        skipped: string[];
        conflicts: Array<{ recordCode: string; reason: string }>;
      };
      assert.deepEqual(retryBody.synced, []);
      assert.deepEqual(retryBody.skipped, ['AMN-0004']);
      assert.deepEqual(retryBody.reassigned, [
        { clientRecordCode: 'AMN-0002', recordCode: 'AMN-0004' },
      ]);
      assert.deepEqual(retryBody.conflicts, []);
    } finally {
      (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = origVerifyIdToken;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

