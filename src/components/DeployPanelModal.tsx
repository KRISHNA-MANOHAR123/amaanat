import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, Rocket, ShieldCheck, Wallet, X } from 'lucide-react';
import {
  clearRuntimeDeployment,
  connectWallet,
  deployEscrowOnSepolia,
  deployRegistryOnSepolia,
  formatWeb3Error,
  fundEscrowOnSepolia,
  getDeploymentConfig,
  isInsideIframe,
  saveRuntimeDeployment,
  shortAddress,
  switchToSepolia,
  type TxOutcome,
  type WalletState,
} from '../lib/web3';

interface DeployPanelModalProps {
  open: boolean;
  wallet: WalletState;
  onConnectWallet: () => Promise<void>;
  onDeploymentUpdated: () => void;
  onClose: () => void;
}

export function DeployPanelModal({
  open,
  wallet,
  onConnectWallet,
  onDeploymentUpdated,
  onClose,
}: DeployPanelModalProps) {
  const cfg = getDeploymentConfig();
  const [registryAddr, setRegistryAddr] = useState(cfg.registryAddress);
  const [escrowAddr, setEscrowAddr] = useState(cfg.escrowAddress);
  const [registryTx, setRegistryTx] = useState<TxOutcome | null>(null);
  const [escrowTx, setEscrowTx] = useState<TxOutcome | null>(null);
  const [fundTx, setFundTx] = useState<TxOutcome | null>(null);

  const [oracleA, setOracleA] = useState('');
  const [oracleB, setOracleB] = useState('');
  const [oracleC, setOracleC] = useState('');
  const [beneficiariesInput, setBeneficiariesInput] = useState('');

  useEffect(() => {
    if (wallet.address && !oracleA) {
      setOracleA(wallet.address);
    }
  }, [wallet.address, oracleA]);

  const [busy, setBusy] = useState<'network' | 'registry' | 'escrow' | 'fund' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const onSepolia = wallet.connected && wallet.chainId === 11155111;

  const handlePrepareSepolia = async () => {
    setError(null);
    setBusy('network');
    try {
      if (!wallet.connected) {
        await connectWallet();
      }
      await switchToSepolia();
      await onConnectWallet();
    } catch (err) {
      setError(formatWeb3Error(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDeployRegistry = async () => {
    setError(null);
    setBusy('registry');
    try {
      const result = await deployRegistryOnSepolia();
      setRegistryAddr(result.address);
      setRegistryTx({ hash: result.txHash, explorerUrl: result.explorerUrl });
      saveRuntimeDeployment({
        networkName: 'Sepolia',
        chainId: 11155111,
        rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
        explorerUrl: 'https://sepolia.etherscan.io',
        registryAddress: result.address,
        escrowAddress: escrowAddr || cfg.escrowAddress,
      });
      onDeploymentUpdated();
    } catch (err) {
      setError(formatWeb3Error(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDeployEscrow = async () => {
    setError(null);
    setBusy('escrow');
    try {
      const oracles = [oracleA.trim(), oracleB.trim(), oracleC.trim()].filter(Boolean);
      const beneficiaries = beneficiariesInput
        .split(/[\s,]+/)
        .map((a) => a.trim())
        .filter(Boolean);
      const result = await deployEscrowOnSepolia({
        oracles,
        beneficiaries,
        thresholdMm: 140,
        requiredOracles: 2,
      });
      setEscrowAddr(result.address);
      setEscrowTx({ hash: result.txHash, explorerUrl: result.explorerUrl });
      saveRuntimeDeployment({
        networkName: 'Sepolia',
        chainId: 11155111,
        rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
        explorerUrl: 'https://sepolia.etherscan.io',
        registryAddress: registryAddr || cfg.registryAddress,
        escrowAddress: result.address,
      });
      onDeploymentUpdated();
    } catch (err) {
      setError(formatWeb3Error(err));
    } finally {
      setBusy(null);
    }
  };

  const handleFundEscrow = async () => {
    const target = escrowAddr || cfg.escrowAddress;
    if (!target) {
      setError('Deploy AmaanatReliefEscrow first.');
      return;
    }
    setError(null);
    setBusy('fund');
    try {
      const outcome = await fundEscrowOnSepolia(target, '0.01');
      setFundTx(outcome);
    } catch (err) {
      setError(formatWeb3Error(err));
    } finally {
      setBusy(null);
    }
  };

  const handleCopySummary = async () => {
    const payload = JSON.stringify(
      {
        network: 'sepolia',
        chainId: 11155111,
        explorerUrl: 'https://sepolia.etherscan.io',
        rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
        AmaanatRegistry: registryAddr || cfg.registryAddress,
        AmaanatReliefEscrow: escrowAddr || cfg.escrowAddress,
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically — select the addresses directly above.');
    }
  };

  const handleClearSaved = () => {
    clearRuntimeDeployment();
    setRegistryAddr('');
    setEscrowAddr('');
    setRegistryTx(null);
    setEscrowTx(null);
    setFundTx(null);
    onDeploymentUpdated();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Deploy Amaanat contracts to Sepolia via MetaMask"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-xl border border-[#0f172a]/15 bg-[#ffffff] text-[#0f172a] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#0f172a]/10 px-6 py-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#1d4ed8]">
              No Remix needed · MetaMask only
            </p>
            <h2 className="font-display text-2xl font-normal text-[#0f172a] mt-0.5">
              Deploy to Sepolia testnet
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close deploy panel"
            className="p-2 rounded-lg text-[#0f172a]/65 hover:text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5 text-sm">
          <div className="rounded-lg border border-[#b45309]/35 bg-[#b45309]/10 p-3.5 text-xs leading-relaxed text-[#0f172a]">
            MetaMask signs directly on your device using free Sepolia test ETH (zero real money).
            Your private key never leaves MetaMask.
          </div>

          {/* Step 1: Connect & switch */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0f172a]/10 pb-4">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                Step 1 · Wallet & Network
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                {onSepolia
                  ? `Connected to ${shortAddress(wallet.address)} on Sepolia.`
                  : isInsideIframe()
                    ? 'Open the app in a new tab if your wallet extension does not appear inside this preview frame.'
                    : 'Connect MetaMask and switch to the Sepolia test network.'}
              </p>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handlePrepareSepolia()}
              className={`inline-flex h-10 items-center gap-2 px-4 font-mono text-[11px] uppercase tracking-[0.06em] cursor-pointer disabled:opacity-50 ${
                onSepolia
                  ? 'border border-[#1d4ed8]/50 text-[#1d4ed8]'
                  : 'bg-[#1d4ed8] font-semibold text-white hover:bg-[#0f172a]'
              }`}
            >
              {busy === 'network' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : onSepolia ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {onSepolia ? 'Sepolia ready' : 'Connect & switch to Sepolia'}
            </button>
          </div>

          {/* Step 2: Deploy Registry */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0f172a]/10 pb-4">
            <div className="min-w-0">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                Step 2 · AmaanatRegistry
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                {registryAddr ? (
                  <span className="font-mono text-[#0f172a]">
                    {shortAddress(registryAddr)}{' '}
                    <a
                      href={`https://sepolia.etherscan.io/address/${registryAddr}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1d4ed8] underline underline-offset-2"
                    >
                      Etherscan
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </span>
                ) : (
                  'Stores salted SHA-256 commitments & Merkle root checkpoints.'
                )}
              </p>
              {registryTx?.explorerUrl && (
                <a
                  href={registryTx.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-mono text-[10.5px] text-[#1d4ed8] underline underline-offset-2"
                >
                  View deploy tx
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <button
              type="button"
              disabled={!onSepolia || busy !== null}
              onClick={() => void handleDeployRegistry()}
              className="inline-flex h-10 items-center gap-2 bg-[#0f172a] px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#f8fafc] hover:bg-[#1d4ed8] disabled:opacity-45 cursor-pointer"
            >
              {busy === 'registry' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {busy === 'registry'
                ? 'Confirm in MetaMask…'
                : registryAddr
                  ? 'Redeploy Registry'
                  : 'Deploy Registry'}
            </button>
          </div>

          {/* Step 3: Deploy Relief Escrow */}
          <div className="space-y-3 border-b border-[#0f172a]/10 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                  Step 3 · AmaanatReliefEscrow (2-of-3 quorum)
                </p>
                <p className="mt-1 text-xs text-[#475569]">
                  {escrowAddr ? (
                    <span className="font-mono text-[#0f172a]">
                      {shortAddress(escrowAddr)}{' '}
                      <a
                        href={`https://sepolia.etherscan.io/address/${escrowAddr}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1d4ed8] underline underline-offset-2"
                      >
                        Etherscan
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </span>
                  ) : (
                    'Enter 3 distinct oracle addresses and at least 1 beneficiary address. Threshold: 140 mm, 2-of-3 oracles.'
                  )}
                </p>
                {escrowTx?.explorerUrl && (
                  <a
                    href={escrowTx.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-mono text-[10.5px] text-[#1d4ed8] underline underline-offset-2"
                  >
                    View deploy tx
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
              <button
                type="button"
                disabled={!onSepolia || busy !== null}
                onClick={() => void handleDeployEscrow()}
                className="inline-flex h-10 items-center gap-2 bg-[#0f172a] px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#f8fafc] hover:bg-[#1d4ed8] disabled:opacity-45 cursor-pointer"
              >
                {busy === 'escrow' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {busy === 'escrow'
                  ? 'Confirm in MetaMask…'
                  : escrowAddr
                    ? 'Redeploy Escrow'
                    : 'Deploy Escrow'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 text-[11px]">
              <label className="block text-[#64748b] font-mono">
                Oracle A (Account 1)
                <input
                  value={oracleA}
                  onChange={(e) => setOracleA(e.target.value)}
                  placeholder="0x..."
                  className="mt-1 w-full border border-[#0f172a]/15 bg-[#f8fafc] px-2.5 py-1.5 font-mono text-[11px] text-[#0f172a]"
                />
              </label>
              <label className="block text-[#64748b] font-mono">
                Oracle B (Account 2)
                <input
                  value={oracleB}
                  onChange={(e) => setOracleB(e.target.value)}
                  placeholder="0x..."
                  className="mt-1 w-full border border-[#0f172a]/15 bg-[#f8fafc] px-2.5 py-1.5 font-mono text-[11px] text-[#0f172a]"
                />
              </label>
              <label className="block text-[#64748b] font-mono">
                Oracle C (Account 3)
                <input
                  value={oracleC}
                  onChange={(e) => setOracleC(e.target.value)}
                  placeholder="0x..."
                  className="mt-1 w-full border border-[#0f172a]/15 bg-[#f8fafc] px-2.5 py-1.5 font-mono text-[11px] text-[#0f172a]"
                />
              </label>
              <label className="block text-[#64748b] font-mono">
                Beneficiaries (comma- or newline-separated 0x addresses)
                <textarea
                  rows={2}
                  value={beneficiariesInput}
                  onChange={(e) => setBeneficiariesInput(e.target.value)}
                  placeholder="0x..., 0x..."
                  className="mt-1 w-full border border-[#0f172a]/15 bg-[#f8fafc] px-2.5 py-1.5 font-mono text-[11px] text-[#0f172a]"
                />
              </label>
            </div>
          </div>

          {/* Step 4: Fund Escrow */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                Step 4 · Fund Escrow (0.01 Sepolia ETH)
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                Needed so the 2nd oracle trigger can mark allocations claimable.
              </p>
              {fundTx?.explorerUrl && (
                <a
                  href={fundTx.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-mono text-[10.5px] text-[#1d4ed8] underline underline-offset-2"
                >
                  Funded! View tx
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <button
              type="button"
              disabled={!onSepolia || !escrowAddr || busy !== null}
              onClick={() => void handleFundEscrow()}
              className="inline-flex h-10 items-center gap-2 border border-[#1d4ed8]/55 px-4 font-mono text-[11px] uppercase tracking-[0.06em] text-[#1d4ed8] hover:bg-[#1d4ed8] hover:text-white disabled:opacity-45 cursor-pointer"
            >
              {busy === 'fund' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {busy === 'fund' ? 'Confirm in MetaMask…' : 'Send 0.01 test ETH'}
            </button>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-[#b45309]/45 bg-[#b45309]/10 p-3 font-mono text-[11px] text-[#b45309]">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#0f172a]/10 bg-[#f8fafc]/60 px-6 py-3">
          <div className="flex items-center gap-3">
            {(registryAddr || escrowAddr) && (
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied!' : 'Copy deployment JSON'}
              </button>
            )}
            {(cfg.registryConfigured || cfg.escrowConfigured) && (
              <button
                type="button"
                onClick={handleClearSaved}
                className="font-mono text-[11px] text-[#64748b] hover:text-[#b45309] cursor-pointer"
              >
                Clear saved
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#0f172a] text-[#f8fafc] text-sm font-medium hover:bg-[#b45309] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

