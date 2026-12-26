import { Request, Response, type Express } from 'express';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { QrProofRootMismatchError, createQrProofTokenForUid, getPublicQrProofByToken, getRecordByCodeForUid, recordPublicVerificationTimeline, revokeQrProofTokenForUid, shouldLogPublicQrScan } from '../../db/users.ts';
import { isValidPublicToken, validateQrProofCreateInput } from '../../lib/validation.ts';
import { RATE_POLICIES } from '../../lib/rate-limit.ts';
import { logSecurityEvent } from '../../lib/security-events.ts';
import { timingSafeEqualHex, verifyMerkleProofServer } from '../../lib/server-crypto.ts';
import { getClientIp, normalizeApiPath } from '../http.ts';
import { limitByUser } from '../middleware.ts';

export function registerProofsRoutes(app: Express, checkRootAnchored: (rootHex: string) => Promise<boolean>): void {
  /* =========================== FEATURE 2: ONE-SCAN QR PROOF VERIFICATION =========================== */
  app.post('/api/qr-proofs', requireAuth, limitByUser(RATE_POLICIES.userWrite), async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const validation = validateQrProofCreateInput(req.body);
      if (!validation.ok || !validation.data) {
        res.status(400).json({
          error: 'Invalid QR proof request.',
          fieldErrors: validation.errors,
        });
        return;
      }
      const d = validation.data;

      // Ownership check: caller must own the sealed record and commitment must match stored record
      const owned = await getRecordByCodeForUid(uid, d.recordCode);
      if (!owned || !timingSafeEqualHex(owned.sealedCommitmentHash, d.commitmentHash)) {
        res.status(404).json({
          error: 'Matching sealed record not found in your vault.',
        });
        return;
      }

      // Independent server Merkle verification before issuing a public verification token
      const merkleCheck = verifyMerkleProofServer(d.commitmentHash, d.merkleSteps, d.merkleRoot);
      if (!merkleCheck.valid) {
        logSecurityEvent({
          type: 'invalid_proof',
          severity: 'medium',
          route: req.path,
          summary: 'Rejected QR proof generation with invalid Merkle inclusion proof.',
          actorHint: uid,
        });
        res.status(400).json({
          error: merkleCheck.reason ?? 'Merkle inclusion proof did not match the supplied root.',
        });
        return;
      }

      const token = await createQrProofTokenForUid(uid, email, d);
      res.status(201).json({ token });
    } catch (error) {
      if (error instanceof QrProofRootMismatchError) {
        logSecurityEvent({
          type: 'invalid_proof',
          severity: 'medium',
          route: normalizeApiPath(req.path),
          summary: 'Rejected QR proof generation with mismatched server Merkle root.',
          actorHint: req.user?.uid ?? getClientIp(req),
        });
        res.status(400).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Unable to generate public QR verification link right now.' });
    }
  });

  app.delete('/api/qr-proofs/:token', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const token = req.params.token;
      if (!isValidPublicToken(token)) {
        res.status(400).json({ error: 'Invalid verification token format.' });
        return;
      }
      const revoked = await revokeQrProofTokenForUid(uid, token);
      if (!revoked) {
        res.status(404).json({ error: 'Verification token not found.' });
        return;
      }
      res.json({ revoked: true });
    } catch {
      res.status(500).json({ error: 'Unable to revoke verification link.' });
    }
  });

  // Public rate-limited verification endpoint — ZERO raw content, filenames, salts, or PII returned
  app.get('/api/public/verify/:token', async (req: Request, res: Response) => {
    try {
      const token = req.params.token;
      if (!isValidPublicToken(token)) {
        res.status(400).json({
          verificationStatus: 'NOT VERIFIED',
          reason: 'Invalid public verification identifier.',
        });
        return;
      }

      const proof = await getPublicQrProofByToken(token);
      if (!proof) {
        res.status(404).json({
          verificationStatus: 'NOT VERIFIED',
          reason: 'No registered proof matches this verification identifier.',
        });
        return;
      }

      if (proof.revoked) {
        if (shouldLogPublicQrScan(proof.publicToken)) {
          void recordPublicVerificationTimeline(
            proof.userId,
            proof.recordCode,
            false,
            'Public QR verification returned NOT VERIFIED (token was revoked by owner).'
          );
        }
        res.json({
          verificationStatus: 'NOT VERIFIED',
          revoked: true,
          expired: proof.expired,
          reason: 'This public proof link has been revoked by the record owner.',
        });
        return;
      }

      if (proof.expired) {
        if (shouldLogPublicQrScan(proof.publicToken)) {
          void recordPublicVerificationTimeline(
            proof.userId,
            proof.recordCode,
            false,
            'Public QR verification returned NOT VERIFIED (token expired).'
          );
        }
        res.json({
          verificationStatus: 'NOT VERIFIED',
          revoked: false,
          expired: true,
          reason: 'This verification link has expired.',
        });
        return;
      }

      const merkleCheck = verifyMerkleProofServer(
        proof.commitmentHash,
        proof.merkleSteps,
        proof.merkleRoot,
        proof.merkleVersion
      );

      // Optional caller-supplied commitment check (e.g., recomputed from an offline file)
      const submittedCommitment =
        typeof req.query.commitment === 'string' && req.query.commitment.trim()
          ? req.query.commitment.trim()
          : null;
      const commitmentMatchesSubmission = submittedCommitment
        ? timingSafeEqualHex(submittedCommitment, proof.commitmentHash)
        : true;

      const requireChain = req.query.requireChain === 'true';
      const onChainConfirmed = merkleCheck.valid
        ? await checkRootAnchored(proof.merkleRoot)
        : false;
      const blockchainStatus: 'anchored' | 'self_reported_unverified' | 'pending_on_chain' =
        onChainConfirmed
          ? 'anchored'
          : proof.chainTxHash
            ? 'self_reported_unverified'
            : 'pending_on_chain';

      let verificationStatus: 'VERIFIED' | 'NOT VERIFIED' | 'PENDING';
      let reason: string;

      if (!merkleCheck.valid || !commitmentMatchesSubmission) {
        verificationStatus = 'NOT VERIFIED';
        reason = !commitmentMatchesSubmission
          ? 'Submitted commitment hash does not match the registered commitment.'
          : merkleCheck.reason ?? 'Merkle inclusion proof verification failed.';
      } else if (requireChain && !onChainConfirmed) {
        verificationStatus = 'PENDING';
        reason =
          'Commitment included in the stated root, but on-chain anchoring is not confirmed on the registry contract.';
      } else {
        verificationStatus = 'VERIFIED';
        reason = onChainConfirmed
          ? 'Commitment included in the stated root and confirmed on-chain via registry rootAnchored(root).'
          : proof.chainTxHash
            ? 'Commitment included in the stated root. Blockchain transaction metadata is self-reported, unverified on-chain.'
            : 'Commitment included in the stated root.';
      }

      if (shouldLogPublicQrScan(proof.publicToken)) {
        void recordPublicVerificationTimeline(
          proof.userId,
          proof.recordCode,
          verificationStatus === 'VERIFIED',
          `Public QR scan returned ${verificationStatus}.`
        );
      }

      res.json({
        verificationStatus,
        referenceId: proof.recordCode,
        commitmentHash: proof.commitmentHash,
        merkleRoot: proof.merkleRoot,
        merkleVersion: proof.merkleVersion,
        sealedAt: proof.sealedAtMs,
        sealedAtSource: 'client_reported',
        serverReceivedAt: proof.serverReceivedAt,
        merkleInclusionValid: merkleCheck.valid,
        commitmentMatchesSubmission,
        blockchainStatus,
        chainTxHash: proof.chainTxHash,
        chainNetwork: proof.chainNetwork,
        revoked: false,
        expired: false,
        reason,
      });
    } catch {
      res.status(500).json({
        verificationStatus: 'PENDING',
        reason: 'Verification service is temporarily unavailable.',
      });
    }
  });
}
