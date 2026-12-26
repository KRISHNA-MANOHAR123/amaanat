/**
 * Shared Side-by-Side Input Validation & Third-Party HTML/URL Sanitization
 * Imported identically by BOTH the React client AND the Express backend so
 * every field enforces the exact same allowlist, format, and length rules.
 */

export const ALLOWED_CATEGORIES = [
  'Sample Household Record',
  'Sample Work Log',
  'Sample Relief Record',
  'Sample Voice or Video Note',
] as const;

export type ValidCategory = (typeof ALLOWED_CATEGORIES)[number];

const HEX_HASH_RE = /^[a-f0-9]{64}$/i;
export const MAX_RECORD_CODE_SEQ = 99_999_999;
const RECORD_CODE_RE = /^AMN-\d{4,9}$/;
const INITIALS_RE = /^[A-Z0-9]{1,4}$/;
const SAFE_FILENAME_RE = /^(?!.*\.\.)[a-zA-Z0-9._\-\s()]{1,160}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateLoginEmail(raw: unknown): ValidationResult<string> {
  const cleaned = sanitizePlainText(raw, 254).toLowerCase();
  if (!cleaned || !EMAIL_RE.test(cleaned)) {
    return {
      ok: false,
      errors: { email: 'Enter a valid email address before continuing.' },
    };
  }
  return { ok: true, errors: {}, data: cleaned };
}

/**
 * Normalizes untrusted plain text by stripping invisible control characters and
 * active HTML script/embed blocks while preserving legitimate testimony containing
 * angle brackets (`<`, `>`), inequalities, or prose. React escapes all rendered
 * text nodes automatically; never inject plain-text fields via raw HTML sinks.
 */
