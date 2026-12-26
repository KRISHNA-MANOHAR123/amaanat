import { useEffect, useState } from 'react';
import { CheckCircle2, RotateCcw, ShieldAlert, X } from 'lucide-react';
import {
  GENESIS_PREV_HASH,
  computeBlockHash,
  computeCommitment,
} from '../lib/crypto';
import type { Translations } from '../lib/i18n';

interface ForgeDemoPanelProps {
  t: Translations;
  onClose: () => void;
}

const SAMPLE_CATEGORY = 'Sample Work Log';
const SAMPLE_TITLE = 'Weaver advance agreement (fictional)';
const SAMPLE_DISTRICT = 'Demo Handloom Cluster';
const SAMPLE_SALT = '9f1c2e77a4b8d012e55c3a89b1f40d66';
const SAMPLE_SEALED_AT = 1765900000000;
const ORIGINAL_SUMMARY =
  'Fictional example: Weaver agrees to supply 10 handloom sarees against an advance payment of ₹12,000.';
const FORGED_SUMMARY =
  'Fictional example: Weaver agrees to supply 10 handloom sarees against an advance payment of ₹2,000.';

export function ForgeDemoPanel({ t, onClose }: ForgeDemoPanelProps) {
  const [editedText, setEditedText] = useState(FORGED_SUMMARY);
  const [origCommitment, setOrigCommitment] = useState('');
  const [liveCommitment, setLiveCommitment] = useState('');
  const [origBlockHash, setOrigBlockHash] = useState('');
  const [liveBlockHash, setLiveBlockHash] = useState('');

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const c0 = await computeCommitment(
        SAMPLE_CATEGORY,
        SAMPLE_TITLE,
        SAMPLE_DISTRICT,
        ORIGINAL_SUMMARY,
        SAMPLE_SALT
      );
      const b0 = await computeBlockHash(0, GENESIS_PREV_HASH, c0, SAMPLE_SEALED_AT);
      const c1 = await computeCommitment(
        SAMPLE_CATEGORY,
        SAMPLE_TITLE,
        SAMPLE_DISTRICT,
        editedText,
        SAMPLE_SALT
      );
      const b1 = await computeBlockHash(0, GENESIS_PREV_HASH, c1, SAMPLE_SEALED_AT);
      if (!cancelled) {
        setOrigCommitment(c0);
        setOrigBlockHash(b0);
        setLiveCommitment(c1);
        setLiveBlockHash(b1);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [editedText]);

  const isTampered = Boolean(origCommitment && liveCommitment && origCommitment !== liveCommitment);
  let changedCount = 0;
  for (let i = 0; i < Math.min(origCommitment.length, liveCommitment.length); i++) {
    if (origCommitment[i] !== liveCommitment[i]) changedCount++;
  }

  return (
    <section
      id="forge-demo"
      aria-label={t.forgeTitle}
      className="border-b border-[#334155]/25 bg-[#f8fafc] py-8"
    >
      <div className="mx-auto max-w-[1360px] px-6 lg:px-10">
        <div className="border border-[#334155]/30 bg-[#ffffff] p-5 sm:p-7">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#334155]/20 pb-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
                {t.storyBadge} · Web Crypto SHA-256
              </p>
              <h2 className="mt-1 font-serif text-2xl font-normal text-[#0f172a] sm:text-3xl">
                {t.forgeTitle}
              </h2>
              <p className="mt-1.5 max-w-2xl text-[13.5px] text-[#334155]">{t.forgeSubtitle}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center gap-1.5 border border-[#334155]/30 px-3 text-[12px] text-[#334155] hover:border-[#0f172a] hover:text-[#0f172a] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              {t.forgeCloseBtn}
            </button>
          </div>

          {/* Live Chain Verdict Strip */}
          <div
            role="status"
            className={`mt-5 flex flex-wrap items-center justify-between gap-3 border px-4 py-3 ${
              isTampered
                ? 'border-[#b45309]/70 bg-[#b45309]/15 text-[#0f172a]'
                : 'border-[#334155]/55 bg-[#1d4ed8]/35 text-[#0f172a]'
            }`}
          >
            <div className="flex items-center gap-2.5 text-[13.5px] font-medium">
              {isTampered ? (
                <ShieldAlert className="h-5 w-5 shrink-0 text-[#92400e]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
              )}
              <span>{isTampered ? t.forgeChainBroken : t.forgeChainIntact}</span>
            </div>
            {isTampered && (
              <span className="font-mono text-[12px] text-[#92400e] tabular-nums">
                {changedCount} {t.forgeCharsChanged}
              </span>
            )}
          </div>

          {/* Side-by-side Record Text */}
          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#1d4ed8]">
                {t.forgeOriginalLabel}
              </p>
              <p className="mt-1.5 min-h-[76px] border border-[#334155]/25 bg-[#f8fafc] p-3 text-[13.5px] leading-[1.55] text-[#334155]">
                {ORIGINAL_SUMMARY}
              </p>
            </div>
            <div>
              <label
                htmlFor="forge-summary-input"
                className="block font-mono text-[11px] uppercase tracking-[0.08em] text-[#1d4ed8]"
              >
                {t.forgeEditedLabel}
              </label>
              <textarea
                id="forge-summary-input"
                rows={3}
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                className={`mt-1.5 min-h-[76px] w-full border bg-[#f8fafc] p-3 text-[13.5px] leading-[1.55] text-[#0f172a] focus:outline-none ${
                  isTampered ? 'border-[#b45309]' : 'border-[#334155]/40 focus:border-[#0f172a]'
                }`}
              />
            </div>
          </div>

          {/* Side-by-side SHA-256 Hash Diff */}
          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="border border-[#334155]/25 bg-[#f8fafc] p-3.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#1d4ed8]">
                {t.forgeOldHashLabel}
              </p>
              <p className="mt-2 break-all font-mono text-[12.5px] leading-[1.6] tracking-[0.02em] text-[#334155] tabular-nums">
                {origCommitment || 'Computing…'}
              </p>
              <p className="mt-2 border-t border-[#334155]/15 pt-2 font-mono text-[10.5px] text-[#1d4ed8]">
                Block #0: <span className="text-[#334155]">{origBlockHash.slice(0, 22)}…</span>
              </p>
            </div>

            <div
              className={`border bg-[#f8fafc] p-3.5 ${
                isTampered ? 'border-[#b45309]/75' : 'border-[#334155]/35'
              }`}
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#1d4ed8]">
                {t.forgeNewHashLabel}
              </p>
              <p className="mt-2 break-all font-mono text-[12.5px] leading-[1.6] tracking-[0.02em] tabular-nums">
                {liveCommitment
                  ? liveCommitment.split('').map((ch, idx) => {
                      const diff = origCommitment && origCommitment[idx] !== ch;
                      return (
                        <span
                          key={idx}
                          className={
                            diff
                              ? 'bg-[#b45309]/35 text-[#0f172a] font-semibold'
                              : 'text-[#1d4ed8]'
                          }
                        >
                          {ch}
                        </span>
                      );
                    })
                  : 'Computing…'}
              </p>
              <p className="mt-2 border-t border-[#334155]/15 pt-2 font-mono text-[10.5px] text-[#1d4ed8]">
                Block #0:{' '}
                <span className={isTampered ? 'text-[#92400e]' : 'text-[#334155]'}>
                  {liveBlockHash.slice(0, 22)}…
                </span>
              </p>
            </div>
          </div>

          {/* Chain Visualization + Actions */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#334155]/20 pt-4">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span
                className={`border px-2.5 py-1 ${
                  isTampered
                    ? 'border-[#b45309] bg-[#b45309]/20 text-[#0f172a]'
                    : 'border-[#334155]/45 bg-[#1d4ed8]/30 text-[#0f172a]'
                }`}
              >
                Block #0 · {isTampered ? 'MISMATCH' : 'VALID'}
              </span>
              <span className="text-[#1d4ed8]" aria-hidden="true">
                →
              </span>
              <span
                className={`border px-2.5 py-1 ${
                  isTampered
                    ? 'border-[#b45309]/70 text-[#92400e]'
                    : 'border-[#334155]/35 text-[#334155]'
                }`}
              >
                Block #1 · {isTampered ? 'LINK BROKEN' : 'LINKED'}
              </span>
              <span className="text-[#1d4ed8]" aria-hidden="true">
                →
              </span>
              <span
                className={`border px-2.5 py-1 ${
                  isTampered
                    ? 'border-[#b45309]/70 text-[#92400e]'
                    : 'border-[#334155]/35 text-[#334155]'
                }`}
              >
                Block #2 · {isTampered ? 'LINK BROKEN' : 'LINKED'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {isTampered ? (
                <button
                  type="button"
                  onClick={() => setEditedText(ORIGINAL_SUMMARY)}
                  className="inline-flex h-9 items-center gap-1.5 bg-[#1d4ed8] px-4 text-[13px] font-medium text-white hover:bg-[#1e3a8a] hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.forgeRestoreBtn}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditedText(FORGED_SUMMARY)}
                  className="inline-flex h-9 items-center gap-1.5 border border-[#b45309] px-4 text-[13px] font-medium text-[#92400e] hover:bg-[#b45309]/20 transition-colors cursor-pointer"
                >
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.forgeTamperAgainBtn}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

