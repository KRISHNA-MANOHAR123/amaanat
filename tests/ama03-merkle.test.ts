

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  buildMerkleProofServer,
  buildMerkleTreeServer,
  sha256HexNode,
  verifyMerkleProofServer,
} from '../src/lib/server-crypto.ts';
import {
  buildMerkleTree,
  getMerkleProof,
  verifyMerkleProof,
} from '../src/lib/crypto.ts';

function refLeaf(commitmentHex: string): string {
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([Buffer.from([0x00]), Buffer.from(commitmentHex, 'hex')]))
    .digest('hex');
}

function refNode(leftHex: string, rightHex: string): string {
  return crypto
    .createHash('sha256')
    .update(
      Buffer.concat([
        Buffer.from([0x01]),
        Buffer.from(leftHex, 'hex'),
        Buffer.from(rightHex, 'hex'),
      ])
    )
    .digest('hex');
}

describe('AMA-03: Domain-separated non-malleable Merkle v2 across server & client', () => {
  const c0 = sha256HexNode('amaanat-vector-0');
  const c1 = sha256HexNode('amaanat-vector-1');
  const c2 = sha256HexNode('amaanat-vector-2');
  const c3 = sha256HexNode('amaanat-vector-3');
  const c4 = sha256HexNode('amaanat-vector-4');

  it('prevents second-preimage attack (internal node presented as a leaf)', async () => {
    const leaves = [c0, c1, c2, c3];
    const serverTree = buildMerkleTreeServer(leaves);
    const root = serverTree[serverTree.length - 1][0];
    // Take an internal node from level 1 and try to present it as a leaf with its sibling
    const internalLeft = serverTree[1][0];
    const internalRight = serverTree[1][1];

    const forgedServer = verifyMerkleProofServer(
      internalLeft,
      [{ siblingHash: internalRight, position: 'right' }],
      root
    );
    assert.equal(
      forgedServer.valid,
      false,
      'Internal node presented as leaf must FAIL server verification due to 0x00/0x01 domain separation'
    );

    const forgedClient = await verifyMerkleProof(
      internalLeft,
      [{ siblingHash: internalRight, position: 'right' }],
      root
    );
    assert.equal(
      forgedClient,
      false,
      'Internal node presented as leaf must FAIL client verification due to 0x00/0x01 domain separation'
    );
  });

  it('prevents odd-node duplication malleability ([A,B,C] root != [A,B,C,C] root)', async () => {
    const root3Server = buildMerkleTreeServer([c0, c1, c2]).at(-1)![0];
    const root3DupServer = buildMerkleTreeServer([c0, c1, c2, c2]).at(-1)![0];
    assert.notEqual(
      root3Server,
      root3DupServer,
      'Odd-node promotion must ensure [A,B,C] and [A,B,C,C] produce distinct Merkle roots'
    );

    const root3Client = (await buildMerkleTree([c0, c1, c2])).at(-1)![0];
    const root3DupClient = (await buildMerkleTree([c0, c1, c2, c2])).at(-1)![0];
    assert.notEqual(root3Client, root3DupClient);
  });

  it('matches exact 0x00/0x01 binary reference vectors across TS server and TS client for 1, 2, 3, 4, 5 leaves', async () => {
    const l0 = refLeaf(c0);
    const l1 = refLeaf(c1);
    const l2 = refLeaf(c2);
    const l3 = refLeaf(c3);
    const l4 = refLeaf(c4);

    const expectedRoots: Array<{ leaves: string[]; expectedRoot: string }> = [
      { leaves: [c0], expectedRoot: l0 },
      { leaves: [c0, c1], expectedRoot: refNode(l0, l1) },
      { leaves: [c0, c1, c2], expectedRoot: refNode(refNode(l0, l1), l2) },
      {
        leaves: [c0, c1, c2, c3],
        expectedRoot: refNode(refNode(l0, l1), refNode(l2, l3)),
      },
      {
        leaves: [c0, c1, c2, c3, c4],
        expectedRoot: refNode(refNode(refNode(l0, l1), refNode(l2, l3)), l4),
      },
    ];

    for (const vec of expectedRoots) {
      const sTree = buildMerkleTreeServer(vec.leaves);
      const cTree = await buildMerkleTree(vec.leaves);
      assert.equal(sTree.at(-1)![0], vec.expectedRoot, `Server root mismatch for ${vec.leaves.length} leaves`);
      assert.equal(cTree.at(-1)![0], vec.expectedRoot, `Client root mismatch for ${vec.leaves.length} leaves`);

      for (let i = 0; i < vec.leaves.length; i++) {
        const sProof = buildMerkleProofServer(vec.leaves, i);
        const cProof = await getMerkleProof(vec.leaves, i);
        assert.ok(sProof);
        assert.equal(sProof!.rootHash, vec.expectedRoot);
        assert.equal(cProof.rootHash, vec.expectedRoot);
        assert.equal(cProof.verified, true);
        assert.deepEqual(
          cProof.steps.map((s) => ({ siblingHash: s.siblingHash, position: s.position })),
          sProof!.steps,
          `Server and client proof steps must match for n=${vec.leaves.length}, idx=${i}`
        );

        const sVer = verifyMerkleProofServer(vec.leaves[i], sProof!.steps, vec.expectedRoot);
        assert.equal(sVer.valid, true);
        const cVer = await verifyMerkleProof(vec.leaves[i], cProof.steps, vec.expectedRoot);
        assert.equal(cVer, true);
      }
    }
  });

  it('retains explicit legacy v1 proof verification without silently invalidating old tokens', () => {
    const legacyRoot = sha256HexNode(c0 + c1);
    const v1Check = verifyMerkleProofServer(
      c0,
      [{ siblingHash: c1, position: 'right' }],
      legacyRoot,
      1
    );
    assert.equal(v1Check.valid, true, 'Explicit v1 mode must still verify legacy stored tokens');

    const v2Reject = verifyMerkleProofServer(
      c0,
      [{ siblingHash: c1, position: 'right' }],
      legacyRoot,
      2
    );
    assert.equal(v2Reject.valid, false, 'v2 verifier must reject legacy unseparated root');
  });
});

