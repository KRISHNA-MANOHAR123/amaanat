

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { closeDbPool } from '../src/db/index.ts';
import {
  deleteAllUserDataForUid,
  deleteRecordForUid,
  insertEncryptedRecordForUid,
  listEncryptedRecordsForUid,
} from '../src/db/users.ts';
import {
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';

const TEST_UID = `item04-del-${crypto.randomBytes(6).toString('hex')}`;
const TEST_EMAIL = `${TEST_UID}@example.test`;

function makeRecord(recordCode: string, index: number, prevHash: string, summary: string) {
  const sealedAt = 1750000000000 + index * 1000;
  const payload = {
    title: `Record ${recordCode}`,
    district: 'Chain District',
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

describe('Item 4: Mid-chain delete protection keeps cloud hash chain contiguous', () => {
  before(async () => {
    process.env.DATA_ENCRYPTION_KEY = 'c'.repeat(64);
    await deleteAllUserDataForUid(TEST_UID);
  });

  after(async () => {
    await deleteAllUserDataForUid(TEST_UID);
    await closeDbPool();
  });

  it('rejects deleting non-head verified records, allows deleting chain head, and lets next seal continue cleanly', async () => {
    const rec0 = makeRecord('AMN-DEL-0001', 0, GENESIS_PREV_HASH, 'Genesis block');
    const rec1 = makeRecord('AMN-DEL-0002', 1, rec0.blockHash, 'Middle block');
    const rec2 = makeRecord('AMN-DEL-0003', 2, rec1.blockHash, 'Head block');

    assert.ok((await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec0)).id > 0);
    assert.ok((await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec1)).id > 0);
    assert.ok((await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec2)).id > 0);

    // Deleting a middle verified record must be refused
    const midRes = await deleteRecordForUid(TEST_UID, rec1.recordCode);
    assert.equal(
      typeof midRes === 'object' && midRes !== null && 'deleted' in midRes ? midRes.deleted : midRes,
      false,
      'Deleting a middle verified record must be rejected'
    );
    assert.equal(
      typeof midRes === 'object' && midRes !== null && 'reason' in midRes ? midRes.reason : undefined,
      'not_chain_head',
      'Refusal must return distinct not_chain_head reason'
    );

    // Deleting genesis while later blocks exist must also be refused
    const genRes = await deleteRecordForUid(TEST_UID, rec0.recordCode);
    assert.equal(
      typeof genRes === 'object' && genRes !== null && 'reason' in genRes ? genRes.reason : undefined,
      'not_chain_head'
    );

    // Deleting the chain head must succeed
    const headRes = await deleteRecordForUid(TEST_UID, rec2.recordCode);
    assert.equal(
      typeof headRes === 'object' && headRes !== null && 'deleted' in headRes ? headRes.deleted : headRes,
      true,
      'Deleting the chain head must succeed'
    );

    // Sealing a new block linked to rec1 (now head) must succeed at index 2
    const rec3 = makeRecord('AMN-DEL-0004', 2, rec1.blockHash, 'Replacement head block');
    const ins3 = await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec3);
    assert.ok(ins3.id > 0 && !ins3.chainError, `Next seal after head delete must succeed: ${ins3.chainError ?? ''}`);
    assert.equal(ins3.chainIndex, 2);

    // Chain indices must remain contiguous 0, 1, 2
    const stored = await listEncryptedRecordsForUid(TEST_UID);
    const indices = stored
      .map((r) => r.chainIndex)
      .filter((n): n is number => typeof n === 'number')
      .sort((a, b) => a - b);
    assert.deepEqual(indices, [0, 1, 2]);
  });
});

