import crypto from 'crypto';

/**
 * Server-side AES-256-GCM authenticated encryption at rest with key versioning
 * and documented rotation support.
 *
 * Configuration:
 * - Production (`NODE_ENV=production`): REQUIRES `DATA_ENCRYPTION_KEY` (>= 32 chars).
 *   Fails safely (throws) if missing or too weak — never generates ephemeral keys in prod.
 * - Development/Test: Uses `DATA_ENCRYPTION_KEY` when set; otherwise generates an
 *   explicitly flagged in-memory development key (logged once with no secret value).
 *
 * Key Rotation:
 * - `DATA_ENCRYPTION_KEY_ID` (optional, default "k1") labels new ciphertexts (`v2:<keyId>:...`).
 * - `DATA_ENCRYPTION_PREVIOUS_KEYS` (optional JSON or comma-separated `id=secret` entries)
 *   allows decrypting older records during zero-downtime key rotation.
 * - Backward compatible with legacy v1 format (`<iv>:<authTag>:<ciphertext>`).
 */

const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const MIN_SECRET_LENGTH = 32;

let devEphemeralKey: Buffer | null = null;
let warnedDevKey = false;

function deriveKey(rawSecret: string): Buffer {
  // Accept exact 64-char hex keys directly as 32 bytes; otherwise derive with SHA-256.
  if (/^[a-f0-9]{64}$/i.test(rawSecret)) {
    return Buffer.from(rawSecret, 'hex');
  }
  return crypto.createHash('sha256').update(rawSecret, 'utf8').digest();
}

export function getActiveKeyId(): string {
  const raw = (process.env['DATA_ENCRYPTION_KEY_ID'] ?? 'k1').trim();
  return /^[a-zA-Z0-9_-]{1,24}$/.test(raw) ? raw : 'k1';
}

export function validateEncryptionConfig(env: NodeJS.ProcessEnv = process.env): {
  ok: boolean;
  mode: 'configured' | 'dev-ephemeral' | 'dev-derived' | 'invalid';
  reason?: string;
} {
  const isProd = env['NODE_ENV'] === 'production';
  const configured = env['DATA_ENCRYPTION_KEY']?.trim() ?? '';

  if (configured.length >= MIN_SECRET_LENGTH) {
    return { ok: true, mode: 'configured' };
  }
  if (configured.length > 0 && configured.length < MIN_SECRET_LENGTH) {
    if (isProd) {
      return {
        ok: false,
        mode: 'invalid',
        reason: `DATA_ENCRYPTION_KEY must be at least ${MIN_SECRET_LENGTH} characters (64 hex chars recommended).`,
      };
    }
    return {
      ok: true,
      mode: 'dev-derived',
      reason: `DATA_ENCRYPTION_KEY is shorter than ${MIN_SECRET_LENGTH} characters; allowed in development only (use 64 hex chars in production).`,
    };
  }
  if (isProd) {
    return {
      ok: false,
      mode: 'invalid',
      reason: 'DATA_ENCRYPTION_KEY is required in production and cannot fall back to an ephemeral key.',
    };
  }
  return { ok: true, mode: 'dev-ephemeral' };
}

function getMasterKey(): { keyId: string; key: Buffer } {
  const check = validateEncryptionConfig(process.env);
  if (!check.ok) {
    throw new Error(check.reason ?? 'Invalid encryption configuration.');
  }

  const configured = process.env['DATA_ENCRYPTION_KEY']?.trim();
  if (configured) {
    return { keyId: getActiveKeyId(), key: deriveKey(configured) };
  }

  // Strictly development/preview only
  if (!devEphemeralKey) {
    devEphemeralKey = crypto.randomBytes(32);
    if (!warnedDevKey && process.env['NODE_ENV'] !== 'test') {
      warnedDevKey = true;
      console.warn(
        '[Amaanat] DATA_ENCRYPTION_KEY not set in development; using in-memory dev key. Records will not survive restart.'
      );
    }
  }
  return { keyId: 'dev', key: devEphemeralKey };
}

