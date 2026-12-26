import crypto from 'crypto';

/**
 * Server-side cryptographic verification helpers using Node crypto + constant-time
 * digest comparison so client-supplied hashes and Merkle proofs are never trusted
 * without independent recomputation.
 */

const HEX_64_RE = /^[a-f0-9]{64}$/i;

export const GENESIS_PREV_HASH =
  '0000000000000000000000000000000000000000000000000000000000000000';

export function sha256HexNode(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!HEX_64_RE.test(a) || !HEX_64_RE.test(b)) return false;
  const bufA = Buffer.from(a.toLowerCase(), 'hex');
  const bufB = Buffer.from(b.toLowerCase(), 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function computeCanonicalCommitmentServer(params: {
  category: string;
  title: string;
  district: string;
  summary: string;
  salt: string;
  fileDigest?: string;
  fileName?: string;
  fileSize?: number;
}): string {
  const digestRef =
    params.fileDigest ?? (params.fileName ? `${params.fileName}:${params.fileSize ?? 0}` : 'none');
  const canonical = JSON.stringify({
    v: '1',
    category: params.category,
    title: params.title.trim(),
    district: params.district.trim(),
    summary: params.summary.trim(),
    fileDigest: digestRef,
    salt: params.salt,
  });
  return sha256HexNode(canonical);
}

export function computeBlockHashServer(
  index: number,
  previousBlockHash: string,
  commitmentHash: string,
  sealedAt: number
): string {
  return sha256HexNode(`${index}|${previousBlockHash}|${commitmentHash}|${sealedAt}`);
}

export const MERKLE_SPEC_VERSION = 2 as const;
export type MerkleVersion = 1 | 2;

export interface ProofStepInput {
  siblingHash: string;
  position: 'left' | 'right';
}

export function hashMerkleLeafServer(commitmentHex: string): string {
  const bytes = Buffer.from(commitmentHex.toLowerCase(), 'hex');
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([Buffer.from([0x00]), bytes]))
    .digest('hex');
}

export function hashMerkleNodeServer(leftHex: string, rightHex: string): string {
  const leftBytes = Buffer.from(leftHex.toLowerCase(), 'hex');
  const rightBytes = Buffer.from(rightHex.toLowerCase(), 'hex');
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([Buffer.from([0x01]), leftBytes, rightBytes]))
    .digest('hex');
}

export function verifyMerkleProofServer(
  leafHash: string,
  steps: ProofStepInput[],
  expectedRoot: string,
  version: MerkleVersion = MERKLE_SPEC_VERSION
): { valid: boolean; computedRoot?: string; reason?: string; version: MerkleVersion } {
  if (!HEX_64_RE.test(leafHash)) {
    return {
      valid: false,
      reason: 'Leaf commitment must be a 64-character hex SHA-256 hash.',
      version,
    };
  }
  if (!HEX_64_RE.test(expectedRoot)) {
    return {
      valid: false,
      reason: 'Expected root must be a 64-character hex SHA-256 hash.',
      version,
    };
  }
  if (!Array.isArray(steps) || steps.length > 64) {
    return {
      valid: false,
      reason: 'Merkle proof steps must be an array of at most 64 items.',
      version,
    };
  }

  let computed =
    version === 2 ? hashMerkleLeafServer(leafHash) : leafHash.toLowerCase();

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (
      !step ||
      typeof step !== 'object' ||
      !HEX_64_RE.test(step.siblingHash) ||
      (step.position !== 'left' && step.position !== 'right')
    ) {
      return { valid: false, reason: `Malformed proof step at index ${i}.`, version };
    }
    const sibling = step.siblingHash.toLowerCase();
    if (version === 2) {
      computed =
        step.position === 'left'
          ? hashMerkleNodeServer(sibling, computed)
          : hashMerkleNodeServer(computed, sibling);
    } else {
      computed =
        step.position === 'left'
          ? sha256HexNode(sibling + computed)
          : sha256HexNode(computed + sibling);
    }
  }

  const valid = timingSafeEqualHex(computed, expectedRoot);
  return {
    valid,
    computedRoot: computed,
    reason: valid ? undefined : 'Computed Merkle root does not match expected checkpoint root.',
    version,
  };
}

