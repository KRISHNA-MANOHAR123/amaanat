

/**
 * Item 9 regression tests — One test per hardening fix:
 * 1. isAdminIdentity requires email_verified === true (not merely !== false) for ADMIN_EMAILS.
 * 2. listEncryptedRecordsWithStatsForUid logs PII-free error code and returns unreadableCount on corrupt rows.
 * 3. Lazy envelope upgrade uses conditional UPDATE on (version, updatedAt) so concurrent writes are never clobbered.
 * 4. needsEnvelopeUpgrade compares against the actual active key ID ('dev' in dev-ephemeral mode).
 * 5. getOrCreateUser never overwrites a stored non-empty email with an empty string.
 * 6. revokeAttestationForUid only revokes 'pending' invites (never overwrites 'acknowledged') and appends a timeline event.
 */

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, and } from 'drizzle-orm';
import { isAdminIdentity } from '../src/middleware/auth.ts';
import {
  buildRecordAad,
  decryptAtRest,
  encryptAtRest,
  needsEnvelopeUpgrade,
  resetDevKeyForTests,
} from '../src/lib/encryption.ts';
import {
  acknowledgeAttestationByInviteToken,
  createGuardianAttestationForUid,
  deleteAllUserDataForUid,
  getOrCreateUser,
  insertEncryptedRecordForUid,
  listAttestationsForUid,
  listEncryptedRecordsForUid,
  listTimelineEventsForUid,
  revokeAttestationForUid,
} from '../src/db/users.ts';
import { db, closeDbPool } from '../src/db/index.ts';
import { users, witnessRecords } from '../src/db/schema.ts';
import {
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';

function makeRecord(recordCode: string, index: number, previousBlockHash: string, summary: string) {
  const category = 'Sample Household Record';
  const title = `Record ${recordCode}`;
  const district = 'Jaipur';
  const salt = crypto.randomBytes(16).toString('hex');
  const sealedAtMs = Date.now() - 1000 + index;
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
      custodianInitials: 'KM',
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

describe('Item 9: Auth, crypto, concurrency, user upsert, and attestation revocation hardening', () => {
  const uid = `item09-uid-${crypto.randomBytes(6).toString('hex')}`;
  const email = `${uid}@example.test`;

  after(async () => {
    await deleteAllUserDataForUid(uid);
    await closeDbPool();
  });

  it('1. isAdminIdentity rejects ADMIN_EMAILS tokens when email_verified is undefined (requires strict true)', () => {
    const envWithAdmin = { ADMIN_EMAILS: 'ops@example.com' };
    const missingVerifiedClaim = {
      uid: 'u-unverified-missing',
      email: 'ops@example.com',
    } as unknown as DecodedIdToken;
    assert.equal(
      isAdminIdentity(missingVerifiedClaim, envWithAdmin),
      false,
      'ADMIN_EMAILS must require email_verified === true'
    );
  });

  it('2. listEncryptedRecordsWithStatsForUid reports unreadableCount and logs PII-free code on corrupt ciphertext', async () => {
    const rec0 = makeRecord('AMN-0001', 0, GENESIS_PREV_HASH, 'Healthy record');
    const saved = await insertEncryptedRecordForUid(uid, email, rec0);
    assert.equal(saved.chainError, undefined);

    const rec1 = makeRecord('AMN-0002', 1, rec0.blockHash, 'Corrupted record');
    const saved1 = await insertEncryptedRecordForUid(uid, email, rec1);
    assert.equal(saved1.chainError, undefined);

    // Corrupt AMN-0002 ciphertext in DB
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    await db
      .update(witnessRecords)
      .set({ encryptedPayload: 'v3:k1:invalid:invalid:invalid' })
      .where(and(eq(witnessRecords.userId, u.id), eq(witnessRecords.recordCode, 'AMN-0002')));

    const mod = (await import('../src/db/users.ts')) as Record<string, unknown>;
    assert.equal(
      typeof mod.listEncryptedRecordsWithStatsForUid,
      'function',
      'listEncryptedRecordsWithStatsForUid must be exported to expose unreadableCount'
    );
    const listWithStats = mod.listEncryptedRecordsWithStatsForUid as (
      u: string
    ) => Promise<{ records: unknown[]; unreadableCount: number }>;

    const errLogs: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      errLogs.push(args.map(String).join(' '));
    };
    try {
      const result = await listWithStats(uid);
      assert.equal(result.records.length, 1);
      assert.equal(result.unreadableCount, 1);
      assert.ok(
        errLogs.some((line) => line.includes('RECORD_DECRYPT_FAILED')),
        'Must log PII-free error code RECORD_DECRYPT_FAILED'
      );
      assert.ok(
        errLogs.every((line) => !line.includes(uid) && !line.includes(email)),
        'Error log must not leak PII (uid or email)'
      );
    } finally {
      console.error = origError;
    }
  });

  it('3. lazy envelope upgrade uses optimistic version/updatedAt predicate so concurrent writes are not clobbered', async () => {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    // Encrypt AMN-0001 as legacy v2 (no AAD) so lazy upgrade is eligible
    const v2Payload = encryptAtRest({
      title: 'Old Title',
      district: 'Jaipur',
      custodianInitials: 'KM',
      summary: 'Old Summary',
      salt: 'a'.repeat(32),
    });
    const staleUpdatedAt = new Date(Date.now() - 60_000);
    await db
      .update(witnessRecords)
      .set({ encryptedPayload: v2Payload, version: 1, updatedAt: staleUpdatedAt })
      .where(and(eq(witnessRecords.userId, u.id), eq(witnessRecords.recordCode, 'AMN-0001')));

    // Verify helper for conditional upgrade rejects when version/updatedAt moved on concurrently
    const mod = (await import('../src/db/users.ts')) as Record<string, unknown>;
    assert.equal(
      typeof mod.upgradeRecordEnvelopeIfUnchanged,
      'function',
      'upgradeRecordEnvelopeIfUnchanged helper must exist for optimistic conditional lazy upgrade'
    );
    const upgradeFn = mod.upgradeRecordEnvelopeIfUnchanged as (params: {
      rowId: number;
      expectedVersion: number;
      expectedUpdatedAt: Date | null;
      upgradedPayload: string;
    }) => Promise<boolean>;

    const [row] = await db
      .select({ id: witnessRecords.id, version: witnessRecords.version, updatedAt: witnessRecords.updatedAt })
      .from(witnessRecords)
      .where(and(eq(witnessRecords.userId, u.id), eq(witnessRecords.recordCode, 'AMN-0001')));

    // Simulate a concurrent writer bumping version to 2 with newer ciphertext
    const concurrentCipher = encryptAtRest(
      {
        title: 'Concurrent Winner',
        district: 'Jaipur',
        custodianInitials: 'KM',
        summary: 'Concurrent update must survive',
        salt: 'b'.repeat(32),
      },
      buildRecordAad(u.id, 'AMN-0001')
    );
    await db
      .update(witnessRecords)
      .set({ encryptedPayload: concurrentCipher, version: 2, updatedAt: new Date() })
      .where(eq(witnessRecords.id, row.id));

    // Stale lazy upgrade with old version=1 must NOT overwrite version=2
    const staleUpgradeCipher = encryptAtRest(
      {
        title: 'Stale Loser',
        district: 'Jaipur',
        custodianInitials: 'KM',
        summary: 'Should not overwrite',
        salt: 'a'.repeat(32),
      },
      buildRecordAad(u.id, 'AMN-0001')
    );
    const applied = await upgradeFn({
      rowId: row.id,
      expectedVersion: row.version,
      expectedUpdatedAt: row.updatedAt,
      upgradedPayload: staleUpgradeCipher,
    });
    assert.equal(applied, false, 'Stale lazy upgrade must not apply after concurrent version change');

    const [afterRow] = await db
      .select({ encryptedPayload: witnessRecords.encryptedPayload })
      .from(witnessRecords)
      .where(eq(witnessRecords.id, row.id));
    const decoded = decryptAtRest<{ title: string }>(
      afterRow.encryptedPayload,
      buildRecordAad(u.id, 'AMN-0001')
    );
    assert.equal(decoded?.title, 'Concurrent Winner', 'Concurrent write must remain intact');

    // Keep listEncryptedRecordsForUid sanity check
    const listed = await listEncryptedRecordsForUid(uid);
    assert.equal(listed.length, 1);
  });

  it('4. needsEnvelopeUpgrade compares against active key ID (dev) in dev-ephemeral mode', () => {
    const prevKey = process.env['DATA_ENCRYPTION_KEY'];
    const prevKeyId = process.env['DATA_ENCRYPTION_KEY_ID'];
    const prevNodeEnv = process.env['NODE_ENV'];
    try {
      delete process.env['DATA_ENCRYPTION_KEY'];
      process.env['DATA_ENCRYPTION_KEY_ID'] = 'k1';
      process.env['NODE_ENV'] = 'test';
      resetDevKeyForTests();

      const aad = buildRecordAad(1, 'AMN-0001');
      const devPacked = encryptAtRest({ hello: 'world' }, aad);
      assert.ok(devPacked.startsWith('v3:dev:'), 'Dev-ephemeral encryption uses keyId "dev"');
      assert.equal(
        needsEnvelopeUpgrade(devPacked, true),
        false,
        'needsEnvelopeUpgrade must return false for freshly encrypted v3:dev envelope in dev-ephemeral mode'
      );
    } finally {
      if (prevKey !== undefined) process.env['DATA_ENCRYPTION_KEY'] = prevKey;
      else delete process.env['DATA_ENCRYPTION_KEY'];
      if (prevKeyId !== undefined) process.env['DATA_ENCRYPTION_KEY_ID'] = prevKeyId;
      else delete process.env['DATA_ENCRYPTION_KEY_ID'];
      if (prevNodeEnv !== undefined) process.env['NODE_ENV'] = prevNodeEnv;
      else delete process.env['NODE_ENV'];
      resetDevKeyForTests();
    }
  });

  it('5. getOrCreateUser preserves existing stored email when subsequently called with an empty string', async () => {
    const created = await getOrCreateUser(uid, email);
    assert.equal(created.email, email);

    const updatedWithEmpty = await getOrCreateUser(uid, '');
    assert.equal(
      updatedWithEmpty.email,
      email,
      'getOrCreateUser must not overwrite a stored email with an empty string'
    );
  });

  it('6. revokeAttestationForUid only revokes pending invites, never overwrites acknowledged, and appends a timeline event', async () => {
    const commitment = 'c'.repeat(64);
    const pendingInv = await createGuardianAttestationForUid(uid, email, {
      recordCode: 'AMN-0001',
      commitmentHash: commitment,
      guardianLabel: 'Pending Witness',
      guardianRole: 'Teacher',
      expiresInDays: 7,
      source: 'verified',
    });
    const ackedInv = await createGuardianAttestationForUid(uid, email, {
      recordCode: 'AMN-0001',
      commitmentHash: commitment,
      guardianLabel: 'Acknowledged Witness',
      guardianRole: 'Community Witness',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(pendingInv.row && ackedInv.row);

    const ackResult = await acknowledgeAttestationByInviteToken(
      ackedInv.row!.inviteToken,
      {
        uid: `guardian-${crypto.randomBytes(4).toString('hex')}`,
        email: 'guardian-item09@example.test',
        emailVerified: true,
      },
      'Confirmed in person'
    );
    assert.equal(ackResult.ok, true);

    // Attempting to revoke an already-acknowledged attestation must fail and keep status='acknowledged'
    const revokeAcked = await revokeAttestationForUid(uid, ackedInv.row!.id);
    assert.equal(revokeAcked, false, 'Must not revoke an already-acknowledged attestation');

    // Revoking a pending invite must succeed and append a timeline event
    const revokePending = await revokeAttestationForUid(uid, pendingInv.row!.id);
    assert.equal(revokePending, true, 'Must revoke a pending invitation');

    const allAtts = await listAttestationsForUid(uid, 'AMN-0001');
    const ackedAfter = allAtts.find((a) => a.id === ackedInv.row!.id);
    const pendingAfter = allAtts.find((a) => a.id === pendingInv.row!.id);
    assert.equal(ackedAfter?.status, 'acknowledged', 'Acknowledged attestation status must stay acknowledged');
    assert.equal(pendingAfter?.status, 'revoked', 'Pending attestation status must transition to revoked');

    const timeline = await listTimelineEventsForUid(uid, 'AMN-0001');
    assert.ok(
      timeline.some(
        (ev) =>
          ev.eventType === 'guardian_invitation_revoked' &&
          ev.detail.includes('Pending Witness')
      ),
      'Revoking a pending invitation must append a guardian_invitation_revoked timeline event'
    );
  });
});

