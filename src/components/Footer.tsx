import { ExternalLink, Shield } from 'lucide-react';
import type { WorkspaceView } from '../lib/platform-types';
import { buildExplorerAddressUrl, getDeploymentConfig, shortAddress } from '../lib/web3';
import type { LegalTab } from './LegalPagesModal';

interface FooterProps {
  deploymentVersion?: number;
  onNavigateView: (view: WorkspaceView) => void;
  onOpenVerifier: () => void;
  onOpenLegal: (tab: LegalTab) => void;
  onOpenDeploy?: () => void;
}

export function Footer({
  deploymentVersion: _dv,
  onNavigateView,
  onOpenVerifier,
  onOpenLegal,
  onOpenDeploy,
}: FooterProps) {
  const cfg = getDeploymentConfig();
  const registryUrl = cfg.registryConfigured ? buildExplorerAddressUrl(cfg.registryAddress) : null;
  const escrowUrl = cfg.escrowConfigured ? buildExplorerAddressUrl(cfg.escrowAddress) : null;
  const anyDeployed = cfg.registryConfigured || cfg.escrowConfigured;

  return (
    <footer className="border-t border-[#0f172a]/15 bg-[#f1f5f9] text-[#475569]">
      <div className="mx-auto max-w-[1360px] px-6 py-14 lg:px-10">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          {/* Column 1: Authority & Scope */}
          <div className="md:col-span-4">
            <div className="flex items-center gap-2.5 text-[#0f172a]">
              <Shield className="h-5 w-5 text-[#1d4ed8]" aria-hidden="true" />
              <span className="font-serif text-[22px] font-medium tracking-[-0.02em]">
                Amaanat
              </span>
            </div>
            <p className="mt-3 max-w-sm text-[13.5px] leading-[1.65] text-[#475569]">
              Tamper-evident public record commitment registry built for privacy-preserving
              verification. This prototype is not a legal land registry or notarization service.
            </p>
            <p className="mt-4 font-mono text-[11px] text-[#64748b]">
              Specification: Merkle v2 (0x00 / 0x01) · Salted SHA-256 · AES-256-GCM
            </p>
          </div>

          {/* Column 2: Registry Services */}
          <div className="md:col-span-2">
            <h3 className="font-sans text-[12px] font-semibold tracking-[0.06em] text-[#0f172a]">
              Registry Services
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13px]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('records')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Seal &amp; Manage Records
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('verify')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Public Proof Verification
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('timeline')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Append-Only Audit Log
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('offline')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Offline Vault (IndexedDB)
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Governance & Tools */}
          <div className="md:col-span-3">
            <h3 className="font-sans text-[12px] font-semibold tracking-[0.06em] text-[#0f172a]">
              Governance &amp; Policies
            </h3>
            <ul className="mt-4 space-y-2.5 text-[13px]">
              <li>
                <button
                  type="button"
                  onClick={onOpenVerifier}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Independent Proof Checker
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal('legal')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Legal Notice &amp; Disclaimers
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Privacy &amp; Data Handling Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="hover:text-[#0f172a] cursor-pointer"
                >
                  Terms of Use
                </button>
              </li>
              <li>
                <a href="/.well-known/security.txt" className="hover:text-[#0f172a]">
                  Security Disclosure (security.txt)
                </a>
              </li>
            </ul>
          </div>

          {/* Column 4: Network & Deployment Status */}
          <div className="md:col-span-3">
            <h3 className="font-sans text-[12px] font-semibold tracking-[0.06em] text-[#0f172a]">
              Contract Registry Status
            </h3>
            <div className="mt-4 space-y-2.5 border border-[#0f172a]/12 bg-[#f8fafc] p-4 font-mono text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748b]">Environment</span>
                <span className={anyDeployed ? 'text-[#1d4ed8]' : 'text-[#b45309]'}>
                  {anyDeployed ? cfg.networkName : 'Demo (Off-chain)'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748b]">Registry</span>
                {cfg.registryConfigured ? (
                  <span className="inline-flex items-center gap-1 text-[#0f172a]">
                    {shortAddress(cfg.registryAddress)}
                    {registryUrl && (
                      <a
                        href={registryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="View registry contract on block explorer"
                        className="text-[#1d4ed8] hover:text-[#0f172a]"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </span>
                ) : (
                  <span className="text-[#475569]">Not deployed</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748b]">Escrow</span>
                {cfg.escrowConfigured ? (
                  <span className="inline-flex items-center gap-1 text-[#0f172a]">
                    {shortAddress(cfg.escrowAddress)}
                    {escrowUrl && (
                      <a
                        href={escrowUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="View escrow contract on block explorer"
                        className="text-[#1d4ed8] hover:text-[#0f172a]"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </span>
                ) : (
                  <span className="text-[#475569]">Not deployed</span>
                )}
              </div>
              {onOpenDeploy && (
                <button
                  type="button"
                  onClick={onOpenDeploy}
                  className="mt-2 w-full border border-[#1d4ed8]/45 py-1.5 font-sans text-[12px] font-medium text-[#1d4ed8] transition-colors hover:bg-[#1d4ed8] hover:text-white cursor-pointer"
                >
                  {anyDeployed ? 'Manage contract deployment' : 'Deploy to testnet'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Archival Copyright Strip */}
        <div className="mt-10 flex flex-col justify-between gap-3 border-t border-[#0f172a]/10 pt-6 text-[12px] text-[#64748b] sm:flex-row">
          <p>Amaanat Record Commitment Portal · MIT License</p>
          <p>Client-side hashing enabled · Never submit sensitive identity documents</p>
        </div>
      </div>
    </footer>
  );
}

