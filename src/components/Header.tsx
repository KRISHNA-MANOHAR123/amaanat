import { useState } from 'react';
import { AlertTriangle, Menu, Shield, Wallet, X } from 'lucide-react';
import { I18N, type Lang } from '../lib/i18n';
import type { WorkspaceView } from '../lib/platform-types';
import { getDeploymentConfig, shortAddress, type WalletState } from '../lib/web3';

interface HeaderProps {
  activeView: WorkspaceView;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  onNavigateView: (view: WorkspaceView) => void;
  onOpenSecurityInfo: () => void;
  wallet: WalletState;
  walletBusy: boolean;
  onConnectWallet: () => void;
  onSwitchNetwork: () => void;
}

const LANG_OPTIONS: Array<{ code: Lang; label: string; aria: string }> = [
  { code: 'en', label: 'EN', aria: 'English' },
  { code: 'hi', label: 'HI', aria: 'हिन्दी' },
  { code: 'te', label: 'TE', aria: 'తెలుగు' },
];

const MOBILE_NAV: Array<{ label: string; view: WorkspaceView }> = [
  { label: 'Overview & Records', view: 'records' },
  { label: 'Verify a Proof', view: 'verify' },
  { label: 'Audit Timeline', view: 'timeline' },
  { label: 'Offline Vault', view: 'offline' },
  { label: 'Guardians & Recovery', view: 'attestations' },
  { label: 'Relief Escrow', view: 'relief' },
  { label: 'Settings & Security', view: 'settings' },
];

export function Header({
  activeView,
  lang,
  onChangeLang,
  onNavigateView,
  onOpenSecurityInfo,
  wallet,
  walletBusy,
  onConnectWallet,
  onSwitchNetwork,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const cfg = getDeploymentConfig();
  const anyDeployed = cfg.registryConfigured || cfg.escrowConfigured;
  const t = I18N[lang];

  const primaryNav: Array<{ label: string; view: WorkspaceView }> = [
    { label: t.navRegistry, view: 'records' },
    { label: t.navVerify, view: 'verify' },
    { label: t.navTimeline, view: 'timeline' },
    { label: t.navOffline, view: 'offline' },
    { label: t.navRelief, view: 'relief' },
  ];

  const handleSelect = (view: WorkspaceView) => {
    setMenuOpen(false);
    onNavigateView(view);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#334155]/20 bg-[#f8fafc]/95 backdrop-blur-sm">
      {/* Environment Notice & Language Strip */}
      <div className="border-b border-[#334155]/15 bg-[#f8fafc]">
        <div className="mx-auto flex h-9 max-w-[1360px] items-center justify-between gap-4 px-6 text-[11.5px] text-[#334155] lg:px-10">
          <p className="truncate">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#0f172a]">
              <Shield className="h-3 w-3 text-[#1d4ed8]" aria-hidden="true" />
              {t.portalTag}
            </span>
            <span className="mx-2 text-[#1d4ed8]/60" aria-hidden="true">
              ·
            </span>
            <span>
              {anyDeployed ? `Connected configuration: ${cfg.networkName}` : t.demoEnvNotice}
            </span>
          </p>

          <div className="flex items-center gap-4 shrink-0">
            {/* TE / HI / EN Language Toggle */}
            <div
              role="group"
              aria-label="Language"
              className="flex items-center border border-[#334155]/30 bg-[#f8fafc]"
            >
              {LANG_OPTIONS.map((opt) => {
                const active = lang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-label={opt.aria}
                    aria-pressed={active}
                    onClick={() => onChangeLang(opt.code)}
                    className={`px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1d4ed8] text-white'
                        : 'text-[#1d4ed8] hover:bg-[#1d4ed8]/25 hover:text-[#0f172a]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenSecurityInfo}
              className="hidden text-[#1d4ed8] underline-offset-4 hover:text-[#0f172a] hover:underline sm:inline-block whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.securityNoticeLink}
            </button>
          </div>
        </div>
      </div>

      {/* Main 3-Zone Top Bar */}
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-6 lg:px-10">
        {/* Zone 1: Geometric Crest + Single-Line Wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('records')}
          className="flex items-center gap-2.5 text-[#0f172a] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M12 2L4 5.5V11.5C4 16.5 7.4 20.8 12 22C16.6 20.8 20 16.5 20 11.5V5.5L12 2Z"
              stroke="#1d4ed8"
              strokeWidth="1.5"
            />
            <path
              d="M8.5 12L11 14.5L15.75 9.5"
              stroke="#0f172a"
              strokeWidth="1.5"
              strokeLinecap="square"
            />
          </svg>
          <span className="font-serif text-[21px] font-medium tracking-[-0.02em]">Amaanat</span>
        </button>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-7 lg:flex">
          {primaryNav.map((item) => {
            const isActive =
              activeView === item.view || (item.view === 'records' && activeView === 'dashboard');
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => handleSelect(item.view)}
                className={`relative py-1 text-[13.5px] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? 'font-medium text-[#0f172a]' : 'text-[#334155] hover:text-[#0f172a]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-[#1d4ed8]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Action + Mobile Drawer Toggle */}
        <div className="flex items-center gap-3 shrink-0">
          {wallet.connected && wallet.wrongNetwork ? (
            <button
              type="button"
              onClick={onSwitchNetwork}
              className="hidden items-center gap-1.5 border border-[#b45309]/75 bg-[#b45309]/15 px-4 py-2 text-[13px] font-medium text-[#0f172a] transition-colors hover:bg-[#b45309]/25 sm:inline-flex whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-[#92400e]" aria-hidden="true" />
              Switch to {cfg.networkName}
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectWallet}
              disabled={walletBusy}
              className="hidden items-center gap-1.5 bg-[#1d4ed8] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#1e3a8a] hover:text-white disabled:opacity-60 sm:inline-flex whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              {wallet.connected && wallet.address
                ? shortAddress(wallet.address)
                : walletBusy
                  ? 'Connecting…'
                  : t.connectWallet}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            className="inline-flex h-10 w-10 items-center justify-center border border-[#334155]/25 text-[#0f172a] hover:border-[#1d4ed8] hover:bg-[#1d4ed8]/25 lg:hidden cursor-pointer"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Responsive Drawer */}
      {menuOpen && (
        <div className="border-t border-[#334155]/20 bg-[#f8fafc] px-6 py-4 lg:hidden">
          <nav aria-label="All registry sections" className="divide-y divide-[#1d4ed8]/15">
            {MOBILE_NAV.map((item) => (
              <button
                key={item.view}
                type="button"
                onClick={() => handleSelect(item.view)}
                className={`flex h-11 w-full items-center justify-between text-left text-[14px] cursor-pointer ${
                  activeView === item.view ? 'font-medium text-[#1d4ed8]' : 'text-[#0f172a]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              if (wallet.connected && wallet.wrongNetwork) onSwitchNetwork();
              else onConnectWallet();
            }}
            className="mt-4 flex h-11 w-full items-center justify-center gap-2 bg-[#1d4ed8] text-[14px] font-medium text-white cursor-pointer"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            {wallet.connected && wallet.wrongNetwork
              ? `Switch to ${cfg.networkName}`
              : wallet.connected && wallet.address
                ? shortAddress(wallet.address)
                : t.connectWallet}
          </button>
        </div>
      )}
    </header>
  );
}

