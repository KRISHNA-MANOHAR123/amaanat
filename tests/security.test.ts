

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import {
  decryptAtRest,
  encryptAtRest,
  resetDevKeyForTests,
  rotateEncryptedEnvelope,
  validateEncryptionConfig,
} from '../src/lib/encryption.ts';
import {
  GENESIS_PREV_HASH,
  buildMerkleProofServer,
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  sha256HexNode,
  timingSafeEqualHex,
  verifyMerkleProofServer,
  verifyRecordIntegrityOnWrite,
} from '../src/lib/server-crypto.ts';
import {
  evaluateWafPayload,
  sanitizeUploadFilename,
  scanBytesForMalware,
  validateDeclaredMimeType,
} from '../src/lib/security.ts';
import {
  isValidPublicToken,
  isValidRecordCode,
  sanitizePlainText,
  validateGuardianAttestationCreate,
  validateLoginEmail,
  validateQrProofCreateInput,
  validateRecordPayloadForApi,
  validateTimelineEventInput,
} from '../src/lib/validation.ts';
import {
  buildNextRecordCode,
  createOfflineVaultEntry,
  reconcileOfflineSyncBatch,
} from '../src/lib/offline-vault.ts';
import { computeReliefAccounting } from '../src/lib/relief-accounting.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';
import {
  clearSecurityEventsForTests,
  getSecurityEventSummary,
  logSecurityEvent,
  querySecurityEvents,
} from '../src/lib/security-events.ts';
import { validateEnvironment } from '../src/lib/env.ts';
import { isAdminIdentity } from '../src/middleware/auth.ts';
import type { DecodedIdToken } from 'firebase-admin/auth';

const origEnv = { ...process.env };

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in origEnv)) delete process.env[key];
  }
  Object.assign(process.env, origEnv);
  resetDevKeyForTests();
}

afterEach(() => {
  restoreEnv();
  clearSecurityEventsForTests();
});

