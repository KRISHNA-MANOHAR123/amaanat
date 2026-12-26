import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { guardianAttestations, qrProofTokens, timelineEvents, users, witnessRecords } from './schema.ts';
import { buildRecordAad, decryptAtRest, encryptAtRest, needsEnvelopeUpgrade } from '../lib/encryption.ts';
import { GENESIS_PREV_HASH, verifyRecordIntegrityOnWrite } from '../lib/server-crypto.ts';
import { MAX_RECORD_CODE_SEQ, validateSealedAtWindow } from '../lib/validation.ts';
import { type DecryptedRecordPayload, getPgConstraint, isPgUniqueViolation, extractRecordCodeSeq, formatMonotonicRecordCode } from './shared.ts';

export async function getNextRecordCodeForUid(uid: string): Promise<string> {
  try {
    const [user] = await db
      .select({ nextRecordSeq: users.nextRecordSeq })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);
    return formatMonotonicRecordCode(user?.nextRecordSeq ?? 1);
  } catch (error) {
    console.error('Database next record code lookup failed.');
    throw new Error('Could not determine next record identifier.', { cause: error });
  }
}

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const normalizedEmail = email.trim();
    const result = await db
      .insert(users)
      .values({ uid, email: normalizedEmail })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: sql`CASE WHEN ${normalizedEmail} <> '' THEN ${normalizedEmail} ELSE ${users.email} END`,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed.');
    throw new Error('Could not verify your account. Please try again later.', {
      cause: error,
    });
  }
}

export async function upgradeRecordEnvelopeIfUnchanged(params: {
  rowId: number;
  expectedVersion: number;
  expectedUpdatedAt: Date | null;
  upgradedPayload: string;
}): Promise<boolean> {
  const updatedAtPredicate = params.expectedUpdatedAt
    ? eq(witnessRecords.updatedAt, params.expectedUpdatedAt)
    : isNull(witnessRecords.updatedAt);
  const updated = await db
    .update(witnessRecords)
    .set({ encryptedPayload: params.upgradedPayload })
    .where(
      and(
        eq(witnessRecords.id, params.rowId),
        eq(witnessRecords.version, params.expectedVersion),
        updatedAtPredicate
      )
    )
    .returning({ id: witnessRecords.id });
  return updated.length > 0;
}

