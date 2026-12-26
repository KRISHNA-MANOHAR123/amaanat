import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  FileText,
  Lock,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  IntegrityCheck,
  RecordCategory,
  WitnessRecord,
  hashFileBytes,
  shortHash,
} from '../lib/crypto';
import { FileSecurityReport, scanFileForMalware } from '../lib/security';
import {
  ALLOWED_CATEGORIES,
  sanitizePlainText,
  validateLoginEmail,
  validateNewRecordFields,
} from '../lib/validation';
import { ScrollReveal } from './ScrollReveal';
import { SplitHeading } from './SplitHeading';
import {
  anchorMerkleRootOnChain,
  formatWeb3Error,
  getDeploymentConfig,
  sealRecordOnChain,
  type TxOutcome,
  type WalletState,
} from '../lib/web3';
import { I18N, type Lang } from '../lib/i18n';
import type { LegalTab } from './LegalPagesModal';

const CATEGORIES: RecordCategory[] = [...ALLOWED_CATEGORIES];

interface SealVaultProps {
  records: WitnessRecord[];
  checks: IntegrityCheck[];
  merkleRoot: string;
  allValid: boolean;
  prefill: { category: RecordCategory; title: string; summary: string } | null;
  userEmail: string | null;
  guestMode: boolean;
  lang?: Lang;
  authNotice: string | null;
  wallet: WalletState;
  onConnectWallet: () => void;
  onStartGuestDemo: () => void;
  onSignIn: (emailHint?: string) => void;
  onSignOut: () => void;
  onDeleteAllData: () => Promise<void>;
  onOpenLegal: (tab: LegalTab) => void;
  onOpenDeploy?: () => void;
  deploymentVersion?: number;
  onClearPrefill: () => void;
  onSealRecord: (input: {
    category: RecordCategory;
    title: string;
    district: string;
    custodianInitials: string;
    summary: string;
    fileName?: string;
    fileSize?: number;
    fileDigest?: string;
  }) => Promise<{ recordId: string; status: 'cloud' | 'offline_queued' | 'local_demo' }>;
  onDeleteRecord: (recordId: string) => Promise<void>;
  onTamperRecord: (recordId: string, editedSummary: string) => void;
  onRestoreRecord: (recordId: string) => void;
  onResetLedger: () => void;
  onInspectProof: (recordId: string) => void;
  onGenerateQr?: (recordId: string) => void;
}

