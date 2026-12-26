

/**
 * Item 8 regression test — Option A (keep blockHash formula unchanged for offline pre-sealing,
 * enforce ±5 min server clock window on online POST/PUT, allow past / reject future on offline sync,
 * return server receipt createdAt, and explicitly label sealedAt as client-reported).
 */

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { AddressInfo } from 'node:net';
import {
  buildMerkleProofServer,
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';
import {
  createQrProofTokenForUid,
  deleteAllUserDataForUid,
  insertEncryptedRecordForUid,
  listEncryptedRecordsForUid,
  updateEncryptedRecordForUid,
} from '../src/db/users.ts';
import { closeDbPool } from '../src/db/index.ts';
import { createApiApp } from '../server.ts';

function makeRecord(
  recordCode: string,
  index: number,
  previousBlockHash: string,
  sealedAtMs: number,
  summary = 'Timestamp verification testimony'
) {
  const category = 'Sample Household Record';
  const title = `Record ${recordCode}`;
  const district = 'Pune';
  const salt = crypto.randomBytes(16).toString('hex');
  const commitmentHash = computeCanonicalCommitmentServer({
    category,
    title,
    district,
    summary,
    salt,
  });
  const blockHash = computeBlockHashServer(index, previousBlockHash, commitmentHash, sealedAtMs);
  return {
    recordCode,
    category,
    payload: {
      title,
      district,
      custodianInitials: 'AS',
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
    sealedAtMs,
  };
}

describe('Item 8: sealedAt server clock bounds, offline sync past-time support, and client-reported labeling', () => {
  const uid = `item08-uid-${crypto.randomBytes(6).toString('hex')}`;
  const email = `${uid}@example.test`;

  after(async () => {
    await deleteAllUserDataForUid(uid);
    await closeDbPool();
  });

  it('rejects backdated and future sealedAt on online create/update, allows past on offline sync, and labels sealedAt as client_reported with serverReceivedAt', async () => {
    const now = Date.now();
    const tenMinAgo = now - 10 * 60 * 1000;
    const tenMinAhead = now + 10 * 60 * 1000;
    const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;

    // 1. Online POST with backdated sealedAt (> 5 min past) must be rejected
    const backdatedOnline = makeRecord('AMN-0001', 0, GENESIS_PREV_HASH, tenMinAgo);
    const resBackdated = await insertEncryptedRecordForUid(uid, email, {
      ...backdatedOnline,
      enforceOnlineClockWindow: true,
    } as Parameters<typeof insertEncryptedRecordForUid>[2]);
    assert.ok(resBackdated.chainError, 'Online insert with backdated sealedAt must be rejected');

    // 2. Online POST with future sealedAt (> 5 min ahead) must be rejected
    const futureOnline = makeRecord('AMN-0001', 0, GENESIS_PREV_HASH, tenMinAhead);
    const resFuture = await insertEncryptedRecordForUid(uid, email, {
      ...futureOnline,
      enforceOnlineClockWindow: true,
    } as Parameters<typeof insertEncryptedRecordForUid>[2]);
    assert.ok(resFuture.chainError, 'Online insert with future sealedAt must be rejected');

    // 3. Offline sync with future sealedAt must STILL be rejected
    const futureOffline = makeRecord('AMN-0001', 0, GENESIS_PREV_HASH, tenMinAhead);
    const resFutureOffline = await insertEncryptedRecordForUid(uid, email, {
      ...futureOffline,
      fromOfflineSync: true,
    });
    assert.ok(resFutureOffline.chainError, 'Offline sync with future sealedAt must be rejected');

    // 4. Offline sync with past sealedAt (2 days ago) must succeed (preserving offline pre-sealing & blockHash)
    const pastOffline = makeRecord('AMN-0001', 0, GENESIS_PREV_HASH, twoDaysAgo);
    const savedOffline = await insertEncryptedRecordForUid(uid, email, {
      ...pastOffline,
      fromOfflineSync: true,
    });
    assert.equal(savedOffline.chainError, undefined, 'Offline sync with past sealedAt must succeed');
    assert.equal(savedOffline.recordCode, 'AMN-0001');

    // 5. Online POST within ±5 minutes must succeed and return serverReceivedAt + timestampAuthority
    const currentOnline = makeRecord('AMN-0002', 1, pastOffline.blockHash, now - 30_000);
    const savedOnline = (await insertEncryptedRecordForUid(uid, email, {
      ...currentOnline,
      enforceOnlineClockWindow: true,
    } as Parameters<typeof insertEncryptedRecordForUid>[2])) as Awaited<
      ReturnType<typeof insertEncryptedRecordForUid>
    > & {
      serverReceivedAt?: string;
      timestampAuthority?: string;
    };
    assert.equal(savedOnline.chainError, undefined, 'Online insert within ±5 min must succeed');
    assert.ok(savedOnline.serverReceivedAt, 'Online insert should return serverReceivedAt');
    assert.equal(savedOnline.timestampAuthority, 'client_reported');

    // 6. Online PUT on chain head with backdated sealedAt must be rejected
    const badUpdate = makeRecord('AMN-0002', 1, pastOffline.blockHash, tenMinAgo, 'Edited summary');
    const updRes = await updateEncryptedRecordForUid(uid, 'AMN-0002', {
      ...badUpdate,
      enforceOnlineClockWindow: true,
    } as Parameters<typeof updateEncryptedRecordForUid>[2]);
    assert.ok(updRes && 'chainError' in updRes && updRes.chainError, 'Online PUT with backdated sealedAt must be rejected');

    // 7. listEncryptedRecordsForUid returns serverReceivedAt and timestampAuthority='client_reported'
    const listed = (await listEncryptedRecordsForUid(uid)) as Array<
      Record<string, unknown>
    >;
    assert.equal(listed.length, 2);
    for (const item of listed) {
      assert.equal(item.timestampAuthority, 'client_reported');
      assert.equal(typeof item.serverReceivedAt, 'string');
      assert.ok(!Number.isNaN(Date.parse(item.serverReceivedAt as string)));
    }

    // 8. Public QR verification endpoint exposes sealedAtSource='client_reported' and serverReceivedAt
    const proof = buildMerkleProofServer(
      [pastOffline.commitmentHash, currentOnline.commitmentHash],
      1
    );
    assert.ok(proof);
    const qr = await createQrProofTokenForUid(uid, email, {
      recordCode: 'AMN-0002',
      commitmentHash: currentOnline.commitmentHash,
      merkleRoot: proof!.rootHash,
      merkleSteps: proof!.steps,
      sealedAtMs: currentOnline.sealedAtMs,
    });

    const app = createApiApp({ checkRootAnchoredOnChain: async () => false });
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/public/verify/${qr.publicToken}`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.verificationStatus, 'VERIFIED');
      assert.equal(body.sealedAtSource, 'client_reported');
      assert.equal(typeof body.serverReceivedAt, 'string');
      assert.ok(!Number.isNaN(Date.parse(body.serverReceivedAt as string)));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

