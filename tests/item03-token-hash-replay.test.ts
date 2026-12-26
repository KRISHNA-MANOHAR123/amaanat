

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { createApiApp } from '../server.ts';
import { closeDbPool, db } from '../src/db/index.ts';
import { guardianAttestations, qrProofTokens, users } from '../src/db/schema.ts';
import {
  acknowledgeAttestationByInviteToken,
  createGuardianAttestationForUid,
  createQrProofTokenForUid,
  deleteAllUserDataForUid,
  getPublicQrProofByToken,
  insertEncryptedRecordForUid,
  revokeQrProofTokenForUid,
} from '../src/db/users.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';
import {
  buildMerkleProofServer,
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
} from '../src/lib/server-crypto.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { isValidPublicToken } from '../src/lib/validation.ts';

const TEST_UID = `item03-tok-${crypto.randomBytes(6).toString('hex')}`;
const TEST_EMAIL = `${TEST_UID}@example.test`;

function makeRecord(recordCode: string, index: number, prevHash: string, summary: string) {
  const sealedAt = 1750000000000 + index * 1000;
  const payload = {
    title: `Record ${recordCode}`,
    district: 'Token District',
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

describe('Item 3: Hashed tokens cannot be replayed from DB dumps and legacy raw rows migrate cleanly', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    process.env.DATA_ENCRYPTION_KEY = 'b'.repeat(64);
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
    await deleteAllUserDataForUid(TEST_UID);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDbPool();
  });

  it('rejects 64-hex DB hash replayed as QR or guardian token while accepting real 32-hex tokens', async () => {
    const rec0 = makeRecord('AMN-TOK3-0001', 0, GENESIS_PREV_HASH, 'Token replay test');
    await insertEncryptedRecordForUid(TEST_UID, TEST_EMAIL, rec0);

    const proof = buildMerkleProofServer([rec0.commitmentHash], 0)!;
    const createdQr = await createQrProofTokenForUid(TEST_UID, TEST_EMAIL, {
      recordCode: rec0.recordCode,
      commitmentHash: rec0.commitmentHash,
      merkleRoot: proof.rootHash,
      merkleSteps: proof.steps,
      sealedAtMs: rec0.sealedAtMs,
    });

    const [dbQr] = await db
      .select({ publicToken: qrProofTokens.publicToken })
      .from(qrProofTokens)
      .where(eq(qrProofTokens.id, createdQr.id));
    const storedQrHash = dbQr.publicToken;
    assert.equal(storedQrHash.length, 64);

    // Format validator must reject 64-hex hashes (only exact 32-hex raw tokens allowed)
    assert.equal(isValidPublicToken(createdQr.publicToken), true);
    assert.equal(isValidPublicToken(storedQrHash), false, '64-hex hash must fail isValidPublicToken');

    // Replaying stored hash directly into DB lookups and HTTP routes MUST fail
    assert.equal(await getPublicQrProofByToken(storedQrHash), null, 'DB hash must not resolve QR proof');
    assert.equal(
      await revokeQrProofTokenForUid(TEST_UID, storedQrHash),
      false,
      'DB hash must not revoke QR proof'
    );
    const replayQrHttp = await fetch(`${baseUrl}/api/public/verify/${storedQrHash}`);
    assert.ok(
      replayQrHttp.status === 400 || replayQrHttp.status === 404,
      `Replaying QR hash over HTTP must return 400/404, got ${replayQrHttp.status}`
    );

    // Real 32-hex token still works
    const validQrHttp = await fetch(`${baseUrl}/api/public/verify/${createdQr.publicToken}`);
    assert.equal(validQrHttp.status, 200);
    const validQrBody = (await validQrHttp.json()) as { verificationStatus: string };
    assert.equal(validQrBody.verificationStatus, 'VERIFIED');

    // Guardian invite token hash replay test
    const inv = await createGuardianAttestationForUid(TEST_UID, TEST_EMAIL, {
      recordCode: rec0.recordCode,
      commitmentHash: rec0.commitmentHash,
      guardianLabel: 'Witness Hash Replay',
      guardianRole: 'Teacher',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv.row);
    const [dbAtt] = await db
      .select({ inviteToken: guardianAttestations.inviteToken })
      .from(guardianAttestations)
      .where(eq(guardianAttestations.id, inv.row.id));
    const storedInvHash = dbAtt.inviteToken;
    assert.equal(storedInvHash.length, 64);

    const guardianActor = {
      uid: `guardian-${crypto.randomBytes(4).toString('hex')}`,
      email: 'guardian-item03@example.test',
      emailVerified: true,
    };
    const replayInv = await acknowledgeAttestationByInviteToken(
      storedInvHash,
      guardianActor,
      'Replay attempt'
    );
    assert.equal(replayInv.ok, false, 'Replaying stored invite hash must fail');
    assert.equal(replayInv.reason, 'not_found');

    const unauthInvHttp = await fetch(
      `${baseUrl}/api/public/attestations/${storedInvHash}/acknowledge`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Amaanat-Client',
        },
        body: JSON.stringify({ note: 'Unauth replay' }),
      }
    );
    assert.equal(unauthInvHttp.status, 401, 'Unauthenticated invite acknowledgement must return 401');

    const origVerifyIdToken = adminAuth.verifyIdToken.bind(adminAuth);
    (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = async () =>
      ({
        uid: guardianActor.uid,
        email: guardianActor.email,
        email_verified: true,
      }) as Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
    try {
      const replayInvHttp = await fetch(
        `${baseUrl}/api/public/attestations/${storedInvHash}/acknowledge`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer a.b.c',
          },
          body: JSON.stringify({ note: 'Replay' }),
        }
      );
      assert.equal(replayInvHttp.status, 400, 'Authenticated replay of 64-hex DB hash must return 400');
    } finally {
      (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = origVerifyIdToken;
    }

    // Real 32-hex invite token still works for an independent verified guardian
    const realInv = await acknowledgeAttestationByInviteToken(
      inv.row.inviteToken,
      guardianActor,
      'Legitimate ack'
    );
    assert.equal(realInv.ok, true);
  });

  it('migrates legacy 32-hex raw tokens in-place so old links keep working without raw fallback', async () => {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.uid, TEST_UID));
    assert.ok(u);

    const legacyRawQr = crypto.randomBytes(16).toString('hex');
    const legacyRawInv = crypto.randomBytes(16).toString('hex');
    const fakeCommitment = 'c'.repeat(64);
    const proof = buildMerkleProofServer([fakeCommitment], 0)!;

    await db.insert(qrProofTokens).values({
      publicToken: legacyRawQr,
      userId: u.id,
      recordCode: 'AMN-TOK3-0001',
      commitmentHash: fakeCommitment,
      merkleRoot: proof.rootHash,
      merkleStepsJson: JSON.stringify(proof.steps),
      merkleVersion: 2,
      sealedAtMs: String(1750000000000),
      revoked: false,
    });

    await db.insert(guardianAttestations).values({
      inviteToken: legacyRawInv,
      userId: u.id,
      recordCode: 'AMN-TOK3-0001',
      commitmentHash: fakeCommitment,
      guardianLabel: 'Legacy Witness',
      guardianRole: 'Community Witness',
      status: 'pending',
      source: 'verified',
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    // Run the exact one-time migration SQL from drizzle/0001_hash_legacy_tokens.sql
    await db.execute(sql`
      UPDATE qr_proof_tokens
      SET public_token = encode(sha256(convert_to(lower(public_token), 'UTF8')), 'hex')
      WHERE length(public_token) = 32 AND public_token ~ '^[0-9a-fA-F]{32}$'
    `);
    await db.execute(sql`
      UPDATE guardian_attestations
      SET invite_token = encode(sha256(convert_to(lower(invite_token), 'UTF8')), 'hex')
      WHERE length(invite_token) = 32 AND invite_token ~ '^[0-9a-fA-F]{32}$'
    `);

    const resolvedQr = await getPublicQrProofByToken(legacyRawQr);
    assert.ok(resolvedQr, 'Migrated legacy QR link must resolve using original 32-hex token');
    assert.equal(resolvedQr?.publicToken.length, 64);

    const resolvedInv = await acknowledgeAttestationByInviteToken(
      legacyRawInv,
      {
        uid: `legacy-guardian-${crypto.randomBytes(4).toString('hex')}`,
        email: 'legacy-guardian@example.test',
        emailVerified: true,
      },
      'Legacy ack ok'
    );
    assert.equal(resolvedInv.ok, true, 'Migrated legacy guardian invite must work with original 32-hex token');
  });
});

