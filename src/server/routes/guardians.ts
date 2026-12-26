import { Response, type Express } from 'express';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { acknowledgeAttestationByInviteToken, acknowledgeAttestationForUid, createGuardianAttestationForUid, getRecordByCodeForUid, listAttestationsForUid, revokeAttestationForUid } from '../../db/users.ts';
import { isValidPublicToken, isValidRecordCode, sanitizePlainText, validateGuardianAttestationCreate } from '../../lib/validation.ts';
import { RATE_POLICIES } from '../../lib/rate-limit.ts';
import { logSecurityEvent } from '../../lib/security-events.ts';
import { timingSafeEqualHex } from '../../lib/server-crypto.ts';
import { limitByUser } from '../middleware.ts';

export function registerGuardiansRoutes(app: Express): void {
  /* =========================== FEATURE 3: MULTI-GUARDIAN ATTESTATION =========================== */
  app.get('/api/attestations', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const recordCode =
        typeof req.query.recordCode === 'string' && isValidRecordCode(req.query.recordCode)
          ? req.query.recordCode
          : undefined;
      const attestations = await listAttestationsForUid(uid, recordCode);
      res.json({ attestations });
    } catch {
      res.status(500).json({ error: 'Unable to load guardian attestations right now.' });
    }
  });

  app.post('/api/attestations', requireAuth, limitByUser(RATE_POLICIES.userInvite), async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const validation = validateGuardianAttestationCreate(req.body);
      if (!validation.ok || !validation.data) {
        res.status(400).json({
          error: 'Please check the guardian invitation details.',
          fieldErrors: validation.errors,
        });
        return;
      }
      const d = validation.data;
      const owned = await getRecordByCodeForUid(uid, d.recordCode);
      if (!owned || !timingSafeEqualHex(owned.sealedCommitmentHash, d.commitmentHash)) {
        res.status(404).json({ error: 'Sealed record not found in your vault.' });
        return;
      }

      const result = await createGuardianAttestationForUid(uid, email, d);
      if (result.duplicate) {
        res.status(409).json({
          error: 'This participant and role are already assigned to this record.',
        });
        return;
      }
      res.status(201).json({ attestation: result.row });
    } catch {
      res.status(500).json({ error: 'Unable to create guardian invitation right now.' });
    }
  });

  app.post('/api/attestations/:id/acknowledge', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid attestation ID.' });
        return;
      }
      const note =
        req.body && typeof req.body === 'object' && typeof req.body.note === 'string'
          ? sanitizePlainText(req.body.note, 240)
          : undefined;

      const result = await acknowledgeAttestationForUid(uid, id, note);
      if (!result.ok) {
        if (result.reason === 'owner_self_approval_forbidden') {
          logSecurityEvent({
            type: 'unauthorized_access',
            severity: 'high',
            route: req.path,
            summary: 'Blocked record owner attempt to self-approve a real guardian invitation.',
            actorHint: uid,
          });
          res.status(403).json({
            error:
              'Record owners cannot self-approve real guardian invitations. Share the invite link so the guardian can acknowledge independently.',
          });
          return;
        }
        if (result.reason === 'not_found') {
          res.status(404).json({ error: 'Attestation invitation not found.' });
          return;
        }
        if (result.reason === 'already_acknowledged') {
          res.status(409).json({ error: 'This participant has already acknowledged this record.' });
          return;
        }
        if (result.reason === 'revoked') {
          res.status(410).json({ error: 'This attestation invitation has been revoked.' });
          return;
        }
        res.status(410).json({ error: 'This attestation invitation has expired.' });
        return;
      }
      res.json({ attestation: result.row });
    } catch {
      res.status(500).json({ error: 'Unable to record acknowledgement right now.' });
    }
  });

  app.post('/api/attestations/:id/revoke', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid attestation ID.' });
        return;
      }
      const ok = await revokeAttestationForUid(uid, id);
      if (!ok) {
        res.status(404).json({ error: 'Attestation invitation not found.' });
        return;
      }
      res.json({ revoked: true });
    } catch {
      res.status(500).json({ error: 'Unable to revoke attestation right now.' });
    }
  });

  // Invite-token acknowledgement requires a different authenticated user with a verified email
  app.post('/api/public/attestations/:inviteToken/acknowledge', requireAuth, limitByUser(RATE_POLICIES.userWrite), async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = (req.user!.email ?? '').trim();
      if (req.user!.email_verified !== true || !email) {
        logSecurityEvent({
          type: 'auth_failure',
          severity: 'medium',
          route: req.path,
          summary: 'Blocked unverified-email guardian acknowledgement attempt.',
          actorHint: uid,
        });
        res.status(403).json({
          error:
            'A signed-in account with a verified email address is required to acknowledge a guardian invitation.',
        });
        return;
      }

      const inviteToken = req.params.inviteToken;
      if (!isValidPublicToken(inviteToken)) {
        res.status(400).json({ error: 'Invalid invitation token.' });
        return;
      }
      const note =
        req.body && typeof req.body === 'object' && typeof req.body.note === 'string'
          ? sanitizePlainText(req.body.note, 240)
          : undefined;
      const result = await acknowledgeAttestationByInviteToken(
        inviteToken,
        { uid, email, emailVerified: true },
        note
      );
      if (!result.ok) {
        if (result.reason === 'owner_self_approval_forbidden') {
          logSecurityEvent({
            type: 'unauthorized_access',
            severity: 'high',
            route: req.path,
            summary: 'Blocked record owner attempt to self-approve their own guardian invitation.',
            actorHint: uid,
          });
          res.status(403).json({
            error:
              'Record owners cannot self-approve their own guardian invitations. Sign in with a different verified account.',
          });
          return;
        }
        if (result.reason === 'verified_email_required') {
          res.status(403).json({
            error:
              'A signed-in account with a verified email address is required to acknowledge a guardian invitation.',
          });
          return;
        }
        if (result.reason === 'not_found') {
          res.status(404).json({ error: 'Invitation not found.' });
          return;
        }
        if (result.reason === 'already_acknowledged') {
          res.status(409).json({ error: 'Acknowledgement already recorded for this invitation.' });
          return;
        }
        res.status(410).json({ error: 'This invitation is expired or revoked.' });
        return;
      }
      res.json({ attestation: result.row });
    } catch {
      res.status(500).json({ error: 'Unable to submit acknowledgement right now.' });
    }
  });
}
