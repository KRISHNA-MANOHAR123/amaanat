/**
 * Amaanat Client-Side Cryptographic Engine
 * Uses the native Web Crypto API (SHA-256) in the browser to compute salted commitments
 * and Merkle v2 proofs. Raw binary files are hashed locally and never uploaded;
 * signed-in metadata fields are transmitted over HTTPS and encrypted at rest on the server
 * using a server-managed AES-256-GCM key (not client-held end-to-end encryption).
 */

export type RecordCategory =
  | 'Sample Household Record'
  | 'Sample Work Log'
  | 'Sample Relief Record'
  | 'Sample Voice or Video Note';

export interface WitnessRecord {
  id: string;
  index: number;
  category: RecordCategory;
  title: string;
  district: string;
  custodianInitials: string;
  summary: string;
  fileName?: string;
  fileSize?: number;
  fileDigest?: string;
  /** Secret salt kept privately by the family to prevent rainbow-table guessing. */
  salt: string;
  /** SHA-256 of canonical payload + salt (what actually gets anchored). */
  commitmentHash: string;
  /** Original un-tampered commitment hash captured when sealed. */
  sealedCommitmentHash: string;
  /** Linked hash of previous block in the tamper-evident chain. */
  previousBlockHash: string;
  /** Resulting block hash linking index, commitment, previous hash, and timestamp. */
  blockHash: string;
  /** Original block hash captured when sealed. */
  sealedBlockHash: string;
  /** Client-reported Unix timestamp (ms) included in the blockHash. */
  sealedAt: number;
  /** Authoritative ISO-8601 server receipt timestamp when persisted to PostgreSQL. */
  serverReceivedAt?: string | null;
  /** Explicit provenance label for `sealedAt`. */
  timestampAuthority?: 'client_reported';
  /** Configured guardian threshold metadata (note: web key-recovery walkthrough is a UI simulation, not Shamir secret sharing). */
  guardianThreshold: number;
  guardianTotal: number;
  /** Server-side chain verification status (never claim verified for local guest demo records). */
  chainIntegrityStatus?: 'verified' | 'legacy_unverified' | 'local_demo';
  /** Simulated tamper flag when user edits summary post-seal. */
  tampered?: boolean;
}

export interface MerkleStep {
  siblingHash: string;
  position: 'left' | 'right';
  combinedHash: string;
  level: number;
}

export interface MerkleProofResult {
  leafHash: string;
  rootHash: string;
  steps: MerkleStep[];
  verified: boolean;
}

export interface IntegrityCheck {
  recordId: string;
  index: number;
  recomputedCommitment: string;
  recomputedBlockHash: string;
  commitmentValid: boolean;
  linkValid: boolean;
  blockValid: boolean;
  overallValid: boolean;
}

const encoder = new TextEncoder();