export function buildMerkleTreeServer(leaves: string[]): string[][] {
  if (leaves.length === 0) {
    return [[sha256HexNode('AMAANAT_EMPTY_ROOT_V2')]];
  }
  const levels: string[][] = [leaves.map((l) => hashMerkleLeafServer(l))];
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      if (i + 1 < current.length) {
        next.push(hashMerkleNodeServer(current[i], current[i + 1]));
      } else {
        // Odd-node promotion (never duplicate rightmost node)
        next.push(current[i]);
      }
    }
    levels.push(next);
  }
  return levels;
}

export function buildMerkleProofServer(
  leaves: string[],
  targetIndex: number
): { rootHash: string; steps: ProofStepInput[]; version: MerkleVersion } | null {
  if (targetIndex < 0 || targetIndex >= leaves.length) return null;
  const tree = buildMerkleTreeServer(leaves);
  const rootHash = tree[tree.length - 1][0];
  const steps: ProofStepInput[] = [];
  let idx = targetIndex;
  for (let level = 0; level < tree.length - 1; level++) {
    const layer = tree[level];
    const isRightNode = idx % 2 === 1;
    if (!isRightNode && idx + 1 >= layer.length) {
      // Node was promoted without a sibling at this level
      idx = Math.floor(idx / 2);
      continue;
    }
    const siblingIdx = isRightNode ? idx - 1 : idx + 1;
    steps.push({
      siblingHash: layer[siblingIdx],
      position: isRightNode ? 'left' : 'right',
    });
    idx = Math.floor(idx / 2);
  }
  return { rootHash, steps, version: MERKLE_SPEC_VERSION };
}

export function verifyRecordIntegrityOnWrite(input: {
  category: string;
  title: string;
  district: string;
  summary: string;
  salt: string;
  fileDigest?: string;
  fileName?: string;
  fileSize?: number;
  commitmentHash: string;
  sealedCommitmentHash: string;
  previousBlockHash: string;
  blockHash: string;
  sealedBlockHash: string;
  sealedAt: number;
  expectedIndex?: number;
  expectedPreviousBlockHash?: string;
}): { ok: boolean; reason?: string; recomputedCommitment: string; recomputedBlockHash?: string } {
  const recomputedCommitment = computeCanonicalCommitmentServer({
    category: input.category,
    title: input.title,
    district: input.district,
    summary: input.summary,
    salt: input.salt,
    fileDigest: input.fileDigest,
    fileName: input.fileName,
    fileSize: input.fileSize,
  });

  if (
    !timingSafeEqualHex(input.commitmentHash, recomputedCommitment) ||
    !timingSafeEqualHex(input.sealedCommitmentHash, recomputedCommitment)
  ) {
    return {
      ok: false,
      reason: 'Submitted commitment hash does not match server-recomputed canonical commitment.',
      recomputedCommitment,
    };
  }

  if (!HEX_64_RE.test(input.previousBlockHash)) {
    return {
      ok: false,
      reason: 'Invalid previousBlockHash digest.',
      recomputedCommitment,
    };
  }

  if (
    typeof input.expectedPreviousBlockHash === 'string' &&
    !timingSafeEqualHex(input.previousBlockHash, input.expectedPreviousBlockHash)
  ) {
    return {
      ok: false,
      reason: 'Submitted previousBlockHash does not match the latest stored block hash.',
      recomputedCommitment,
    };
  }

  if (!timingSafeEqualHex(input.blockHash, input.sealedBlockHash)) {
    return {
      ok: false,
      reason: 'blockHash and sealedBlockHash mismatch.',
      recomputedCommitment,
    };
  }

  if (
    typeof input.expectedIndex !== 'number' ||
    !Number.isInteger(input.expectedIndex) ||
    input.expectedIndex < 0
  ) {
    return {
      ok: false,
      reason: 'Server-derived expectedIndex is required to verify block hash continuity.',
      recomputedCommitment,
    };
  }

  const expectedBlock = computeBlockHashServer(
    input.expectedIndex,
    input.previousBlockHash,
    recomputedCommitment,
    input.sealedAt
  );
  if (!timingSafeEqualHex(input.blockHash, expectedBlock)) {
    return {
      ok: false,
      reason: 'Submitted blockHash does not match server-recomputed block hash.',
      recomputedCommitment,
      recomputedBlockHash: expectedBlock,
    };
  }

  return { ok: true, recomputedCommitment, recomputedBlockHash: expectedBlock };
}