function getPreviousKeys(): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  const raw = process.env['DATA_ENCRYPTION_PREVIOUS_KEYS']?.trim();
  if (!raw || raw === '""' || raw === "''") return map;

  for (const pair of raw.split(',')) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const id = pair.slice(0, eq).trim();
    const secret = pair.slice(eq + 1).trim();
    if (/^[a-zA-Z0-9_-]{1,24}$/.test(id) && secret.length >= MIN_SECRET_LENGTH) {
      map.set(id, deriveKey(secret));
    }
  }
  return map;
}

export function resetDevKeyForTests(): void {
  devEphemeralKey = null;
}

export function buildRecordAad(userId: number, recordCode: string): string {
  return `amaanat:v3:${userId}:${recordCode}`;
}

export function needsEnvelopeUpgrade(packed: string, requireAad = true): boolean {
  if (!packed) return false;
  const { keyId: activeKeyId } = getMasterKey();
  if (requireAad) {
    return !packed.startsWith(`v3:${activeKeyId}:`);
  }
  return !packed.startsWith(`v3:${activeKeyId}:`) && !packed.startsWith(`v2:${activeKeyId}:`);
}

export function encryptAtRest(plaintextObj: Record<string, unknown>, aad?: string): string {
  const { keyId, key } = getMasterKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad !== undefined && aad.length > 0) {
    cipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  const serialized = JSON.stringify(plaintextObj);
  const encrypted = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const version = aad !== undefined && aad.length > 0 ? 'v3' : 'v2';
  return `${version}:${keyId}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptAtRest<T>(packed: string, expectedAad?: string): T | null {
  if (typeof packed !== 'string' || !packed) return null;
  try {
    const parts = packed.split(':');
    let candidateKeys: Buffer[] = [];
    let ivB64: string;
    let tagB64: string;
    let dataB64: string;
    let useAad = false;

    if (parts.length === 5 && (parts[0] === 'v3' || parts[0] === 'v2')) {
      const [version, keyId, iv, tag, data] = parts;
      if (version === 'v3') {
        if (!expectedAad) return null;
        useAad = true;
      }
      ivB64 = iv;
      tagB64 = tag;
      dataB64 = data;
      const active = getMasterKey();
      if (keyId === active.keyId) {
        candidateKeys = [active.key];
      } else {
        const prev = getPreviousKeys().get(keyId);
        if (!prev) return null;
        candidateKeys = [prev];
      }
    } else if (parts.length === 3) {
      // Legacy v1 compatibility (no AAD)
      [ivB64, tagB64, dataB64] = parts;
      const active = getMasterKey();
      candidateKeys = [active.key, ...getPreviousKeys().values()];
    } else {
      return null;
    }

    const ivBuf = Buffer.from(ivB64, 'base64');
    const tagBuf = Buffer.from(tagB64, 'base64');
    const dataBuf = Buffer.from(dataB64, 'base64');

    if (ivBuf.length !== IV_LENGTH_BYTES || tagBuf.length !== AUTH_TAG_LENGTH_BYTES) {
      return null;
    }

    for (const key of candidateKeys) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, ivBuf);
        if (useAad && expectedAad) {
          decipher.setAAD(Buffer.from(expectedAad, 'utf8'));
        }
        decipher.setAuthTag(tagBuf);
        const decrypted = Buffer.concat([decipher.update(dataBuf), decipher.final()]);
        return JSON.parse(decrypted.toString('utf8')) as T;
      } catch {
        // Try next rotated key candidate
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Utility to rotate an already encrypted envelope to the currently active key ID
 * and optionally bind it to an AAD context (upgrading v1/v2 -> v3).
 */
export function rotateEncryptedEnvelope(packed: string, aad?: string): string | null {
  const payload = decryptAtRest<Record<string, unknown>>(packed, aad);
  if (!payload) return null;
  return encryptAtRest(payload, aad);
}