export function sanitizePlainText(input: unknown, maxLength = 2000): string {
  if (typeof input !== 'string') return '';
  return input
    // Remove invisible ASCII control characters (except newline/tab)
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    // Strip explicit active HTML blocks (<script>, <iframe>, <style>, etc.) without mangling prose containing < or >
    .replace(/<\s*(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates any dynamic or third-party URL, permitting only https:, http:,
 * or same-origin relative/blob media URLs.
 */
export function sanitizeSafeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (trimmed.startsWith('blob:')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  errors: Record<string, string>;
}

export interface SealRecordInputDTO {
  id: string;
  category: ValidCategory;
  title: string;
  district: string;
  custodianInitials: string;
  summary: string;
  fileName?: string;
  fileSize?: number;
  fileDigest?: string;
  salt: string;
  commitmentHash: string;
  sealedCommitmentHash: string;
  previousBlockHash: string;
  blockHash: string;
  sealedBlockHash: string;
  guardianThreshold: number;
  guardianTotal: number;
  sealedAt: number;
}

export function validateNewRecordFields(raw: {
  category: unknown;
  title: unknown;
  district: unknown;
  custodianInitials: unknown;
  summary: unknown;
  fileName?: unknown;
  fileSize?: unknown;
  fileDigest?: unknown;
}): ValidationResult<{
  category: ValidCategory;
  title: string;
  district: string;
  custodianInitials: string;
  summary: string;
  fileName?: string;
  fileSize?: number;
  fileDigest?: string;
}> {
  const errors: Record<string, string> = {};

  if (
    typeof raw.category !== 'string' ||
    !ALLOWED_CATEGORIES.includes(raw.category as ValidCategory)
  ) {
    errors.category = 'Choose a valid record type from the list.';
  }

  const title = sanitizePlainText(raw.title, 160);
  if (title.length < 3) {
    errors.title = 'Enter a title of at least 3 characters.';
  }

  const district = sanitizePlainText(raw.district, 120);
  if (district.length < 2) {
    errors.district = 'Enter a valid city or district name.';
  }

  const rawInitials = sanitizePlainText(raw.custodianInitials, 4).toUpperCase();
  const custodianInitials = rawInitials || 'FM';
  if (!INITIALS_RE.test(custodianInitials)) {
    errors.custodianInitials = 'Use 1 to 4 letters or numbers only.';
  }

  const summary = sanitizePlainText(raw.summary, 2000);
  if (summary.length < 10) {
    errors.summary = 'Provide at least 10 characters describing the record.';
  }

  let fileName: string | undefined;
  let fileSize: number | undefined;
  let fileDigest: string | undefined;

  if (raw.fileName !== undefined && raw.fileName !== null && raw.fileName !== '') {
    const cleanedName = sanitizePlainText(raw.fileName, 160);
    if (!SAFE_FILENAME_RE.test(cleanedName)) {
      errors.fileName = 'Attachment filename contains unsupported characters.';
    } else {
      fileName = cleanedName;
    }
  }

  if (raw.fileSize !== undefined && raw.fileSize !== null) {
    if (typeof raw.fileSize !== 'number' || !Number.isFinite(raw.fileSize) || raw.fileSize < 0 || raw.fileSize > 100 * 1024 * 1024) {
      errors.fileSize = 'File size must be between 0 bytes and 100 MB.';
    } else {
      fileSize = Math.floor(raw.fileSize);
    }
  }

  if (raw.fileDigest !== undefined && raw.fileDigest !== null && raw.fileDigest !== '') {
    if (typeof raw.fileDigest !== 'string' || !HEX_HASH_RE.test(raw.fileDigest)) {
      errors.fileDigest = 'File digest must be a valid SHA-256 hex value.';
    } else {
      fileDigest = raw.fileDigest.toLowerCase();
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: {},
    data: {
      category: raw.category as ValidCategory,
      title,
      district,
      custodianInitials,
      summary,
      fileName,
      fileSize,
      fileDigest,
    },
  };
}

export function validateRecordPayloadForApi(body: unknown): ValidationResult<SealRecordInputDTO> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: { body: 'Request body must be a JSON object.' } };
  }
  const b = body as Record<string, unknown>;

  // Block mass-assignment attempts where a caller tries to spoof ownership or privileges
  for (const forbidden of [
    'userId',
    'user_id',
    'ownerUid',
    'owner',
    'role',
    'isAdmin',
    'admin',
    'permissions',
  ]) {
    if (forbidden in b) {
      return {
        ok: false,
        errors: { authorization: 'Ownership fields are assigned strictly by the server.' },
      };
    }
  }

  const base = validateNewRecordFields({
    category: b.category,
    title: b.title,
    district: b.district,
    custodianInitials: b.custodianInitials,
    summary: b.summary,
    fileName: b.fileName,
    fileSize: b.fileSize,
    fileDigest: b.fileDigest,
  });

  const errors: Record<string, string> = { ...base.errors };

  if (!isValidRecordCode(b.id)) {
    errors.id = 'Invalid record code format (expected AMN-0001).';
  }
  if (typeof b.salt !== 'string' || !/^[a-f0-9]{16,128}$/i.test(b.salt)) {
    errors.salt = 'Invalid salt format.';
  }
  for (const key of [
    'commitmentHash',
    'sealedCommitmentHash',
    'previousBlockHash',
    'blockHash',
    'sealedBlockHash',
  ] as const) {
    if (typeof b[key] !== 'string' || !HEX_HASH_RE.test(b[key] as string)) {
      errors[key] = `${key} must be a 64-character SHA-256 hex digest.`;
    }
  }

  const guardianThreshold =
    typeof b.guardianThreshold === 'number' && Number.isInteger(b.guardianThreshold)
      ? b.guardianThreshold
      : 2;
  const guardianTotal =
    typeof b.guardianTotal === 'number' && Number.isInteger(b.guardianTotal)
      ? b.guardianTotal
      : 3;
  if (guardianThreshold < 1 || guardianTotal < guardianThreshold || guardianTotal > 5) {
    errors.guardianThreshold = 'Guardian quorum must be between 1 and 5.';
  }

  const sealedAt =
    typeof b.sealedAt === 'number' && Number.isFinite(b.sealedAt) && b.sealedAt > 0
      ? Math.floor(b.sealedAt)
      : Date.now();

  if (Object.keys(errors).length > 0 || !base.data) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: {},
    data: {
      id: b.id as string,
      ...base.data,
      salt: (b.salt as string).toLowerCase(),
      commitmentHash: (b.commitmentHash as string).toLowerCase(),
      sealedCommitmentHash: (b.sealedCommitmentHash as string).toLowerCase(),
      previousBlockHash: (b.previousBlockHash as string).toLowerCase(),
      blockHash: (b.blockHash as string).toLowerCase(),
      sealedBlockHash: (b.sealedBlockHash as string).toLowerCase(),
      guardianThreshold,
      guardianTotal,
      sealedAt,
    },
  };
}

