import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { verifyMerkleProof, type MerkleStep } from '../lib/crypto';
import type { PublicVerifyResponse } from '../lib/platform-types';
import { I18N, type Lang } from '../lib/i18n';
import { buildExplorerTxUrl, getDeploymentConfig, verifyCommitmentOnChain } from '../lib/web3';

interface PublicVerifyPageProps {
  initialToken: string | null;
  initialLocalPayload: string | null;
  lang?: Lang;
  onExitToWorkspace?: () => void;
}

function decodeBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const full = mod === 0 ? padded : padded + '='.repeat(4 - mod);
  const bin = atob(full);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function PublicVerifyPage({
  initialToken,
  initialLocalPayload,
  lang = 'en',
  onExitToWorkspace,
}: PublicVerifyPageProps) {
  const t = I18N[lang];
  const [tokenInput, setTokenInput] = useState(initialToken ?? '');
  const [submittedCommitment, setSubmittedCommitment] = useState('');
  const [requireChain, setRequireChain] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PublicVerifyResponse | null>(null);
  const [onChainChecked, setOnChainChecked] = useState<string | null>(null);

  const runServerVerify = async (token: string, checkCommitment?: string, chainStrict?: boolean) => {
    const clean = token.trim();
    if (!clean) {
      setResult({
        verificationStatus: 'NOT VERIFIED',
        reason: 'Enter a valid public verification token or scan a QR proof.',
      });
      return;
    }

    setLoading(true);
    setOnChainChecked(null);
    try {
      const params = new URLSearchParams();
      if (checkCommitment?.trim()) params.set('commitment', checkCommitment.trim());
      if (chainStrict) params.set('requireChain', 'true');
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/public/verify/${encodeURIComponent(clean)}${qs}`);
      const data = (await res.json()) as PublicVerifyResponse;
      setResult({ ...data, mode: 'server' });

      // Optional live read-only check on Sepolia if configured
      const cfg = getDeploymentConfig();
      if (cfg.registryConfigured && data.commitmentHash) {
        try {
          const lookup = await verifyCommitmentOnChain(data.commitmentHash);
          const rootConfirmed = data.blockchainStatus === 'anchored';
          if (rootConfirmed && lookup.found) {
            setOnChainChecked(
              `Merkle root and individual record both confirmed on ${cfg.networkName} (sealed ${new Date(lookup.sealedAt * 1000).toLocaleDateString()})`
            );
          } else if (rootConfirmed) {
            setOnChainChecked(
              `Merkle root confirmed on ${cfg.networkName} (covered by anchored checkpoint root; individual record not sealed separately)`
            );
          } else if (lookup.found) {
            setOnChainChecked(
              `Individual record confirmed on ${cfg.networkName} (sealed ${new Date(lookup.sealedAt * 1000).toLocaleDateString()}; Merkle root not yet anchored)`
            );
          } else {
            setOnChainChecked(
              `Neither Merkle root nor individual record is anchored on ${cfg.networkName} yet`
            );
          }
        } catch {
          setOnChainChecked('Read-only RPC check unavailable right now.');
        }
      }
    } catch {
      setResult({
        verificationStatus: 'PENDING',
        reason: 'Could not reach the verification server. Check connectivity and try again.',
        mode: 'server',
      });
    } finally {
      setLoading(false);
    }
  };

  const runLocalVerify = async (encoded: string, checkCommitment?: string, chainStrict?: boolean) => {
    setLoading(true);
    setOnChainChecked(null);
    try {
      const parsed = JSON.parse(decodeBase64Url(encoded)) as {
        v?: number;
        ref?: string;
        h?: string;
        r?: string;
        s?: Array<[string, string]>;
        t?: number;
      };
      if (!parsed || typeof parsed.h !== 'string' || typeof parsed.r !== 'string' || !Array.isArray(parsed.s)) {
        setResult({
          verificationStatus: 'NOT VERIFIED',
          reason: 'QR proof payload is malformed or incomplete.',
          mode: 'guest-local',
        });
        return;
      }

      const steps: MerkleStep[] = parsed.s.map(([pos, siblingHash], idx) => ({
        position: pos === 'l' ? 'left' : 'right',
        siblingHash,
        combinedHash: '',
        level: idx + 1,
      }));
      const merkleValid = await verifyMerkleProof(parsed.h, steps, parsed.r);
      const matchesSubmitted = checkCommitment?.trim()
        ? checkCommitment.trim().toLowerCase() === parsed.h.toLowerCase()
        : true;

      if (!merkleValid || !matchesSubmitted) {
        setResult({
          verificationStatus: 'NOT VERIFIED',
          referenceId: parsed.ref,
          commitmentHash: parsed.h,
          merkleRoot: parsed.r,
          sealedAt: parsed.t,
          merkleInclusionValid: merkleValid,
          commitmentMatchesSubmission: matchesSubmitted,
          blockchainStatus: 'pending_on_chain',
          reason: !matchesSubmitted
            ? 'Submitted commitment hash does not match the QR commitment.'
            : 'Recomputed Merkle inclusion proof does not match the supplied root.',
          mode: 'guest-local',
        });
        return;
      }

      // Guest local proof has no server registry or blockchain confirmation when chainStrict is requested
      if (chainStrict) {
        setResult({
          verificationStatus: 'PENDING',
          referenceId: parsed.ref,
          commitmentHash: parsed.h,
          merkleRoot: parsed.r,
          sealedAt: parsed.t,
          merkleInclusionValid: true,
          commitmentMatchesSubmission: true,
          blockchainStatus: 'pending_on_chain',
          reason:
            'Local Merkle proof math succeeded, but no server registration or blockchain anchor is available for this Guest Demo proof.',
          mode: 'guest-local',
        });
        return;
      }

      setResult({
        verificationStatus: 'VERIFIED',
        referenceId: parsed.ref,
        commitmentHash: parsed.h,
        merkleRoot: parsed.r,
        sealedAt: parsed.t,
        merkleInclusionValid: true,
        commitmentMatchesSubmission: true,
        blockchainStatus: 'pending_on_chain',
        reason:
          'Cryptographic Merkle inclusion proof independently recomputed in-browser and matched. (Guest Demo local proof — not anchored on-chain.)',
        mode: 'guest-local',
      });
    } catch {
      setResult({
        verificationStatus: 'NOT VERIFIED',
        reason: 'Could not decode or verify this QR proof payload.',
        mode: 'guest-local',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialToken) {
      setTokenInput(initialToken);
      void runServerVerify(initialToken, '', false);
    } else if (initialLocalPayload) {
      void runLocalVerify(initialLocalPayload, '', false);
    }
  }, [initialToken, initialLocalPayload]);

  const status = result?.verificationStatus;

  const isOffChainOnlyServerVerify =
    status === 'VERIFIED' &&
    result?.mode !== 'guest-local' &&
    result?.blockchainStatus !== 'anchored';

  const plainVerdictSentence =
    status === 'VERIFIED' && result?.mode === 'guest-local'
      ? t.verifyGuestNotAnchored
      : isOffChainOnlyServerVerify
        ? 'Merkle proof verified off-chain against the server registry (not yet anchored on-chain).'
        : status === 'VERIFIED'
          ? t.verifyVerifiedSentence
          : status === 'NOT VERIFIED'
            ? t.verifyNotVerifiedSentence
            : t.verifyPendingSentence;

  return (
    <section
      id="public-verify"
      className="border-t border-[#334155]/20 bg-[#f8fafc] py-14 text-[#0f172a] lg:py-20"
    >
      <div className="mx-auto max-w-[1100px] px-6 lg:px-12">
        {onExitToWorkspace && (
          <button
            type="button"
            onClick={onExitToWorkspace}
            className="mb-6 inline-flex items-center gap-1.5 font-mono text-[11px] text-[#1d4ed8] hover:underline cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.verifyReturnBtn}
          </button>
        )}

        <div className="border-b border-[#334155]/20 pb-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
            {t.verifyEyebrow}
          </p>
          <h2 className="mt-3 font-serif text-[clamp(30px,4.6vw,52px)] font-normal leading-[1.04] tracking-[-0.025em] text-[#0f172a]">
            {t.verifyTitle}
          </h2>
          <p className="mt-2.5 max-w-2xl text-[14.5px] text-[#334155]">{t.verifySubtitle}</p>
        </div>

        {/* Verification Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (initialLocalPayload && !tokenInput.trim()) {
              void runLocalVerify(initialLocalPayload, submittedCommitment, requireChain);
            } else {
              void runServerVerify(tokenInput, submittedCommitment, requireChain);
            }
          }}
          className="mt-6 grid grid-cols-1 gap-4 border border-[#334155]/25 bg-[#ffffff] p-5 md:grid-cols-12"
        >
          <div className="md:col-span-5">
            <label
              htmlFor="verify-token-input"
              className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#1d4ed8]"
            >
              {t.verifyTokenLabel}
            </label>
            <input
              id="verify-token-input"
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="32-char hex token from QR link"
              className="mt-1.5 h-11 w-full border border-[#334155]/30 bg-[#f8fafc] px-3 font-mono text-[12px] text-[#0f172a] placeholder:text-[#1d4ed8]/55 focus:border-[#0f172a] focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label
              htmlFor="verify-commitment-input"
              className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#1d4ed8]"
            >
              {t.verifyCommitmentLabel}
            </label>
            <input
              id="verify-commitment-input"
              type="text"
              value={submittedCommitment}
              onChange={(e) => setSubmittedCommitment(e.target.value)}
              placeholder="Paste 64-char SHA-256 commitment (optional)"
              className="mt-1.5 h-11 w-full border border-[#334155]/30 bg-[#f8fafc] px-3 font-mono text-[12px] text-[#0f172a] placeholder:text-[#1d4ed8]/55 focus:border-[#0f172a] focus:outline-none"
            />
          </div>

          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-11 w-full items-center justify-center gap-1.5 bg-[#1d4ed8] px-4 text-[13.5px] font-semibold text-white hover:bg-[#1e3a8a] hover:text-white disabled:opacity-60 cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {loading ? t.verifyCheckingBtn : t.verifyBtn}
            </button>
          </div>

          <div className="flex items-center gap-2 md:col-span-12">
            <input
              id="require-chain-checkbox"
              type="checkbox"
              checked={requireChain}
              onChange={(e) => setRequireChain(e.target.checked)}
              className="h-4 w-4 accent-[#1d4ed8]"
            />
            <label htmlFor="require-chain-checkbox" className="text-[12.5px] text-[#334155]">
              {t.verifyRequireChain}
            </label>
          </div>
        </form>

        {/* Verification Outcome Card — Large, Mobile-Readable Verdict */}
        {result && (
          <div className="mt-8 border border-[#334155]/30 bg-[#ffffff] p-5 sm:p-8">
            <div
              role="status"
              className={`border-2 p-5 sm:p-7 ${
                status === 'VERIFIED' && result.mode !== 'guest-local'
                  ? 'border-[#1d4ed8] bg-[#1d4ed8]/45'
                  : 'border-[#b45309] bg-[#b45309]/18'
              }`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  {status === 'VERIFIED' && (
                    <CheckCircle2 className="h-11 w-11 shrink-0 text-[#0f172a]" aria-hidden="true" />
                  )}
                  {status === 'NOT VERIFIED' && (
                    <XCircle className="h-11 w-11 shrink-0 text-[#92400e]" aria-hidden="true" />
                  )}
                  {status === 'PENDING' && (
                    <Clock className="h-11 w-11 shrink-0 text-[#92400e]" aria-hidden="true" />
                  )}
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#334155]">
                      {t.verifyResultLabel}
                    </p>
                    <p className="font-serif text-[clamp(2rem,8vw,3.5rem)] font-semibold leading-none tracking-[-0.02em] text-[#0f172a]">
                      {status === 'VERIFIED' && result.mode === 'guest-local'
                        ? 'SELF-CHECK ONLY'
                        : isOffChainOnlyServerVerify
                          ? 'VERIFIED OFF-CHAIN'
                          : status === 'VERIFIED'
                            ? 'VERIFIED ON-CHAIN'
                            : status}
                    </p>
                  </div>
                </div>
                <span className="self-start font-mono text-[11px] uppercase tracking-[0.08em] text-[#334155] sm:self-center">
                  {result.mode === 'guest-local'
                    ? 'GUEST DEMO · LOCAL PROOF'
                    : 'REGISTERED SERVER PROOF'}
                </span>
              </div>

              <p className="mt-4 max-w-2xl text-[16px] leading-[1.55] text-[#0f172a] sm:text-[17px]">
                {plainVerdictSentence}
              </p>

              {result.mode === 'guest-local' && status !== 'VERIFIED' && (
                <p className="mt-3 inline-flex items-center gap-2 border border-[#b45309]/75 bg-[#f8fafc]/70 px-3 py-1.5 text-[13px] font-medium text-[#92400e]">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {t.verifyGuestNotAnchored}
                </p>
              )}
            </div>

            {result.reason && (
              <p className="mt-4 text-[13.5px] leading-relaxed text-[#334155]">{result.reason}</p>
            )}

            <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-[#0f172a]/10 pt-5 sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Record Reference ID
                </dt>
                <dd className="mt-1 font-mono text-[13px] text-[#0f172a] tabular-nums">
                  {result.referenceId ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Seal Timestamp (Client-reported)
                </dt>
                <dd className="mt-1 font-mono text-[13px] text-[#0f172a] tabular-nums">
                  {result.sealedAt ? new Date(result.sealedAt).toLocaleString('en-IN') : '—'}
                </dd>
                {result.serverReceivedAt && (
                  <p className="mt-1 font-mono text-[11px] text-[#1d4ed8] tabular-nums">
                    Server receipt: {new Date(result.serverReceivedAt).toLocaleString('en-IN')}
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Cryptographic Fingerprint (Salted SHA-256 Commitment)
                </dt>
                <dd className="mt-1 break-all font-mono text-[12px] text-[#1d4ed8]">
                  {result.commitmentHash ?? '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Merkle Checkpoint Root
                </dt>
                <dd className="mt-1 break-all font-mono text-[12px] text-[#475569]">
                  {result.merkleRoot ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Merkle Inclusion Proof
                </dt>
                <dd className="mt-1 font-mono text-[12.5px]">
                  {result.merkleInclusionValid ? (
                    <span className="text-[#1d4ed8]">Recomputed & Matched</span>
                  ) : (
                    <span className="text-[#b45309]">Did Not Match</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Blockchain Anchoring Status
                </dt>
                <dd className="mt-1 font-mono text-[12.5px] text-[#475569]">
                  {result.blockchainStatus === 'anchored' ? (
                    <span className="inline-flex items-center gap-1.5 text-[#1d4ed8]">
                      Anchored on-chain ({result.chainNetwork ?? 'Testnet'})
                      {result.chainTxHash && buildExplorerTxUrl(result.chainTxHash) && (
                        <a
                          href={buildExplorerTxUrl(result.chainTxHash)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          Explorer
                          <ExternalLink className="ml-0.5 inline h-3 w-3" />
                        </a>
                      )}
                    </span>
                  ) : result.blockchainStatus === 'self_reported_unverified' ? (
                    <span className="text-[#b45309]">
                      {onChainChecked ?? 'Self-reported, unverified on-chain'}
                    </span>
                  ) : (
                    <span className="text-[#b45309]">
                      {onChainChecked ?? 'Pending / Not yet anchored on-chain'}
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex items-center gap-2 border-t border-[#0f172a]/10 pt-4 font-mono text-[11px] text-[#64748b]">
              {status === 'VERIFIED' ? (
                <ShieldCheck className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-[#b45309]" aria-hidden="true" />
              )}
              <span>
                Privacy guarantee: raw document contents, filenames, salts, and owner identity are
                excluded from this verification response.
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

