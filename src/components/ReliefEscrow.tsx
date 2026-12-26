import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { ESCROW_BENEFICIARIES } from '../lib/stories';
import {
  formatWeb3Error,
  getDeploymentConfig,
  readEscrowStatusOnChain,
  shortAddress,
  submitRainfallReadingOnChain,
  type OnChainEscrowSnapshot,
  type WalletState,
} from '../lib/web3';
import { computeReliefAccounting } from '../lib/relief-accounting';
import { SplitHeading } from './SplitHeading';

interface ReliefEscrowProps {
  wallet: WalletState;
  deploymentVersion?: number;
  onConnectWallet: () => void;
  onOpenDeploy?: () => void;
  onStatusChange?: (summary: {
    mode: 'testnet' | 'simulated';
    status: string;
    quorum: string;
    disbursed: boolean;
  }) => void;
}

interface OracleNode {
  id: 'oracle-a' | 'oracle-b' | 'oracle-c';
  name: string;
  source: string;
  signed: boolean;
  readingMm: number;
  txHash?: string;
  explorerUrl?: string | null;
}

interface DemoTxEntry {
  id: string;
  type: 'Donation' | 'Oracle Attestation' | 'Relief Trigger' | 'Pull Claim' | 'Donor Refund';
  actor: string;
  amountLabel: string;
  timestamp: string;
  simulated: boolean;
}

const THRESHOLD_MM = 140;
const MAX_SCROLL_MM = 160;
const REPORT_MM = 142;
const DEMO_DONATIONS_INR = 18000;
const LEGACY_LEAKAGE_PCT = 24;
const L2_GAS_INR = 0.85;

