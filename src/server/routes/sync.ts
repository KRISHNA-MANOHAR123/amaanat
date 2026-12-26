import { Response, type Express } from 'express';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { getNextRecordCodeForUid, getRecordByCodeForUid, getRecordByCommitmentForUid, insertEncryptedRecordForUid } from '../../db/users.ts';
import { sanitizePlainText, validateRecordPayloadForApi } from '../../lib/validation.ts';
import { RATE_POLICIES } from '../../lib/rate-limit.ts';
import { timingSafeEqualHex } from '../../lib/server-crypto.ts';
import { limitByUser } from '../middleware.ts';

export function registerSyncRoutes(app: Express): void {
  /* =========================== FEATURE 4: OFFLINE PROOF VAULT SYNC =========================== */
  app.post('/api/sync/records', requireAuth, limitByUser(RATE_POLICIES.userWrite), async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const rawItems =
        req.body && typeof req.body === 'object' && Array.isArray(req.body.records)
          ? req.body.records
          : null;

      if (!rawItems || rawItems.length === 0 || rawItems.length > 25) {
        res.status(400).json({
          error: 'Sync batch must contain between 1 and 25 valid records.',
        });
        return;
      }

      const synced: string[] = [];
      const reassigned: Array<{ clientRecordCode: string; recordCode: string }> = [];
      const skipped: string[] = [];
      const conflicts: Array<{
        recordCode: string;
        reason: string;
        expectedIndex?: number;
        expectedPreviousBlockHash?: string;
      }> = [];

      for (const item of rawItems) {
        const validation = validateRecordPayloadForApi(item);
        if (!validation.ok || !validation.data) {
          conflicts.push({
            recordCode:
              item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'
                ? sanitizePlainText((item as Record<string, unknown>).id, 32)
                : 'unknown',
            reason: 'Validation failed on offline record.',
          });
          continue;
        }

        const d = validation.data;
        const existingByCommitment = await getRecordByCommitmentForUid(uid, d.sealedCommitmentHash);
        if (existingByCommitment) {
          // Idempotent retry (including after server-side renumbering whose response was lost)
          skipped.push(existingByCommitment.recordCode);
          if (existingByCommitment.recordCode !== d.id) {
            reassigned.push({
              clientRecordCode: d.id,
              recordCode: existingByCommitment.recordCode,
            });
          }
          continue;
        }

        const existing = await getRecordByCodeForUid(uid, d.id);
        if (existing) {
          if (timingSafeEqualHex(existing.sealedCommitmentHash, d.sealedCommitmentHash)) {
            // Idempotent retry: identical commitment already stored
            skipped.push(d.id);
          } else {
            // Conflicting version detected — never silently overwrite
            conflicts.push({
              recordCode: d.id,
              reason: 'A different version of this record code already exists in your cloud vault.',
            });
          }
          continue;
        }

        const inserted = await insertEncryptedRecordForUid(uid, email, {
          recordCode: d.id,
          category: d.category,
          payload: {
            title: d.title,
            district: d.district,
            custodianInitials: d.custodianInitials,
            summary: d.summary,
            fileSize: d.fileSize,
            fileDigest: d.fileDigest,
            salt: d.salt,
          },
          fileName: d.fileName,
          commitmentHash: d.commitmentHash,
          sealedCommitmentHash: d.sealedCommitmentHash,
          previousBlockHash: d.previousBlockHash,
          blockHash: d.blockHash,
          sealedBlockHash: d.sealedBlockHash,
          guardianThreshold: d.guardianThreshold,
          guardianTotal: d.guardianTotal,
          sealedAtMs: d.sealedAt,
          fromOfflineSync: true,
        });

        if (inserted.duplicate) {
          const rechecked = await getRecordByCodeForUid(uid, d.id);
          if (rechecked && timingSafeEqualHex(rechecked.sealedCommitmentHash, d.sealedCommitmentHash)) {
            skipped.push(d.id);
          } else {
            conflicts.push({
              recordCode: d.id,
              reason: 'Conflicting record code was written concurrently.',
            });
          }
        } else if (inserted.chainError) {
          conflicts.push({
            recordCode: d.id,
            reason: inserted.chainError,
            expectedIndex: inserted.expectedIndex,
            expectedPreviousBlockHash: inserted.expectedPreviousBlockHash,
          });
        } else {
          // Report the actual server-assigned record code and track renumbering so the client matches its queued item.
          const savedCode = inserted.recordCode;
          synced.push(savedCode);
          if (savedCode !== d.id) {
            reassigned.push({ clientRecordCode: d.id, recordCode: savedCode });
          }
        }
      }

      const nextRecordCode = await getNextRecordCodeForUid(uid);
      res.json({ synced, reassigned, skipped, conflicts, nextRecordCode });
    } catch {
      console.error('POST /api/sync/records failed.');
      res.status(500).json({ error: 'Unable to synchronize offline vault right now.' });
    }
  });
}
