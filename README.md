# Amaanat — Proof That Outlives Rain

Tamper-evident record commitment ledger built for disaster-resilient documentation and transparent relief distribution demos.

**Why blockchain?** The blockchain lets anyone check a record existed in this form, without having to trust our server.

**Demo Video:** [Watch the walkthrough on Loom](https://www.loom.com/share/d648f44dd7d54839bf47c41c335e079a)

**Live Sepolia Contracts:** [`AmaanatRegistry`](https://sepolia.etherscan.io/address/0x5c9E16561Cfcd384E63695984a21E2fE625A4bFA) · [`AmaanatReliefEscrow`](https://sepolia.etherscan.io/address/0x2adEBD94881c0Cb932742D409E3D2bBE45DCEa15)

**Verified Sepolia Transaction:** [`0x42ce…a34d` on Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x42cee47f322e7a8f378db725eaa2f36f7c52257d29578c2210dcb281e286a34d)

Records are fingerprinted client-side with salted SHA-256 hashing, chained inside an authenticated Merkle v2 proof structure, stored encrypted at rest in PostgreSQL using versioned AES-256-GCM AAD-bound envelopes, and optionally anchored to Solidity smart contracts on Ethereum Sepolia.

> **Demo & Scope Notice:** Amaanat is a hackathon demonstration using fictional sample records and optional testnet smart contracts. It is **not** a legal, notarization, or production financial disbursement service.

---

## Architecture

```text
Browser (React 19 + Vite + Web Crypto)
  ├── Salted SHA-256 commitments & Merkle v2 proofs (client-side)
  ├── Offline Proof Vault (local queue & reconciliation)
  └── Optional wallet connection via ethers v6 (Sepolia testnet)
         │
         ▼  Firebase ID Token (Bearer) + CSRF / Origin checks
Express API (server.ts)
  ├── Server-side cryptographic verification & sequential hash-chain enforcement
  ├── AES-256-GCM AAD-bound envelope encryption (key-ID versioned, rotatable)
  ├── Input validation, plain-text sanitization, WAF guards & rate limiting
  └── Hashed-at-rest QR verification tokens & guardian invite tokens
         │
         ▼  Drizzle ORM (node-postgres)
PostgreSQL
  ├── users                 (monotonic record sequence counter)
  ├── witness_records       (encrypted payloads + hash chain)
  ├── timeline_events       (audit trail of sealing/recovery/attestation events)
  ├── guardian_attestations (hashed invite tokens, role verification, atomic ack)
  └── qr_proof_tokens       (hashed zero-PII verification links)

Smart Contracts (Solidity 0.8.24, EVM: paris, Foundry-tested)
  ├── contracts/AmaanatRegistry.sol     (root anchoring, 2-step admin, 2-of-3 recovery)
  └── contracts/AmaanatReliefEscrow.sol (oracle quorum, pause-safe claims & refunds)
```

---

## Key Features

- **Seal Vault (`SealVault.tsx`)** — Create salted SHA-256 record commitments with server-enforced sequential hash chains, monotonic record codes, and mid-chain delete protection.
- **Proof Verifier & Forge Demo (`ProofVerifier.tsx`, `ForgeDemoPanel.tsx`)** — Recompute commitments and verify Merkle v2 inclusion proofs live; toggle a simulated tamper to watch verification fail immediately.
- **Zero-PII QR Proof Sharing (`QrProofModal.tsx`, `PublicVerifyPage.tsx`)** — Share verification links backed by SHA-256-hashed database tokens, honest anchor status, and non-leaking revoked/expired responses.
- **Multi-Guardian Attestations & Recovery (`GuardianAttestations.tsx`, `GuardianRecovery.tsx`)** — Atomic invite-token acknowledgements blocking self-approval on non-simulated invites. Real 2-of-3 timelocked recovery with TTL expiry lives in `contracts/AmaanatRegistry.sol` (deployed on Sepolia), and `SealVault.tsx` lets users enter real guardian wallet addresses and recovery quorum when sealing on-chain (falling back to 1-of-1 demo mode only if left blank); `GuardianRecovery.tsx` provides an interactive visual walkthrough.
- **Trust Timeline (`TrustTimeline.tsx`)** — Chronological event trail distinguishing client-reported timestamps from server receipt times.
- **Offline Proof Vault (`OfflineVaultPanel.tsx`)** — Queue records offline with conflict-safe sync reconciliation and past-timestamp support for offline-captured seals.
- **Relief Escrow Transparency (`ReliefEscrow.tsx`, `DeployPanelModal.tsx`)** — Reconcile funded, reserved, claimed, and sweepable escrow balances with minimum trigger floors and post-deadline accounting.
- **Security Monitor (`SecurityMonitor.tsx`)** — Admin-gated view (`ADMIN_EMAILS`, verified email required) displaying sanitized security events with zero raw secrets.

---

## Smart Contracts

Compiled with **`solc 0.8.24`** (`evmVersion: paris`, optimizer enabled, `200` runs) and tested via both **Foundry** and real **@ethereumjs/vm** execution in Node:

| Contract | Purpose | Sepolia Deployment | Security Properties |
| --- | --- | --- | --- |
| `contracts/AmaanatRegistry.sol` | Merkle root registry & wallet recovery | [`0x5c9E…4bFA`](https://sepolia.etherscan.io/address/0x5c9E16561Cfcd384E63695984a21E2fE625A4bFA) | Two-step admin transfer with `isRootPublisher` rotation, per-candidate guardian recovery voting (blocks griefing/stalling), recovery timelock & TTL expiry, atomic supersede, pause-safe recovery |
| `contracts/AmaanatReliefEscrow.sol` | Parametric flood-relief escrow | [`0x2adE…Ea15`](https://sepolia.etherscan.io/address/0x2adEBD94881c0Cb932742D409E3D2bBE45DCEa15) | Multi-oracle quorum allowing distinct signers on identical readings, dust-balance trigger floor (`allocation >= payoutPerFamily / 4`), reentrancy protection, O(1) allocation, pause-safe claims & refunds, post-deadline sweep |

Pre-compiled artifacts live in `src/lib/contract-artifacts.ts` and are checked byte-for-byte against fresh `solc 0.8.24` compilation in `tests/item11-13`.

---

## 2-Minute Hackathon Demo Flow

1. **Seal a sample record** in *Seal Vault* to generate its client-side salted SHA-256 commitment and chained block hash.
2. **Demonstrate tamper resistance** using *Forge Demo* / *Proof Verifier* — alter a single character and verify the commitment and Merkle v2 proof fail.
3. **Generate a zero-PII QR proof** and open the public verification view to show authenticity without exposing private plaintext fields.
4. **Show offline resilience** via *Offline Proof Vault* and review the event trail in *Trust Timeline*.
5. **Walk through recovery & relief transparency** in *Guardian Recovery* and *Relief Escrow* (optionally connecting a Sepolia wallet).

---

## Local Quickstart

### Prerequisites

- Node.js `22+` (CI uses Node `24`) and [Bun](https://bun.sh)
- PostgreSQL `15+` (with `psql`)
- Optional: [Foundry](https://book.getfoundry.sh/) (`forge`) for Solidity tests

### 1. Install dependencies

```bash
bun install --frozen-lockfile
```

### 2. Configure environment

Copy `.env.example` to `.env` and fill in your local values (never commit `.env`):

```bash
cp .env.example .env
```

Minimum variables for local development & tests:

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (or set `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) |
| `DATA_ENCRYPTION_KEY` | 64-hex-char AES-256 key (`openssl rand -hex 32`) — required in production |
| `APP_URL` | Public HTTPS origin of the deployed app (required in production) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` / `FIREBASE_PROJECT_ID` | Server-side Firebase token verification config outside GCP ADC |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Optional Firebase Web Client config (required for Google Sign-In; leave blank for Guest Demo Mode) |
| `VITE_NETWORK_NAME`, `VITE_CHAIN_ID`, `VITE_RPC_URL`, `VITE_EXPLORER_URL`, `VITE_REGISTRY_ADDRESS`, `VITE_ESCROW_ADDRESS` | Public Sepolia testnet config (pre-filled in `.env.example` with the live deployed contracts) |
| `ADMIN_EMAILS` | Comma-separated verified emails allowed to view `/api/admin/security-events` |
| `RATE_LIMIT_STORE_URL` / `RATE_LIMIT_STORE_TOKEN` | Optional Upstash/Redis REST store for multi-instance rate limiting |

### 3. Apply database migrations

```bash
for file in drizzle/*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
done
```

### 4. Start the app

```bash
bun run dev
```

The Express server and Vite frontend run together on `http://localhost:3000`.

---

## Verification & CI Commands

GitHub Actions (`.github/workflows/pre-publish-check.yml`) runs these checks on every push and pull request to `main`:

```bash
bun run lint                     # Strict TypeScript check (tsc --noEmit)
bun run lint:code                # oxlint (--deny-warnings)
bun run test:all                 # Full 26-suite / 87-test suite (requires PostgreSQL)
bun run test:contracts           # Real EVM contract tests (@ethereumjs/vm)
bun run test:security            # Encryption, WAF, RBAC & crypto verification tests
bun run build                    # Vite production build
bun audit --audit-level=high     # Dependency security audit
forge test -vvv                  # Foundry Solidity security tests (contracts/test/Amaanat.t.sol)
```

---

## Pre-Deployment Checklist

- Once deployed to a custom domain, optionally add a `Policy: https://<your-domain>/#legal` line to `public/.well-known/security.txt`.
- Set strong production secrets (`DATA_ENCRYPTION_KEY`, `APP_URL`, `DATABASE_URL` or `SQL_*`, Firebase Admin credentials, and `ADMIN_EMAILS`) in your hosting environment.
- Ensure `.env` and `.aistudio/` are never committed to GitHub (both are listed in `.gitignore`).
- Review [`docs/MERKLE_SPEC.md`](docs/MERKLE_SPEC.md) for the canonical Merkle v2 hashing specification.

---

## License

Application code and smart contracts are licensed under **MIT** (see [`LICENSE`](LICENSE) and SPDX headers in `contracts/`). Generated contract artifacts carry **Apache-2.0**.
