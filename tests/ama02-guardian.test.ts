

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, describe, it } from 'node:test';
import http from 'node:http';
import { createApiApp } from '../server.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';
import { closeDbPool } from '../src/db/index.ts';
import {
  acknowledgeAttestationByInviteToken,
  acknowledgeAttestationForUid,
  createGuardianAttestationForUid,
  deleteAllUserDataForUid,
  listTimelineEventsForUid,
  revokeAttestationForUid,
} from '../src/db/users.ts';

describe('AMA-02 & AMA-16: Guardian self-approval block and atomic invite token acknowledgement', () => {
  const testUid = `ama02_test_${crypto.randomBytes(6).toString('hex')}`;
  const testEmail = `${testUid}@example.test`;
  const guardianActor = {
    uid: `guardian_${crypto.randomBytes(4).toString('hex')}`,
    email: 'independent.guardian@example.test',
    emailVerified: true,
  };
  const commitHash = 'a'.repeat(64);

  after(async () => {
    await deleteAllUserDataForUid(testUid);
    await closeDbPool();
  });

  it('blocks record owner from self-approving a non-simulated guardian invitation', async () => {
    const created = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2001',
      commitmentHash: commitHash,
      guardianLabel: 'Dr. R. Nair',
      guardianRole: 'Administrator',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(created.row);

    const selfApprove = await acknowledgeAttestationForUid(
      testUid,
      created.row!.id,
      'Owner trying to forge guardian approval'
    );
    assert.equal(selfApprove.ok, false, 'Owner must NOT be able to self-approve a real guardian');
    assert.equal(
      (selfApprove as { reason?: string }).reason,
      'owner_self_approval_forbidden'
    );
  });

  it('allows owner demo acknowledgement ONLY for simulated invitations and tags timeline as simulated', async () => {
    const sim = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2001',
      commitmentHash: commitHash,
      guardianLabel: 'Demo Teacher',
      guardianRole: 'Teacher',
      expiresInDays: 7,
      source: 'simulated',
    });
    assert.ok(sim.row);

    const ack = await acknowledgeAttestationForUid(testUid, sim.row!.id, 'Demo run');
    assert.equal(ack.ok, true);
    assert.equal(ack.row?.source, 'simulated');

    const events = await listTimelineEventsForUid(testUid, 'AMN-2001');
    const ackEvent = events.find((e) => e.eventType === 'guardian_acknowledgement_received');
    assert.ok(ackEvent);
    assert.equal(ackEvent.source, 'simulated');
  });

  it('allows invite-token acknowledgement once, rejects reused/revoked/expired, and serializes concurrent submissions', async () => {
    // 1. Single-use token + reuse rejection
    const inv1 = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2002',
      commitmentHash: commitHash,
      guardianLabel: 'M. Sharma',
      guardianRole: 'Teacher',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv1.row);
    const token1 = inv1.row!.inviteToken;

    const first = await acknowledgeAttestationByInviteToken(token1, guardianActor, 'Reviewed inventory');
    assert.equal(first.ok, true);
    assert.equal(first.row?.source, 'verified');
    assert.equal(first.row?.status, 'acknowledged');

    const reuse = await acknowledgeAttestationByInviteToken(token1, guardianActor, 'Replay attempt');
    assert.equal(reuse.ok, false);
    assert.equal(reuse.reason, 'already_acknowledged');

    // 2. Revoked token rejected
    const inv2 = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2002',
      commitmentHash: commitHash,
      guardianLabel: 'S. Verma',
      guardianRole: 'Lab Assistant',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv2.row);
    await revokeAttestationForUid(testUid, inv2.row!.id);
    const revokedRes = await acknowledgeAttestationByInviteToken(inv2.row!.inviteToken, guardianActor);
    assert.equal(revokedRes.ok, false);
    assert.equal(revokedRes.reason, 'revoked');

    // 3. Expired token rejected
    const inv3 = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2002',
      commitmentHash: commitHash,
      guardianLabel: 'K. Patel',
      guardianRole: 'Independent Auditor',
      expiresInDays: -1, // already expired
      source: 'verified',
    });
    assert.ok(inv3.row);
    const expiredRes = await acknowledgeAttestationByInviteToken(inv3.row!.inviteToken, guardianActor);
    assert.equal(expiredRes.ok, false);
    assert.equal(expiredRes.reason, 'expired');

    // 4. AMA-16: Concurrent token acknowledgements -> exactly 1 winner, 1 already_acknowledged, 1 timeline event
    const inv4 = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2003',
      commitmentHash: commitHash,
      guardianLabel: 'A. Bose',
      guardianRole: 'Community Witness',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv4.row);
    const token4 = inv4.row!.inviteToken;

    const [c1, c2, c3] = await Promise.all([
      acknowledgeAttestationByInviteToken(token4, guardianActor, 'Concurrent 1'),
      acknowledgeAttestationByInviteToken(token4, guardianActor, 'Concurrent 2'),
      acknowledgeAttestationByInviteToken(token4, guardianActor, 'Concurrent 3'),
    ]);
    const winners = [c1, c2, c3].filter((r) => r.ok);
    const dupes = [c1, c2, c3].filter((r) => !r.ok && r.reason === 'already_acknowledged');
    assert.equal(winners.length, 1, 'Exactly one concurrent token acknowledgement may win');
    assert.equal(dupes.length, 2, 'Concurrent duplicates must be rejected as already_acknowledged');

    const timeline = await listTimelineEventsForUid(testUid, 'AMN-2003');
    const ackEvents = timeline.filter((e) => e.eventType === 'guardian_acknowledgement_received');
    assert.equal(ackEvents.length, 1, 'Must log exactly one timeline event on concurrent token race');
  });

  it('blocks invite-token self-approval by owner UID, same email, or unverified email', async () => {
    const inv = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2004',
      commitmentHash: commitHash,
      guardianLabel: 'Independent Reviewer',
      guardianRole: 'Field Auditor',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv.row);
    const token = inv.row!.inviteToken;

    const unverifiedRes = await acknowledgeAttestationByInviteToken(
      token,
      { uid: 'other-uid-1', email: 'unverified@example.test', emailVerified: false },
      'Unverified attempt'
    );
    assert.equal(unverifiedRes.ok, false);
    assert.equal(unverifiedRes.reason, 'verified_email_required');

    const sameUidRes = await acknowledgeAttestationByInviteToken(
      token,
      { uid: testUid, email: 'different@example.test', emailVerified: true },
      'Owner UID self-approval'
    );
    assert.equal(sameUidRes.ok, false);
    assert.equal(sameUidRes.reason, 'owner_self_approval_forbidden');

    const sameEmailRes = await acknowledgeAttestationByInviteToken(
      token,
      { uid: 'other-uid-2', email: testEmail.toUpperCase(), emailVerified: true },
      'Owner email self-approval'
    );
    assert.equal(sameEmailRes.ok, false);
    assert.equal(sameEmailRes.reason, 'owner_self_approval_forbidden');

    const okRes = await acknowledgeAttestationByInviteToken(
      token,
      guardianActor,
      'Legitimate independent guardian'
    );
    assert.equal(okRes.ok, true);
    assert.equal(okRes.row?.status, 'acknowledged');
  });

  it('HTTP POST /api/public/attestations/:token/acknowledge enforces auth, verified email, and non-owner', async () => {
    const inv = await createGuardianAttestationForUid(testUid, testEmail, {
      recordCode: 'AMN-2005',
      commitmentHash: commitHash,
      guardianLabel: 'HTTP Guardian',
      guardianRole: 'Teacher',
      expiresInDays: 7,
      source: 'verified',
    });
    assert.ok(inv.row);
    const token = inv.row!.inviteToken;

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
    const setMockUser = (decoded: Record<string, unknown>) => {
      (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = async () =>
        decoded as Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
    };

    try {
      // 1. Unauthenticated -> 401
      const unauth = await fetch(`${baseUrl}/api/public/attestations/${token}/acknowledge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Amaanat-Client',
        },
        body: JSON.stringify({ note: 'No auth' }),
      });
      assert.equal(unauth.status, 401);

      // 2. Unverified email -> 403
      setMockUser({ uid: 'other-unv', email: 'unv@example.test', email_verified: false });
      const unverified = await fetch(`${baseUrl}/api/public/attestations/${token}/acknowledge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer a.b.c',
        },
        body: JSON.stringify({ note: 'Unverified' }),
      });
      assert.equal(unverified.status, 403);

      // 3. Owner self-approval -> 403
      setMockUser({ uid: testUid, email: testEmail, email_verified: true });
      const selfAttempt = await fetch(`${baseUrl}/api/public/attestations/${token}/acknowledge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer a.b.c',
        },
        body: JSON.stringify({ note: 'Self' }),
      });
      assert.equal(selfAttempt.status, 403);

      // 4. Independent verified guardian -> 200
      setMockUser({ uid: guardianActor.uid, email: guardianActor.email, email_verified: true });
      const ok = await fetch(`${baseUrl}/api/public/attestations/${token}/acknowledge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer a.b.c',
        },
        body: JSON.stringify({ note: 'Confirmed' }),
      });
      assert.equal(ok.status, 200);
    } finally {
      (adminAuth as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = origVerifyIdToken;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