export async function listEncryptedRecordsWithStatsForUid(uid: string) {
  try {
    const rows = await db
      .select({
        id: witnessRecords.id,
        userId: witnessRecords.userId,
        recordCode: witnessRecords.recordCode,
        category: witnessRecords.category,
        encryptedPayload: witnessRecords.encryptedPayload,
        commitmentHash: witnessRecords.commitmentHash,
        sealedCommitmentHash: witnessRecords.sealedCommitmentHash,
        previousBlockHash: witnessRecords.previousBlockHash,
        blockHash: witnessRecords.blockHash,
        sealedBlockHash: witnessRecords.sealedBlockHash,
        guardianThreshold: witnessRecords.guardianThreshold,
        guardianTotal: witnessRecords.guardianTotal,
        chainIndex: witnessRecords.chainIndex,
        chainIntegrityStatus: witnessRecords.chainIntegrityStatus,
        version: witnessRecords.version,
        sealedAtMs: witnessRecords.sealedAtMs,
        createdAt: witnessRecords.createdAt,
        updatedAt: witnessRecords.updatedAt,
      })
      .from(witnessRecords)
      .innerJoin(users, eq(witnessRecords.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(witnessRecords.id));

    const records = [];
    let unreadableCount = 0;
    for (const row of rows) {
      const aad = buildRecordAad(row.userId, row.recordCode);
      const decoded = decryptAtRest<DecryptedRecordPayload>(row.encryptedPayload, aad);
      if (!decoded) {
        unreadableCount += 1;
        console.error('RECORD_DECRYPT_FAILED', row.id);
        continue;
      }

      // Lazy zero-downtime upgrade of legacy v1/v2 or rotated-key envelopes to v3 + active key
      if (needsEnvelopeUpgrade(row.encryptedPayload, true)) {
        try {
          const upgraded = encryptAtRest(
            decoded as unknown as Record<string, unknown>,
            aad
          );
          await upgradeRecordEnvelopeIfUnchanged({
            rowId: row.id,
            expectedVersion: row.version ?? 1,
            expectedUpdatedAt: row.updatedAt ?? null,
            upgradedPayload: upgraded,
          });
        } catch {
          // Non-fatal: row remains readable via previous key until next rotation pass
        }
      }

      records.push({
        id: row.recordCode,
        category: row.category,
        title: decoded.title,
        district: decoded.district,
        custodianInitials: decoded.custodianInitials,
        summary: decoded.summary,
        fileSize: decoded.fileSize,
        fileDigest: decoded.fileDigest,
        salt: decoded.salt,
        commitmentHash: row.commitmentHash,
        sealedCommitmentHash: row.sealedCommitmentHash,
        previousBlockHash: row.previousBlockHash,
        blockHash: row.blockHash,
        sealedBlockHash: row.sealedBlockHash,
        guardianThreshold: row.guardianThreshold,
        guardianTotal: row.guardianTotal,
        chainIndex: row.chainIndex,
        chainIntegrityStatus:
          row.chainIntegrityStatus === 'verified'
            ? ('verified' as const)
            : ('legacy_unverified' as const),
        version: row.version ?? 1,
        sealedAt: Number(row.sealedAtMs),
        serverReceivedAt: row.createdAt ? row.createdAt.toISOString() : null,
        timestampAuthority: 'client_reported' as const,
      });
    }
    return { records, unreadableCount };
  } catch (error) {
    console.error('Database list records failed.');
    throw new Error('Could not load saved records. Please try again later.', {
      cause: error,
    });
  }
}

export async function listEncryptedRecordsForUid(uid: string) {
  const { records } = await listEncryptedRecordsWithStatsForUid(uid);
  return records;
}

export async function insertEncryptedRecordForUid(
  uid: string,
  email: string,
  input: {
    recordCode: string;
    category: string;
    payload: DecryptedRecordPayload;
    fileName?: string;
    commitmentHash: string;
    sealedCommitmentHash: string;
    previousBlockHash: string;
    blockHash: string;
    sealedBlockHash: string;
    guardianThreshold: number;
    guardianTotal: number;
    sealedAtMs: number;
    fromOfflineSync?: boolean;
    enforceOnlineClockWindow?: boolean;
  }
): Promise<{
  id: number;
  recordCode: string;
  chainIndex?: number;
  chainIntegrityStatus?: 'verified';
  serverReceivedAt?: string;
  timestampAuthority?: 'client_reported';
  duplicate?: boolean;
  chainError?: string;
  expectedIndex?: number;
  expectedPreviousBlockHash?: string;
}> {
  try {
    const timeCheck = validateSealedAtWindow(input.sealedAtMs, {
      fromOfflineSync: input.fromOfflineSync,
      enforceOnlineClockWindow: input.enforceOnlineClockWindow,
    });
    if (!timeCheck.ok) {
      return {
        id: -1,
        recordCode: input.recordCode,
        chainError: timeCheck.reason ?? 'Invalid record seal timestamp.',
      };
    }

    const user = await getOrCreateUser(uid, email);

    return await db.transaction(async (tx) => {
      // Lock the user's row FOR UPDATE to serialize concurrent chain appends and monotonic code allocation
      const [lockedUser] = await tx
        .select({ id: users.id, nextRecordSeq: users.nextRecordSeq })
        .from(users)
        .where(eq(users.id, user.id))
        .for('update');

      // Check for duplicate active recordCode first inside the lock
      const [existingByCode] = await tx
        .select({ id: witnessRecords.id })
        .from(witnessRecords)
        .where(
          and(eq(witnessRecords.userId, user.id), eq(witnessRecords.recordCode, input.recordCode))
        )
        .limit(1);
      if (existingByCode) {
        return { id: -1, recordCode: input.recordCode, duplicate: true };
      }

      // Item 5: Never reuse a recordCode that was previously used (even after deletion).
      // Check monotonic sequence AND historical reference tables (timeline, attestations, QR tokens).
      const currentNextSeq = Math.max(1, lockedUser?.nextRecordSeq ?? 1);
      const parsedInputSeq = extractRecordCodeSeq(input.recordCode);

      const isCodePreviouslyUsed = async (candidate: string): Promise<boolean> => {
        const [inTimeline] = await tx
          .select({ id: timelineEvents.id })
          .from(timelineEvents)
          .where(and(eq(timelineEvents.userId, user.id), eq(timelineEvents.recordCode, candidate)))
          .limit(1);
        if (inTimeline) return true;
        const [inAttestations] = await tx
          .select({ id: guardianAttestations.id })
          .from(guardianAttestations)
          .where(
            and(
              eq(guardianAttestations.userId, user.id),
              eq(guardianAttestations.recordCode, candidate)
            )
          )
          .limit(1);
        if (inAttestations) return true;
        const [inQr] = await tx
          .select({ id: qrProofTokens.id })
          .from(qrProofTokens)
          .where(and(eq(qrProofTokens.userId, user.id), eq(qrProofTokens.recordCode, candidate)))
          .limit(1);
        return Boolean(inQr);
      };

      const retiredBySeq = parsedInputSeq !== null && parsedInputSeq < currentNextSeq;
      const retiredByHistory = retiredBySeq ? true : await isCodePreviouslyUsed(input.recordCode);

      let authoritativeCode = input.recordCode;
      let nextSeqAfter = currentNextSeq;
      if (retiredByHistory) {
        let candidateSeq = currentNextSeq;
        let candidateCode = formatMonotonicRecordCode(candidateSeq);
        while (await isCodePreviouslyUsed(candidateCode)) {
          candidateSeq += 1;
          candidateCode = formatMonotonicRecordCode(candidateSeq);
        }
        authoritativeCode = candidateCode;
        nextSeqAfter = candidateSeq + 1;
      } else if (parsedInputSeq !== null) {
        nextSeqAfter = Math.min(
          MAX_RECORD_CODE_SEQ + 1,
          Math.max(currentNextSeq, parsedInputSeq + 1)
        );
      }

      // Derive server-authoritative chain index & expected previousBlockHash from latest verified block
      const [latest] = await tx
        .select({
          chainIndex: witnessRecords.chainIndex,
          sealedBlockHash: witnessRecords.sealedBlockHash,
        })
        .from(witnessRecords)
        .where(and(eq(witnessRecords.userId, user.id), isNotNull(witnessRecords.chainIndex)))
        .orderBy(desc(witnessRecords.chainIndex))
        .limit(1);

      const expectedIndex =
        latest && typeof latest.chainIndex === 'number' ? latest.chainIndex + 1 : 0;
      const expectedPreviousBlockHash = latest ? latest.sealedBlockHash : GENESIS_PREV_HASH;

      const integrity = verifyRecordIntegrityOnWrite({
        category: input.category,
        title: input.payload.title,
        district: input.payload.district,
        summary: input.payload.summary,
        salt: input.payload.salt,
        fileDigest: input.payload.fileDigest,
        fileName: input.fileName,
        fileSize: input.payload.fileSize,
        commitmentHash: input.commitmentHash,
        sealedCommitmentHash: input.sealedCommitmentHash,
        previousBlockHash: input.previousBlockHash,
        blockHash: input.blockHash,
        sealedBlockHash: input.sealedBlockHash,
        sealedAt: input.sealedAtMs,
        expectedIndex,
        expectedPreviousBlockHash,
      });

      if (!integrity.ok || !integrity.recomputedBlockHash) {
        return {
          id: -1,
          recordCode: authoritativeCode,
          chainError: integrity.reason ?? 'Hash chain verification failed.',
          expectedIndex,
          expectedPreviousBlockHash,
        };
      }

      const encryptedPayload = encryptAtRest(
        input.payload as unknown as Record<string, unknown>,
        buildRecordAad(user.id, authoritativeCode)
      );

      const [inserted] = await tx
        .insert(witnessRecords)
        .values({
          userId: user.id,
          recordCode: authoritativeCode,
          category: input.category,
          encryptedPayload,
          commitmentHash: integrity.recomputedCommitment,
          sealedCommitmentHash: integrity.recomputedCommitment,
          previousBlockHash: expectedPreviousBlockHash,
          blockHash: integrity.recomputedBlockHash,
          sealedBlockHash: integrity.recomputedBlockHash,
          guardianThreshold: input.guardianThreshold,
          guardianTotal: input.guardianTotal,
          chainIndex: expectedIndex,
          chainIntegrityStatus: 'verified',
          version: 1,
          sealedAtMs: String(input.sealedAtMs),
        })
        .returning({
          id: witnessRecords.id,
          recordCode: witnessRecords.recordCode,
          chainIndex: witnessRecords.chainIndex,
          createdAt: witnessRecords.createdAt,
        });

      await tx
        .update(users)
        .set({ nextRecordSeq: nextSeqAfter })
        .where(eq(users.id, user.id));

      await tx.insert(timelineEvents).values([
        {
          userId: user.id,
          recordCode: authoritativeCode,
          eventType: input.fromOfflineSync ? 'offline_synced' : 'record_created',
          status: 'recorded',
          actorRole: 'Record Owner',
          source: 'verified',
          detail: input.fromOfflineSync
            ? `Offline-prepared record synchronized at verified chain index #${expectedIndex}.`
            : `Record validated, chain-linked at index #${expectedIndex}, and encrypted at rest.`,
        },
        {
          userId: user.id,
          recordCode: authoritativeCode,
          eventType: 'record_sealed',
          status: 'verified',
          actorRole: 'Server Cryptographic Verifier',
          source: 'verified',
          detail: `Salted SHA-256 commitment and block hash verified at index #${expectedIndex} (${integrity.recomputedCommitment.slice(0, 12)}…).`,
        },
      ]);

      return {
        id: inserted.id,
        recordCode: inserted.recordCode,
        chainIndex: inserted.chainIndex ?? expectedIndex,
        chainIntegrityStatus: 'verified',
        serverReceivedAt: (inserted.createdAt ?? new Date()).toISOString(),
        timestampAuthority: 'client_reported',
      };
    });
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      const { constraint } = getPgConstraint(error);
      if (constraint === 'witness_records_user_chain_index_uidx') {
        return {
          id: -1,
          recordCode: input.recordCode,
          chainError: 'Concurrent chain write detected. Reload latest chain head and retry.',
        };
      }
      return { id: -1, recordCode: input.recordCode, duplicate: true };
    }
    console.error('Database insert encrypted record failed.');
    throw new Error('Could not save encrypted record. Please try again later.', {
      cause: error,
    });
  }
}

