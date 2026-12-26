import crypto from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { guardianAttestations, timelineEvents, users } from './schema.ts';
import { type GuardianAttestationRow, isPgUniqueViolation, hashBearerToken } from './shared.ts';
import { getOrCreateUser } from './records.ts';
import { normalizeAttestationRow } from './qr-proofs.ts';

export async function listAttestationsForUid(
  uid: string,
  recordCode?: string
): Promise<GuardianAttestationRow[]> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return [];

    const condition = recordCode
      ? and(
          eq(guardianAttestations.userId, user.id),
          eq(guardianAttestations.recordCode, recordCode)
        )
      : eq(guardianAttestations.userId, user.id);

    const rows = await db
      .select()
      .from(guardianAttestations)
      .where(condition)
      .orderBy(desc(guardianAttestations.createdAt));

    return rows.map((row) => ({
      ...normalizeAttestationRow(row),
      // AMA-14: Never return stored token hashes or raw invite tokens in list responses
      inviteToken: '',
    }));
  } catch (error) {
    console.error('Database list attestations failed.');
    throw new Error('Could not load guardian attestations.', { cause: error });
  }
}

export async function createGuardianAttestationForUid(
  uid: string,
  email: string,
  input: {
    recordCode: string;
    commitmentHash: string;
    guardianLabel: string;
    guardianRole: string;
    guardianContactHint?: string;
    expiresInDays: number;
    source: 'verified' | 'simulated';
  }
): Promise<{ row?: GuardianAttestationRow; duplicate?: boolean }> {
  try {
    const user = await getOrCreateUser(uid, email);
    const inviteToken = crypto.randomBytes(16).toString('hex');
    const inviteTokenHash = hashBearerToken(inviteToken);
    const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);

    const [inserted] = await db
      .insert(guardianAttestations)
      .values({
        inviteToken: inviteTokenHash,
        userId: user.id,
        recordCode: input.recordCode,
        commitmentHash: input.commitmentHash,
        guardianLabel: input.guardianLabel,
        guardianRole: input.guardianRole,
        guardianContactHint: input.guardianContactHint ?? null,
        status: 'pending',
        source: input.source,
        expiresAt,
      })
      .returning();

    // Return raw inviteToken ONCE on creation so the owner can share the link; DB holds only SHA-256 hash
    return {
      row: {
        ...normalizeAttestationRow(inserted),
        inviteToken,
      },
    };
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { duplicate: true };
    }
    console.error('Database create guardian attestation failed.');
    throw new Error('Could not create guardian invitation.', { cause: error });
  }
}

export async function acknowledgeAttestationForUid(
  uid: string,
  attestationId: number,
  note?: string
): Promise<{
  ok: boolean;
  reason?:
    | 'not_found'
    | 'already_acknowledged'
    | 'revoked'
    | 'expired'
    | 'owner_self_approval_forbidden';
  row?: GuardianAttestationRow;
}> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return { ok: false, reason: 'not_found' };

    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(guardianAttestations)
        .where(
          and(
            eq(guardianAttestations.id, attestationId),
            eq(guardianAttestations.userId, user.id)
          )
        )
        .for('update');
      if (!existing) return { ok: false, reason: 'not_found' as const };

      // AMA-02: Record owners cannot self-approve real guardian invitations.
      // Only clearly labelled demo simulations may be acknowledged via the owner session;
      // real guardians must submit their acknowledgement independently via their invite token.
      if (existing.source !== 'simulated') {
        return { ok: false, reason: 'owner_self_approval_forbidden' as const };
      }

      if (existing.status === 'acknowledged') {
        return { ok: false, reason: 'already_acknowledged' as const };
      }
      if (existing.status === 'revoked') {
        return { ok: false, reason: 'revoked' as const };
      }
      if (existing.expiresAt && existing.expiresAt.getTime() < Date.now()) {
        await tx
          .update(guardianAttestations)
          .set({ status: 'expired' })
          .where(eq(guardianAttestations.id, existing.id));
        return { ok: false, reason: 'expired' as const };
      }

      const now = new Date();
      const [updated] = await tx
        .update(guardianAttestations)
        .set({
          status: 'acknowledged',
          source: 'simulated',
          acknowledgedAt: now,
          note: note ?? null,
        })
        .where(
          and(
            eq(guardianAttestations.id, existing.id),
            eq(guardianAttestations.status, 'pending')
          )
        )
        .returning();

      if (!updated) {
        return { ok: false, reason: 'already_acknowledged' as const };
      }

      await tx.insert(timelineEvents).values({
        userId: user.id,
        recordCode: existing.recordCode,
        eventType: 'guardian_acknowledgement_received',
        status: 'recorded',
        actorRole: `${existing.guardianRole} (${existing.guardianLabel})`,
        source: 'simulated',
        detail: `[Simulated demo] ${existing.guardianLabel} (${existing.guardianRole}) acknowledged commitment ${existing.commitmentHash.slice(0, 10)}….`,
      });

      return { ok: true, row: normalizeAttestationRow(updated) };
    });
  } catch (error) {
    console.error('Database acknowledge attestation failed.');
    throw new Error('Could not record guardian acknowledgement.', { cause: error });
  }
}