export const MAX_SEALED_AT_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MIN_VALID_SEALED_AT_MS = 1577836800000; // 2020-01-01T00:00:00Z

/**
 * Item 8 (Option A): Preserves the existing blockHash formula so offline pre-sealing
 * continues working, while enforcing server clock bounds on client-reported `sealedAt`:
 * - Always rejects timestamps > 5 minutes in the future (online and offline sync).
 * - On online POST/PUT (`enforceOnlineClockWindow: true` and not `fromOfflineSync`),
 *   rejects timestamps outside ±5 minutes of server time.
 */
export function validateSealedAtWindow(
  sealedAtMs: number,
  options: {
    fromOfflineSync?: boolean;
    enforceOnlineClockWindow?: boolean;
    nowMs?: number;
  } = {}
): { ok: boolean; reason?: string } {
  const nowMs = options.nowMs ?? Date.now();
  if (!Number.isFinite(sealedAtMs) || sealedAtMs < MIN_VALID_SEALED_AT_MS) {
    return { ok: false, reason: 'Invalid client-reported seal timestamp.' };
  }
  if (sealedAtMs > nowMs + MAX_SEALED_AT_CLOCK_SKEW_MS) {
    return {
      ok: false,
      reason: 'Client-reported sealedAt timestamp cannot be more than 5 minutes in the future.',
    };
  }
  if (
    options.enforceOnlineClockWindow &&
    !options.fromOfflineSync &&
    sealedAtMs < nowMs - MAX_SEALED_AT_CLOCK_SKEW_MS
  ) {
    return {
      ok: false,
      reason:
        'Client-reported sealedAt timestamp must be within ±5 minutes of server time for online sealing.',
    };
  }
  return { ok: true };
}

export function isValidRecordCode(code: unknown): code is string {
  if (typeof code !== 'string' || !RECORD_CODE_RE.test(code)) return false;
  const seq = Number.parseInt(code.slice(4), 10);
  return Number.isSafeInteger(seq) && seq >= 1 && seq <= MAX_RECORD_CODE_SEQ;
}

export const ALLOWED_TIMELINE_EVENT_TYPES = [
  'record_created',
  'record_sealed',
  'proof_generated',
  'record_verified',
  'new_version_submitted',
  'guardian_acknowledgement_received',
  'guardian_invitation_revoked',
  'verification_failed',
  'offline_synced',
] as const;

export type TimelineEventType = (typeof ALLOWED_TIMELINE_EVENT_TYPES)[number];

export const ALLOWED_TIMELINE_STATUSES = [
  'verified',
  'failed',
  'pending',
  'recorded',
] as const;

export type TimelineStatus = (typeof ALLOWED_TIMELINE_STATUSES)[number];

export const ALLOWED_GUARDIAN_ROLES = [
  'Teacher',
  'Lab Assistant',
  'Administrator',
  'Department Head',
  'Community Witness',
  'Field Auditor',
  'Reviewer',
] as const;

export type GuardianRole = (typeof ALLOWED_GUARDIAN_ROLES)[number];