export async function updateEncryptedRecordForUid(
  uid: string,
  recordCode: string,
  input: {
    category: string;
    payload: DecryptedRecordPayload;
    fileName?: string;
    commitmentHash: string;
    sealedCommitmentHash: string;
    previousBlockHash: string;
    blockHash: string;
    sealedBlockHash: string;
    guardianThreshold: number;
    guardianTotal: number;
    sealedAtMs: number;
    enforceOnlineClockWindow?: boolean;
  }
): Promise<
  | {
      id: number;
      recordCode: string;
      version: number;
      serverReceivedAt?: string;
      timestampAuthority: 'client_reported';
      chainError?: undefined;
    }
  | { chainError: string }
  | null
> {
  try {
    const timeCheck = validateSealedAtWindow(input.sealedAtMs, {
      enforceOnlineClockWindow: input.enforceOnlineClockWindow,
    });
    if (!timeCheck.ok) {
      return { chainError: timeCheck.reason ?? 'Invalid record seal timestamp.' };
    }

    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return null;

    return await db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');

      const [existing] = await tx
        .select({ id: witnessRecords.id })
        .from(witnessRecords)
        .where(
          and(eq(witnessRecords.userId, user.id), eq(witnessRecords.recordCode, recordCode))
        );
      if (!existing) return null;

      // Sealed records are immutable: refuse in-place edits (including the chain head)
      // so guardian acknowledgements and active QR proofs always match the stored commitment.
      return {
        chainError:
          'Sealed records are immutable and cannot be edited in place. Seal a new superseding record instead.',
      };
    });
  } catch (error) {
    console.error('Database update encrypted record failed.');
    throw new Error('Could not update encrypted record. Please try again later.', {
      cause: error,
    });
  }
}

