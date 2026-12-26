import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, ShieldCheck, Trash2, X } from 'lucide-react';
import { getMerkleProof, type WitnessRecord } from '../lib/crypto';
import { authFetch } from '../lib/firebase';
import { getDeploymentConfig } from '../lib/web3';

interface QrProofModalProps {
  open: boolean;
  record: WitnessRecord | null;
  allRecords: WitnessRecord[];
  isSignedIn: boolean;
  onProofGenerated?: (recordCode: string, tokenPreview: string, mode: 'server' | 'guest-local') => void;
  onOpenPublicPreview: (verifyUrl: string) => void;
  onClose: () => void;
}

function toBase64Url(jsonStr: string): string {
  const bytes = new TextEncoder().encode(jsonStr);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function QrProofModal({
  open,
  record,
  allRecords,
  isSignedIn,
  onProofGenerated,
  onOpenPublicPreview,
  onClose,
}: QrProofModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [verifyUrl, setVerifyUrl] = useState<string>('');
  const [publicToken, setPublicToken] = useState<string | null>(null);
  const [mode, setMode] = useState<'server' | 'guest-local'>('guest-local');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoked, setRevoked] = useState(false);

  useEffect(() => {
    if (!open || !record) return;
    let cancelled = false;

    const generate = async () => {
      setLoading(true);
      setError(null);
      setRevoked(false);
      setCopied(false);
      setPublicToken(null);

      try {
        const canRegisterOnServer = isSignedIn && record.chainIntegrityStatus === 'verified';
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        let finalUrl = '';
        let nextMode: 'server' | 'guest-local' = 'guest-local';
        let issuedToken: string | null = null;
        let minimalSteps: Array<{ siblingHash: string; position: 'left' | 'right' }> = [];
        let rootHash = '';
        let offlineFallbackWarning: string | null = null;

        if (canRegisterOnServer) {
          const verifiedRecords = allRecords
            .filter((r) => r.chainIntegrityStatus === 'verified')
            .sort((a, b) => a.index - b.index);
          const verifiedIdx = verifiedRecords.findIndex((r) => r.id === record.id);
          if (verifiedIdx === -1) {
            throw new Error('Verified record not found in ledger.');
          }
          const verifiedProof = await getMerkleProof(
            verifiedRecords.map((r) => r.sealedCommitmentHash),
            verifiedIdx
          );
          if (!verifiedProof || !verifiedProof.verified) {
            throw new Error('Could not build Merkle inclusion proof for this record.');
          }
          rootHash = verifiedProof.rootHash;
          minimalSteps = verifiedProof.steps.map((st) => ({
            siblingHash: st.siblingHash,
            position: st.position,
          }));

          try {
            const cfg = getDeploymentConfig();
            const res = await authFetch('/api/qr-proofs', {
              method: 'POST',
              body: JSON.stringify({
                recordCode: record.id,
                commitmentHash: record.sealedCommitmentHash,
                merkleRoot: rootHash,
                merkleSteps: minimalSteps,
                sealedAtMs: record.sealedAt,
                chainNetwork: cfg.registryConfigured ? cfg.networkName : undefined,
                expiresInDays: 30,
              }),
            });
            if (!res.ok) {
              const errBody = (await res.json().catch(() => ({}))) as { error?: string };
              throw new Error(errBody.error ?? 'Could not register public QR proof on server.');
            }
            const data = (await res.json()) as { token?: { publicToken?: string } };
            if (!data.token?.publicToken) {
              throw new Error('Server did not return a public verification token.');
            }
            issuedToken = data.token.publicToken;
            nextMode = 'server';
            finalUrl = `${origin}/?verify=${encodeURIComponent(issuedToken)}`;
          } catch (err) {
            // Re-throw explicit server rejections; warn clearly if network failure forces a local-only fallback
            if (err instanceof Error && !(err instanceof TypeError)) {
              throw err;
            }
            offlineFallbackWarning =
              'Could not reach the server to register a revocable QR token. Showing a temporary local-only QR proof instead.';
          }
        }

        if (!finalUrl) {
          const targetIndex = allRecords.findIndex((r) => r.id === record.id);
          if (targetIndex === -1) {
            throw new Error('Record not found in the active ledger.');
          }
          const localProof = await getMerkleProof(
            allRecords.map((r) => r.sealedCommitmentHash),
            targetIndex
          );
          if (!localProof || !localProof.verified) {
            throw new Error('Could not build Merkle inclusion proof for this record.');
          }
          rootHash = localProof.rootHash;
          minimalSteps = localProof.steps.map((st) => ({
            siblingHash: st.siblingHash,
            position: st.position,
          }));

          // Guest Demo / Offline fallback: encodes ONLY cryptographic fingerprint + Merkle proof (ZERO raw text, filenames, salts, or PII)
          const minimalPublicPayload = {
            v: 1,
            ref: record.id,
            h: record.sealedCommitmentHash,
            r: rootHash,
            s: minimalSteps.map((st) => [st.position === 'left' ? 'l' : 'r', st.siblingHash]),
            t: record.sealedAt,
          };
          const encoded = toBase64Url(JSON.stringify(minimalPublicPayload));
          nextMode = 'guest-local';
          finalUrl = `${origin}/?verify_local=${encodeURIComponent(encoded)}`;
        }

        const QRCode = (await import('qrcode')).default;
        const dataUrl = await QRCode.toDataURL(finalUrl, {
          width: 260,
          margin: 2,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
          errorCorrectionLevel: 'M',
        });

        if (!cancelled) {
          setQrDataUrl(dataUrl);
          setVerifyUrl(finalUrl);
          setPublicToken(issuedToken);
          setMode(nextMode);
          if (offlineFallbackWarning) {
            setError(offlineFallbackWarning);
          }
          onProofGenerated?.(
            record.id,
            issuedToken ? issuedToken.slice(0, 8) : 'guest-local',
            nextMode
          );
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not generate QR proof.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void generate();
    return () => {
      cancelled = true;
    };
  }, [open, record, allRecords, isSignedIn]);

  if (!open || !record) return null;

  const handleCopy = async () => {
    if (!verifyUrl) return;
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `amaanat-qr-proof-${record.id}.png`;
    a.click();
  };

  const handleRevoke = async () => {
    if (!publicToken) return;
    setLoading(true);
    try {
      const res = await authFetch(`/api/qr-proofs/${encodeURIComponent(publicToken)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setRevoked(true);
      } else {
        setError('Could not revoke this QR link right now.');
      }
    } catch {
      setError('Network error while revoking QR proof link.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#f1f5f9]/85 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto border border-[#0f172a]/18 bg-[#f8fafc] p-6 text-[#0f172a] sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#0f172a]/12 pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              One-Scan QR Proof Verification
            </p>
            <h3 id="qr-modal-title" className="mt-1 font-serif text-2xl font-normal text-[#0f172a]">
              Public proof for {record.id}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR proof modal"
            className="inline-flex h-9 w-9 items-center justify-center border border-[#0f172a]/15 text-[#475569] hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {error && (
            <p role="alert" className="border border-[#b45309]/40 bg-[#b45309]/10 px-4 py-3 text-[13px] text-[#b45309]">
              {error}
            </p>
          )}

          {loading ? (
            <div className="flex h-64 items-center justify-center border border-[#0f172a]/12 bg-[#ffffff]">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#64748b]">
                Computing Merkle proof & QR…
              </p>
            </div>
          ) : qrDataUrl ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-12">
              <div className="flex flex-col items-center justify-center border border-[#0f172a]/15 bg-[#0f172a] p-4 sm:col-span-5">
                <img
                  src={qrDataUrl}
                  alt={`QR verification code for record ${record.id}`}
                  className={`h-48 w-48 ${revoked ? 'opacity-25 grayscale' : ''}`}
                />
                <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-[#f8fafc]">
                  {revoked ? 'REVOKED' : record.id}
                </p>
              </div>

              <div className="flex flex-col justify-between space-y-4 sm:col-span-7">
                <div className="space-y-2.5 text-[13px]">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-[#1d4ed8]">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Zero private data inside QR</span>
                  </div>
                  <p className="text-[#475569]">
                    This QR code contains only an{' '}
                    {mode === 'server'
                      ? 'unpredictable 128-bit public verification link'
                      : 'offline cryptographic Merkle proof bundle'}{' '}
                    — never raw record text, filenames, salts, personal info, or auth tokens.
                  </p>
                  <div className="border-t border-[#0f172a]/10 pt-2 font-mono text-[11px] text-[#64748b]">
                    <p>
                      Mode:{' '}
                      <span className={mode === 'server' ? 'text-[#1d4ed8]' : 'text-[#b45309]'}>
                        {mode === 'server'
                          ? 'Server-registered public token (30-day expiry)'
                          : 'Guest Demo local proof (no server storage)'}
                      </span>
                    </p>
                    <p className="mt-1 truncate">
                      Fingerprint: <span className="text-[#0f172a]">{record.sealedCommitmentHash.slice(0, 22)}…</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-9 items-center gap-1.5 border border-[#0f172a]/25 px-3 text-[12px] text-[#0f172a] hover:border-[#1d4ed8] hover:text-[#1d4ed8] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#1d4ed8]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied link' : 'Copy link'}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="inline-flex h-9 items-center gap-1.5 border border-[#0f172a]/25 px-3 text-[12px] text-[#0f172a] hover:border-[#1d4ed8] hover:text-[#1d4ed8] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save PNG
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPublicPreview(verifyUrl);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 bg-[#1d4ed8] px-3 text-[12px] font-medium text-white hover:bg-[#0f172a] cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open public verify view
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {publicToken && !revoked && (
            <div className="flex items-center justify-between border-t border-[#0f172a]/12 pt-4">
              <p className="font-mono text-[11px] text-[#64748b]">
                Need to invalidate this public QR link immediately?
              </p>
              <button
                type="button"
                onClick={() => void handleRevoke()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#b45309] hover:underline cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Revoke QR token
              </button>
            </div>
          )}

          {revoked && (
            <p className="border border-[#b45309]/40 bg-[#b45309]/10 px-4 py-2.5 font-mono text-[11px] text-[#b45309]">
              Token revoked. Any future scan of this QR code will return NOT VERIFIED.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