describe('Encryption & key management', () => {
  it('round-trips versioned v2 AES-256-GCM payloads', () => {
    process.env['DATA_ENCRYPTION_KEY'] = 'a'.repeat(64);
    process.env['DATA_ENCRYPTION_KEY_ID'] = 'k1';
    const input = { title: 'Sample record 001', summary: 'Fictional demo record sealed for test.' };
    const packed = encryptAtRest(input);
    assert.ok(packed.startsWith('v2:k1:'), 'Expected v2 versioned key envelope');
    const decoded = decryptAtRest<typeof input>(packed);
    assert.deepEqual(decoded, input);
  });

  it('rejects missing or short key in production (never falls back to ephemeral)', () => {
    const missing = validateEncryptionConfig({ NODE_ENV: 'production' });
    assert.equal(missing.ok, false);
    assert.equal(missing.mode, 'invalid');

    const weak = validateEncryptionConfig({
      NODE_ENV: 'production',
      DATA_ENCRYPTION_KEY: 'too-short-key',
    });
    assert.equal(weak.ok, false);

    process.env['NODE_ENV'] = 'production';
    delete process.env['DATA_ENCRYPTION_KEY'];
    assert.throws(() => encryptAtRest({ secret: 'value' }));
  });

  it('detects tampered ciphertext, tag, or invalid IV length', () => {
    process.env['DATA_ENCRYPTION_KEY'] = 'b'.repeat(64);
    const packed = encryptAtRest({ note: 'immutable' });
    const parts = packed.split(':');
    // Flip a character in ciphertext
    const tamperedCt = parts[4].slice(0, -1) + (parts[4].endsWith('A') ? 'B' : 'A');
    assert.equal(decryptAtRest([parts[0], parts[1], parts[2], parts[3], tamperedCt].join(':')), null);

    // Invalid IV length
    assert.equal(decryptAtRest(`v2:k1:${Buffer.alloc(4).toString('base64')}:${parts[3]}:${parts[4]}`), null);

    // Wrong key cannot decrypt
    process.env['DATA_ENCRYPTION_KEY'] = 'c'.repeat(64);
    assert.equal(decryptAtRest(packed), null);
  });

  it('supports zero-downtime key rotation and legacy v1 decryption', () => {
    const key1 = '1'.repeat(64);
    const key2 = '2'.repeat(64);
    process.env['DATA_ENCRYPTION_KEY'] = key1;
    process.env['DATA_ENCRYPTION_KEY_ID'] = 'k1';
    const oldV2 = encryptAtRest({ title: 'Legacy v2' });

    // Build a legacy v1 envelope encrypted with key1
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key1, 'hex'), iv);
    const enc = Buffer.concat([cipher.update(JSON.stringify({ title: 'Legacy v1' }), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const oldV1 = `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;

    // Rotate active key to k2 while keeping k1 in DATA_ENCRYPTION_PREVIOUS_KEYS
    process.env['DATA_ENCRYPTION_KEY'] = key2;
    process.env['DATA_ENCRYPTION_KEY_ID'] = 'k2';
    process.env['DATA_ENCRYPTION_PREVIOUS_KEYS'] = `k1=${key1}`;

    assert.deepEqual(decryptAtRest(oldV2), { title: 'Legacy v2' });
    assert.deepEqual(decryptAtRest(oldV1), { title: 'Legacy v1' });

    const rotated = rotateEncryptedEnvelope(oldV2);
    assert.ok(rotated && rotated.startsWith('v2:k2:'));
    delete process.env['DATA_ENCRYPTION_PREVIOUS_KEYS'];
    assert.deepEqual(decryptAtRest(rotated!), { title: 'Legacy v2' });
    assert.equal(decryptAtRest(oldV2), null);
  });
});

describe('Server cryptographic verification', () => {
  it('recomputes canonical commitments and rejects forged hashes', () => {
    const base = {
      category: 'Sample Household Record',
      title: 'Sample record 001',
      district: 'Demo District A',
      summary: 'Original sample record summary for test.',
      salt: '0123456789abcdef0123456789abcdef',
      previousBlockHash: GENESIS_PREV_HASH,
      sealedAt: 1700000000000,
    };
    const commitment = computeCanonicalCommitmentServer(base);
    const blockHash = computeBlockHashServer(0, GENESIS_PREV_HASH, commitment, base.sealedAt);

    const valid = verifyRecordIntegrityOnWrite({
      ...base,
      commitmentHash: commitment,
      sealedCommitmentHash: commitment,
      blockHash,
      sealedBlockHash: blockHash,
      expectedIndex: 0,
    });
    assert.equal(valid.ok, true);

    const forged = verifyRecordIntegrityOnWrite({
      ...base,
      summary: 'Altered boundary record for household.',
      commitmentHash: commitment,
      sealedCommitmentHash: commitment,
      blockHash,
      sealedBlockHash: blockHash,
      expectedIndex: 0,
    });
    assert.equal(forged.ok, false);
  });

  it('verifies valid Merkle proofs and rejects invalid or malformed proofs', () => {
    const leaves = ['a', 'b', 'c', 'd'].map((x) => sha256HexNode(x));
    const proof = buildMerkleProofServer(leaves, 2);
    assert.ok(proof);

    const ok = verifyMerkleProofServer(leaves[2], proof!.steps, proof!.rootHash);
    assert.equal(ok.valid, true);

    const wrongLeaf = verifyMerkleProofServer(sha256HexNode('tampered'), proof!.steps, proof!.rootHash);
    assert.equal(wrongLeaf.valid, false);

    const malformed = verifyMerkleProofServer('not-a-hash', proof!.steps, proof!.rootHash);
    assert.equal(malformed.valid, false);

    assert.equal(timingSafeEqualHex(leaves[0], leaves[0]), true);
    assert.equal(timingSafeEqualHex(leaves[0], leaves[1]), false);
    assert.equal(timingSafeEqualHex('short', leaves[0]), false);
  });
});

describe('Input validation, WAF, and upload pre-screening', () => {
  it('blocks mass assignment and invalid record identifiers', () => {
    assert.equal(isValidRecordCode('AMN-0001'), true);
    assert.equal(isValidRecordCode('../etc/passwd'), false);
    assert.equal(validateLoginEmail('not-an-email').ok, false);
    assert.equal(validateLoginEmail('judge@example.com').ok, true);

    const massAssign = validateRecordPayloadForApi({
      id: 'AMN-0001',
      role: 'admin',
      ownerUid: 'victim',
    });
    assert.equal(massAssign.ok, false);
    assert.ok(massAssign.errors.authorization);
  });

  it('sanitizes HTML/script text and blocks WAF payloads', () => {
    const cleaned = sanitizePlainText('<script>alert(1)</script>Safe text');
    assert.equal(cleaned, 'Safe text');

    assert.equal(evaluateWafPayload("' OR 1=1 --").safe, false);
    assert.equal(evaluateWafPayload('<script>alert(1)</script>').safe, false);
    assert.equal(evaluateWafPayload('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>').safe, false);
    assert.equal(evaluateWafPayload('../../etc/passwd').safe, false);
    assert.equal(evaluateWafPayload('http://169.254.169.254/latest/meta-data').safe, false);
    assert.equal(evaluateWafPayload('UNION SELECT * FROM users').safe, false);
    assert.equal(evaluateWafPayload('UNION ALL SELECT 1, 2').safe, false);
    assert.equal(evaluateWafPayload('; DROP TABLE users').safe, false);
    assert.equal(evaluateWafPayload('Agreement for 16 days masonry work').safe, true);
    assert.equal(evaluateWafPayload('Member of the farmers union selected as witness').safe, true);
    assert.equal(evaluateWafPayload('Flood damaged our house --').safe, true);
    assert.equal(evaluateWafPayload('We lost the house; -- nothing was left').safe, true);
    assert.equal(evaluateWafPayload('The union select committee reviewed download=yes -- notes').safe, true);
  });

  it('blocks spoofed executables, double extensions, traversal names, and MIME mismatches', () => {
    const mzHeader = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
    const spoofed = scanBytesForMalware('sample.pdf', mzHeader);
    assert.equal(spoofed.allowedToSeal, false);

    const doubleExt = scanBytesForMalware('receipt.pdf.exe', new Uint8Array([1, 2, 3]));
    assert.equal(doubleExt.allowedToSeal, false);

    const traversal = scanBytesForMalware('../../secret.txt', new Uint8Array([65, 66, 67]));
    assert.equal(traversal.allowedToSeal, false);
    assert.equal(sanitizeUploadFilename('../../etc/passwd'), 'passwd');

    const activePdf = scanBytesForMalware(
      'form.pdf',
      new TextEncoder().encode('%PDF-1.7 /JavaScript (app.alert(1))')
    );
    assert.equal(activePdf.allowedToSeal, false);

    assert.equal(validateDeclaredMimeType('application/pdf', 'PNG Image').ok, false);
    assert.equal(validateDeclaredMimeType('application/x-msdownload', 'Plain / Custom Binary').ok, false);
    assert.equal(validateDeclaredMimeType('application/pdf', 'PDF Document').ok, true);
  });
});

describe('Rate limiting, auth RBAC, monitoring, and environment validation', () => {
  it('allows legitimate traffic and blocks bursts per policy', () => {
    const store = new MemoryRateLimitStore(50);
    assert.equal(store.increment('auth:ip1', 60_000, 2).allowed, true);
    assert.equal(store.increment('auth:ip1', 60_000, 2).allowed, true);
    assert.equal(store.increment('auth:ip1', 60_000, 2).allowed, false);
    // Different IP unaffected
    assert.equal(store.increment('auth:ip2', 60_000, 2).allowed, true);
  });

  it('logs sanitized security events with type filtering and zero raw secrets', () => {
    logSecurityEvent({
      type: 'auth_failure',
      severity: 'medium',
      route: '/api/session/login',
      summary: 'Expired token rejected.',
      actorHint: '203.0.113.42',
    });
    logSecurityEvent({
      type: 'invalid_proof',
      severity: 'low',
      route: '/api/verify-proof',
      summary: 'Merkle root mismatch.',
      actorHint: '203.0.113.42',
      source: 'simulated',
    });

    const filtered = querySecurityEvents({ type: 'auth_failure' });
    assert.equal(filtered.length, 1);
    assert.ok(!filtered[0].actorRef.includes('203.0.113.42'), 'Raw IP must be hashed');

    const summary = getSecurityEventSummary();
    assert.equal(summary.total, 2);
    assert.equal(summary.liveCount, 1);
    assert.equal(summary.simulatedCount, 1);
  });

  it('enforces server-side admin RBAC and production env validation', () => {
    const regularUser = { uid: 'u1', email: 'user@example.com', email_verified: true } as unknown as DecodedIdToken;
    const claimedAdmin = { uid: 'u2', email: 'a@example.com', admin: true } as unknown as DecodedIdToken;
    const envWithAdmin = { ADMIN_EMAILS: 'ops@example.com' };
    const allowlistedAdmin = { uid: 'u3', email: 'ops@example.com', email_verified: true } as unknown as DecodedIdToken;
    const unverifiedAdminEmail = { uid: 'u4', email: 'ops@example.com', email_verified: false } as unknown as DecodedIdToken;

    assert.equal(isAdminIdentity(regularUser, envWithAdmin), false);
    assert.equal(isAdminIdentity(claimedAdmin, envWithAdmin), true);
    assert.equal(isAdminIdentity(allowlistedAdmin, envWithAdmin), true);
    assert.equal(isAdminIdentity(unverifiedAdminEmail, envWithAdmin), false);

    const badProd = validateEnvironment({ NODE_ENV: 'production' });
    assert.equal(badProd.ok, false);
    assert.ok(badProd.errors.length >= 3);

    const goodProd = validateEnvironment({
      NODE_ENV: 'production',
      DATA_ENCRYPTION_KEY: 'f'.repeat(64),
      DATA_ENCRYPTION_PREVIOUS_KEYS: '',
      RATE_LIMIT_STORE_URL: '',
      DATABASE_URL: 'postgresql://user:pass@db.internal:5432/amaanat',
      APP_URL: 'https://amaanat.example.org',
    });
    assert.equal(goodProd.ok, true);
    assert.equal(goodProd.errors.length, 0);

    process.env['DATA_ENCRYPTION_KEY'] = 'f'.repeat(64);
    process.env['DATA_ENCRYPTION_PREVIOUS_KEYS'] = '';
    const packed = encryptAtRest({ ok: true });
    assert.deepEqual(decryptAtRest(packed), { ok: true });
  });
});

describe('Feature 1–5 validation, privacy, offline sync, and relief reconciliation', () => {
  it('validates Trust Timeline events and rejects unsupported event types or codes', () => {
    const ok = validateTimelineEventInput({
      recordCode: 'AMN-0001',
      eventType: 'record_verified',
      status: 'verified',
      actorRole: 'Public Verifier',
      source: 'verified',
      detail: 'Cryptographic commitment matched registered root.',
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.data?.source, 'verified');

    const badType = validateTimelineEventInput({
      recordCode: 'AMN-0001',
      eventType: 'delete_history',
      status: 'verified',
      actorRole: 'User',
      detail: 'Attempt to forge event.',
    });
    assert.equal(badType.ok, false);

    const badCode = validateTimelineEventInput({
      recordCode: '../admin',
      eventType: 'record_sealed',
      status: 'verified',
      actorRole: 'User',
      detail: 'Invalid code test.',
    });
    assert.equal(badCode.ok, false);
  });

  it('enforces zero-PII privacy rules on One-Scan QR proof generation and token formats', () => {
    const validHash = 'a'.repeat(64);
    const validRoot = 'b'.repeat(64);

    // Must reject any attempt to smuggle private plaintext fields into a QR proof request
    const leaky = validateQrProofCreateInput({
      recordCode: 'AMN-0001',
      commitmentHash: validHash,
      merkleRoot: validRoot,
      merkleSteps: [],
      title: 'Private Family Deed',
      salt: 'secret-salt-value',
    });
    assert.equal(leaky.ok, false);
    assert.ok(leaky.errors.privacy);

    const clean = validateQrProofCreateInput({
      recordCode: 'AMN-0001',
      commitmentHash: validHash,
      merkleRoot: validRoot,
      merkleSteps: [{ siblingHash: 'c'.repeat(64), position: 'right' }],
      sealedAtMs: 1700000000000,
      expiresInDays: 30,
    });
    assert.equal(clean.ok, true);

    assert.equal(isValidPublicToken('0123456789abcdef0123456789abcdef'), true);
    assert.equal(isValidPublicToken('short'), false);
    assert.equal(isValidPublicToken('../etc/passwd'), false);
  });

  it('validates Multi-Guardian Attestation roles and rejects malformed reviewer requests', () => {
    const valid = validateGuardianAttestationCreate({
      recordCode: 'AMN-0002',
      commitmentHash: 'd'.repeat(64),
      guardianLabel: 'M. Sharma',
      guardianRole: 'Teacher',
      guardianContactHint: 'Science Lab',
      expiresInDays: 14,
      source: 'verified',
    });
    assert.equal(valid.ok, true);
    assert.equal(valid.data?.guardianRole, 'Teacher');

    const badRole = validateGuardianAttestationCreate({
      recordCode: 'AMN-0002',
      commitmentHash: 'd'.repeat(64),
      guardianLabel: 'Someone',
      guardianRole: 'SuperAdminRoot',
      expiresInDays: 14,
    });
    assert.equal(badRole.ok, false);
    assert.ok(badRole.errors.guardianRole);
  });

  it('prevents post-delete ID collisions and reconciles Offline Proof Vault sync batches safely', () => {
    // Even if AMN-0002 was deleted leaving [AMN-0001, AMN-0004], next code must be AMN-0005
    assert.equal(buildNextRecordCode(['AMN-0001', 'AMN-0004']), 'AMN-0005');
    assert.equal(buildNextRecordCode([]), 'AMN-0001');

    const makeDummyRecord = (id: string) => ({
      id,
      index: 0,
      category: 'Sample Household Record' as const,
      title: `Offline Record ${id}`,
      district: 'Demo District A',
      custodianInitials: 'FM',
      summary: 'Prepared offline while connectivity was unavailable.',
      salt: '0123456789abcdef0123456789abcdef',
      commitmentHash: 'a'.repeat(64),
      sealedCommitmentHash: 'a'.repeat(64),
      previousBlockHash: GENESIS_PREV_HASH,
      blockHash: 'b'.repeat(64),
      sealedBlockHash: 'b'.repeat(64),
      sealedAt: 1700000000000,
      guardianThreshold: 2,
      guardianTotal: 3,
      tampered: false,
    });

    const item1 = createOfflineVaultEntry(makeDummyRecord('AMN-0005'), true);
    const item2 = createOfflineVaultEntry(makeDummyRecord('AMN-0006'), true);
    const item3 = createOfflineVaultEntry(makeDummyRecord('AMN-0007'), true);

    // Must never falsely claim on-chain anchoring while offline
    assert.equal(item1.onChainAnchored, false);
    assert.equal(item1.syncStatus, 'pending_sync');

    const reconciled = reconcileOfflineSyncBatch(
      [item1, item2, item3],
      {
        synced: ['AMN-0005'],
        skipped: ['AMN-0006'], // idempotent retry
        conflicts: [{ recordCode: 'AMN-0007', reason: 'Version mismatch on AMN-0007' }],
      },
      1700000050000
    );

    assert.equal(reconciled[0].syncStatus, 'synchronised');
    assert.equal(reconciled[1].syncStatus, 'synchronised');
    assert.equal(reconciled[2].syncStatus, 'conflict');
    assert.equal(reconciled[2].conflictReason, 'Version mismatch on AMN-0007');
  });

  it('reconciles Relief Transparency Dashboard accounting figures accurately across states', () => {
    // Locked state: 18,000 donated, 0 reserved, 0 claimed, 0 refunded -> 18,000 available
    const locked = computeReliefAccounting({
      totalDonations: 18000,
      totalReserved: 0,
      totalClaimed: 0,
      totalRefunded: 0,
    });
    assert.equal(locked.contractBalance, 18000);
    assert.equal(locked.availableBalance, 18000);

    // Triggered & partially claimed: 18,000 donated, 18,000 reserved, 4,500 claimed -> 13,500 balance, 0 unreserved
    const partial = computeReliefAccounting({
      totalDonations: 18000,
      totalReserved: 18000,
      totalClaimed: 4500,
      totalRefunded: 0,
    });
    assert.equal(partial.contractBalance, 13500);
    assert.equal(partial.outstandingReserved, 13500);
    assert.equal(partial.availableBalance, 0);

    // Surplus donation pool: 25,000 donated, 18,000 reserved, 9,000 claimed -> 16,000 balance, 7,000 unreserved
    const surplus = computeReliefAccounting({
      totalDonations: 25000,
      totalReserved: 18000,
      totalClaimed: 9000,
      totalRefunded: 0,
    });
    assert.equal(surplus.contractBalance, 16000);
    assert.equal(surplus.outstandingReserved, 9000);
    assert.equal(surplus.availableBalance, 7000);
  });
});