export async function deleteRecordForUid(
  uid: string,
  recordCode: string
): Promise<{ deleted: boolean; reason?: 'not_found' | 'not_chain_head'; error?: string }> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return { deleted: false, reason: 'not_found' };
    return await db.transaction(async (tx) => {
      // Serialize chain mutations with the same user-row lock used by inserts and updates
      const [lockedUser] = await tx
        .select({ id: users.id, nextRecordSeq: users.nextRecordSeq })
        .from(users)
        .where(eq(users.id, user.id))
        .for('update');

      const [target] = await tx
        .select({
          id: witnessRecords.id,
          chainIndex: witnessRecords.chainIndex,
          chainIntegrityStatus: witnessRecords.chainIntegrityStatus,
        })
        .from(witnessRecords)
        .where(
          and(eq(witnessRecords.userId, user.id), eq(witnessRecords.recordCode, recordCode))
        );

      if (!target) {
        return { deleted: false, reason: 'not_found' as const };
      }

      if (target.chainIntegrityStatus === 'verified' && target.chainIndex !== null) {
        const [latestVerified] = await tx
          .select({ id: witnessRecords.id, chainIndex: witnessRecords.chainIndex })
          .from(witnessRecords)
          .where(
            and(
              eq(witnessRecords.userId, user.id),
              eq(witnessRecords.chainIntegrityStatus, 'verified'),
              isNotNull(witnessRecords.chainIndex)
            )
          )
          .orderBy(desc(witnessRecords.chainIndex))
          .limit(1);

        if (latestVerified && latestVerified.id !== target.id) {
          return {
            deleted: false,
            reason: 'not_chain_head' as const,
            error:
              'Cannot delete a historical verified block in the middle of the hash chain. Only the latest chain head can be deleted; seal a new superseding record instead.',
          };
        }
      }

      // Ensure monotonic sequence stays strictly above the deleted code so it can never be reused
      const deletedSeq = extractRecordCodeSeq(recordCode);
      if (deletedSeq !== null) {
        const bumpedSeq = Math.max(lockedUser?.nextRecordSeq ?? 1, deletedSeq + 1);
        await tx
          .update(users)
          .set({ nextRecordSeq: bumpedSeq })
          .where(eq(users.id, user.id));
      }

      await tx
        .update(qrProofTokens)
        .set({ revoked: true })
        .where(
          and(eq(qrProofTokens.userId, user.id), eq(qrProofTokens.recordCode, recordCode))
        );

      // Item 5: Revoke any pending guardian invites for the deleted record so they cannot be acknowledged later
      await tx
        .update(guardianAttestations)
        .set({ status: 'revoked' })
        .where(
          and(
            eq(guardianAttestations.userId, user.id),
            eq(guardianAttestations.recordCode, recordCode),
            eq(guardianAttestations.status, 'pending')
          )
        );

      const deleted = await tx
        .delete(witnessRecords)
        .where(
          and(eq(witnessRecords.userId, user.id), eq(witnessRecords.recordCode, recordCode))
        )
        .returning({ id: witnessRecords.id });

      return deleted.length > 0
        ? { deleted: true }
        : { deleted: false, reason: 'not_found' as const };
    });
  } catch (error) {
    console.error('Database delete record failed.');
    throw new Error('Could not remove record. Please try again later.', {
      cause: error,
    });
  }
}

