import { useState } from 'react';
import {
  Database,
  ExternalLink,
  HardDrive,
  LogIn,
  LogOut,
  Rocket,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  buildExplorerAddressUrl,
  clearRuntimeDeployment,
  getDeploymentConfig,
  shortAddress,
  type WalletState,
} from '../lib/web3';
import type { LegalTab } from './LegalPagesModal';

interface SettingsPanelProps {
  userEmail: string | null;
  wallet: WalletState;
  offlineCount: number;
  deploymentVersion: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onDeleteAllData: () => Promise<void>;
  onClearOfflineVault: () => Promise<void>;
  onOpenDeploy: () => void;
  onDeploymentUpdated: () => void;
  onOpenLegal: (tab: LegalTab) => void;
}

export function SettingsPanel({
  userEmail,
  wallet,
  offlineCount,
  deploymentVersion: _dv,
  onSignIn,
  onSignOut,
  onDeleteAllData,
  onClearOfflineVault,
  onOpenDeploy,
  onDeploymentUpdated,
  onOpenLegal,
}: SettingsPanelProps) {
  const cfg = getDeploymentConfig();
  const [confirmErase, setConfirmErase] = useState(false);
  const [erasing, setErasing] = useState(false);

  const handleConfirmErase = async () => {
    setErasing(true);
    try {
      await onDeleteAllData();
      setConfirmErase(false);
    } finally {
      setErasing(false);
    }
  };

  return (
    <section
      id="settings"
      className="border-t border-[#0f172a]/12 bg-[#f8fafc] py-20 text-[#0f172a] lg:py-24"
    >
      <div className="mx-auto max-w-[1400px] px-6 lg:px-12">
        <div className="border-b border-[#0f172a]/12 pb-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
            Settings · Account, Storage &amp; Network Controls
          </p>
          <h2 className="mt-3 font-serif text-[clamp(32px,4vw,52px)] font-normal leading-tight tracking-[-0.03em]">
            Privacy, keys &amp; <em className="text-[#1d4ed8]">configuration.</em>
          </h2>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {/* Account & Data Erasure */}
          <div className="flex flex-col justify-between border border-[#0f172a]/14 bg-[#ffffff] p-6">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                <Database className="h-4 w-4" aria-hidden="true" />
                Account &amp; Cloud Vault
              </div>
              <p className="mt-3 text-[14px] text-[#0f172a]">
                {userEmail ? `Signed in as ${userEmail}` : 'Currently using Guest Demo Mode'}
              </p>
              <p className="mt-1.5 text-[12.5px] text-[#475569]">
                {userEmail
                  ? 'Sealed records are encrypted with AES-256-GCM at rest in PostgreSQL. Private keys never leave your wallet.'
                  : 'Guest Demo Mode stores records strictly in your browser with zero server writes.'}
              </p>
            </div>

            <div className="mt-5 space-y-2.5 border-t border-[#0f172a]/10 pt-4">
              {userEmail ? (
                <>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex h-9 w-full items-center justify-center gap-2 border border-[#0f172a]/25 text-[12.5px] text-[#0f172a] hover:border-[#1d4ed8] hover:text-[#1d4ed8] cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign out &amp; clear local session
                  </button>
                  {!confirmErase ? (
                    <button
                      type="button"
                      onClick={() => setConfirmErase(true)}
                      className="inline-flex h-9 w-full items-center justify-center gap-2 border border-[#b45309]/40 text-[12px] text-[#b45309] hover:bg-[#b45309]/15 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Delete all my cloud records
                    </button>
                  ) : (
                    <div className="space-y-2 border border-[#b45309]/40 bg-[#f8fafc] p-3 text-[12px]">
                      <p className="text-[#b45309]">
                        Permanently delete your records, timeline, QR tokens, and attestations from
                        the database?
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={erasing}
                          onClick={() => void handleConfirmErase()}
                          className="flex-1 bg-[#b45309] py-1.5 font-mono text-[11px] font-medium text-white cursor-pointer"
                        >
                          {erasing ? 'Deleting…' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmErase(false)}
                          className="flex-1 border border-[#0f172a]/25 py-1.5 font-mono text-[11px] text-[#475569] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 bg-[#1d4ed8] text-[12.5px] font-medium text-white hover:bg-[#0f172a] cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign in with Google
                </button>
              )}
            </div>
          </div>

          {/* Blockchain & Sepolia Contracts */}
          <div className="flex flex-col justify-between border border-[#0f172a]/14 bg-[#ffffff] p-6">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                <Rocket className="h-4 w-4" aria-hidden="true" />
                Smart Contract Network
              </div>
              <dl className="mt-3 space-y-2 font-mono text-[11.5px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748b]">Network</dt>
                  <dd className="text-[#0f172a]">{cfg.networkName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748b]">Wallet</dt>
                  <dd className="text-[#0f172a]">
                    {wallet.connected && wallet.address ? shortAddress(wallet.address) : 'Not connected'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748b]">Registry</dt>
                  <dd className="text-[#1d4ed8]">
                    {cfg.registryConfigured ? (
                      <a
                        href={buildExplorerAddressUrl(cfg.registryAddress) ?? '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 underline"
                      >
                        {shortAddress(cfg.registryAddress)}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-[#475569]">Optional · Not deployed</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748b]">Relief Escrow</dt>
                  <dd className="text-[#1d4ed8]">
                    {cfg.escrowConfigured ? (
                      <a
                        href={buildExplorerAddressUrl(cfg.escrowAddress) ?? '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 underline"
                      >
                        {shortAddress(cfg.escrowAddress)}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-[#475569]">Optional · Not deployed</span>
                    )}
                  </dd>
                </div>
                {!cfg.registryConfigured && !cfg.escrowConfigured && (
                  <p className="pt-1 font-sans text-[11.5px] leading-relaxed text-[#64748b]">
                    Your encrypted off-chain ledger works without deploying contracts. Deploy to Sepolia anytime for optional on-chain anchoring.
                  </p>
                )}
              </dl>
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-t border-[#0f172a]/10 pt-4">
              <button
                type="button"
                onClick={onOpenDeploy}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 border border-[#1d4ed8]/55 px-3 text-[12px] text-[#1d4ed8] hover:bg-[#1d4ed8] hover:text-white cursor-pointer"
              >
                <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                Deploy / Configure
              </button>
              {(cfg.registryConfigured || cfg.escrowConfigured) && (
                <button
                  type="button"
                  onClick={() => {
                    clearRuntimeDeployment();
                    onDeploymentUpdated();
                  }}
                  className="h-9 border border-[#0f172a]/20 px-3 font-mono text-[11px] text-[#64748b] hover:border-[#b45309] hover:text-[#b45309] cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Local Device Vault & Legal */}
          <div className="flex flex-col justify-between border border-[#0f172a]/14 bg-[#ffffff] p-6">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                <HardDrive className="h-4 w-4" aria-hidden="true" />
                Device Storage &amp; Governance
              </div>
              <p className="mt-3 text-[13.5px] text-[#0f172a]">
                Offline Proof Vault: <span className="font-mono text-[#1d4ed8]">{offlineCount}</span>{' '}
                local item{offlineCount === 1 ? '' : 's'}
              </p>
              <p className="mt-1.5 text-[12.5px] text-[#475569]">
                Smart contracts are un-audited testnet demonstrations. Review privacy terms and
                DPDP Act 2023 notices anytime.
              </p>
            </div>

            <div className="mt-5 space-y-2.5 border-t border-[#0f172a]/10 pt-4">
              <button
                type="button"
                disabled={offlineCount === 0}
                onClick={() => void onClearOfflineVault()}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 border border-[#0f172a]/20 text-[12px] text-[#475569] hover:border-[#b45309] hover:text-[#b45309] disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear local IndexedDB vault
              </button>
              <div className="flex items-center justify-between pt-1 font-mono text-[11px] text-[#1d4ed8]">
                <button type="button" onClick={() => onOpenLegal('legal')} className="hover:underline cursor-pointer">
                  Legal Notice
                </button>
                <button type="button" onClick={() => onOpenLegal('privacy')} className="hover:underline cursor-pointer">
                  Privacy Policy
                </button>
                <button type="button" onClick={() => onOpenLegal('terms')} className="hover:underline cursor-pointer">
                  Terms
                </button>
              </div>
              <p className="flex items-center gap-1.5 font-mono text-[10px] text-[#64748b]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1d4ed8]" aria-hidden="true" />
                Zero raw PII anchored on-chain
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