export interface GuardianAckActor {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function acknowledgeAttestationByInviteToken(
  inviteToken: string,
  actor: GuardianAckActor,
  note?: string
): Promise<{
  ok: boolean;
  reason?:
    | 'not_found'
    | 'already_acknowledged'
    | 'revoked'
    | 'expired'
    | 'verified_email_required'
    | 'owner_self_approval_forbidden';
  row?: Omit<GuardianAttestationRow, 'inviteToken'>;
}> {
  if (!actor || !actor.uid?.trim() || !actor.email?.trim() || actor.emailVerified !== true) {
    return { ok: false, reason: 'verified_email_required' };
  }
  const actorUid = actor.uid.trim();
  const actorEmail = actor.email.trim().toLowerCase();
  try {
    return await db.transaction(async (tx) => {
      const rawLower = inviteToken.trim().toLowerCase();
      const tokenHash = hashBearerToken(rawLower);
      // AMA-14 + AMA-16 + Item 3: Hash-only lookup + row-level lock prevents DB token replay and concurrent double-ack
      const [existing] = await tx
        .select()
        .from(guardianAttestations)
        .where(eq(guardianAttestations.inviteToken, tokenHash))
        .for('update');
      if (!existing) return { ok: false, reason: 'not_found' as const };

      const [owner] = await tx
        .select({ uid: users.uid, email: users.email })
        .from(users)
        .where(eq(users.id, existing.userId))
        .limit(1);
      const ownerEmail = (owner?.email ?? '').trim().toLowerCase();
      if (
        owner &&
        (actorUid === owner.uid || (ownerEmail !== '' && actorEmail === ownerEmail))
      ) {
        return { ok: false, reason: 'owner_self_approval_forbidden' as const };
      }

      if (existing.status === 'acknowledged') {
        return { ok: false, reason: 'already_acknowledged' as const };
      }
      if (existing.status === 'revoked') {
        return { ok: false, reason: 'revoked' as const };
      }
      if (existing.expiresAt && existing.expiresAt.getTime() < Date.now()) {
        await tx
          .update(guardianAttestations)
          .set({ status: 'expired' })
          .where(eq(guardianAttestations.id, existing.id));
        return { ok: false, reason: 'expired' as const };
      }

      const now = new Date();
      const [updated] = await tx
        .update(guardianAttestations)
        .set({
          status: 'acknowledged',
          source: 'verified',
          acknowledgedAt: now,
          note: note ?? null,
        })
        .where(
          and(
            eq(guardianAttestations.id, existing.id),
            eq(guardianAttestations.status, 'pending')
          )
        )
        .returning();

      if (!updated) {
        return { ok: false, reason: 'already_acknowledged' as const };
      }

      await tx.insert(timelineEvents).values({
        userId: existing.userId,
        recordCode: existing.recordCode,
        eventType: 'guardian_acknowledgement_received',
        status: 'verified',
        actorRole: `${existing.guardianRole} (${existing.guardianLabel})`,
        source: 'verified',
        detail: `${existing.guardianLabel} (${existing.guardianRole}) submitted authenticated independent guardian acknowledgement for commitment ${existing.commitmentHash.slice(0, 10)}….`,
      });

      const normalized = normalizeAttestationRow(updated);
      const { inviteToken: _hidden, ...publicSafe } = normalized;
      return { ok: true, row: publicSafe };
    });
  } catch (error) {
    console.error('Database token acknowledge failed.');
    throw new Error('Could not complete invited acknowledgement.', { cause: error });
  }
}

export async function revokeAttestationForUid(
  uid: string,
  attestationId: number
): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.uid, uid));
      if (!user) return false;
      const [updated] = await tx
        .update(guardianAttestations)
        .set({ status: 'revoked' })
        .where(
          and(
            eq(guardianAttestations.id, attestationId),
            eq(guardianAttestations.userId, user.id),
            eq(guardianAttestations.status, 'pending')
          )
        )
        .returning({
          id: guardianAttestations.id,
          recordCode: guardianAttestations.recordCode,
          guardianLabel: guardianAttestations.guardianLabel,
          guardianRole: guardianAttestations.guardianRole,
        });
      if (!updated) return false;

      await tx.insert(timelineEvents).values({
        userId: user.id,
        recordCode: updated.recordCode,
        eventType: 'guardian_invitation_revoked',
        status: 'recorded',
        actorRole: 'Record Owner',
        source: 'verified',
        detail: `Revoked pending guardian invitation for ${updated.guardianLabel} (${updated.guardianRole}).`,
      });
      return true;
    });
  } catch (error) {
    console.error('Database revoke attestation failed.');
    throw new Error('Could not revoke guardian invitation.', { cause: error });
  }
}
