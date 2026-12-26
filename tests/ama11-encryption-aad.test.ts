

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildRecordAad,
  decryptAtRest,
  encryptAtRest,
  rotateEncryptedEnvelope,
} from '../src/lib/encryption.ts';

describe('AMA-11: AES-256-GCM AAD Context Binding & Key Rotation', () => {
  it('binds ciphertext to (userId, recordCode) AAD so swapped database rows fail authentication', () => {
    process.env.DATA_ENCRYPTION_KEY = 'a'.repeat(64);
    process.env.DATA_ENCRYPTION_KEY_ID = 'k1';
    delete process.env.DATA_ENCRYPTION_PREVIOUS_KEYS;

    const aadUser1RecA = buildRecordAad(101, 'AMN-2026-0001');
    const aadUser2RecA = buildRecordAad(202, 'AMN-2026-0001');
    const aadUser1RecB = buildRecordAad(101, 'AMN-2026-0002');

    const packed = encryptAtRest({ title: 'Family Land Deed', salt: 's1' }, aadUser1RecA);
    assert.ok(packed.startsWith('v3:k1:'), `Expected v3 envelope prefix when AAD is provided, got ${packed.slice(0, 10)}`);

    // Correct AAD decrypts cleanly
    const ok = decryptAtRest<{ title: string; salt: string }>(packed, aadUser1RecA);
    assert.equal(ok?.title, 'Family Land Deed');

    // Row swapped to another user MUST fail GCM authentication
    const swappedUser = decryptAtRest(packed, aadUser2RecA);
    assert.equal(swappedUser, null, 'Swapped user AAD must fail decryption');

    // Row swapped to another recordCode MUST fail GCM authentication
    const swappedCode = decryptAtRest(packed, aadUser1RecB);
    assert.equal(swappedCode, null, 'Swapped recordCode AAD must fail decryption');

    // Missing AAD on a v3 envelope MUST fail decryption
    const missingAad = decryptAtRest(packed);
    assert.equal(missingAad, null, 'Missing AAD on v3 envelope must fail decryption');
  });

  it('preserves v2 backward compatibility and rotates v2/v3 ciphertexts cleanly across keys', () => {
    const key1 = '1'.repeat(64);
    const key2 = '2'.repeat(64);

    // Legacy v2 ciphertext (no AAD)
    process.env.DATA_ENCRYPTION_KEY = key1;
    process.env.DATA_ENCRYPTION_KEY_ID = 'k1';
    delete process.env.DATA_ENCRYPTION_PREVIOUS_KEYS;
    const legacyV2 = encryptAtRest({ title: 'Legacy Record' });
    assert.ok(legacyV2.startsWith('v2:k1:'));

    // Rotate active key to k2 with k1 in DATA_ENCRYPTION_PREVIOUS_KEYS
    process.env.DATA_ENCRYPTION_KEY = key2;
    process.env.DATA_ENCRYPTION_KEY_ID = 'k2';
    process.env.DATA_ENCRYPTION_PREVIOUS_KEYS = `k1=${key1}`;

    const aad = buildRecordAad(7, 'AMN-LEGACY-1');
    // Reading legacy v2 even when expectedAad is supplied must still succeed for migration
    const decodedLegacy = decryptAtRest<{ title: string }>(legacyV2, aad);
    assert.equal(decodedLegacy?.title, 'Legacy Record');

    // Re-encrypting into v3 with k2 + AAD binds it to new key and AAD
    const rotated = rotateEncryptedEnvelope(legacyV2, aad);
    assert.ok(rotated?.startsWith('v3:k2:'));
    assert.equal(decryptAtRest<{ title: string }>(rotated!, aad)?.title, 'Legacy Record');
    assert.equal(decryptAtRest(rotated!, buildRecordAad(999, 'AMN-LEGACY-1')), null);
  });
});