const PUBLIC_TOKEN_RE = /^[a-f0-9]{32}$/i;
const TX_HASH_RE = /^0x[a-f0-9]{64}$/i;

export function isValidPublicToken(token: unknown): token is string {
  return typeof token === 'string' && PUBLIC_TOKEN_RE.test(token.trim());
}

export function validateTimelineEventInput(body: unknown): ValidationResult<{
  recordCode: string;
  eventType: TimelineEventType;
  status: TimelineStatus;
  actorRole: string;
  source: 'verified' | 'simulated';
  detail: string;
}> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: { body: 'Timeline event payload must be a JSON object.' } };
  }
  const b = body as Record<string, unknown>;
  const errors: Record<string, string> = {};

  if (!isValidRecordCode(b.recordCode)) {
    errors.recordCode = 'Invalid record code format.';
  }
  if (
    typeof b.eventType !== 'string' ||
    !ALLOWED_TIMELINE_EVENT_TYPES.includes(b.eventType as TimelineEventType)
  ) {
    errors.eventType = 'Unsupported timeline event type.';
  }
  const status =
    typeof b.status === 'string' &&
    ALLOWED_TIMELINE_STATUSES.includes(b.status as TimelineStatus)
      ? (b.status as TimelineStatus)
      : 'recorded';
  const actorRole = sanitizePlainText(b.actorRole, 60) || 'Record Owner';
  const source = b.source === 'simulated' ? 'simulated' : 'verified';
  const detail = sanitizePlainText(b.detail, 320);
  if (detail.length < 4) {
    errors.detail = 'Event detail must be at least 4 characters.';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: {},
    data: {
      recordCode: b.recordCode as string,
      eventType: b.eventType as TimelineEventType,
      status,
      actorRole,
      source,
      detail,
    },
  };
}

export function validateQrProofCreateInput(body: unknown): ValidationResult<{
  recordCode: string;
  commitmentHash: string;
  merkleRoot: string;
  merkleSteps: Array<{ siblingHash: string; position: 'left' | 'right' }>;
  sealedAtMs: number;
  chainTxHash?: string;
  chainNetwork?: string;
  expiresInDays?: number;
}> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: { body: 'QR proof request must be a JSON object.' } };
  }
  const b = body as Record<string, unknown>;
  const errors: Record<string, string> = {};

  // Reject any attempt to smuggle private plaintext fields into a public QR token
  for (const privateField of ['title', 'summary', 'salt', 'fileName', 'email', 'district']) {
    if (privateField in b) {
      return {
        ok: false,
        errors: {
          privacy: 'Private record fields must never be included in public QR proof requests.',
        },
      };
    }
  }

  if (!isValidRecordCode(b.recordCode)) {
    errors.recordCode = 'Invalid record code.';
  }
  if (typeof b.commitmentHash !== 'string' || !HEX_HASH_RE.test(b.commitmentHash)) {
    errors.commitmentHash = 'Commitment hash must be a 64-character SHA-256 hex digest.';
  }
  if (typeof b.merkleRoot !== 'string' || !HEX_HASH_RE.test(b.merkleRoot)) {
    errors.merkleRoot = 'Merkle root must be a 64-character SHA-256 hex digest.';
  }

  const rawSteps = Array.isArray(b.merkleSteps) ? b.merkleSteps : [];
  const merkleSteps: Array<{ siblingHash: string; position: 'left' | 'right' }> = [];
  if (rawSteps.length > 64) {
    errors.merkleSteps = 'Merkle proof cannot exceed 64 steps.';
  } else {
    for (let i = 0; i < rawSteps.length; i++) {
      const step = rawSteps[i] as Record<string, unknown> | null;
      if (
        !step ||
        typeof step !== 'object' ||
        typeof step.siblingHash !== 'string' ||
        !HEX_HASH_RE.test(step.siblingHash) ||
        (step.position !== 'left' && step.position !== 'right')
      ) {
        errors.merkleSteps = `Invalid Merkle proof step at index ${i}.`;
        break;
      }
      merkleSteps.push({
        siblingHash: step.siblingHash.toLowerCase(),
        position: step.position,
      });
    }
  }

  let chainTxHash: string | undefined;
  if (b.chainTxHash !== undefined && b.chainTxHash !== null && b.chainTxHash !== '') {
    if (typeof b.chainTxHash !== 'string' || !TX_HASH_RE.test(b.chainTxHash.trim())) {
      errors.chainTxHash = 'Transaction hash must be a 0x-prefixed 64-hex string.';
    } else {
      chainTxHash = b.chainTxHash.trim().toLowerCase();
    }
  }

  const chainNetwork =
    typeof b.chainNetwork === 'string' && b.chainNetwork.trim()
      ? sanitizePlainText(b.chainNetwork, 48)
      : undefined;

  const sealedAtMs =
    typeof b.sealedAtMs === 'number' && Number.isFinite(b.sealedAtMs) && b.sealedAtMs > 0
      ? Math.floor(b.sealedAtMs)
      : Date.now();

  let expiresInDays: number | undefined;
  if (b.expiresInDays !== undefined && b.expiresInDays !== null) {
    if (
      typeof b.expiresInDays !== 'number' ||
      !Number.isInteger(b.expiresInDays) ||
      b.expiresInDays < 1 ||
      b.expiresInDays > 365
    ) {
      errors.expiresInDays = 'Expiry must be between 1 and 365 days.';
    } else {
      expiresInDays = b.expiresInDays;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: {},
    data: {
      recordCode: b.recordCode as string,
      commitmentHash: (b.commitmentHash as string).toLowerCase(),
      merkleRoot: (b.merkleRoot as string).toLowerCase(),
      merkleSteps,
      sealedAtMs,
      chainTxHash,
      chainNetwork,
      expiresInDays,
    },
  };
}