export async function sha256Hex(input: string): Promise<string> {
  const data = encoder.encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashFileBytes(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function shortHash(hash: string, lead = 8, tail = 6): string {
  if (!hash || hash.length <= lead + tail + 2) return hash;
  return `${hash.slice(0, lead)}…${hash.slice(-tail)}`;
}

export async function computeCommitment(
  category: RecordCategory,
  title: string,
  district: string,
  summary: string,
  salt: string,
  fileDigest?: string
): Promise<string> {
  const canonical = JSON.stringify({
    v: '1',
    category,
    title: title.trim(),
    district: district.trim(),
    summary: summary.trim(),
    fileDigest: fileDigest ?? 'none',
    salt,
  });
  return sha256Hex(canonical);
}

export async function computeBlockHash(
  index: number,
  previousBlockHash: string,
  commitmentHash: string,
  sealedAt: number
): Promise<string> {
  return sha256Hex(`${index}|${previousBlockHash}|${commitmentHash}|${sealedAt}`);
}

export const GENESIS_PREV_HASH =
  '0000000000000000000000000000000000000000000000000000000000000000';

export const MERKLE_SPEC_VERSION = 2 as const;

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.toLowerCase().replace(/^0x/, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Bytes(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashMerkleLeaf(commitmentHex: string): Promise<string> {
  const leafBytes = hexToBytes(commitmentHex);
  const buf = new Uint8Array(1 + leafBytes.length);
  buf[0] = 0x00;
  buf.set(leafBytes, 1);
  return sha256Bytes(buf);
}

export async function hashMerkleNode(leftHex: string, rightHex: string): Promise<string> {
  const leftBytes = hexToBytes(leftHex);
  const rightBytes = hexToBytes(rightHex);
  const buf = new Uint8Array(1 + leftBytes.length + rightBytes.length);
  buf[0] = 0x01;
  buf.set(leftBytes, 1);
  buf.set(rightBytes, 1 + leftBytes.length);
  return sha256Bytes(buf);
}

/**
 * Domain-separated, non-malleable positional Merkle tree (Merkle Spec v2):
 * - Leaf hash: SHA-256(0x00 || 32-byte commitment)
 * - Node hash: SHA-256(0x01 || 32-byte left || 32-byte right)
 * - Odd rightmost node is promoted unchanged (never duplicated).
 */
export async function buildMerkleTree(leaves: string[]): Promise<string[][]> {
  if (leaves.length === 0) {
    return [[await sha256Hex('AMAANAT_EMPTY_ROOT_V2')]];
  }
  const hashedLeaves = await Promise.all(leaves.map((l) => hashMerkleLeaf(l)));
  const levels: string[][] = [hashedLeaves];
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      if (i + 1 < current.length) {
        next.push(await hashMerkleNode(current[i], current[i + 1]));
      } else {
        // Odd-node promotion (no duplication malleability)
        next.push(current[i]);
      }
    }
    levels.push(next);
  }
  return levels;
}

export async function getMerkleProof(
  leaves: string[],
  targetIndex: number
): Promise<MerkleProofResult> {
  const tree = await buildMerkleTree(leaves);
  const rootHash = tree[tree.length - 1][0];
  const leafHash = leaves[targetIndex];
  const steps: MerkleStep[] = [];

  let idx = targetIndex;
  for (let level = 0; level < tree.length - 1; level++) {
    const layer = tree[level];
    const isRightNode = idx % 2 === 1;
    if (!isRightNode && idx + 1 >= layer.length) {
      // Unpaired odd node promoted directly to next level
      idx = Math.floor(idx / 2);
      continue;
    }
    const siblingIdx = isRightNode ? idx - 1 : idx + 1;
    const siblingHash = layer[siblingIdx];
    const left = isRightNode ? siblingHash : layer[idx];
    const right = isRightNode ? layer[idx] : siblingHash;
    const combinedHash = await hashMerkleNode(left, right);

    steps.push({
      siblingHash,
      position: isRightNode ? 'left' : 'right',
      combinedHash,
      level: level + 1,
    });
    idx = Math.floor(idx / 2);
  }

  const verified = await verifyMerkleProof(leafHash, steps, rootHash, 2);
  return { leafHash, rootHash, steps, verified };
}

export async function verifyMerkleProof(
  leafHash: string,
  steps: Array<{ siblingHash: string; position: 'left' | 'right' }>,
  expectedRoot: string,
  version: 1 | 2 = MERKLE_SPEC_VERSION
): Promise<boolean> {
  let computed = version === 2 ? await hashMerkleLeaf(leafHash) : leafHash.toLowerCase();
  for (const step of steps) {
    if (version === 2) {
      computed =
        step.position === 'left'
          ? await hashMerkleNode(step.siblingHash, computed)
          : await hashMerkleNode(computed, step.siblingHash);
    } else {
      computed =
        step.position === 'left'
          ? await sha256Hex(step.siblingHash.toLowerCase() + computed)
          : await sha256Hex(computed + step.siblingHash.toLowerCase());
    }
  }
  return computed === expectedRoot.toLowerCase();
}

export async function verifyChainIntegrity(
  records: WitnessRecord[]
): Promise<{ checks: IntegrityCheck[]; allValid: boolean; firstBrokenIndex: number | null }> {
  const checks: IntegrityCheck[] = [];
  let firstBrokenIndex: number | null = null;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const expectedPrev = i === 0 ? GENESIS_PREV_HASH : records[i - 1].sealedBlockHash;
    const recomputedCommitment = await computeCommitment(
      r.category,
      r.title,
      r.district,
      r.summary,
      r.salt,
      r.fileDigest ?? (r.fileName ? `${r.fileName}:${r.fileSize ?? 0}` : undefined)
    );
    const recomputedBlockHash = await computeBlockHash(
      r.index,
      r.previousBlockHash,
      recomputedCommitment,
      r.sealedAt
    );

    const commitmentValid = recomputedCommitment === r.sealedCommitmentHash;
    const linkValid = r.previousBlockHash === expectedPrev && (i === 0 || checks[i - 1].blockValid);
    const blockValid = recomputedBlockHash === r.sealedBlockHash && linkValid;
    const overallValid = commitmentValid && linkValid && blockValid;

    if (!overallValid && firstBrokenIndex === null) {
      firstBrokenIndex = i;
    }

    checks.push({
      recordId: r.id,
      index: r.index,
      recomputedCommitment,
      recomputedBlockHash,
      commitmentValid,
      linkValid,
      blockValid,
      overallValid,
    });
  }

  return {
    checks,
    allValid: firstBrokenIndex === null,
    firstBrokenIndex,
  };
}

export async function createWitnessRecord(params: {
  index: number;
  category: RecordCategory;
  title: string;
  district: string;
  custodianInitials: string;
  summary: string;
  previousBlockHash: string;
  fileName?: string;
  fileSize?: number;
  fileDigest?: string;
  guardianThreshold?: number;
  guardianTotal?: number;
  sealedAt?: number;
  salt?: string;
  id?: string;
}): Promise<WitnessRecord> {
  const salt = params.salt ?? generateSalt();
  const sealedAt = params.sealedAt ?? Date.now();
  const commitmentHash = await computeCommitment(
    params.category,
    params.title,
    params.district,
    params.summary,
    salt,
    params.fileDigest
      ? params.fileDigest
      : params.fileName
        ? `${params.fileName}:${params.fileSize ?? 0}`
        : undefined
  );
  const blockHash = await computeBlockHash(
    params.index,
    params.previousBlockHash,
    commitmentHash,
    sealedAt
  );

  return {
    id: params.id ?? `AMN-${String(params.index + 1).padStart(4, '0')}`,
    index: params.index,
    category: params.category,
    title: params.title.trim(),
    district: params.district.trim(),
    custodianInitials: params.custodianInitials.trim().toUpperCase().slice(0, 4) || 'FM',
    summary: params.summary.trim(),
    fileName: params.fileName,
    fileSize: params.fileSize,
    fileDigest: params.fileDigest,
    salt,
    commitmentHash,
    sealedCommitmentHash: commitmentHash,
    previousBlockHash: params.previousBlockHash,
    blockHash,
    sealedBlockHash: blockHash,
    sealedAt,
    guardianThreshold: params.guardianThreshold ?? 2,
    guardianTotal: params.guardianTotal ?? 3,
    tampered: false,
  };
}

