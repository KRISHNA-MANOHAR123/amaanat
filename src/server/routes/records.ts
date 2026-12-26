import { Response, type Express } from 'express';
import { SESSION_COOKIE_NAME, requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { deleteAllUserDataForUid, deleteRecordForUid, getNextRecordCodeForUid, getOrCreateUser, insertEncryptedRecordForUid, listEncryptedRecordsWithStatsForUid, updateEncryptedRecordForUid } from '../../db/users.ts';
import { isValidRecordCode, validateRecordPayloadForApi } from '../../lib/validation.ts';
import { RATE_POLICIES } from '../../lib/rate-limit.ts';
import { logSecurityEvent } from '../../lib/security-events.ts';
import { normalizeApiPath } from '../http.ts';
import { limitByUser } from '../middleware.ts';

export function registerRecordsRoutes(app: Express): void {
  // Authenticated PostgreSQL Encrypted Records API (ownership strictly enforced via Firebase token/cookie UID)
  app.get('/api/records', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      await getOrCreateUser(uid, email);
      const [{ records, unreadableCount }, nextRecordCode] = await Promise.all([
        listEncryptedRecordsWithStatsForUid(uid),
        getNextRecordCodeForUid(uid),
      ]);
      res.json({ records, nextRecordCode, unreadableCount });
    } catch {
      console.error('GET /api/records failed.');
      res.status(500).json({ error: 'Unable to load records right now.' });
    }
  });

  app.post('/api/records', requireAuth, limitByUser(RATE_POLICIES.userWrite), async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const validation = validateRecordPayloadForApi(req.body);
      if (!validation.ok || !validation.data) {
        if (validation.errors.authorization) {
          logSecurityEvent({
            type: 'unauthorized_access',
            severity: 'high',
            route: req.path,
            summary: 'Blocked mass-assignment attempt on record creation.',
            actorHint: uid,
          });
        }
        res.status(400).json({
          error: 'Please check your record details and try again.',
          fieldErrors: validation.errors,
        });
        return;
      }

      const d = validation.data;
      const saved = await insertEncryptedRecordForUid(uid, email, {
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
        enforceOnlineClockWindow: true,
      });

      if (saved.duplicate) {
        res.status(409).json({
          error: 'A record with this code already exists in your vault.',
          recordCode: d.id,
        });
        return;
      }

      if (saved.chainError) {
        logSecurityEvent({
          type: 'integrity_failure',
          severity: 'high',
          route: req.path,
          summary: saved.chainError,
          actorHint: uid,
        });
        const isChainHeadMismatch =
          typeof saved.expectedIndex === 'number' &&
          saved.chainError.includes('previousBlockHash');
        res.status(isChainHeadMismatch ? 409 : 400).json({
          error: saved.chainError,
          expectedIndex: saved.expectedIndex,
          expectedPreviousBlockHash: saved.expectedPreviousBlockHash,
        });
        return;
      }

      res.status(201).json({ saved });
    } catch {
      console.error('POST /api/records failed.');
      res.status(500).json({ error: 'Unable to save record right now.' });
    }
  });

  app.put('/api/records/:code', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const code = req.params.code;
      if (!isValidRecordCode(code)) {
        res.status(400).json({ error: 'Invalid record identifier.' });
        return;
      }

      const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
      // Prevent ID swapping between URL param and JSON body
      if ('id' in rawBody && rawBody.id !== code) {
        logSecurityEvent({
          type: 'unauthorized_access',
          severity: 'high',
          route: req.path,
          summary: 'Blocked URL-vs-body record ID swap attempt.',
          actorHint: uid,
        });
        res.status(400).json({ error: 'Record identifier cannot be changed.' });
        return;
      }

      const validation = validateRecordPayloadForApi({ ...rawBody, id: code });
      if (!validation.ok || !validation.data) {
        res.status(400).json({
          error: 'Please check your updated record details.',
          fieldErrors: validation.errors,
        });
        return;
      }

      const d = validation.data;
      const updated = await updateEncryptedRecordForUid(uid, code, {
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
        enforceOnlineClockWindow: true,
      });

      if (!updated) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }

      if ('chainError' in updated && updated.chainError) {
        logSecurityEvent({
          type: 'integrity_failure',
          severity: 'high',
          route: req.path,
          summary: updated.chainError,
          actorHint: uid,
        });
        res.status(409).json({ error: updated.chainError });
        return;
      }

      res.json({ updated });
    } catch {
      console.error('PUT /api/records/:code failed.');
      res.status(500).json({ error: 'Unable to update record right now.' });
    }
  });

  app.delete('/api/records/:code', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const code = req.params.code;
      if (!isValidRecordCode(code)) {
        res.status(400).json({ error: 'Invalid record identifier.' });
        return;
      }

      const removed = await deleteRecordForUid(uid, code);
      if (removed.reason === 'not_chain_head') {
        logSecurityEvent({
          type: 'integrity_failure',
          severity: 'medium',
          route: normalizeApiPath(req.path),
          summary: 'Blocked deletion of non-head historical verified block.',
          actorHint: uid,
        });
        res.status(409).json({
          error:
            removed.error ??
            'Cannot delete a historical verified block. Only the latest chain head can be deleted; seal a new superseding record instead.',
        });
        return;
      }
      if (!removed.deleted) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }

      res.json({ removed: true });
    } catch {
      console.error('DELETE /api/records/:code failed.');
      res.status(500).json({ error: 'Unable to delete record right now.' });
    }
  });

  // DPDP Act 2023 erasure route: permanently deletes the signed-in user's DB rows & clears session cookie
  app.delete('/api/account/data', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const result = await deleteAllUserDataForUid(uid);
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
      );
      logSecurityEvent({
        type: 'admin_action',
        severity: 'low',
        route: req.path,
        summary: `User requested permanent account data erasure (${result.deletedRecords} records removed).`,
        actorHint: uid,
      });
      res.json({
        deleted: true,
        deletedRecords: result.deletedRecords,
        deletedUser: result.deletedUser,
        note: 'All off-chain encrypted records and account metadata were permanently deleted from the database. Any salted SHA-256 commitments previously submitted to a public blockchain cannot be erased, but contain no personal data.',
      });
    } catch {
      console.error('DELETE /api/account/data failed.');
      res.status(500).json({ error: 'Unable to delete your account data right now.' });
    }
  });
}
