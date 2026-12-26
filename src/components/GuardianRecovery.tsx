import { useState } from 'react';
import { Check, KeyRound, Lock, RotateCcw, Smartphone } from 'lucide-react';
import { ScrollReveal } from './ScrollReveal';
import { SplitHeading } from './SplitHeading';

interface Shard {
  id: 'phone' | 'daughter' | 'school';
  index: string;
  title: string;
  holder: string;
  detail: string;
  cx: number;
  cy: number;
  lx: number;
  ly: number;
  short: string;
}

const SHARDS: Shard[] = [
  {
    id: 'phone',
    index: '01',
    title: 'Your phone',
    holder: 'Primary device',
    detail: 'Stays silently inside your phone during ordinary days.',
    cx: 260,
    cy: 72,
    lx: 260,
    ly: 156,
    short: 'Phone',
  },
  {
    id: 'daughter',
    index: '02',
    title: 'Your daughter',
    holder: 'Trusted family',
    detail: 'Cannot open your record alone — only assists when you ask.',
    cx: 96,
    cy: 356,
    lx: 216,
    ly: 256,
    short: 'Family',
  },
  {
    id: 'school',
    index: '03',
    title: 'Village school',
    holder: 'Community witness',
    detail: 'Holds an unreadable recovery share strictly for emergencies.',
    cx: 424,
    cy: 356,
    lx: 304,
    ly: 256,
    short: 'School',
  },
];