export function ReliefEscrow({
  wallet,
  deploymentVersion,
  onConnectWallet,
  onOpenDeploy,
  onStatusChange,
}: ReliefEscrowProps) {
  const deployment = getDeploymentConfig();

  const [rainfallMm, setRainfallMm] = useState(96);
  const [oracles, setOracles] = useState<OracleNode[]>([
    { id: 'oracle-a', name: 'Oracle A', source: 'Simulated station A', signed: false, readingMm: 96 },
    { id: 'oracle-b', name: 'Oracle B', source: 'Simulated satellite feed B', signed: false, readingMm: 92 },
    { id: 'oracle-c', name: 'Oracle C', source: 'Simulated witness node C', signed: false, readingMm: 88 },
  ]);
  const [claimedIds, setClaimedIds] = useState<Record<string, boolean>>({});
  const [demoRefundedInr, setDemoRefundedInr] = useState(0);
  const [demoTxLog, setDemoTxLog] = useState<DemoTxEntry[]>([
    {
      id: 'tx-demo-seed',
      type: 'Donation',
      actor: 'Simulated Escrow Pool Seed',
      amountLabel: `₹${DEMO_DONATIONS_INR.toLocaleString('en-IN')} (simulated)`,
      timestamp: new Date(Date.now() - 3600_000).toLocaleTimeString('en-IN'),
      simulated: true,
    },
  ]);
  const [busyOracleId, setBusyOracleId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [chainError, setChainError] = useState<string | null>(null);
  const [chainNotice, setChainNotice] = useState<string | null>(null);
  const [chainSnapshot, setChainSnapshot] = useState<OnChainEscrowSnapshot | null>(null);

  const refreshOnChain = async () => {
    if (!deployment.escrowConfigured) return;
    setRefreshing(true);
    try {
      const snap = await readEscrowStatusOnChain();
      setChainSnapshot(snap);
    } catch {
      // Keep previous snapshot when offline
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!deployment.escrowConfigured) {
      setChainSnapshot(null);
      return;
    }
    void refreshOnChain();
  }, [deployment.escrowConfigured, deploymentVersion]);

  const thresholdValue = chainSnapshot ? chainSnapshot.thresholdMm : THRESHOLD_MM;
  const maxGaugeMm =
    thresholdValue <= THRESHOLD_MM ? MAX_SCROLL_MM : Math.ceil(thresholdValue * 1.15);
  const reportReadingMm = thresholdValue <= THRESHOLD_MM ? REPORT_MM : thresholdValue + 2;
  const aboveThreshold = rainfallMm >= thresholdValue;
  const localSignatures = aboveThreshold ? oracles.filter((o) => o.signed).length : 0;
  const activeSignatures = chainSnapshot ? chainSnapshot.attestationCount : localSignatures;
  const requiredQuorum = chainSnapshot ? chainSnapshot.requiredOracles : 2;
  const disbursed = chainSnapshot
    ? chainSnapshot.disasterTriggered
    : aboveThreshold && localSignatures >= 2;
  const isPaused = chainSnapshot ? chainSnapshot.paused : false;
  const gaugeScale = Math.min(1, Math.max(0, rainfallMm / maxGaugeMm));
  const thresholdBottomPct = Math.min(100, Math.max(0, (thresholdValue / maxGaugeMm) * 100));

  // Demo accounting (100% mathematically reconciled)
  const demoTotalReserved = disbursed
    ? ESCROW_BENEFICIARIES.reduce((sum, b) => sum + b.amountInr, 0)
    : 0;
  const demoTotalClaimed = disbursed
    ? ESCROW_BENEFICIARIES.reduce((sum, b) => sum + (claimedIds[b.id] ? b.amountInr : 0), 0)
    : 0;
  const demoAccounting = computeReliefAccounting({
    totalDonations: DEMO_DONATIONS_INR,
    totalReserved: demoTotalReserved,
    totalClaimed: demoTotalClaimed,
    totalRefunded: demoRefundedInr,
  });

  const pendingClaimsCount = disbursed
    ? ESCROW_BENEFICIARIES.filter((b) => !claimedIds[b.id]).length
    : 0;

  const campaignStatus = isPaused
    ? 'Paused by Admin'
    : disbursed
      ? pendingClaimsCount === 0 && !chainSnapshot
        ? 'All Demo Claims Settled'
        : 'Triggered — Pull Claims Open'
      : 'Active — Awaiting Oracle Quorum';

  useEffect(() => {
    onStatusChange?.({
      mode: chainSnapshot ? 'testnet' : 'simulated',
      status: campaignStatus,
      quorum: `${activeSignatures} of ${requiredQuorum}`,
      disbursed,
    });
  }, [chainSnapshot, campaignStatus, activeSignatures, requiredQuorum, disbursed, onStatusChange]);

  const handleOracleReport = async (oracleId: OracleNode['id']) => {
    setChainError(null);
    setChainNotice(null);

    if (deployment.escrowConfigured && wallet.connected && !wallet.wrongNetwork) {
      setBusyOracleId(oracleId);
      try {
        const readingToSubmit = Math.max(rainfallMm, reportReadingMm);
        setRainfallMm((prev) => Math.max(prev, readingToSubmit));
        const outcome = await submitRainfallReadingOnChain(readingToSubmit);
        setOracles((prev) =>
          prev.map((o) =>
            o.id === oracleId
              ? {
                  ...o,
                  signed: true,
                  readingMm: readingToSubmit,
                  txHash: outcome.hash,
                  explorerUrl: outcome.explorerUrl,
                }
              : o
          )
        );
        setChainNotice(`Oracle report confirmed on ${deployment.networkName}.`);
        const updated = await readEscrowStatusOnChain();
        setChainSnapshot(updated);
      } catch (err) {
        setChainError(formatWeb3Error(err));
      } finally {
        setBusyOracleId(null);
      }
      return;
    }

    const nextRain = Math.max(rainfallMm, reportReadingMm);
    setRainfallMm(nextRain);
    setOracles((prev) =>
      prev.map((o) =>
        o.id === oracleId ? { ...o, signed: !o.signed, readingMm: !o.signed ? nextRain : 96 } : o
      )
    );
    const targetName = oracles.find((o) => o.id === oracleId)?.name ?? oracleId;
    setDemoTxLog((prev) => [
      {
        id: `tx-${Date.now()}-${oracleId}`,
        type: 'Oracle Attestation',
        actor: targetName,
        amountLabel: `${nextRain} mm reported`,
        timestamp: new Date().toLocaleTimeString('en-IN'),
        simulated: true,
      },
      ...prev.slice(0, 11),
    ]);
    if (deployment.escrowConfigured && !wallet.connected) {
      setChainNotice('Simulated locally. Connect an authorized oracle wallet to send on-chain.');
    }
  };

  const handleSimulateClaim = (beneficiaryId: string, name: string, amountInr: number) => {
    if (!disbursed || claimedIds[beneficiaryId]) return;
    setClaimedIds((prev) => ({ ...prev, [beneficiaryId]: true }));
    setDemoTxLog((prev) => [
      {
        id: `tx-claim-${beneficiaryId}-${Date.now()}`,
        type: 'Pull Claim',
        actor: name,
        amountLabel: `₹${amountInr.toLocaleString('en-IN')} claimed (simulated)`,
        timestamp: new Date().toLocaleTimeString('en-IN'),
        simulated: true,
      },
      ...prev.slice(0, 11),
    ]);
  };

  const handleSliderChange = (value: number) => {
    setRainfallMm(value);
  };

  const handleSimulateFlood = () => {
    setChainError(null);
    setRainfallMm(maxGaugeMm);
    setOracles((prev) =>
      prev.map((o, idx) => ({ ...o, signed: idx < 2, readingMm: idx < 2 ? maxGaugeMm : 96 }))
    );
    setDemoTxLog((prev) => [
      {
        id: `tx-trigger-${Date.now()}`,
        type: 'Relief Trigger',
        actor: '2-of-3 Oracle Quorum',
        amountLabel: `₹${DEMO_DONATIONS_INR.toLocaleString('en-IN')} reserved (simulated)`,
        timestamp: new Date().toLocaleTimeString('en-IN'),
        simulated: true,
      },
      ...prev.slice(0, 11),
    ]);
  };

  const handleReset = () => {
    setChainError(null);
    setChainNotice(null);
    setRainfallMm(96);
    setClaimedIds({});
    setDemoRefundedInr(0);
    setOracles((prev) =>
      prev.map((o) => ({
        ...o,
        signed: false,
        readingMm: 96,
        txHash: undefined,
        explorerUrl: null,
      }))
    );
    setDemoTxLog([
      {
        id: 'tx-demo-reset',
        type: 'Donation',
        actor: 'Simulated Escrow Pool Seed',
        amountLabel: `₹${DEMO_DONATIONS_INR.toLocaleString('en-IN')} (simulated)`,
        timestamp: new Date().toLocaleTimeString('en-IN'),
        simulated: true,
      },
    ]);
  };

  const handleDownloadAudit = () => {
    const audit = {
      contract: 'AmaanatReliefEscrow.sol',
      mode: chainSnapshot ? `testnet (${deployment.networkName})` : 'local-simulation-only',
      disclaimer:
        'Hackathon / technical demonstration only. Does NOT process real donations or real insurance payouts.',
      campaignStatus,
      thresholdMm: thresholdValue,
      measuredRainfallMm: rainfallMm,
      quorumRequired: `${requiredQuorum} of 3 authorized oracles`,
      quorumReached: activeSignatures,
      payoutEligible: disbursed,
      accounting: chainSnapshot
        ? {
            unit: 'Sepolia Test ETH',
            totalDonations: chainSnapshot.totalDonationsEth,
            totalReserved: chainSnapshot.totalReservedEth,
            totalClaimed: chainSnapshot.totalClaimedEth,
            totalRefunded: chainSnapshot.totalRefundedEth,
            contractBalance: chainSnapshot.balanceEth,
            availableUnreservedBalance: chainSnapshot.unreservedBalanceEth,
          }
        : {
            unit: 'Illustrative INR (simulated only)',
            ...demoAccounting,
          },
      adminDrainBackdoor: false,
      beneficiaries: ESCROW_BENEFICIARIES.map((b) => ({
        name: b.name,
        zone: b.village,
        address: b.walletPreview,
        allocationInrIllustrative: b.amountInr,
        status: !disbursed ? 'LOCKED' : claimedIds[b.id] ? 'CLAIMED_SIMULATED' : 'CLAIMABLE',
      })),
    };
    const blob = new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'amaanat-relief-transparency-audit.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const legacyFamilyGets = Math.round(4500 * (1 - LEGACY_LEAKAGE_PCT / 100));

  return (
    <section
      id="escrow"
      className="relative overflow-x-clip bg-[#ffffff] py-12 text-[#0f172a] lg:py-16"
    >
      <div className="relative z-10 mx-auto w-full max-w-[1200px] px-6 lg:px-8">
        <div className="grid grid-cols-1 items-end gap-8 border-b border-[#0f172a]/12 pb-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              Relief Transparency Dashboard ·{' '}
              {chainSnapshot
                ? `LIVE CONTRACT (${deployment.networkName})`
                : 'DEMO / SIMULATED ENVIRONMENT'}
            </p>
            <SplitHeading
              as="h2"
              className="mt-4 font-serif text-[clamp(40px,5.6vw,84px)] font-normal leading-[0.94] tracking-[-0.035em] text-[#0f172a]"
              lines={[
                { text: 'When rain crosses' },
                { text: 'the line.', italic: true, className: 'text-[#1d4ed8]' },
              ]}
            />
            <p className="mt-3 max-w-2xl text-[12.5px] text-[#b45309]">
              {chainSnapshot
                ? `Live read from AmaanatReliefEscrow (${shortAddress(deployment.escrowAddress)}) on ${deployment.networkName} testnet. Test tokens hold zero real-world value.`
                : 'Demo / simulated environment only. Amaanat does not handle real donations, real financial escrow, or real insurance payouts. All figures below reconcile strictly against the simulated escrow rules.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 lg:col-span-4 lg:justify-end">
            {deployment.escrowConfigured && (
              <button
                type="button"
                onClick={() => void refreshOnChain()}
                disabled={refreshing}
                className="inline-flex h-10 items-center gap-1.5 border border-[#0f172a]/25 px-3 text-[12px] text-[#0f172a] hover:border-[#1d4ed8] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh chain
              </button>
            )}
            {!deployment.escrowConfigured && onOpenDeploy && (
              <button
                type="button"
                onClick={onOpenDeploy}
                className="h-10 border border-[#b45309]/65 px-4 text-[12.5px] font-medium text-[#b45309] transition-colors hover:bg-[#b45309] hover:text-white cursor-pointer whitespace-nowrap"
              >
                Deploy to Sepolia
              </button>
            )}
            {deployment.escrowConfigured && !wallet.connected && (
              <button
                type="button"
                onClick={onConnectWallet}
                className="h-10 border border-[#1d4ed8]/55 px-4 text-[12.5px] text-[#1d4ed8] transition-colors hover:bg-[#1d4ed8] hover:text-white cursor-pointer whitespace-nowrap"
              >
                Connect oracle wallet
              </button>
            )}
            <button
              type="button"
              onClick={handleSimulateFlood}
              className="h-10 bg-[#1d4ed8] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#0f172a] cursor-pointer whitespace-nowrap"
            >
              Simulate {maxGaugeMm} mm
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-10 items-center gap-1.5 border border-[#0f172a]/22 px-3.5 text-[13px] text-[#475569] transition-colors hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          </div>
        </div>

        {/* Full Reconciled Accounting KPI Strip */}
        <div className="mt-8 grid grid-cols-2 gap-4 border-b border-[#0f172a]/12 pb-8 sm:grid-cols-3 lg:grid-cols-6">
          <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#64748b]">
              Total Donations
            </p>
            <p className="mt-1.5 font-serif text-2xl text-[#0f172a] tabular-nums">
              {chainSnapshot
                ? `${Number(chainSnapshot.totalDonationsEth).toFixed(4)} ETH`
                : `₹${demoAccounting.totalDonations.toLocaleString('en-IN')}`}
            </p>
            <p className="mt-1 font-mono text-[10px] text-[#64748b]">
              {chainSnapshot ? 'Testnet ETH' : 'Simulated pool'}
            </p>
          </div>

          <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#1d4ed8]">
              Funds Reserved
            </p>
            <p className="mt-1.5 font-serif text-2xl text-[#1d4ed8] tabular-nums">
              {chainSnapshot
                ? `${Number(chainSnapshot.totalReservedEth).toFixed(4)} ETH`
                : `₹${demoAccounting.totalReserved.toLocaleString('en-IN')}`}
            </p>
            <p className="mt-1 font-mono text-[10px] text-[#64748b]">Locked for claims</p>
          </div>

          <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#1d4ed8]">
              Funds Claimed
            </p>
            <p className="mt-1.5 font-serif text-2xl text-[#0f172a] tabular-nums">
              {chainSnapshot
                ? `${Number(chainSnapshot.totalClaimedEth).toFixed(4)} ETH`
                : `₹${demoAccounting.totalClaimed.toLocaleString('en-IN')}`}
            </p>
            <p className="mt-1 font-mono text-[10px] text-[#64748b]">Pull payouts settled</p>
          </div>

          <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#64748b]">
              Funds Refunded
            </p>
            <p className="mt-1.5 font-serif text-2xl text-[#0f172a] tabular-nums">
              {chainSnapshot
                ? `${Number(chainSnapshot.totalRefundedEth).toFixed(4)} ETH`
                : `₹${demoAccounting.totalRefunded.toLocaleString('en-IN')}`}
            </p>
            <p className="mt-1 font-mono text-[10px] text-[#64748b]">Post-expiry refunds</p>
          </div>

          <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#b45309]">
              Available Balance
            </p>
            <p className="mt-1.5 font-serif text-2xl text-[#0f172a] tabular-nums">
              {chainSnapshot
                ? `${Number(chainSnapshot.unreservedBalanceEth).toFixed(4)} ETH`
                : `₹${demoAccounting.availableBalance.toLocaleString('en-IN')}`}
            </p>
            <p className="mt-1 font-mono text-[10px] text-[#64748b]">Unreserved balance</p>
          </div>

          <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#64748b]">
              Payout Eligibility
            </p>
            <p
              className={`mt-2 text-[14px] font-medium ${
                disbursed ? 'text-[#1d4ed8]' : 'text-[#b45309]'
              }`}
            >
              {disbursed ? 'Eligible (Open)' : 'Not Triggered'}
            </p>
            <p className="mt-1 font-mono text-[10px] text-[#64748b]">
              {pendingClaimsCount} pending demo claim{pendingClaimsCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {/* Status Matrix Strip */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-b border-[#0f172a]/12 pb-6 md:grid-cols-4">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
              Campaign Status
            </p>
            <p className="mt-1 text-[13.5px] font-medium text-[#0f172a]">{campaignStatus}</p>
          </div>
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
              Quorum Status
            </p>
            <p className={`mt-1 font-mono text-[13px] ${disbursed ? 'text-[#1d4ed8]' : 'text-[#b45309]'}`}>
              {activeSignatures} of {requiredQuorum} oracles attested
            </p>
          </div>
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
              Rainfall Trigger Status
            </p>
            <p className={`mt-1 font-mono text-[13px] ${aboveThreshold || disbursed ? 'text-[#1d4ed8]' : 'text-[#475569]'}`}>
              {rainfallMm} mm / {thresholdValue} mm threshold ({aboveThreshold || disbursed ? 'MET' : 'BELOW'})
            </p>
          </div>
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
              Admin Drain Backdoor
            </p>
            <p className="mt-1 font-mono text-[13px] text-[#1d4ed8]">
              None · Pull-only beneficiary claims
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-10 pt-8 lg:grid-cols-12">
          {/* Left gauge + Oracle A/B/C controls */}
          <div className="flex flex-col gap-7 lg:col-span-5">
            <div className="flex items-end gap-5">
              <div
                aria-hidden="true"
                className="relative hidden h-40 w-14 shrink-0 border border-[#0f172a]/22 bg-[#f8fafc]/90 sm:block"
              >
                <div
                  className="h-full w-full origin-bottom transition-transform duration-150"
                  style={{
                    transform: `scaleY(${gaugeScale.toFixed(3)})`,
                    backgroundColor: aboveThreshold ? '#1d4ed8' : '#64748b',
                    opacity: aboveThreshold ? 0.72 : 0.45,
                  }}
                />
                <div
                  className="absolute inset-x-0 border-t border-dashed border-[#0f172a]/75"
                  style={{ bottom: `${thresholdBottomPct}%` }}
                />
                <span
                  className="absolute right-1 font-mono text-[9px] text-[#0f172a]"
                  style={{ bottom: `calc(${thresholdBottomPct}% + 3px)` }}
                >
                  {thresholdValue}
                </span>
              </div>

              <div className="flex-1">
                <div className="flex items-baseline justify-between">
                  <label htmlFor="rainfall-slider" className="text-[13px] text-[#475569]">
                    Sample rainfall reading
                  </label>
                  <span
                    className={`font-mono text-4xl font-light tabular-nums ${
                      aboveThreshold ? 'text-[#1d4ed8]' : 'text-[#0f172a]'
                    }`}
                  >
                    {rainfallMm} mm
                  </span>
                </div>

                <input
                  id="rainfall-slider"
                  type="range"
                  min={0}
                  max={maxGaugeMm}
                  value={rainfallMm}
                  onChange={(e) => handleSliderChange(Number(e.target.value))}
                  className="oracle-slider mt-4"
                />
                <div className="mt-2 flex justify-between font-mono text-[10.5px] text-[#64748b] tabular-nums">
                  <span>0 mm</span>
                  <span className="text-[#1d4ed8]">trigger {thresholdValue} mm</span>
                  <span>{maxGaugeMm} mm</span>
                </div>
              </div>
            </div>

            {/* Oracle A / B / C Status Panel */}
            <div className="space-y-2 border-y border-[#0f172a]/12 py-4">
              <div className="flex items-center justify-between font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#475569]">
                <span>Oracle A / B / C Confirmation Status</span>
                <span className={disbursed ? 'text-[#1d4ed8]' : 'text-[#b45309]'}>
                  {activeSignatures} of {requiredQuorum} required
                </span>
              </div>
              {oracles.map((oracle, idx) => {
                const chainOracle = chainSnapshot?.oracles?.[idx];
                const isBusy = busyOracleId === oracle.id;
                const attested = chainOracle
                  ? chainOracle.attested
                  : oracle.signed && aboveThreshold;
                const shownMm = chainOracle?.attested
                  ? chainOracle.latestReadingMm
                  : oracle.readingMm;

                return (
                  <div
                    key={oracle.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-[#0f172a]/8 pt-3"
                  >
                    <div>
                      <p className="text-[14px] font-medium text-[#0f172a]">
                        {oracle.name}{' '}
                        <span
                          className={`ml-1 font-mono text-[10.5px] uppercase ${
                            attested ? 'text-[#1d4ed8]' : 'text-[#64748b]'
                          }`}
                        >
                          [{attested ? 'Confirmed' : 'Pending'}]
                        </span>
                      </p>
                      <p className="font-mono text-[11px] text-[#64748b]">
                        {chainOracle
                          ? `${shortAddress(chainOracle.address)} · ${shownMm} mm`
                          : `${oracle.source} · ${shownMm} mm`}
                      </p>
                      {oracle.explorerUrl && (
                        <a
                          href={oracle.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#1d4ed8] underline underline-offset-2"
                        >
                          View tx on explorer
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOracleReport(oracle.id)}
                      className={`inline-flex h-9 items-center gap-1.5 border px-3 font-mono text-[10.5px] uppercase tracking-[0.06em] transition-colors cursor-pointer disabled:opacity-60 ${
                        attested
                          ? 'border-[#1d4ed8] bg-[#1d4ed8]/15 text-[#1d4ed8]'
                          : 'border-[#0f172a]/25 text-[#0f172a] hover:border-[#1d4ed8] hover:text-[#1d4ed8]'
                      }`}
                    >
                      {isBusy ? (
                        'Sending…'
                      ) : attested ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Confirmed {shownMm} mm
                        </>
                      ) : (
                        `Report ${reportReadingMm} mm`
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {chainError && (
              <p role="alert" className="font-mono text-[11px] text-[#b45309]">
                {chainError}
              </p>
            )}
            {chainNotice && (
              <p className="font-mono text-[11px] text-[#1d4ed8]">{chainNotice}</p>
            )}

            <div className="grid grid-cols-2 gap-6">
              <div>
                <p className="font-mono text-[10.5px] text-[#64748b]">Illustrative legacy</p>
                <p className="mt-1 font-serif text-3xl text-[#0f172a] tabular-nums">
                  ₹{legacyFamilyGets.toLocaleString('en-IN')}
                </p>
                <p className="mt-0.5 text-[12px] text-[#64748b]">Example 24% overhead</p>
              </div>
              <div>
                <p className="font-mono text-[10.5px] text-[#1d4ed8]">
                  {chainSnapshot ? 'On-chain contract balance' : 'Illustrative escrow'}
                </p>
                <p className="mt-1 font-serif text-3xl text-[#0f172a] tabular-nums">
                  {chainSnapshot ? `${Number(chainSnapshot.balanceEth).toFixed(4)} ETH` : '₹4,499'}
                </p>
                <p className="mt-0.5 text-[12px] text-[#64748b]">
                  {chainSnapshot
                    ? `${chainSnapshot.beneficiaryCount} registered beneficiaries`
                    : `₹${L2_GAS_INR} illustrative L2 gas`}
                </p>
              </div>
            </div>
          </div>

          {/* Right: Pull-Claim Beneficiary Ledger + Completed Transactions */}
          <div className="space-y-8 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#0f172a]/12 pb-4">
                <div>
                  <h3 className="font-serif text-[26px] font-normal leading-tight text-[#0f172a]">
                    {disbursed
                      ? 'Quorum reached — allocations unlocked for pull claim'
                      : `Escrow locked awaiting ${requiredQuorum}-of-3 oracle reports`}
                  </h3>
                  <p className="mt-1 text-[13px] text-[#475569]">
                    {disbursed
                      ? 'Each household pulls its own share independently so one failing wallet cannot block others.'
                      : `Click two oracle report buttons (or slide past ${thresholdValue} mm) to test pull-based release.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadAudit}
                  className="inline-flex h-9 items-center gap-1.5 border border-[#0f172a]/22 px-3 text-[12px] text-[#475569] transition-colors hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Audit JSON
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[500px] border-collapse text-left text-[13.5px]">
                  <thead>
                    <tr className="border-b border-[#0f172a]/12 font-mono text-[10.5px] text-[#64748b]">
                      <th className="py-3.5 pr-4 font-normal">Sample beneficiary</th>
                      <th className="px-4 py-3.5 font-normal">Wallet</th>
                      <th className="px-4 py-3.5 text-right font-normal">Illustrative</th>
                      <th className="py-3.5 pl-4 text-right font-normal">Claim State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0f172a]/10">
                    {ESCROW_BENEFICIARIES.map((b) => {
                      const claimed = Boolean(claimedIds[b.id]);
                      return (
                        <tr key={b.id} className={disbursed ? 'bg-[#1d4ed8]/[0.06]' : ''}>
                          <td className="py-4 pr-4">
                            <p className="font-medium text-[#0f172a]">{b.name}</p>
                            <p className="text-[12px] text-[#64748b]">
                              {b.village} · {b.note}
                            </p>
                          </td>
                          <td className="px-4 py-4 font-mono text-[12px] text-[#475569] tabular-nums">
                            {b.walletPreview}
                          </td>
                          <td className="px-4 py-4 text-right font-mono text-[12px] text-[#0f172a] tabular-nums">
                            ₹{b.amountInr.toLocaleString('en-IN')}
                          </td>
                          <td className="py-4 pl-4 text-right font-mono text-[11px]">
                            {!disbursed ? (
                              <span className="inline-flex items-center gap-1 text-[#64748b]">
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                Locked
                              </span>
                            ) : claimed ? (
                              <span className="inline-flex items-center gap-1 text-[#1d4ed8]">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Claimed
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSimulateClaim(b.id, b.name, b.amountInr)}
                                className="inline-flex items-center gap-1 border border-[#1d4ed8]/55 px-2.5 py-1 text-[#1d4ed8] hover:bg-[#1d4ed8] hover:text-white cursor-pointer"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                Claim (Demo)
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Completed Transactions / Escrow Event Log */}
            <div className="border border-[#0f172a]/12 bg-[#f8fafc]/85 p-5">
              <div className="flex items-center justify-between border-b border-[#0f172a]/10 pb-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                  Completed Escrow Transactions ({demoTxLog.length})
                </p>
                <span className="font-mono text-[10px] text-[#b45309]">
                  {chainSnapshot ? 'TESTNET + LOCAL' : 'SIMULATED LOG'}
                </span>
              </div>
              <ul className="mt-3 divide-y divide-[#0f172a]/8">
                {demoTxLog.slice(0, 6).map((tx) => (
                  <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                    <div>
                      <span className="font-mono text-[11px] text-[#1d4ed8]">{tx.type}</span>
                      <span className="mx-2 text-[#0f172a]/25">·</span>
                      <span className="text-[#0f172a]">{tx.actor}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#475569] tabular-nums">
                      {tx.amountLabel} · <span className="text-[#64748b]">{tx.timestamp}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