export async function deleteAllUserDataForUid(
  uid: string
): Promise<{ deletedRecords: number; deletedUser: boolean }> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) {
      return { deletedRecords: 0, deletedUser: false };
    }
    return await db.transaction(async (tx) => {
      await tx.delete(timelineEvents).where(eq(timelineEvents.userId, user.id));
      await tx.delete(qrProofTokens).where(eq(qrProofTokens.userId, user.id));
      await tx
        .delete(guardianAttestations)
        .where(eq(guardianAttestations.userId, user.id));
      const deletedRows = await tx
        .delete(witnessRecords)
        .where(eq(witnessRecords.userId, user.id))
        .returning({ id: witnessRecords.id });
      await tx.delete(users).where(eq(users.id, user.id));
      return { deletedRecords: deletedRows.length, deletedUser: true };
    });
  } catch (error) {
    console.error('Database account data deletion failed.');
    throw new Error('Could not delete account data right now. Please try again later.', {
      cause: error,
    });
  }
}

/* =========================== TRUST TIMELINE (APPEND-ONLY) =========================== */

export async function getRecordByCodeForUid(uid: string, recordCode: string) {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
  if (!user) return null;
  const [row] = await db
    .select()
    .from(witnessRecords)
    .where(and(eq(witnessRecords.userId, user.id), eq(witnessRecords.recordCode, recordCode)));
  return row ?? null;
}

export async function getRecordByCommitmentForUid(uid: string, sealedCommitmentHash: string) {
  const normalizedHash = sealedCommitmentHash.trim().toLowerCase();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
  if (!user) return null;
  const [row] = await db
    .select()
    .from(witnessRecords)
    .where(
      and(
        eq(witnessRecords.userId, user.id),
        eq(witnessRecords.sealedCommitmentHash, normalizedHash)
      )
    )
    .limit(1);
  return row ?? null;
}
