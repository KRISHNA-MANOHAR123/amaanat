# Amaanat Merkle Tree Specification (v2)

**Spec Version:** `2`  
**Status:** Normative across TypeScript Server (`src/lib/server-crypto.ts`), TypeScript Browser Client (`src/lib/crypto.ts`), and Solidity (`contracts/AmaanatRegistry.sol`).

---

## 1. Motivation

Version 1 of Amaanat's Merkle tree hashed raw commitments directly as leaves and concatenated hex strings (`sha256(left + right)`), while duplicating the rightmost node on odd-length layers. That design had two well-known vulnerabilities:
1. **Second-preimage (leaf/node confusion):** An internal node could be presented as a leaf commitment because leaves and internal nodes shared the same hash domain.
2. **Odd-node duplication malleability:** A 3-leaf tree `[A, B, C]` produced the exact same Merkle root as a 4-leaf tree `[A, B, C, C]`.

Version 2 eliminates both flaws with byte-level domain separation and odd-node promotion.

---

## 2. Hash Functions (Binary Byte Encoding)

All commitments and node digests are **32-byte raw SHA-256 digests** (`bytes32` in Solidity; 64 lowercase hex characters in JSON/TypeScript converted to 32 raw bytes before hashing).

### 2.1 Leaf Hash (`0x00` domain prefix — 33 bytes input)
```text
H_leaf(commitment) = SHA-256( 0x00 || bytes32(commitment) )
```
- **Node.js:** `sha256(Buffer.concat([Buffer.from([0x00]), Buffer.from(commitmentHex, 'hex')]))`
- **Web Crypto:** `crypto.subtle.digest('SHA-256', Uint8Array([0x00, ...hexToBytes(commitmentHex)]))`
- **Solidity:** `sha256(abi.encodePacked(bytes1(0x00), commitment))`

### 2.2 Internal Node Hash (`0x01` domain prefix — 65 bytes input)
```text
H_node(left, right) = SHA-256( 0x01 || bytes32(left) || bytes32(right) )
```
- **Node.js:** `sha256(Buffer.concat([Buffer.from([0x01]), Buffer.from(leftHex, 'hex'), Buffer.from(rightHex, 'hex')]))`
- **Web Crypto:** `crypto.subtle.digest('SHA-256', Uint8Array([0x01, ...hexToBytes(leftHex), ...hexToBytes(rightHex)]))`
- **Solidity:** `sha256(abi.encodePacked(bytes1(0x01), left, right))`

### 2.3 Empty Tree
An empty tree (`0` leaves) has root `SHA-256(utf8("AMAANAT_EMPTY_ROOT_V2"))`.

---

## 3. Tree Construction & Odd-Node Promotion

Given ordered commitments `[c_0, c_1, ..., c_{n-1}]`:
1. Compute level `0`: `L_0[i] = H_leaf(c_i)` for `0 <= i < n`.
2. While `len(L_k) > 1`:
   - For `i = 0, 2, 4, ...`:
     - If `i + 1 < len(L_k)`, append `H_node(L_k[i], L_k[i + 1])`.
     - Else (unpaired rightmost node on an odd-length layer), **promote `L_k[i]` unchanged** to `L_{k+1}`.
3. The single remaining digest is the Merkle root.

---

## 4. Inclusion Proof Format & Verification

Each proof step is `{ siblingHash: bytes32, position: "left" | "right" }` (in Solidity, parallel arrays `bytes32[] siblings` and `bool[] isLeftSibling`).

- If a target node is promoted without a sibling on a given level, **no proof step is emitted for that level**.
- Verification of `(commitment, steps, expectedRoot)`:
  1. Reject if `commitment == 0x00..00` or `steps.length > 64`.
  2. Set `computed = H_leaf(commitment)`.
  3. For each step:
     - If `position == "left"` (`isLeftSibling == true`): `computed = H_node(siblingHash, computed)`.
     - Else (`position == "right"`): `computed = H_node(computed, siblingHash)`.
  4. Return constant-time equality `computed == expectedRoot`.

---

## 5. Legacy v1 Compatibility

Stored `qr_proof_tokens` rows include an explicit `merkle_version` integer column:
- Legacy rows default to `merkle_version = 1` and are verified with the legacy v1 algorithm when explicitly queried by token, never silently invalidated.
- All newly generated QR proof tokens and checkpoints use `merkle_version = 2`.

---

## 6. Deterministic Cross-Implementation Test Vectors

Input commitments:
- `c0 = sha256("amaanat-vector-0")`
- `c1 = sha256("amaanat-vector-1")`
- `c2 = sha256("amaanat-vector-2")`
- `c3 = sha256("amaanat-vector-3")`
- `c4 = sha256("amaanat-vector-4")`

Verified identically in `tests/ama03-merkle.test.ts` (TypeScript server + Web Crypto client) and `contracts/test/Amaanat.t.sol` + `tests/contracts-evm.test.ts` (Solidity `AmaanatRegistry.verifyInclusion`):
- 1 leaf `[c0]`: `root = H_leaf(c0)`, `steps = []`
- 2 leaves `[c0, c1]`: `root = H_node(H_leaf(c0), H_leaf(c1))`
- 3 leaves `[c0, c1, c2]`: `root = H_node(H_node(H_leaf(c0), H_leaf(c1)), H_leaf(c2))`
  - Proof for `c2` has **1 step**: `[{ siblingHash: H_node(H_leaf(c0), H_leaf(c1)), position: "left" }]`
- 4 leaves `[c0, c1, c2, c3]`: `root = H_node(H_node(H_leaf(c0), H_leaf(c1)), H_node(H_leaf(c2), H_leaf(c3)))`
- 5 leaves `[c0, c1, c2, c3, c4]`: `root = H_node(H_node(H_node(H_leaf(c0), H_leaf(c1)), H_node(H_leaf(c2), H_leaf(c3))), H_leaf(c4))`

