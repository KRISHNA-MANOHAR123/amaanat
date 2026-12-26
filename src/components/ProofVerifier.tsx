import { useEffect, useRef, useState } from 'react';
import { ExternalLink, AlertTriangle, Check, Search, ShieldCheck, X } from 'lucide-react';
import {
  MerkleProofResult,
  WitnessRecord,
  getMerkleProof,
  shortHash,
} from '../lib/crypto';
import { sanitizePlainText } from '../lib/validation';
import {
  formatWeb3Error,
  getDeploymentConfig,
  shortAddress,
  verifyCommitmentOnChain,
  type OnChainRecordLookup,
} from '../lib/web3';

interface ProofVerifierProps {
  open: boolean;
  records: WitnessRecord[];
  initialRecordId: string | null;
  initialTab?: 'ledger' | 'external';
  onClose: () => void;
}

interface ExternalCheckResult {
  status: 'VERIFIED' | 'INVALID';
  checkedHash: string;
  checkpointId: string | null;
  expectedRoot: string | null;
  computedRoot: string | null;
  verifiedOn: string;
  message: string;
}

export function ProofVerifier({
  open,
  records,
  initialRecordId,
  initialTab = 'ledger',
  onClose,
}: ProofVerifierProps) {
  const [mode, setMode] = useState<'ledger' | 'external'>(initialTab);
  const [selectedId, setSelectedId] = useState<string>('');
  const [proof, setProof] = useState<MerkleProofResult | null>(null);
  const [computing, setComputing] = useState(false);

  // Public cryptographic proof verifier inputs
  const [commitmentInput, setCommitmentInput] = useState('');
  const [rootInput, setRootInput] = useState('');
  const [checkpointInput, setCheckpointInput] = useState('');
  const [stepsJsonInput, setStepsJsonInput] = useState('');
  const [verifyingRemote, setVerifyingRemote] = useState(false);
  const [externalResult, setExternalResult] = useState<ExternalCheckResult | null>(null);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [chainLookupBusy, setChainLookupBusy] = useState(false);
  const [chainLookupResult, setChainLookupResult] = useState<OnChainRecordLookup | null>(null);
  const [chainLookupError, setChainLookupError] = useState<string | null>(null);
  const deployment = getDeploymentConfig();

  const firstRecordIdRef = useRef(records[0]?.id ?? '');
  firstRecordIdRef.current = records[0]?.id ?? '';

  useEffect(() => {
    if (!open) return;
    setMode(initialTab);
    setSelectedId(initialRecordId ?? firstRecordIdRef.current);
    setExternalResult(null);
    setExternalError(null);
  }, [open, initialRecordId, initialTab]);

  useEffect(() => {
    if (!open || mode !== 'ledger' || !selectedId || records.length === 0) return;
    const idx = records.findIndex((r) => r.id === selectedId);
    if (idx === -1) return;

    let cancelled = false;
    setComputing(true);
    getMerkleProof(
      records.map((r) => r.commitmentHash),
      idx
    ).then((result) => {
      if (!cancelled) {
        setProof(result);
        setComputing(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, mode, selectedId, records]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  const selectedRecord = records.find((r) => r.id === selectedId) ?? records[0];
  const isMismatch =
    selectedRecord &&
    selectedRecord.commitmentHash !== selectedRecord.sealedCommitmentHash;

  const handleLoadActiveSample = async () => {
    if (records.length === 0) {
      setExternalError('No records in the active ledger to load a sample proof from.');
      return;
    }
    const idx = 0;
    const res = await getMerkleProof(
      records.map((r) => r.commitmentHash),
      idx
    );
    setCommitmentInput(records[idx].commitmentHash);
    setRootInput(res.rootHash);
    setCheckpointInput('local-epoch-0');
    setStepsJsonInput(
      JSON.stringify(
        res.steps.map((s) => ({ siblingHash: s.siblingHash, position: s.position })),
        null,
        2
      )
    );
    setExternalError(null);
    setExternalResult(null);
  };

  const handleVerifyExternal = async () => {
    setExternalError(null);
    setExternalResult(null);

    const leaf = commitmentInput.trim().toLowerCase();
    let root = rootInput.trim().toLowerCase();
    const rawSteps = stepsJsonInput.trim();

    if (!/^[0-9a-f]{64}$/.test(leaf)) {
      setExternalError('Enter a valid 64-character hexadecimal record commitment hash.');
      return;
    }

    let steps: Array<{ siblingHash: string; position: 'left' | 'right' }> = [];
    if (rawSteps) {
      try {
        const parsed = JSON.parse(rawSteps);
        if (!Array.isArray(parsed)) {
          setExternalError('Merkle proof steps must be a JSON array.');
          return;
        }
        steps = parsed;
      } catch {
        setExternalError('Could not parse Merkle proof JSON array.');
        return;
      }
    }

    if (!root) {
      if (proof?.rootHash) {
        root = proof.rootHash.toLowerCase();
        setRootInput(root);
      } else {
        setExternalError('Enter the expected 64-character checkpoint Merkle root hash.');
        return;
      }
    }

    if (!/^[0-9a-f]{64}$/.test(root)) {
      setExternalError('Checkpoint root must be a 64-character hexadecimal SHA-256 digest.');
      return;
    }

    setVerifyingRemote(true);
    try {
      const response = await fetch('/api/verify-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commitmentHash: leaf,
          rootHash: root,
          checkpointId: sanitizePlainText(checkpointInput, 64) || undefined,
          steps,
        }),
      });
      const data = (await response.json()) as {
        status?: 'VERIFIED' | 'INVALID';
        verified?: boolean;
        checkpointId?: string | null;
        expectedRoot?: string | null;
        computedRoot?: string | null;
        reason?: string;
        note?: string;
        verifiedOn?: string;
        error?: string;
      };

      if (!response.ok) {
        setExternalError(data.error ?? 'Verification request failed.');
        return;
      }

      setExternalResult({
        status: data.verified ? 'VERIFIED' : 'INVALID',
        checkedHash: leaf,
        checkpointId: data.checkpointId ?? null,
        expectedRoot: data.expectedRoot ?? root,
        computedRoot: data.computedRoot ?? null,
        verifiedOn: data.verifiedOn ?? 'server-sha256-timing-safe',
        message: data.verified
          ? data.note ?? 'Cryptographic Merkle inclusion verified without exposing private records.'
          : data.reason ?? 'Computed root does not match the provided checkpoint root.',
      });
    } catch {
      setExternalError('Could not reach server verification endpoint.');
    } finally {
      setVerifyingRemote(false);
    }
  };

  const handleCheckOnChain = async () => {
    setChainLookupError(null);
    setChainLookupResult(null);
    const leaf = commitmentInput.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(leaf)) {
      setChainLookupError('Enter a valid 64-character SHA-256 commitment hash first.');
      return;
    }
    setChainLookupBusy(true);
    try {
      const lookup = await verifyCommitmentOnChain(leaf);
      setChainLookupResult(lookup);
    } catch (err) {
      setChainLookupError(formatWeb3Error(err));
    } finally {
      setChainLookupBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#f8fafc]/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verifier-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-[#475569]/25 bg-[#ffffff] p-6 text-[#0f172a] lg:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#475569]/15 pb-5">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              Public inclusion verifier · SHA-256
            </p>
            <h2
              id="verifier-title"
              className="mt-1.5 font-serif text-3xl font-medium text-[#0f172a]"
            >
              Merkle proof verifier
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verifier"
            className="inline-flex h-9 w-9 items-center justify-center text-[#475569] hover:bg-[#0f172a]/10 hover:text-[#0f172a] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="mt-5 flex gap-6 border-b border-[#475569]/14">
          <button
            type="button"
            onClick={() => setMode('ledger')}
            className={`-mb-[1px] border-b-2 pb-2.5 font-mono text-[11px] uppercase tracking-[0.08em] cursor-pointer ${
              mode === 'ledger'
                ? 'border-[#1d4ed8] text-[#0f172a]'
                : 'border-transparent text-[#475569]/60 hover:text-[#0f172a]'
            }`}
          >
            Inspect record
          </button>
          <button
            type="button"
            onClick={() => setMode('external')}
            className={`-mb-[1px] border-b-2 pb-2.5 font-mono text-[11px] uppercase tracking-[0.08em] cursor-pointer ${
              mode === 'external'
                ? 'border-[#1d4ed8] text-[#0f172a]'
                : 'border-transparent text-[#475569]/60 hover:text-[#0f172a]'
            }`}
          >
            Public proof check
          </button>
        </div>

        {mode === 'external' ? (
          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs leading-[1.6] text-[#475569]">
                Independently verify any commitment + Merkle proof against a checkpoint root on the server. Private records are never exposed.
              </p>
              <button
                type="button"
                onClick={() => void handleLoadActiveSample()}
                className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#1d4ed8] underline underline-offset-4 hover:text-[#0f172a] cursor-pointer"
              >
                Load sample proof
              </button>
            </div>

            <div>
              <label
                htmlFor="verify-commitment"
                className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/80"
              >
                Record commitment hash (SHA-256)
              </label>
              <input
                id="verify-commitment"
                type="text"
                maxLength={64}
                value={commitmentInput}
                onChange={(e) => setCommitmentInput(e.target.value)}
                placeholder="64-character hex commitment hash"
                className="mt-1.5 h-10 w-full border border-[#475569]/25 bg-[#f8fafc] px-3 font-mono text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="verify-root"
                  className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/80"
                >
                  Checkpoint Merkle root
                </label>
                <input
                  id="verify-root"
                  type="text"
                  maxLength={64}
                  value={rootInput}
                  onChange={(e) => setRootInput(e.target.value)}
                  placeholder="64-character hex root hash"
                  className="mt-1.5 h-10 w-full border border-[#475569]/25 bg-[#f8fafc] px-3 font-mono text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="verify-checkpoint"
                  className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/80"
                >
                  Checkpoint / Epoch
                </label>
                <input
                  id="verify-checkpoint"
                  type="text"
                  maxLength={64}
                  value={checkpointInput}
                  onChange={(e) => setCheckpointInput(e.target.value)}
                  placeholder="epoch-0"
                  className="mt-1.5 h-10 w-full border border-[#475569]/25 bg-[#f8fafc] px-3 font-mono text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="verify-steps"
                className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/80"
              >
                Merkle proof steps JSON
              </label>
              <textarea
                id="verify-steps"
                rows={4}
                maxLength={12000}
                value={stepsJsonInput}
                onChange={(e) => setStepsJsonInput(e.target.value)}
                placeholder='[{"siblingHash":"...","position":"right"}]'
                className="mt-1.5 w-full border border-[#475569]/25 bg-[#f8fafc] p-3 font-mono text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
              />
            </div>

            {externalError && (
              <p role="alert" className="font-mono text-[11px] text-[#b45309]">
                {externalError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={verifyingRemote}
                onClick={() => void handleVerifyExternal()}
                className="inline-flex h-11 items-center gap-2 bg-[#1d4ed8] px-6 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-white hover:bg-[#0f172a] disabled:opacity-60 cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                {verifyingRemote ? 'Verifying…' : 'Verify on server'}
              </button>
              <button
                type="button"
                disabled={chainLookupBusy || !deployment.registryConfigured}
                onClick={() => void handleCheckOnChain()}
                className="inline-flex h-11 items-center gap-2 border border-[#0f172a]/25 px-5 font-mono text-[11px] uppercase tracking-[0.06em] text-[#0f172a] hover:border-[#1d4ed8] disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {chainLookupBusy
                  ? 'Checking chain…'
                  : deployment.registryConfigured
                    ? `Check on ${deployment.networkName}`
                    : 'On-chain (not deployed)'}
              </button>
            </div>

            {!deployment.registryConfigured && (
              <p className="font-mono text-[10.5px] text-[#64748b]">
                Read-only on-chain verification activates once VITE_REGISTRY_ADDRESS and VITE_RPC_URL are configured (no wallet needed).
              </p>
            )}

            {chainLookupError && (
              <p role="alert" className="font-mono text-[11px] text-[#b45309]">
                {chainLookupError}
              </p>
            )}

            {chainLookupResult && (
              <div
                className={`border p-4 font-mono text-[11px] ${
                  chainLookupResult.found
                    ? 'border-[#1d4ed8]/45 bg-[#1d4ed8]/[0.08] text-[#0f172a]'
                    : 'border-[#b45309]/45 bg-[#b45309]/[0.08] text-[#0f172a]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={chainLookupResult.found ? 'text-[#1d4ed8] font-semibold' : 'text-[#b45309] font-semibold'}>
                    {chainLookupResult.found ? 'FOUND ON-CHAIN' : 'NOT FOUND ON-CHAIN'}
                  </span>
                  {chainLookupResult.explorerUrl && (
                    <a
                      href={chainLookupResult.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1d4ed8] underline underline-offset-2"
                    >
                      View contract
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
                {chainLookupResult.found && (
                  <p className="mt-2 text-[#475569]">
                    Owner: {shortAddress(chainLookupResult.owner)} · Sealed:{' '}
                    {new Date(chainLookupResult.sealedAt * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC
                    {chainLookupResult.revoked ? ' · Superseded' : ''}
                  </p>
                )}
              </div>
            )}

            {externalResult && (
              <div
                className={`border p-4 ${
                  externalResult.status === 'VERIFIED'
                    ? 'border-[#1d4ed8]/45 bg-[#1d4ed8]/[0.08]'
                    : 'border-[#b45309]/55 bg-[#b45309]/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11.5px] uppercase tracking-[0.08em]">
                  <span className="inline-flex items-center gap-2">
                    {externalResult.status === 'VERIFIED' ? (
                      <>
                        <ShieldCheck className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
                        <span className="font-semibold text-[#1d4ed8]">VERIFIED</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-[#b45309]" aria-hidden="true" />
                        <span className="font-semibold text-[#b45309]">INVALID</span>
                      </>
                    )}
                  </span>
                  {externalResult.checkpointId && (
                    <span className="text-[10.5px] text-[#475569]">
                      Checkpoint: {externalResult.checkpointId}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs leading-[1.6] text-[#0f172a]">
                  {externalResult.message}
                </p>
                <dl className="mt-3 space-y-1 font-mono text-[10.5px] text-[#475569] tabular-nums">
                  <div className="break-all">
                    <dt className="inline text-[#64748b]">Commitment: </dt>
                    <dd className="inline">{externalResult.checkedHash}</dd>
                  </div>
                  {externalResult.computedRoot && (
                    <div className="break-all">
                      <dt className="inline text-[#64748b]">Computed root: </dt>
                      <dd className="inline">{externalResult.computedRoot}</dd>
                    </div>
                  )}
                  <div className="text-[#64748b]">
                    Engine: {externalResult.verifiedOn} ·{' '}
                    {deployment.registryConfigured
                      ? `Network: ${deployment.networkName}`
                      : 'On-chain tx: not yet deployed'}
                  </div>
                </dl>
              </div>
            )}
          </div>
        ) : records.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#475569]/70">
            No records in the active ledger yet. Add a New Record Entry to generate Merkle proofs.
          </p>
        ) : (
          <>
            <div className="mt-6">
              <label
                htmlFor="verifier-select"
                className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/70"
              >
                Sealed record
              </label>
              <select
                id="verifier-select"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="mt-2 h-10 w-full border-b border-[#475569]/30 bg-[#ffffff] text-sm text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
              >
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} — {r.title}
                  </option>
                ))}
              </select>
            </div>

            {selectedRecord && (
              <div className="mt-6 flex flex-col gap-5">
                <div className="border-y border-[#475569]/15 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#475569]/65">
                      Reference leaf
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-[0.06em] ${
                        isMismatch ? 'text-[#b45309]' : 'text-[#1d4ed8]'
                      }`}
                    >
                      {isMismatch ? (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          Modified
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Matches seal
                        </>
                      )}
                    </span>
                  </div>
                  <p className="mt-2 break-all font-mono text-xs text-[#0f172a] tabular-nums">
                    {selectedRecord.commitmentHash}
                  </p>
                </div>

                {computing || !proof ? (
                  <p className="py-6 text-center font-mono text-xs text-[#475569]/70">
                    Recomputing Merkle path…
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#475569]/65">
                      Inclusion path ({proof.steps.length}{' '}
                      {proof.steps.length === 1 ? 'layer' : 'layers'})
                    </p>

                    {proof.steps.map((step) => (
                      <div
                        key={step.level}
                        className="border border-[#475569]/14 bg-[#f8fafc] p-4 text-xs"
                      >
                        <div className="flex items-center justify-between font-mono text-[10.5px] text-[#475569]/65">
                          <span>LAYER {step.level}</span>
                          <span>SIBLING {step.position.toUpperCase()}</span>
                        </div>
                        <dl className="mt-2 grid grid-cols-1 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-2">
                          <div>
                            <dt className="text-[#64748b]">Sibling</dt>
                            <dd className="text-[#0f172a]">{shortHash(step.siblingHash, 10, 8)}</dd>
                          </div>
                          <div>
                            <dt className="text-[#64748b]">Combined</dt>
                            <dd className="text-[#1d4ed8]">{shortHash(step.combinedHash, 10, 8)}</dd>
                          </div>
                        </dl>
                      </div>
                    ))}

                    <div className="border border-[#1d4ed8]/35 bg-[#1d4ed8]/[0.07] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#1d4ed8]">
                          Merkle root
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase text-[#1d4ed8]">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          {proof.verified ? 'Valid' : 'Invalid'}
                        </span>
                      </div>
                      <p className="mt-2 break-all font-mono text-xs text-[#0f172a] tabular-nums">
                        {proof.rootHash}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setCommitmentInput(selectedRecord.commitmentHash);
                        setRootInput(proof.rootHash);
                        setCheckpointInput('local-epoch-0');
                        setStepsJsonInput(
                          JSON.stringify(
                            proof.steps.map((s) => ({
                              siblingHash: s.siblingHash,
                              position: s.position,
                            })),
                            null,
                            2
                          )
                        );
                        setMode('external');
                      }}
                      className="self-start font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#1d4ed8] underline underline-offset-4 hover:text-[#0f172a] cursor-pointer"
                    >
                      Verify this proof on server
                    </button>
                  </div>
                )}

                <p className="text-xs leading-[1.6] text-[#475569]/70">
                  Independent reviewers verify membership in O(log n) hashes without viewing
                  any raw personal document.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