export function validateGuardianAttestationCreate(body: unknown): ValidationResult<{
  recordCode: string;
  commitmentHash: string;
  guardianLabel: string;
  guardianRole: GuardianRole;
  guardianContactHint?: string;
  expiresInDays: number;
  source: 'verified' | 'simulated';
}> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: { body: 'Attestation request must be a JSON object.' } };
  }
  const b = body as Record<string, unknown>;
  const errors: Record<string, string> = {};

  if (!isValidRecordCode(b.recordCode)) {
    errors.recordCode = 'Select a valid sealed record.';
  }
  if (typeof b.commitmentHash !== 'string' || !HEX_HASH_RE.test(b.commitmentHash)) {
    errors.commitmentHash = 'Valid commitment hash is required.';
  }
  const guardianLabel = sanitizePlainText(b.guardianLabel, 80);
  if (guardianLabel.length < 2) {
    errors.guardianLabel = 'Enter a guardian or reviewer name (at least 2 characters).';
  }
  if (
    typeof b.guardianRole !== 'string' ||
    !ALLOWED_GUARDIAN_ROLES.includes(b.guardianRole as GuardianRole)
  ) {
    errors.guardianRole = 'Choose a valid reviewer role.';
  }
  const guardianContactHint =
    typeof b.guardianContactHint === 'string' && b.guardianContactHint.trim()
      ? sanitizePlainText(b.guardianContactHint, 120)
      : undefined;

  const expiresInDays =
    typeof b.expiresInDays === 'number' &&
    Number.isInteger(b.expiresInDays) &&
    b.expiresInDays >= 1 &&
    b.expiresInDays <= 90
      ? b.expiresInDays
      : 14;

  const source = b.source === 'simulated' ? 'simulated' : 'verified';

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: {},
    data: {
      recordCode: b.recordCode as string,
      commitmentHash: (b.commitmentHash as string).toLowerCase(),
      guardianLabel,
      guardianRole: b.guardianRole as GuardianRole,
      guardianContactHint,
      expiresInDays,
      source,
    },
  };
}