export function SealVault({
  records,
  checks,
  merkleRoot,
  allValid,
  prefill,
  userEmail,
  guestMode,
  lang = 'en',
  authNotice,
  wallet,
  onConnectWallet,
  onStartGuestDemo,
  onSignIn,
  onSignOut,
  onDeleteAllData,
  onOpenLegal,
  onOpenDeploy,
  deploymentVersion: _dv,
  onClearPrefill,
  onSealRecord,
  onDeleteRecord,
  onTamperRecord,
  onRestoreRecord,
  onResetLedger,
  onInspectProof,
  onGenerateQr,
}: SealVaultProps) {
  const t = I18N[lang];
  const deployment = getDeploymentConfig();
  const [category, setCategory] = useState<RecordCategory>('Sample Household Record');
  const [title, setTitle] = useState('');
  const [district, setDistrict] = useState('Demo District A');
  const [initials, setInitials] = useState('');
  const [summary, setSummary] = useState('');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    digest: string;
    scan: FileSecurityReport;
  } | null>(null);
  const [isSealing, setIsSealing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [lastSealOutcome, setLastSealOutcome] = useState<{
    recordId: string;
    status: 'cloud' | 'offline_queued' | 'local_demo';
  } | null>(null);

  // Validated login email input state + explicit consent gate
  const [loginPanelOpen, setLoginPanelOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginEmailError, setLoginEmailError] = useState<string | null>(null);
  const [signInConsent, setSignInConsent] = useState(false);

  // Account data deletion state
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  // On-chain sealing/anchoring state
  const [chainBusyId, setChainBusyId] = useState<string | null>(null);
  const [rootBusy, setRootBusy] = useState(false);
  const [chainNotice, setChainNotice] = useState<string | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);
  const [recordTxMap, setRecordTxMap] = useState<Record<string, TxOutcome>>({});
  const [rootTx, setRootTx] = useState<TxOutcome | null>(null);
  const [onChainGuardiansInput, setOnChainGuardiansInput] = useState('');
  const [onChainThreshold, setOnChainThreshold] = useState<number>(2);

  // Search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<'All' | RecordCategory>('All');

  // Inline delete confirm
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Offline SHA-256 file verifier state
  const [verifyFileResult, setVerifyFileResult] = useState<{
    fileName: string;
    digest: string;
    matchedId: string | null;
  } | null>(null);
  const [verifyDragging, setVerifyDragging] = useState(false);

  // Tamper demo
  const [tamperDraftId, setTamperDraftId] = useState<string | null>(null);
  const [tamperDraftText, setTamperDraftText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const verifyFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!prefill) return;
    setCategory(prefill.category);
    setTitle(prefill.title);
    setSummary(prefill.summary);
    setInitials('SA');
    setFieldErrors({});
    setFormError(null);
    onClearPrefill();
  }, [prefill, onClearPrefill]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records
      .map((record, idx) => ({ record, check: checks[idx] }))
      .filter(({ record }) => {
        if (filterCategory !== 'All' && record.category !== filterCategory) return false;
        if (!q) return true;
        return (
          record.id.toLowerCase().includes(q) ||
          record.title.toLowerCase().includes(q) ||
          record.district.toLowerCase().includes(q) ||
          record.summary.toLowerCase().includes(q) ||
          record.category.toLowerCase().includes(q)
        );
      });
  }, [records, checks, filterCategory, searchQuery]);

  const handleValidatedSignIn = (e: FormEvent) => {
    e.preventDefault();
    setLoginEmailError(null);
    if (!signInConsent) {
      setLoginEmailError('Confirm "I understand how my data is used" and 18+ age notice first.');
      return;
    }
    if (loginEmail.trim()) {
      const check = validateLoginEmail(loginEmail);
      if (!check.ok || !check.data) {
        setLoginEmailError(check.errors.email ?? 'Enter a valid email address.');
        return;
      }
      setLoginPanelOpen(false);
      onSignIn(check.data);
      return;
    }
    setLoginPanelOpen(false);
    onSignIn();
  };

  const handleSealOnChain = async (record: WitnessRecord) => {
    setChainError(null);
    setChainNotice(null);
    if (!deployment.registryConfigured) {
      setChainError('AmaanatRegistry is not deployed yet. Set VITE_REGISTRY_ADDRESS to seal on-chain.');
      return;
    }
    if (!wallet.connected) {
      onConnectWallet();
      return;
    }
    setChainBusyId(record.id);
    try {
      const parsedGuardians = onChainGuardiansInput
        .split(/[\s,;]+/)
        .map((a) => a.trim())
        .filter(Boolean);
      const effectiveThreshold =
        parsedGuardians.length > 0
          ? Math.min(Math.max(1, onChainThreshold), parsedGuardians.length)
          : record.guardianThreshold;
      const tx = await sealRecordOnChain({
        commitmentHash: record.sealedCommitmentHash,
        category: record.category,
        guardianThreshold: effectiveThreshold,
        guardians: parsedGuardians.length > 0 ? parsedGuardians : undefined,
      });
      setRecordTxMap((prev) => ({ ...prev, [record.id]: tx }));
      setChainNotice(
        tx.guardianMode === 'single-guardian-demo'
          ? `Commitment for ${record.id} sealed on ${deployment.networkName} (single-guardian demo: signer wallet only, 1-of-1).`
          : `Commitment for ${record.id} sealed on ${deployment.networkName} (${tx.guardianThreshold}-of-${tx.guardianCount} guardians).`
      );
    } catch (err) {
      setChainError(formatWeb3Error(err));
    } finally {
      setChainBusyId(null);
    }
  };

  const handleAnchorRootOnChain = async () => {
    setChainError(null);
    setChainNotice(null);
    if (!merkleRoot) {
      setChainError('Add at least one record before anchoring a Merkle root.');
      return;
    }
    if (!deployment.registryConfigured) {
      setChainError('AmaanatRegistry is not deployed yet. Set VITE_REGISTRY_ADDRESS to anchor roots.');
      return;
    }
    if (!wallet.connected) {
      onConnectWallet();
      return;
    }
    setRootBusy(true);
    try {
      const tx = await anchorMerkleRootOnChain(merkleRoot, records.length);
      setRootTx(tx);
      setChainNotice(`Merkle root checkpoint anchored on ${deployment.networkName}.`);
    } catch (err) {
      setChainError(formatWeb3Error(err));
    } finally {
      setRootBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    const scan = await scanFileForMalware(file);
    if (!scan.allowedToSeal) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFormError(`Blocked by upload scanner: ${scan.findings[0]}`);
      return;
    }
    const digest = await hashFileBytes(file);
    setSelectedFile({
      name: sanitizePlainText(file.name, 160) || 'document.bin',
      size: file.size,
      digest,
      scan,
    });
  };

  const inspectOfflineFileForMatch = async (file: File) => {
    const scan = await scanFileForMalware(file);
    if (!scan.allowedToSeal) {
      setVerifyFileResult(null);
      setFormError(`Blocked by offline file check: ${scan.findings[0]}`);
      return;
    }
    const digest = await hashFileBytes(file);
    const match = records.find(
      (r) =>
        (r.fileDigest && r.fileDigest.toLowerCase() === digest.toLowerCase()) ||
        r.sealedCommitmentHash.toLowerCase() === digest.toLowerCase()
    );
    setVerifyFileResult({
      fileName: sanitizePlainText(file.name, 120) || 'file',
      digest,
      matchedId: match ? match.id : null,
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const validation = validateNewRecordFields({
      category,
      title,
      district,
      custodianInitials: initials || 'FM',
      summary,
      fileName: selectedFile?.name,
      fileSize: selectedFile?.size,
      fileDigest: selectedFile?.digest,
    });

    if (!validation.ok || !validation.data) {
      setFieldErrors(validation.errors);
      setFormError('Please review the highlighted fields.');
      return;
    }

    const clean = validation.data;

    setIsSealing(true);
    try {
      // Strip fileName before saving or sending to server; keep only digest & size.
      const outcome = await onSealRecord({
        category: clean.category,
        title: clean.title,
        district: clean.district,
        custodianInitials: clean.custodianInitials,
        summary: clean.summary,
        fileSize: clean.fileSize,
        fileDigest: clean.fileDigest,
      });
      setLastSealOutcome(outcome);
      setTitle('');
      setSummary('');
      setInitials('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } finally {
      setIsSealing(false);
    }
  };

  const handleDownloadReceipt = (record: WitnessRecord) => {
    const receipt = {
      protocol: 'Amaanat Zero-Knowledge Witness Ledger',
      recordId: record.id,
      category: record.category,
      sealedAtISO: new Date(record.sealedAt).toISOString(),
      sealedAtSource: 'client_reported',
      serverReceivedAtISO: record.serverReceivedAt ?? null,
      commitmentHashSHA256: record.sealedCommitmentHash,
      previousBlockHash: record.previousBlockHash,
      blockHash: record.sealedBlockHash,
      merkleRootAtExport: merkleRoot,
      guardianQuorum: `${record.guardianThreshold} of ${record.guardianTotal}`,
    };
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${record.id.toLowerCase()}-proof-receipt.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const beginTamperEdit = (record: WitnessRecord) => {
    setConfirmDeleteId(null);
    setTamperDraftId(record.id);
    const suggested = record.summary.includes('35,700')
      ? record.summary.replace('35,700', '15,700')
      : record.summary.includes('0.42 acres')
        ? record.summary.replace('0.42 acres', '0.12 acres')
        : record.summary.includes('4,500')
          ? record.summary.replace('4,500', '1,500')
          : `${record.summary} [modified]`;
    setTamperDraftText(suggested);
  };

  return (
    <section
      id="vault"
      className="border-t border-[#475569]/15 bg-[#f8fafc] text-[#0f172a]"
    >
      <div className="mx-auto max-w-[1400px] px-6 py-24 lg:px-12 lg:py-36">
        <ScrollReveal variant="clip">
          <div className="grid grid-cols-1 items-end gap-10 border-b border-[#475569]/14 pb-16 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="font-mono text-[11px] tracking-[0.1em] text-[#1d4ed8]">
                04 · Witness ledger
              </p>
              <SplitHeading
                as="h2"
                className="mt-5 font-serif text-[clamp(44px,6.6vw,108px)] font-normal leading-[0.94] tracking-[-0.035em] text-[#0f172a]"
                lines={[
                  { text: 'Seal it.' },
                  { text: 'Try to break it.', italic: true, className: 'text-[#1d4ed8]' },
                ]}
              />
            </div>

            <div className="flex flex-col items-start gap-3 lg:col-span-5 lg:items-end">
              <code className="font-mono text-xs text-[#1d4ed8] tabular-nums">
                ROOT · {shortHash(merkleRoot, 12, 10)}
              </code>
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] ${
                  allValid ? 'text-[#1d4ed8]' : 'text-[#b45309]'
                }`}
              >
                {allValid ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Chain verified intact
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Tampering detected
                  </>
                )}
              </span>

              <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                {!deployment.registryConfigured && onOpenDeploy && (
                  <button
                    type="button"
                    onClick={onOpenDeploy}
                    className="border border-[#b45309]/65 px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#b45309] hover:bg-[#b45309] hover:text-white cursor-pointer"
                  >
                    Deploy to Sepolia
                  </button>
                )}
                <button
                  type="button"
                  disabled={rootBusy || (!merkleRoot && deployment.registryConfigured)}
                  onClick={() => {
                    if (!deployment.registryConfigured && onOpenDeploy) {
                      onOpenDeploy();
                      return;
                    }
                    void handleAnchorRootOnChain();
                  }}
                  className="border border-[#0f172a]/25 px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#0f172a] hover:border-[#1d4ed8] hover:text-[#1d4ed8] disabled:opacity-50 cursor-pointer"
                >
                  {rootBusy
                    ? 'Anchoring…'
                    : deployment.registryConfigured
                      ? 'Anchor Merkle root'
                      : 'Configure registry'}
                </button>
                {rootTx?.explorerUrl && (
                  <a
                    href={rootTx.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#1d4ed8] underline underline-offset-2"
                  >
                    View root tx
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>

              {userEmail ? (
                <div className="flex flex-col items-start gap-2 lg:items-end">
                  <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
                    <span className="text-[#0f172a]">{userEmail}</span>
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-[#475569] underline underline-offset-4 hover:text-[#0f172a] cursor-pointer"
                    >
                      Sign out
                    </button>
                    {!confirmDeleteAll && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAll(true)}
                        className="text-[#b45309] underline underline-offset-4 hover:text-[#0f172a] cursor-pointer"
                      >
                        Delete my data
                      </button>
                    )}
                  </div>
                  {confirmDeleteAll && (
                    <div className="max-w-sm border border-[#b45309]/45 bg-[#ffffff] p-3 text-left text-[11.5px] leading-[1.55] text-[#0f172a]">
                      <p>
                        This permanently deletes all records tied to your account from our database.
                        Any commitment hash you already anchored on a public testnet cannot be
                        deleted, but it contains no personal text, salt, or file name.
                      </p>
                      <div className="mt-3 flex items-center gap-3 font-mono text-[10.5px]">
                        <button
                          type="button"
                          disabled={deletingAll}
                          onClick={async () => {
                            setDeletingAll(true);
                            try {
                              await onDeleteAllData();
                              setConfirmDeleteAll(false);
                            } finally {
                              setDeletingAll(false);
                            }
                          }}
                          className="bg-[#b45309] px-3 py-1 font-semibold text-white disabled:opacity-60 cursor-pointer"
                        >
                          {deletingAll ? 'Deleting…' : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAll(false)}
                          className="text-[#475569] hover:text-[#0f172a] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : !loginPanelOpen ? (
                <div className="mt-1 flex flex-wrap items-center gap-3 lg:justify-end">
                  <button
                    type="button"
                    onClick={() => setLoginPanelOpen(true)}
                    className="border border-[#1d4ed8]/55 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-[#1d4ed8] hover:bg-[#1d4ed8] hover:text-white transition-colors cursor-pointer"
                  >
                    Sign in for private sync
                  </button>
                  {!guestMode && (
                    <button
                      type="button"
                      onClick={onStartGuestDemo}
                      className="border border-[#0f172a]/25 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-[#0f172a] hover:border-[#1d4ed8] transition-colors cursor-pointer"
                    >
                      Try the demo without signing in
                    </button>
                  )}
                </div>
              ) : (
                <form
                  onSubmit={handleValidatedSignIn}
                  noValidate
                  className="mt-2 flex w-full max-w-sm flex-col gap-2.5 border border-[#475569]/22 bg-[#ffffff] p-4 text-left"
                >
                  <label
                    htmlFor="login-email-hint"
                    className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/75"
                  >
                    Account email (optional hint)
                  </label>
                  <input
                    id="login-email-hint"
                    type="email"
                    maxLength={254}
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      if (loginEmailError) setLoginEmailError(null);
                    }}
                    placeholder="name@example.com"
                    className="h-9 border-b border-[#475569]/35 bg-transparent text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                  />
                  <label className="flex items-start gap-2 text-[11px] leading-[1.45] text-[#475569] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={signInConsent}
                      onChange={(e) => {
                        setSignInConsent(e.target.checked);
                        if (e.target.checked) setLoginEmailError(null);
                      }}
                      className="mt-0.5 h-3.5 w-3.5 accent-[#1d4ed8]"
                    />
                    <span>
                      I confirm I am 18+ and I understand how my data is used (
                      <button
                        type="button"
                        onClick={() => onOpenLegal('privacy')}
                        className="text-[#1d4ed8] underline underline-offset-2 cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                      {' · '}
                      <button
                        type="button"
                        onClick={() => onOpenLegal('terms')}
                        className="text-[#1d4ed8] underline underline-offset-2 cursor-pointer"
                      >
                        Terms
                      </button>
                      ).
                    </span>
                  </label>
                  {loginEmailError && (
                    <p role="alert" className="font-mono text-[10.5px] text-[#b45309]">
                      {loginEmailError}
                    </p>
                  )}
                  <div className="mt-1 flex items-center gap-3">
                    <button
                      type="submit"
                      className="bg-[#1d4ed8] px-4 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-white hover:bg-[#0f172a] cursor-pointer"
                    >
                      Continue with Google
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginPanelOpen(false);
                        setLoginEmailError(null);
                      }}
                      className="font-mono text-[10.5px] uppercase text-[#475569]/70 hover:text-[#0f172a] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              {guestMode && !userEmail && (
                <p className="max-w-sm border border-[#1d4ed8]/35 bg-[#1d4ed8]/[0.08] px-3 py-1.5 font-mono text-[10.5px] text-[#1d4ed8] lg:text-right">
                  Guest demo mode — sample data stays strictly in your browser; nothing is stored on our server.
                </p>
              )}
              {authNotice && (
                <p role="alert" className="max-w-sm text-[11px] text-[#b45309] lg:text-right">
                  {authNotice}
                </p>
              )}
              {chainError && (
                <p role="alert" className="max-w-sm font-mono text-[10.5px] text-[#b45309] lg:text-right">
                  {chainError}
                </p>
              )}
              {chainNotice && (
                <p className="max-w-sm font-mono text-[10.5px] text-[#1d4ed8] lg:text-right">
                  {chainNotice}
                </p>
              )}
            </div>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 gap-14 pt-12 lg:grid-cols-12">
          {/* Left hairline form */}
          <ScrollReveal variant="left" className="lg:col-span-4">
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#475569]/70">
                {t.formHeading}
              </p>
              <p className="border border-[#b45309]/35 bg-[#b45309]/10 px-3 py-2 text-[11.5px] leading-[1.5] text-[#0f172a]">
                {t.formWarning}
              </p>

              <div>
                <label
                  htmlFor="seal-category"
                  className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/65"
                >
                  {t.formTypeLabel}
                </label>
                <select
                  id="seal-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as RecordCategory)}
                  className="mt-2 h-10 w-full border-b border-[#475569]/30 bg-[#f8fafc] text-sm text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                {fieldErrors.category && (
                  <p className="mt-1 font-mono text-[10.5px] text-[#b45309]">{fieldErrors.category}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="seal-title"
                  className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/65"
                >
                  {t.formTitleLabel}
                </label>
                <input
                  id="seal-title"
                  type="text"
                  maxLength={160}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (fieldErrors.title) setFieldErrors((p) => ({ ...p, title: '' }));
                  }}
                  placeholder="Sample record 001"
                  className={`mt-2 h-10 w-full border-b bg-transparent text-sm text-[#0f172a] placeholder:text-[#64748b] focus:outline-none ${
                    fieldErrors.title ? 'border-[#b45309]' : 'border-[#475569]/30 focus:border-[#1d4ed8]'
                  }`}
                />
                {fieldErrors.title && (
                  <p className="mt-1 font-mono text-[10.5px] text-[#b45309]">{fieldErrors.title}</p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-2">
                  <label
                    htmlFor="seal-district"
                    className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/65"
                  >
                    {t.formDistrictLabel}
                  </label>
                  <input
                    id="seal-district"
                    type="text"
                    maxLength={120}
                    value={district}
                    onChange={(e) => {
                      setDistrict(e.target.value);
                      if (fieldErrors.district) setFieldErrors((p) => ({ ...p, district: '' }));
                    }}
                    className={`mt-2 h-10 w-full border-b bg-transparent text-sm text-[#0f172a] focus:outline-none ${
                      fieldErrors.district ? 'border-[#b45309]' : 'border-[#475569]/30 focus:border-[#1d4ed8]'
                    }`}
                  />
                  {fieldErrors.district && (
                    <p className="mt-1 font-mono text-[10.5px] text-[#b45309]">{fieldErrors.district}</p>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="seal-initials"
                    className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/65"
                  >
                    {t.formInitialsLabel}
                  </label>
                  <input
                    id="seal-initials"
                    type="text"
                    maxLength={4}
                    value={initials}
                    onChange={(e) => {
                      setInitials(e.target.value);
                      if (fieldErrors.custodianInitials) {
                        setFieldErrors((p) => ({ ...p, custodianInitials: '' }));
                      }
                    }}
                    placeholder="SA"
                    className="mt-2 h-10 w-full border-b border-[#475569]/30 bg-transparent text-sm uppercase text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="seal-summary"
                  className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#475569]/65"
                >
                  {t.formSummaryLabel}
                </label>
                <textarea
                  id="seal-summary"
                  rows={3}
                  maxLength={2000}
                  value={summary}
                  onChange={(e) => {
                    setSummary(e.target.value);
                    if (fieldErrors.summary) setFieldErrors((p) => ({ ...p, summary: '' }));
                  }}
                  placeholder="Fictional sample description for demo testing only."
                  className={`mt-2 w-full border-b bg-transparent py-2 text-sm leading-[1.6] text-[#0f172a] placeholder:text-[#64748b] focus:outline-none ${
                    fieldErrors.summary ? 'border-[#b45309]' : 'border-[#475569]/30 focus:border-[#1d4ed8]'
                  }`}
                />
                <div className="mt-1 flex items-center justify-between font-mono text-[10px]">
                  <span className="text-[#b45309]">{fieldErrors.summary ?? ''}</span>
                  <span className="text-[#64748b] tabular-nums">{summary.length}/2000</span>
                </div>
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileChange}
                  className="sr-only"
                  id="seal-file-upload"
                />
                <label
                  htmlFor="seal-file-upload"
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border border-dashed border-[#475569]/30 px-3 py-2 text-xs text-[#475569] transition-colors hover:border-[#1d4ed8]"
                >
                  <span className="flex items-center gap-2 truncate">
                    {selectedFile ? (
                      <>
                        <FileText className="h-4 w-4 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                        <span className="truncate text-[#0f172a]">{selectedFile.name}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                        <span>{t.formAttachLabel}</span>
                      </>
                    )}
                  </span>
                  {selectedFile && (
                    <span className="shrink-0 font-mono text-[10px] text-[#1d4ed8]">
                      {shortHash(selectedFile.digest, 6, 4)}
                    </span>
                  )}
                </label>
              </div>

              {formError && (
                <p role="alert" className="font-mono text-[11px] text-[#b45309]">
                  {formError}
                </p>
              )}

              {lastSealOutcome && (
                <p className="flex items-center gap-1.5 font-mono text-[11px] text-[#1d4ed8]">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {lastSealOutcome.status === 'cloud'
                    ? `Sealed & synced ${lastSealOutcome.recordId}`
                    : lastSealOutcome.status === 'offline_queued'
                      ? `Queued offline as ${lastSealOutcome.recordId}`
                      : `Sealed locally as ${lastSealOutcome.recordId}`}
                </p>
              )}

              <button
                type="submit"
                disabled={isSealing}
                className="inline-flex h-12 w-full items-center justify-center gap-2 bg-[#1d4ed8] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:bg-[#0f172a] disabled:opacity-60 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {isSealing ? t.formSealingLabel : t.formSubmitLabel}
              </button>
            </form>

            {/* Offline SHA-256 File Verifier Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setVerifyDragging(true);
              }}
              onDragLeave={() => setVerifyDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setVerifyDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void inspectOfflineFileForMatch(dropped);
              }}
              className={`mt-8 border border-dashed p-4 transition-colors ${
                verifyDragging
                  ? 'border-[#1d4ed8] bg-[#1d4ed8]/[0.08]'
                  : 'border-[#475569]/24 bg-[#ffffff]/60'
              }`}
            >
              <input
                ref={verifyFileInputRef}
                type="file"
                id="offline-verify-file"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void inspectOfflineFileForMatch(f);
                  if (verifyFileInputRef.current) verifyFileInputRef.current.value = '';
                }}
              />
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                Offline File Verifier
              </p>
              <p className="mt-1 text-[11.5px] leading-[1.5] text-[#475569]/72">
                Drop any file to compute its SHA-256 locally and check if it matches a sealed record.
              </p>
              <label
                htmlFor="offline-verify-file"
                className="mt-3 inline-flex h-8 cursor-pointer items-center gap-1.5 border border-[#475569]/30 px-3 font-mono text-[10px] uppercase tracking-[0.06em] text-[#0f172a] hover:border-[#1d4ed8]"
              >
                <Search className="h-3 w-3" aria-hidden="true" />
                Check Local File
              </label>
              {verifyFileResult && (
                <div className="mt-3 border-t border-[#475569]/12 pt-3 font-mono text-[10.5px]">
                  <p className={verifyFileResult.matchedId ? 'text-[#1d4ed8]' : 'text-[#b45309]'}>
                    {verifyFileResult.matchedId
                      ? `Matched ${verifyFileResult.matchedId} (${verifyFileResult.fileName})`
                      : `No match in ledger for ${verifyFileResult.fileName}`}
                  </p>
                  <p className="mt-1 text-[#475569]/60 tabular-nums">
                    {shortHash(verifyFileResult.digest, 10, 8)}
                  </p>
                </div>
              )}
            </div>
          </ScrollReveal>

          {/* Right hairline index ledger */}
          <ScrollReveal variant="right" delayMs={100} className="lg:col-span-8">
            <div className="mb-6 flex flex-col gap-4 border-b border-[#475569]/14 pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-0 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search records…"
                  aria-label="Search sealed records"
                  className="h-9 w-full bg-transparent pr-3 pl-7 text-xs text-[#0f172a] placeholder:text-[#64748b] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-4">
                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value as 'All' | RecordCategory)}
                  aria-label="Filter records by type"
                  className="h-9 border-b border-[#475569]/25 bg-[#f8fafc] text-xs text-[#0f172a] focus:outline-none"
                >
                  <option value="All">All ({records.length})</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                {!userEmail && (
                  <button
                    type="button"
                    onClick={onResetLedger}
                    className="inline-flex h-9 items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#475569]/75 hover:text-[#0f172a] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            {deployment.registryConfigured && (() => {
              const parsedList = onChainGuardiansInput
                .split(/[\s,;]+/)
                .map((a) => a.trim())
                .filter(Boolean);
              const summaryLabel =
                parsedList.length > 0
                  ? `${Math.min(Math.max(1, onChainThreshold), parsedList.length)}-of-${parsedList.length} real guardians`
                  : '1-of-1 demo fallback — click to add guardian wallets';
              return (
                <details className="mb-5 border border-[#475569]/20 bg-[#ffffff] px-4 py-3">
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-[#0f172a]">
                    <span>On-chain recovery guardians</span>
                    <span className={parsedList.length > 0 ? 'text-[#1d4ed8]' : 'text-[#64748b]'}>
                      {summaryLabel}
                    </span>
                  </summary>
                  <div className="mt-3 space-y-3 border-t border-[#475569]/12 pt-3">
                    <div>
                      <label
                        htmlFor="onchain-guardians-input"
                        className="block font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#64748b]"
                      >
                        Guardian wallet addresses (comma or newline separated)
                      </label>
                      <textarea
                        id="onchain-guardians-input"
                        rows={2}
                        value={onChainGuardiansInput}
                        onChange={(e) => setOnChainGuardiansInput(e.target.value)}
                        placeholder="0x..., 0x..., 0x..."
                        className="mt-1.5 w-full border border-[#475569]/25 bg-[#f8fafc] p-2.5 font-mono text-[12px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label
                        htmlFor="onchain-guardian-threshold"
                        className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#64748b]"
                      >
                        Recovery quorum
                        <input
                          id="onchain-guardian-threshold"
                          type="number"
                          min={1}
                          max={Math.max(1, parsedList.length || 5)}
                          value={onChainThreshold}
                          onChange={(e) => {
                            const next = Number.parseInt(e.target.value, 10);
                            setOnChainThreshold(Number.isFinite(next) && next >= 1 ? next : 1);
                          }}
                          className="h-8 w-16 border border-[#475569]/25 bg-[#f8fafc] px-2 font-mono text-[12px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                        />
                      </label>
                      <p className="text-[11.5px] text-[#64748b]">
                        Passed directly to <code className="font-mono">AmaanatRegistry.sealRecord(...)</code> when you click <strong>Seal on-chain</strong>.
                      </p>
                    </div>
                  </div>
                </details>
              );
            })()}

            <div className="divide-y divide-[#475569]/14 border-b border-[#475569]/14">
              {filteredEntries.length === 0 ? (
                <div className="py-14 text-center text-xs leading-[1.6] text-[#475569]/72">
                  {records.length === 0 && userEmail ? (
                    <>
                      <p className="font-serif text-xl text-[#0f172a]">Your private vault is empty.</p>
                      <p className="mt-2">
                        Only records you seal under {userEmail} appear here. Use New Record Entry
                        to create your first encrypted record.
                      </p>
                    </>
                  ) : (
                    'No records match your search.'
                  )}
                </div>
              ) : (
                filteredEntries.map(({ record, check }) => {
                  const isValid = check ? check.overallValid : true;
                  const isTamperEditing = tamperDraftId === record.id;
                  const isConfirmingDelete = confirmDeleteId === record.id;
                  const verifiedRecords = records.filter(
                    (r) => r.chainIntegrityStatus === 'verified'
                  );
                  const latestVerifiedId =
                    verifiedRecords.length > 0
                      ? verifiedRecords.reduce(
                          (best, r) => (r.index > best.index ? r : best),
                          verifiedRecords[0]
                        ).id
                      : null;
                  const isLockedHistoricalCloudRecord =
                    Boolean(userEmail) &&
                    record.chainIntegrityStatus === 'verified' &&
                    record.id !== latestVerifiedId;

                  return (
                    <article
                      key={record.id}
                      className={`py-7 transition-colors ${!isValid ? 'bg-[#b45309]/[0.07] px-4' : ''}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#475569]/65 tabular-nums">
                            {record.id} · #{record.index} · {record.category} · {record.district}
                          </p>
                          <h3 className="mt-1.5 font-serif text-2xl font-medium text-[#0f172a]">
                            {record.title}
                          </h3>
                        </div>
                        <span
                          className={`font-mono text-[10.5px] uppercase tracking-[0.08em] ${
                            !isValid
                              ? 'text-[#b45309]'
                              : record.chainIntegrityStatus === 'verified'
                                ? 'text-[#1d4ed8]'
                                : 'text-[#475569]'
                          }`}
                        >
                          {!isValid
                            ? check?.commitmentValid
                              ? 'Chain broken'
                              : 'Hash mismatch'
                            : record.chainIntegrityStatus === 'verified'
                              ? 'Server chain verified'
                              : record.chainIntegrityStatus === 'legacy_unverified'
                                ? 'Legacy unverified'
                                : 'Local demo only'}
                        </span>
                      </div>

                      <p className="mt-3 max-w-[65ch] text-[13.5px] leading-[1.68] text-[#475569]/84">
                        {record.summary}
                      </p>

                      {record.fileName && (
                        <p className="mt-2 font-mono text-[10.5px] text-[#475569]/65">
                          Attachment: {record.fileName} ({Math.max(1, Math.round((record.fileSize ?? 0) / 1024))} KB)
                        </p>
                      )}

                      {isTamperEditing && (
                        <div className="mt-4 space-y-3 border border-[#b45309]/45 bg-[#ffffff] p-4">
                          <label
                            htmlFor={`tamper-${record.id}`}
                            className="block font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#b45309]"
                          >
                            Alter one digit or word to fracture the chain
                          </label>
                          <textarea
                            id={`tamper-${record.id}`}
                            rows={2}
                            value={tamperDraftText}
                            onChange={(e) => setTamperDraftText(e.target.value)}
                            className="w-full border border-[#b45309]/30 bg-transparent p-2 font-mono text-xs text-[#0f172a]"
                          />
                          <div className="flex items-center gap-4">
                            <button
                              type="button"
                              onClick={() => {
                                onTamperRecord(record.id, tamperDraftText);
                                setTamperDraftId(null);
                              }}
                              className="bg-[#b45309] px-4 py-1.5 font-mono text-[10.5px] font-semibold uppercase text-white cursor-pointer"
                            >
                              Apply Silent Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setTamperDraftId(null)}
                              className="font-mono text-[10.5px] uppercase text-[#475569]/70 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap gap-x-8 gap-y-2 font-mono text-[10.5px] text-[#64748b] tabular-nums">
                        <span>SEALED · {shortHash(record.sealedCommitmentHash, 8, 6)}</span>
                        <span className={check?.commitmentValid ? 'text-[#1d4ed8]' : 'text-[#b45309]'}>
                          LIVE · {shortHash(check?.recomputedCommitment ?? record.commitmentHash, 8, 6)}
                        </span>
                        <span>
                          QUORUM · {record.guardianThreshold}/{record.guardianTotal} · {record.custodianInitials}
                        </span>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-[10.5px] uppercase tracking-[0.06em]">
                        <button
                          type="button"
                          onClick={() => onInspectProof(record.id)}
                          className="text-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
                        >
                          Merkle proof
                        </button>
                        {onGenerateQr && !record.tampered && (
                          <button
                            type="button"
                            onClick={() => onGenerateQr(record.id)}
                            className="inline-flex items-center gap-1 text-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
                          >
                            <QrCode className="h-3 w-3" aria-hidden="true" />
                            QR proof
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={chainBusyId === record.id}
                          onClick={() => void handleSealOnChain(record)}
                          className="text-[#0f172a] hover:text-[#1d4ed8] disabled:opacity-50 cursor-pointer"
                        >
                          {chainBusyId === record.id
                            ? 'Sealing on-chain…'
                            : recordTxMap[record.id]
                              ? 'Sealed on-chain'
                              : deployment.registryConfigured
                                ? 'Seal on-chain'
                                : 'Seal on-chain (not deployed)'}
                        </button>
                        {recordTxMap[record.id]?.explorerUrl && (
                          <a
                            href={recordTxMap[record.id].explorerUrl!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#1d4ed8] underline underline-offset-2"
                          >
                            Explorer
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadReceipt(record)}
                          className="inline-flex items-center gap-1 text-[#475569]/75 hover:text-[#0f172a] cursor-pointer"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" />
                          Receipt
                        </button>
                        {record.tampered ? (
                          <button
                            type="button"
                            onClick={() => onRestoreRecord(record.id)}
                            className="inline-flex items-center gap-1 text-[#1d4ed8] cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Restore
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => beginTamperEdit(record)}
                            className="text-[#b45309] hover:underline cursor-pointer"
                          >
                            Simulate tamper
                          </button>
                        )}
                        {isLockedHistoricalCloudRecord ? (
                          <span
                            className="ml-auto font-mono text-[10px] text-[#64748b]"
                            title="Only the latest chain head can be deleted or edited; seal a new superseding record to update historical entries."
                          >
                            Immutable block (seal new record to supersede)
                          </span>
                        ) : !isConfirmingDelete ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(record.id)}
                            className="ml-auto inline-flex items-center gap-1 text-[#64748b] hover:text-[#b45309] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Delete
                          </button>
                        ) : (
                          <span className="ml-auto inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteRecord(record.id);
                                setConfirmDeleteId(null);
                              }}
                              className="bg-[#b45309] px-2.5 py-1 text-[10px] font-semibold text-white cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[10px] text-[#475569]/70 cursor-pointer"
                            >
                              Keep
                            </button>
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}

