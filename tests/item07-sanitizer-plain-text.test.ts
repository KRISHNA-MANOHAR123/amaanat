

/**
 * Item 7 regression test — Sanitizer must not silently delete legitimate plain text
 * containing `<`, `>`, inequalities, or prose mentioning `javascript:`.
 *
 * Ensures:
 * 1. "Paid Rs <500 on 5 May and was owed >300 more." round-trips unchanged through sanitizePlainText & validateRecordPayloadForApi.
 * 2. "x < y and y > z" round-trips unchanged.
 * 3. Plain text containing "javascript:" round-trips unchanged (while executable XSS payloads remain blocked by WAF).
 * 4. Client-side computeCommitment and server-side verifyRecordIntegrityOnWrite produce the exact same commitment hash.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  sanitizePlainText,
  validateNewRecordFields,
  validateRecordPayloadForApi,
} from '../src/lib/validation.ts';
import { computeCommitment } from '../src/lib/crypto.ts';
import {
  computeBlockHashServer,
  computeCanonicalCommitmentServer,
  GENESIS_PREV_HASH,
  verifyRecordIntegrityOnWrite,
} from '../src/lib/server-crypto.ts';
import { evaluateWafPayload } from '../src/lib/security.ts';

describe('Item 7: Plain-text sanitizer preserves real testimony without mangling text or hashes', () => {
  const cases = [
    'Paid Rs <500 on 5 May and was owed >300 more.',
    'Measurements recorded as x < y and y > z during inspection.',
    'The notice mentioned javascript: in a printed URL screenshot.',
  ];

  it('preserves inequalities and prose mentioning javascript: verbatim in sanitizePlainText', () => {
    for (const sample of cases) {
      assert.equal(
        sanitizePlainText(sample, 2000),
        sample,
        `sanitizePlainText must preserve legitimate plain text verbatim: ${sample}`
      );
      assert.equal(
        evaluateWafPayload(sample).safe,
        true,
        `WAF must not false-block legitimate testimony: ${sample}`
      );
    }
  });

  it('round-trips verbatim through validateNewRecordFields, validateRecordPayloadForApi, and client/server commitment verification', async () => {
    for (const sample of cases) {
      const salt = crypto.randomBytes(16).toString('hex');
      const category = 'Sample Work Log' as const;
      const title = 'Wage slip <500 vs >300';
      const district = 'Jaipur';
      const custodianInitials = 'RK';
      const sealedAt = Date.now();

      const formCheck = validateNewRecordFields({
        category,
        title,
        district,
        custodianInitials,
        summary: sample,
      });
      assert.equal(formCheck.ok, true, `validateNewRecordFields failed: ${JSON.stringify(formCheck.errors)}`);
      assert.equal(formCheck.data!.title, title);
      assert.equal(formCheck.data!.summary, sample);

      // Client computes commitment directly from the raw user text
      const clientCommitment = await computeCommitment(category, title, district, sample, salt);
      const serverCommitment = computeCanonicalCommitmentServer({
        category,
        title,
        district,
        summary: sample,
        salt,
      });
      assert.equal(clientCommitment, serverCommitment);

      const blockHash = computeBlockHashServer(0, GENESIS_PREV_HASH, clientCommitment, sealedAt);

      const apiCheck = validateRecordPayloadForApi({
        id: 'AMN-0001',
        category,
        title,
        district,
        custodianInitials,
        summary: sample,
        salt,
        commitmentHash: clientCommitment,
        sealedCommitmentHash: clientCommitment,
        previousBlockHash: GENESIS_PREV_HASH,
        blockHash,
        sealedBlockHash: blockHash,
        guardianThreshold: 2,
        guardianTotal: 3,
        sealedAt,
      });
      assert.equal(apiCheck.ok, true, `validateRecordPayloadForApi failed: ${JSON.stringify(apiCheck.errors)}`);
      assert.equal(apiCheck.data!.title, title);
      assert.equal(apiCheck.data!.summary, sample);

      const integrity = verifyRecordIntegrityOnWrite({
        category: apiCheck.data!.category,
        title: apiCheck.data!.title,
        district: apiCheck.data!.district,
        summary: apiCheck.data!.summary,
        salt: apiCheck.data!.salt,
        commitmentHash: apiCheck.data!.commitmentHash,
        sealedCommitmentHash: apiCheck.data!.sealedCommitmentHash,
        previousBlockHash: apiCheck.data!.previousBlockHash,
        blockHash: apiCheck.data!.blockHash,
        sealedBlockHash: apiCheck.data!.sealedBlockHash,
        sealedAt: apiCheck.data!.sealedAt,
        expectedIndex: 0,
        expectedPreviousBlockHash: GENESIS_PREV_HASH,
      });
      assert.equal(
        integrity.ok,
        true,
        `Server integrity verification must pass for verbatim plain text: ${integrity.reason}`
      );
    }
  });
});