export function GuardianRecovery() {
  const [lostIds, setLostIds] = useState<string[]>([]);

  const toggleLost = (id: string) => {
    setLostIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const simulateFloodLoss = () => {
    setLostIds(['phone']);
  };

  const resetDemo = () => {
    setLostIds([]);
  };

  const remainingCount = SHARDS.length - lostIds.length;
  const unlocked = remainingCount >= 2;

  return (
    <section
      id="keys"
      className="border-t border-[#0f172a]/12 bg-[#f8fafc] text-[#0f172a]"
    >
      <div className="mx-auto max-w-[1400px] px-6 py-24 lg:px-12 lg:py-36">
        <ScrollReveal variant="clip">
          <div className="grid grid-cols-1 items-end gap-10 border-b border-[#0f172a]/12 pb-16 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <p className="font-mono text-[11px] tracking-[0.1em] text-[#1d4ed8]">
                03 · Recovery keys · Interactive simulation
              </p>
              <SplitHeading
                as="h2"
                className="mt-5 font-serif text-[clamp(44px,6.6vw,108px)] font-normal leading-[0.94] tracking-[-0.035em] text-[#0f172a]"
                lines={[
                  { text: 'Lose the phone.' },
                  { text: 'Keep the truth.', italic: true, className: 'text-[#1d4ed8]' },
                ]}
              />
              <p className="mt-4 max-w-2xl text-[14px] leading-relaxed text-[#475569]">
                <strong className="font-medium text-[#0f172a]">UI walkthrough:</strong> This visual
                triangle demonstrates 2-of-3 guardian recovery interactively. Real timelocked
                guardian recovery lives in <code className="font-mono text-[12.5px]">AmaanatRegistry.sol</code>{' '}
                (deployed on Sepolia) — open <strong>Overview &amp; Records → On-chain recovery guardians</strong>{' '}
                to enter real guardian wallet addresses and quorum when sealing on-chain.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 lg:col-span-4 lg:justify-end">
              <button
                type="button"
                onClick={simulateFloodLoss}
                className="inline-flex h-11 items-center gap-2 border border-[#b45309]/65 px-5 text-[13px] font-medium text-[#b45309] transition-colors hover:bg-[#b45309]/15 cursor-pointer whitespace-nowrap"
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                Lose phone
              </button>
              <button
                type="button"
                onClick={resetDemo}
                className="inline-flex h-11 items-center gap-1.5 border border-[#0f172a]/22 px-4 text-[13px] text-[#475569] transition-colors hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Restore all
              </button>
            </div>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 items-center gap-12 border-b border-[#0f172a]/12 py-14 lg:grid-cols-12">
          {/* Interactive SVG Vault Triangle */}
          <ScrollReveal variant="scale" className="flex justify-center lg:col-span-5">
            <svg
              viewBox="0 0 520 430"
              role="group"
              aria-label="Interactive 2-of-3 recovery keys around a vault"
              className="w-full max-w-[440px] overflow-visible"
            >
              {SHARDS.map((shard) => {
                const isLost = lostIds.includes(shard.id);
                return (
                  <line
                    key={`line-${shard.id}`}
                    x1={shard.cx}
                    y1={shard.cy}
                    x2={shard.lx}
                    y2={shard.ly}
                    stroke={isLost ? '#b45309' : '#1d4ed8'}
                    strokeOpacity={isLost ? 0.5 : 0.72}
                    strokeWidth={isLost ? 1.4 : 2.2}
                    strokeDasharray={isLost ? '5 6' : undefined}
                    className="transition-all duration-300"
                  />
                );
              })}

              {/* Central vault with animated padlock shackle */}
              <g>
                <rect
                  x={216}
                  y={192}
                  width={88}
                  height={64}
                  rx={10}
                  fill={unlocked ? '#f1f5f9' : '#ffffff'}
                  stroke={unlocked ? '#1d4ed8' : '#64748b'}
                  strokeWidth={2}
                  className="transition-colors duration-300"
                />
                <path
                  d="M240 192 v-18 a20 20 0 0 1 40 0 v18"
                  fill="none"
                  stroke={unlocked ? '#1d4ed8' : '#b45309'}
                  strokeWidth={3}
                  strokeLinecap="round"
                  style={{
                    transformOrigin: '280px 192px',
                    transform: unlocked ? 'translateY(-8px) rotate(-26deg)' : 'none',
                    transition: 'transform 560ms cubic-bezier(0.2, 0.7, 0.2, 1), stroke 300ms',
                  }}
                />
                <text
                  x={260}
                  y={229}
                  textAnchor="middle"
                  fill={unlocked ? '#1d4ed8' : '#b45309'}
                  className="font-mono text-[12px] tracking-[0.08em]"
                >
                  {unlocked ? 'Open' : 'Locked'}
                </text>
              </g>

              {/* Clickable key nodes — click to lose or restore */}
              {SHARDS.map((shard) => {
                const isLost = lostIds.includes(shard.id);
                return (
                  <g
                    key={`node-${shard.id}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={!isLost}
                    aria-label={`${shard.title}: ${isLost ? 'lost, click to restore' : 'active, click to lose'}`}
                    onClick={() => toggleLost(shard.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleLost(shard.id);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <circle
                      cx={shard.cx}
                      cy={shard.cy}
                      r={52}
                      fill={isLost ? '#ffffff' : '#f1f5f9'}
                      stroke={isLost ? '#b45309' : '#1d4ed8'}
                      strokeWidth={isLost ? 1.4 : 2}
                      strokeDasharray={isLost ? '4 4' : undefined}
                      className="transition-all duration-300"
                    />
                    <text
                      x={shard.cx}
                      y={shard.cy - 4}
                      textAnchor="middle"
                      fill={isLost ? '#b45309' : '#0f172a'}
                      className="text-[13px] font-medium"
                    >
                      {shard.short}
                    </text>
                    <text
                      x={shard.cx}
                      y={shard.cy + 16}
                      textAnchor="middle"
                      fill={isLost ? '#b45309' : '#1d4ed8'}
                      className="font-mono text-[10.5px] tracking-[0.06em]"
                    >
                      {isLost ? 'Lost' : 'Active'}
                    </text>
                  </g>
                );
              })}
            </svg>
          </ScrollReveal>

          {/* Accessible shard controls */}
          <div className="divide-y divide-[#0f172a]/12 lg:col-span-7">
            {SHARDS.map((shard, idx) => {
              const isLost = lostIds.includes(shard.id);
              return (
                <ScrollReveal key={shard.id} variant="right" delayMs={idx * 80}>
                  <button
                    type="button"
                    onClick={() => toggleLost(shard.id)}
                    className={`flex w-full flex-col items-start px-4 py-7 text-left transition-colors duration-200 sm:flex-row sm:items-center sm:justify-between sm:gap-6 cursor-pointer ${
                      isLost
                        ? 'bg-[#ffffff]/70 hover:bg-[#ffffff]'
                        : 'hover:bg-[#f1f5f9]/70'
                    }`}
                  >
                    <div>
                      <p className="font-mono text-[11px] tracking-[0.06em] text-[#64748b]">
                        {shard.index} · {shard.holder}
                      </p>
                      <p className="mt-1.5 font-serif text-[26px] font-normal text-[#0f172a]">
                        {shard.title}
                      </p>
                      <p className="mt-1 max-w-[44ch] text-[14px] leading-[1.6] text-[#475569]">
                        {shard.detail}
                      </p>
                    </div>
                    <span
                      className={`mt-3 inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] sm:mt-0 ${
                        isLost ? 'text-[#b45309]' : 'text-[#1d4ed8]'
                      }`}
                    >
                      {isLost ? (
                        <>
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          Lost — restore
                        </>
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Active — drop
                        </>
                      )}
                    </span>
                  </button>
                </ScrollReveal>
              );
            })}
          </div>
        </div>

        <ScrollReveal variant="up" delayMs={120}>
          <div className="flex flex-col justify-between gap-3 py-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <Lock
                className={`h-4 w-4 shrink-0 ${unlocked ? 'text-[#1d4ed8]' : 'text-[#b45309]'}`}
                aria-hidden="true"
              />
              <p className="text-[14px] text-[#0f172a]">
                {unlocked
                  ? 'Simulated walkthrough: 2 of 3 shares remain active.'
                  : 'Simulated walkthrough: fewer than 2 shares remain active.'}{' '}
                <span className="text-[#475569]">
                  (Educational demo only — does not perform Shamir secret sharing or split real keys.)
                </span>
              </p>
            </div>
            <span
              className={`font-mono text-[11px] tracking-[0.08em] tabular-nums ${
                unlocked ? 'text-[#1d4ed8]' : 'text-[#b45309]'
              }`}
            >
              {remainingCount} / 3 simulated shares
            </span>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}

