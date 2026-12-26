import { Suspense, lazy, useCallback, useMemo, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  FileCheck2,
  History,
  Landmark,
  Lock,
  QrCode,
  Search,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  GENESIS_PREV_HASH,
  IntegrityCheck,
  RecordCategory,
  WitnessRecord,
  buildMerkleTree,
  computeBlockHash,
  computeCommitment,
  createWitnessRecord,
  verifyChainIntegrity,
} from './lib/crypto';
import {
  auth,
  authFetch,
  clearSessionCookie,
  consumeRedirectSignIn,
  getFirebaseAuthErrorMessage,
  googleAuthProvider,
  logOut,
  signInWithGoogle,
  syncSessionCookie,
} from './lib/firebase';
import {
  connectWallet,
  formatWeb3Error,
  getConnectedWalletSnapshot,
  getInjectedProvider,
  isInsideIframe,
  switchToConfiguredNetwork,
  type WalletState,
} from './lib/web3';
import { GENESIS_SEEDS } from './lib/stories';
import { sanitizePlainText, type GuardianRole } from './lib/validation';
import {
  buildNextRecordCode,
  createOfflineVaultEntry,
  findChainTip,
  isVaultItemVisible,
  pendingInChainOrder,
  deleteOfflineVaultItem,
  listOfflineVaultItems,
  putOfflineVaultItem,
  reconcileOfflineSyncBatch,
  type SyncBatchServerResponse,
} from './lib/offline-vault';
import {
  LOCAL_ATTESTATIONS_KEY,
  LOCAL_TIMELINE_KEY,
  STORAGE_KEY,
  clearGuestLocalStorage,
  executeSignOutSafely,
  shouldApplyGuestInit,
  shouldPersistGuestRecords,
} from './lib/auth-storage-guard';
import type {
  GuardianAttestationItem,
  OfflineVaultItem,
  TimelineEventItem,
  WorkspaceView,
} from './lib/platform-types';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { I18N, type Lang } from './lib/i18n';
import type { LegalTab } from './components/LegalPagesModal';

const ForgeDemoPanel = lazy(() =>
  import('./components/ForgeDemoPanel').then((m) => ({ default: m.ForgeDemoPanel }))
);

const SealVault = lazy(() =>
  import('./components/SealVault').then((m) => ({ default: m.SealVault }))
);
const SecurityMonitor = lazy(() =>
  import('./components/SecurityMonitor').then((m) => ({ default: m.SecurityMonitor }))
);
const GuardianRecovery = lazy(() =>
  import('./components/GuardianRecovery').then((m) => ({ default: m.GuardianRecovery }))
);
const GuardianAttestations = lazy(() =>
  import('./components/GuardianAttestations').then((m) => ({ default: m.GuardianAttestations }))
);
const TrustTimeline = lazy(() =>
  import('./components/TrustTimeline').then((m) => ({ default: m.TrustTimeline }))
);
const OfflineVaultPanel = lazy(() =>
  import('./components/OfflineVaultPanel').then((m) => ({ default: m.OfflineVaultPanel }))
);
const PublicVerifyPage = lazy(() =>
  import('./components/PublicVerifyPage').then((m) => ({ default: m.PublicVerifyPage }))
);
const QrProofModal = lazy(() =>
  import('./components/QrProofModal').then((m) => ({ default: m.QrProofModal }))
);
const ReliefEscrow = lazy(() =>
  import('./components/ReliefEscrow').then((m) => ({ default: m.ReliefEscrow }))
);
const SettingsPanel = lazy(() =>
  import('./components/SettingsPanel').then((m) => ({ default: m.SettingsPanel }))
);
const ProofVerifier = lazy(() =>
  import('./components/ProofVerifier').then((m) => ({ default: m.ProofVerifier }))
);
const LegalPagesModal = lazy(() =>
  import('./components/LegalPagesModal').then((m) => ({ default: m.LegalPagesModal }))
);
const DeployPanelModal = lazy(() =>
  import('./components/DeployPanelModal').then((m) => ({ default: m.DeployPanelModal }))
);

function PanelFallback({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-[240px] items-center justify-center bg-[#f8fafc] px-6 py-16 text-center"
      aria-busy="true"
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#64748b]">
        Loading {label}…
      </p>
    </div>
  );
}

const PORTAL_NAV_GROUPS: Array<{
  heading: string;
  items: Array<{
    id: WorkspaceView;
    label: string;
    description: string;
  }>;
}> = [
  {
    heading: 'Core Registry',
    items: [
      {
        id: 'records',
        label: 'Overview & Records',
        description: 'Seal salted SHA-256 commitments, inspect the hash chain, and issue QR proofs.',
      },
      {
        id: 'verify',
        label: 'Verify a Proof',
        description: 'Independently verify a public token or commitment digest without exposing record content.',
      },
      {
        id: 'timeline',
        label: 'Audit Timeline',
        description: 'Append-only record of sealing, verification, sync, and guardian acknowledgement events.',
      },
    ],
  },
  {
    heading: 'Operations',
    items: [
      {
        id: 'offline',
        label: 'Offline Vault',
        description: 'Prepare tamper-evident commitments locally in IndexedDB and synchronize when online.',
      },
      {
        id: 'attestations',
        label: 'Guardians & Recovery',
        description: 'Manage multi-guardian acknowledgements and threshold recovery configuration.',
      },
      {
        id: 'relief',
        label: 'Relief Escrow',
        description: 'Inspect oracle quorum conditions and pull-based allocation mechanics (testnet / demo).',
      },
    ],
  },
  {
    heading: 'Administration',
    items: [
      {
        id: 'settings',
        label: 'Settings & Security',
        description: 'Manage account access, contract deployment configuration, and security monitoring.',
      },
    ],
  },
];

const REGISTRY_SERVICES: Array<{
  num: string;
  view: WorkspaceView;
  title: string;
  detail: string;
  action: string;
}> = [
  {
    num: '01',
    view: 'records',
    title: 'Seal a Record',
    detail: 'Hash files or text locally using salted SHA-256 so private contents never leave your device.',
    action: 'Open registry',
  },
  {
    num: '02',
    view: 'verify',
    title: 'Verify a Proof',
    detail: 'Check any QR token or proof code to confirm authenticity without revealing the original file.',
    action: 'Verify proof',
  },
  {
    num: '03',
    view: 'timeline',
    title: 'Inspect Audit Log',
    detail: 'Review chronological, append-only sealing, verification, and guardian attestation entries.',
    action: 'View timeline',
  },
  {
    num: '04',
    view: 'offline',
    title: 'Work Offline',
    detail: 'Draft and chain records inside browser IndexedDB storage and synchronize when back online.',
    action: 'Open vault',
  },
];

function SidebarIcon({ id }: { id: WorkspaceView }) {
  switch (id) {
    case 'records':
      return <FileCheck2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'verify':
      return <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'timeline':
      return <History className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'offline':
      return <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'attestations':
      return <Users className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'relief':
      return <Landmark className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case 'settings':
    default:
      return <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

async function buildGenesisLedger(): Promise<WitnessRecord[]> {
  const list: WitnessRecord[] = [];
  let prev = GENESIS_PREV_HASH;
  for (let i = 0; i < GENESIS_SEEDS.length; i++) {
    const seed = GENESIS_SEEDS[i];
    const rec = await createWitnessRecord({
      index: i,
      id: seed.id,
      category: seed.category,
      title: seed.title,
      district: seed.district,
      custodianInitials: seed.custodianInitials,
      summary: seed.summary,
      previousBlockHash: prev,
      salt: seed.salt,
      sealedAt: seed.sealedAt,
      guardianThreshold: seed.guardianThreshold,
      guardianTotal: seed.guardianTotal,
    });
    prev = rec.sealedBlockHash;
    list.push(rec);
  }
  return list;
}

function buildSeedTimelineEvents(records: WitnessRecord[]): TimelineEventItem[] {
  return records.flatMap((rec) => [
    {
      id: `seed-seal-${rec.id}`,
      recordCode: rec.id,
      eventType: 'record_sealed' as const,
      status: 'verified' as const,
      actorRole: 'Sample Ledger Seed',
      source: 'simulated' as const,
      detail: `Salted SHA-256 commitment generated locally (${rec.sealedCommitmentHash.slice(0, 12)}…).`,
      createdAt: new Date(rec.sealedAt).toISOString(),
    },
    {
      id: `seed-create-${rec.id}`,
      recordCode: rec.id,
      eventType: 'record_created' as const,
      status: 'recorded' as const,
      actorRole: 'Guest Demo Workspace',
      source: 'simulated' as const,
      detail: `Sample record "${rec.title}" prepared in browser-only demo mode.`,
      createdAt: new Date(rec.sealedAt - 5000).toISOString(),
    },
  ]);
}

function parseVerifyParamsFromUrl(): {
  token: string | null;
  localPayload: string | null;
  attestInvite: string | null;
} {
  if (typeof window === 'undefined') {
    return { token: null, localPayload: null, attestInvite: null };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    token: params.get('verify'),
    localPayload: params.get('verify_local'),
    attestInvite: params.get('attest'),
  };
}

export default function App() {
  const initialUrlParams = parseVerifyParamsFromUrl();
  const [publicVerifyToken, setPublicVerifyToken] = useState<string | null>(initialUrlParams.token);
  const [publicVerifyLocal, setPublicVerifyLocal] = useState<string | null>(
    initialUrlParams.localPayload
  );
  const [dedicatedVerifyMode, setDedicatedVerifyMode] = useState<boolean>(
    Boolean(initialUrlParams.token || initialUrlParams.localPayload)
  );
  const [activeView, setActiveView] = useState<WorkspaceView>('records');
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof localStorage === 'undefined') return 'en';
    const saved = localStorage.getItem('amaanat_lang');
    return saved === 'hi' || saved === 'te' ? saved : 'en';
  });
  const [forgeOpen, setForgeOpen] = useState(false);
  const t = I18N[lang];
  const handleChangeLang = (next: Lang) => {
    setLang(next);
    try {
      localStorage.setItem('amaanat_lang', next);
    } catch {
      // Ignore storage errors
    }
  };
  const [quickLookup, setQuickLookup] = useState('');
  const [copiedRoot, setCopiedRoot] = useState(false);
  const [inviteAckStatus, setInviteAckStatus] = useState<string | null>(null);
  const [pendingAttestInvite, setPendingAttestInvite] = useState<string | null>(
    initialUrlParams.attestInvite
  );
  const [inviteAckNote, setInviteAckNote] = useState('');
  const [inviteAckBusy, setInviteAckBusy] = useState(false);
  const [inviteAckError, setInviteAckError] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('legal');
  const [deployOpen, setDeployOpen] = useState(false);
  const [deploymentVersion, setDeploymentVersion] = useState(0);
  const [wallet, setWallet] = useState<WalletState>({
    connected: false,
    address: null,
    chainId: null,
    networkName: null,
    wrongNetwork: false,
  });
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [records, setRecords] = useState<WitnessRecord[]>([]);
  const [checks, setChecks] = useState<IntegrityCheck[]>([]);
  const [allValid, setAllValid] = useState(true);
  const [merkleRoot, setMerkleRoot] = useState('');
  const [originals, setOriginals] = useState<Record<string, string>>({});
  const [verifierOpen, setVerifierOpen] = useState(false);
  const [verifierRecordId, setVerifierRecordId] = useState<string | null>(null);
  const [verifierTab, setVerifierTab] = useState<'ledger' | 'external'>('ledger');
  const [qrModalRecordId, setQrModalRecordId] = useState<string | null>(null);
  const [serverNextRecordCode, setServerNextRecordCode] = useState<string | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const recordsOwnerRef = useRef<'guest' | string>('guest');
  const [prefill, setPrefill] = useState<{
    category: RecordCategory;
    title: string;
    summary: string;
  } | null>(null);

  // Feature 1: Trust Timeline
  const [timelineEvents, setTimelineEvents] = useState<TimelineEventItem[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);

  // Feature 3: Multi-Guardian Attestation
  const [attestations, setAttestations] = useState<GuardianAttestationItem[]>([]);
  const [attestationBusy, setAttestationBusy] = useState(false);
  const [attestationError, setAttestationError] = useState<string | null>(null);

  // Feature 4: Offline Proof Vault
  const [vaultItems, setOfflineItems] = useState<OfflineVaultItem[]>([]);
  const offlineItems = useMemo(
    () => vaultItems.filter((i) => isVaultItemVisible(i, user?.uid ?? null)),
    [vaultItems, user]
  );
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const appendLocalTimeline = useCallback(
    (entry: Omit<TimelineEventItem, 'id' | 'createdAt'>) => {
      const nextItem: TimelineEventItem = {
        ...entry,
        id: `local-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        createdAt: new Date().toISOString(),
      };
      setTimelineEvents((prev) => {
        const updated = [nextItem, ...prev].slice(0, 200);
        if (!user) {
          try {
            localStorage.setItem(LOCAL_TIMELINE_KEY, JSON.stringify(updated));
          } catch {
            // Ignore quota errors
          }
        }
        return updated;
      });
    },
    [user]
  );

  const fetchServerTimeline = useCallback(async () => {
    const requestUid = activeUidRef.current;
    if (!requestUid) return;
    setTimelineLoading(true);
    try {
      const res = await authFetch('/api/timeline');
      if (activeUidRef.current !== requestUid) return;
      if (res.ok) {
        const data = (await res.json()) as { events?: TimelineEventItem[] };
        if (activeUidRef.current !== requestUid) return;
        if (Array.isArray(data.events)) {
          setTimelineEvents(data.events);
        }
      }
    } catch {
      // Keep current timeline if offline
    } finally {
      if (activeUidRef.current === requestUid) {
        setTimelineLoading(false);
      }
    }
  }, []);

  const fetchServerAttestations = useCallback(async () => {
    const requestUid = activeUidRef.current;
    if (!requestUid) return;
    try {
      const res = await authFetch('/api/attestations');
      if (activeUidRef.current !== requestUid) return;
      if (res.ok) {
        const data = (await res.json()) as { attestations?: GuardianAttestationItem[] };
        if (activeUidRef.current !== requestUid) return;
        if (Array.isArray(data.attestations)) {
          setAttestations(data.attestations);
        }
      }
    } catch {
      // Ignore silent fetch error when offline
    }
  }, []);

  // Load Offline IndexedDB items & online/offline listeners
  useEffect(() => {
    void listOfflineVaultItems().then(setOfflineItems).catch(() => {});
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const clearAttestParamFromUrl = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('attest')) {
      url.searchParams.delete('attest');
      const next = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', next);
    }
  }, []);

  const handleConfirmAttestInvite = useCallback(async () => {
    if (!pendingAttestInvite || !user) return;
    if (!user.emailVerified) {
      setInviteAckError(
        'Your signed-in account must have a verified email address to acknowledge a guardian invitation.'
      );
      return;
    }
    setInviteAckBusy(true);
    setInviteAckError(null);
    try {
      const res = await authFetch(
        `/api/public/attestations/${encodeURIComponent(pendingAttestInvite)}/acknowledge`,
        {
          method: 'POST',
          body: JSON.stringify({
            note: inviteAckNote.trim() || 'Acknowledged via invitation link.',
          }),
        }
      );
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        attestation?: { recordCode?: string };
      };
      if (res.ok) {
        setInviteAckStatus(
          `Guardian acknowledgement recorded for ${body.attestation?.recordCode ?? 'sealed record'}.`
        );
        setPendingAttestInvite(null);
        setInviteAckNote('');
        setInviteAckError(null);
        clearAttestParamFromUrl();
        await Promise.all([fetchServerAttestations(), fetchServerTimeline()]);
      } else {
        setInviteAckError(body.error ?? 'Could not complete invited acknowledgement.');
      }
    } catch {
      setInviteAckError('Network error while recording invited acknowledgement.');
    } finally {
      setInviteAckBusy(false);
    }
  }, [pendingAttestInvite, user, inviteAckNote, clearAttestParamFromUrl, fetchServerAttestations, fetchServerTimeline]);

  const handleDismissAttestInvite = useCallback(() => {
    setPendingAttestInvite(null);
    setInviteAckNote('');
    setInviteAckError(null);
    clearAttestParamFromUrl();
  }, [clearAttestParamFromUrl]);

  useEffect(() => {
    const handleAnchorClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      const destination = href === '#top' ? 0 : document.querySelector<HTMLElement>(href);
      if (destination === null && href !== '#top') return;
      event.preventDefault();
      if (destination === 0) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      } else {
        destination?.scrollIntoView({ behavior: 'auto' });
      }
    };
    document.addEventListener('click', handleAnchorClick);
    return () => {
      document.removeEventListener('click', handleAnchorClick);
    };
  }, []);

  useEffect(() => {
    void consumeRedirectSignIn().then((res) => {
      if (res.errorMessage) setAuthNotice(res.errorMessage);
    });
    void getConnectedWalletSnapshot().then(setWallet).catch(() => {});
    const onAccountsChanged = () => {
      void getConnectedWalletSnapshot().then(setWallet).catch(() => {});
    };
    const onChainChanged = () => {
      void getConnectedWalletSnapshot().then(setWallet).catch(() => {});
    };
    const onEip6963Announce = () => {
      void getConnectedWalletSnapshot().then(setWallet).catch(() => {});
    };
    const eth = getInjectedProvider();
    eth?.on?.('accountsChanged', onAccountsChanged);
    eth?.on?.('chainChanged', onChainChanged);
    if (typeof window !== 'undefined') {
      window.addEventListener('eip6963:announceProvider', onEip6963Announce);
    }
    return () => {
      eth?.removeListener?.('accountsChanged', onAccountsChanged);
      eth?.removeListener?.('chainChanged', onChainChanged);
      if (typeof window !== 'undefined') {
        window.removeEventListener('eip6963:announceProvider', onEip6963Announce);
      }
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (current) => {
      const prevUid = activeUidRef.current;
      activeUidRef.current = current?.uid ?? null;

      if (!current) {
        if (prevUid !== null || recordsOwnerRef.current !== 'guest') {
          recordsOwnerRef.current = 'guest';
          clearGuestLocalStorage(typeof localStorage !== 'undefined' ? localStorage : null);
          setRecords([]);
          setOriginals({});
          setTimelineEvents([]);
          setAttestations([]);
          setServerNextRecordCode(null);
        }
        setUser(null);
        return;
      }

      recordsOwnerRef.current = current.uid;
      setGuestMode(false);
      setUser(current);
      await syncSessionCookie(current);
      if (activeUidRef.current !== current.uid) return;
      try {
        const res = await authFetch('/api/records');
        if (activeUidRef.current !== current.uid) return;
        if (!res.ok) {
          setRecords([]);
          setOriginals({});
          setTimelineEvents([]);
          setAttestations([]);
          return;
        }
        const data = (await res.json()) as {
          records?: Array<Partial<WitnessRecord> & { chainIndex?: number | null }>;
          nextRecordCode?: string;
          unreadableCount?: number;
        };
        if (activeUidRef.current !== current.uid) return;
        if (typeof data.nextRecordCode === 'string') {
          setServerNextRecordCode(data.nextRecordCode);
        }
        if (typeof data.unreadableCount === 'number' && data.unreadableCount > 0) {
          setAuthNotice(
            `Warning: ${data.unreadableCount} stored ${data.unreadableCount === 1 ? 'record' : 'records'} could not be decrypted with the current server key and ${data.unreadableCount === 1 ? 'was' : 'were'} omitted. Check server encryption keys before generating QR proofs.`
          );
        }
        const rows = Array.isArray(data.records) ? data.records : [];
        const loaded = rows
          .slice()
          .reverse()
          .map((r, i) => ({
            id: sanitizePlainText(r.id, 32) || `AMN-${String(i + 1).padStart(4, '0')}`,
            index: typeof r.chainIndex === 'number' ? r.chainIndex : i,
            category: (sanitizePlainText(r.category, 80) || 'Sample Household Record') as RecordCategory,
            title: sanitizePlainText(r.title, 160) || 'Sample record',
            district: sanitizePlainText(r.district, 120),
            custodianInitials: sanitizePlainText(r.custodianInitials, 4).toUpperCase() || 'SA',
            summary: sanitizePlainText(r.summary, 2000),
            fileSize: typeof r.fileSize === 'number' ? r.fileSize : undefined,
            fileDigest: typeof r.fileDigest === 'string' ? r.fileDigest : undefined,
            salt: typeof r.salt === 'string' ? r.salt : '',
            commitmentHash: typeof r.commitmentHash === 'string' ? r.commitmentHash : '',
            sealedCommitmentHash:
              typeof r.sealedCommitmentHash === 'string' ? r.sealedCommitmentHash : '',
            previousBlockHash:
              typeof r.previousBlockHash === 'string'
                ? r.previousBlockHash
                : GENESIS_PREV_HASH,
            blockHash: typeof r.blockHash === 'string' ? r.blockHash : '',
            sealedBlockHash: typeof r.sealedBlockHash === 'string' ? r.sealedBlockHash : '',
            sealedAt: typeof r.sealedAt === 'number' ? r.sealedAt : Date.now(),
            serverReceivedAt: typeof r.serverReceivedAt === 'string' ? r.serverReceivedAt : null,
            timestampAuthority: 'client_reported' as const,
            guardianThreshold: typeof r.guardianThreshold === 'number' ? r.guardianThreshold : 2,
            guardianTotal: typeof r.guardianTotal === 'number' ? r.guardianTotal : 3,
            chainIntegrityStatus:
              r.chainIntegrityStatus === 'verified'
                ? ('verified' as const)
                : ('legacy_unverified' as const),
            tampered: false,
          }));
        const origMap: Record<string, string> = {};
        loaded.forEach((item) => {
          origMap[item.id] = item.summary;
        });
        recordsOwnerRef.current = current.uid;
        setRecords(loaded);
        setOriginals(origMap);

        // Fetch server-side Trust Timeline & Guardian Attestations
        await Promise.all([fetchServerTimeline(), fetchServerAttestations()]);
      } catch {
        if (activeUidRef.current !== current.uid) return;
        setRecords([]);
        setOriginals({});
        setAuthNotice('Could not reach your private vault right now. Please retry when online.');
      }
    });
    return () => unsub();
  }, [fetchServerTimeline, fetchServerAttestations]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!shouldApplyGuestInit({ active, activeUid: activeUidRef.current })) {
        return;
      }
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        const savedTimeline = localStorage.getItem(LOCAL_TIMELINE_KEY);
        const savedAtts = localStorage.getItem(LOCAL_ATTESTATIONS_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as {
            records: WitnessRecord[];
            originals: Record<string, string>;
          };
          if (Array.isArray(parsed.records) && parsed.records.length > 0) {
            if (shouldApplyGuestInit({ active, activeUid: activeUidRef.current })) {
              recordsOwnerRef.current = 'guest';
              setRecords(parsed.records);
              setOriginals(parsed.originals ?? {});
              setTimelineEvents(
                savedTimeline
                  ? (JSON.parse(savedTimeline) as TimelineEventItem[])
                  : buildSeedTimelineEvents(parsed.records)
              );
              if (savedAtts) {
                setAttestations(JSON.parse(savedAtts) as GuardianAttestationItem[]);
              }
            }
            return;
          }
        }
      } catch {
        // Fallback to genesis seeds
      }

      const genesis = await buildGenesisLedger();
      const origMap: Record<string, string> = {};
      genesis.forEach((r) => {
        origMap[r.id] = r.summary;
      });
      if (shouldApplyGuestInit({ active, activeUid: activeUidRef.current })) {
        recordsOwnerRef.current = 'guest';
        setRecords(genesis);
        setOriginals(origMap);
        setTimelineEvents(buildSeedTimelineEvents(genesis));
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const evaluate = async () => {
      if (records.length === 0) {
        if (!cancelled) {
          setChecks([]);
          setAllValid(true);
          setMerkleRoot('');
        }
        return;
      }
      const result = await verifyChainIntegrity(records);
      const tree = await buildMerkleTree(records.map((r) => r.commitmentHash));
      const root = tree[tree.length - 1][0];
      if (!cancelled) {
        setChecks(result.checks);
        setAllValid(result.allValid);
        setMerkleRoot(root);
        if (
          shouldPersistGuestRecords({
            cancelled,
            hasSignedInUser: Boolean(user),
            recordsOwner: recordsOwnerRef.current,
          })
        ) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ records, originals }));
          } catch {
            // Ignore quota errors
          }
        }
      }
    };
    evaluate();
    return () => {
      cancelled = true;
    };
  }, [records, originals, user]);

  const handleNavigateView = (view: WorkspaceView) => {
    if (dedicatedVerifyMode) {
      setDedicatedVerifyMode(false);
      if (typeof window !== 'undefined') {
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
    setActiveView(view === 'dashboard' ? 'records' : view === 'recovery' ? 'attestations' : view);
    if (typeof window !== 'undefined') {
      document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleStartGuestDemo = () => {
    setGuestMode(true);
    setAuthNotice(null);
    setActiveView('records');
    document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleOpenLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleConnectWallet = async () => {
    setWalletBusy(true);
    setWalletNotice(null);
    try {
      const next = await connectWallet();
      setWallet(next);
      setWalletNotice(null);
    } catch (err) {
      setWalletNotice(formatWeb3Error(err));
    } finally {
      setWalletBusy(false);
    }
  };

  const handleSwitchNetwork = async () => {
    setWalletNotice(null);
    try {
      await switchToConfiguredNetwork();
      const refreshed = await getConnectedWalletSnapshot();
      setWallet(refreshed);
    } catch (err) {
      setWalletNotice(formatWeb3Error(err));
    }
  };

  const handleSignIn = async (emailHint?: string, forceAccountSelect = false) => {
    setAuthNotice(null);
    try {
      if (emailHint) {
        googleAuthProvider.setCustomParameters({ login_hint: emailHint, prompt: 'select_account' });
      } else if (forceAccountSelect) {
        googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
      }
      const res = await signInWithGoogle();
      if (res.mode === 'redirect') {
        setAuthNotice('Popup was blocked — redirecting to Google sign-in…');
      }
    } catch (err) {
      setAuthNotice(getFirebaseAuthErrorMessage(err));
    }
  };

  const handleSignOut = async () => {
    setAuthNotice(null);
    await executeSignOutSafely({
      clearSessionCookie,
      logOut,
      storage: typeof localStorage !== 'undefined' ? localStorage : null,
      onClearPrivateState: () => {
        activeUidRef.current = null;
        recordsOwnerRef.current = 'guest';
        setServerNextRecordCode(null);
        setRecords([]);
        setOriginals({});
        setTimelineEvents([]);
        setAttestations([]);
      },
      onLoadGuestGenesis: async () => {
        const genesis = await buildGenesisLedger();
        const origMap: Record<string, string> = {};
        genesis.forEach((r) => {
          origMap[r.id] = r.summary;
        });
        if (activeUidRef.current === null) {
          recordsOwnerRef.current = 'guest';
          setOriginals(origMap);
          setRecords(genesis);
          setTimelineEvents(buildSeedTimelineEvents(genesis));
          setAttestations([]);
        }
      },
    });
  };

  const handleDeleteAllData = async () => {
    setAuthNotice(null);
    try {
      const res = await authFetch('/api/account/data', { method: 'DELETE' });
      if (!res.ok) {
        setAuthNotice('Could not delete server records right now. Please sign in again and retry.');
        return;
      }
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LOCAL_TIMELINE_KEY);
      localStorage.removeItem(LOCAL_ATTESTATIONS_KEY);
      await handleClearAllOffline();
      await executeSignOutSafely({
        clearSessionCookie,
        logOut,
        storage: typeof localStorage !== 'undefined' ? localStorage : null,
        onClearPrivateState: () => {
          activeUidRef.current = null;
          recordsOwnerRef.current = 'guest';
          setServerNextRecordCode(null);
          setRecords([]);
          setOriginals({});
          setTimelineEvents([]);
          setAttestations([]);
        },
        onLoadGuestGenesis: async () => {
          const genesis = await buildGenesisLedger();
          const origMap: Record<string, string> = {};
          genesis.forEach((r) => {
            origMap[r.id] = r.summary;
          });
          if (activeUidRef.current === null) {
            recordsOwnerRef.current = 'guest';
            setOriginals(origMap);
            setRecords(genesis);
            setTimelineEvents(buildSeedTimelineEvents(genesis));
            setAttestations([]);
          }
        },
      });
      setAuthNotice('All account records have been permanently deleted from our database.');
    } catch {
      setAuthNotice('Network error while deleting account data. Please retry when online.');
    }
  };

  const relinkChain = async (list: WitnessRecord[]): Promise<WitnessRecord[]> => {
    const next: WitnessRecord[] = [];
    let prev = GENESIS_PREV_HASH;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const commitmentHash = r.tampered
        ? r.commitmentHash
        : await computeCommitment(
            r.category,
            r.title,
            r.district,
            r.summary,
            r.salt,
            r.fileDigest ?? (r.fileName ? `${r.fileName}:${r.fileSize ?? 0}` : undefined)
          );
      const sealedCommitmentHash = r.tampered ? r.sealedCommitmentHash : commitmentHash;
      const blockHash = await computeBlockHash(i, prev, sealedCommitmentHash, r.sealedAt);
      next.push({
        ...r,
        index: i,
        previousBlockHash: prev,
        commitmentHash,
        sealedCommitmentHash,
        blockHash,
        sealedBlockHash: blockHash,
      });
      prev = blockHash;
    }
    return next;
  };

  const handleSealRecord = async (input: {
    category: RecordCategory;
    title: string;
    district: string;
    custodianInitials: string;
    summary: string;
    fileName?: string;
    fileSize?: number;
    fileDigest?: string;
  }): Promise<{ recordId: string; status: 'cloud' | 'offline_queued' | 'local_demo' }> => {
    const tip = findChainTip(records, offlineItems, Boolean(user));
    const previousBlockHash = tip?.sealedBlockHash ?? GENESIS_PREV_HASH;
    // Item 5: never collide or reuse record codes after deletion
    const nextCode = buildNextRecordCode(
      [...records.map((r) => r.id), ...offlineItems.map((o) => o.record.id)],
      user ? serverNextRecordCode : null
    );
    const nextRecord = await createWitnessRecord({
      index: tip ? tip.index + 1 : 0,
      id: nextCode,
      category: input.category,
      title: input.title,
      district: input.district,
      custodianInitials: input.custodianInitials,
      summary: input.summary,
      previousBlockHash,
      fileSize: input.fileSize,
      fileDigest: input.fileDigest,
    });
    const localRecord: WitnessRecord = {
      ...nextRecord,
      chainIntegrityStatus: 'local_demo',
    };
    setOriginals((prev) => ({ ...prev, [localRecord.id]: localRecord.summary }));
    setRecords((prev) => [...prev, localRecord]);

    // Queued records must upload first, or this one forks the chain.
    const mustQueue = !isOnline || simulateOffline || pendingInChainOrder(offlineItems).length > 0;
    if (user && !mustQueue) {
      try {
        const res = await authFetch('/api/records', {
          method: 'POST',
          body: JSON.stringify({
            id: localRecord.id,
            category: localRecord.category,
            title: localRecord.title,
            district: localRecord.district,
            custodianInitials: localRecord.custodianInitials,
            summary: localRecord.summary,
            fileSize: localRecord.fileSize,
            fileDigest: localRecord.fileDigest,
            salt: localRecord.salt,
            commitmentHash: localRecord.commitmentHash,
            sealedCommitmentHash: localRecord.sealedCommitmentHash,
            previousBlockHash: localRecord.previousBlockHash,
            blockHash: localRecord.blockHash,
            sealedBlockHash: localRecord.sealedBlockHash,
            guardianThreshold: localRecord.guardianThreshold,
            guardianTotal: localRecord.guardianTotal,
            sealedAt: localRecord.sealedAt,
          }),
        });
        if (!res.ok) {
          // Signed-in records are not kept in localStorage, so queue it or a reload loses it.
          const retryable = res.status === 429 || res.status >= 500;
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          const isClockSkew =
            typeof errBody.error === 'string' &&
            /sealedAt|5 minutes|server time|clock/i.test(errBody.error);
          const conflictReason = isClockSkew
            ? "Check your device's date and time — your clock differs from the server by more than 5 minutes."
            : errBody.error;
          const entry = createOfflineVaultEntry(localRecord, true, user.uid);
          await putOfflineVaultItem(
            retryable ? entry : { ...entry, syncStatus: 'conflict', conflictReason }
          );
          setOfflineItems(await listOfflineVaultItems());
          setAuthNotice(
            isClockSkew
              ? "Could not save online: check your device's date and time (off by more than 5 minutes). The record is kept in your Offline Proof Vault."
              : 'Cloud save failed. The record is kept in your Offline Proof Vault on this device.'
          );
          await reloadServerRecords();
          return { recordId: localRecord.id, status: 'offline_queued' };
        } else {
          const body = (await res.json()) as {
            saved?: {
              recordCode?: string;
              chainIndex?: number;
              chainIntegrityStatus?: 'verified';
              serverReceivedAt?: string;
            };
          };
          const assignedCode = body.saved?.recordCode ?? localRecord.id;
          const assignedIndex =
            typeof body.saved?.chainIndex === 'number'
              ? body.saved.chainIndex
              : localRecord.index;
          const assignedStatus = body.saved?.chainIntegrityStatus ?? 'verified';
          const assignedServerReceivedAt = body.saved?.serverReceivedAt ?? null;
          if (assignedCode !== localRecord.id) {
            setOriginals((prev) => {
              const next = { ...prev };
              delete next[localRecord.id];
              next[assignedCode] = localRecord.summary;
              return next;
            });
          }
          setRecords((prev) =>
            prev.map((rec) =>
              rec.id === localRecord.id
                ? {
                    ...rec,
                    id: assignedCode,
                    index: assignedIndex,
                    chainIntegrityStatus: assignedStatus,
                    serverReceivedAt: assignedServerReceivedAt,
                    timestampAuthority: 'client_reported' as const,
                  }
                : rec
            )
          );
          setServerNextRecordCode(buildNextRecordCode([assignedCode], serverNextRecordCode));
          await fetchServerTimeline();
          return { recordId: assignedCode, status: 'cloud' };
        }
      } catch {
        const offlineEntry = createOfflineVaultEntry(localRecord, true, user.uid);
        await putOfflineVaultItem(offlineEntry);
        setOfflineItems(await listOfflineVaultItems());
        setAuthNotice('Saved to your Offline Proof Vault; will sync when connectivity returns.');
        return { recordId: localRecord.id, status: 'offline_queued' };
      }
    } else if (user) {
      const offlineEntry = createOfflineVaultEntry(localRecord, true, user.uid);
      await putOfflineVaultItem(offlineEntry);
      setOfflineItems(await listOfflineVaultItems());
      setAuthNotice('Queued in your Offline Proof Vault. Use “Sync pending” to upload.');
      appendLocalTimeline({
        recordCode: localRecord.id,
        eventType: 'record_sealed',
        status: 'pending',
        actorRole: 'Offline Proof Vault',
        source: 'simulated',
        detail: `Sealed locally, not yet uploaded (${localRecord.commitmentHash.slice(0, 12)}…). Queued for server verification on sync.`,
      });
      return { recordId: localRecord.id, status: 'offline_queued' };
    } else {
      appendLocalTimeline({
        recordCode: localRecord.id,
        eventType: 'record_sealed',
        status: 'recorded',
        actorRole: 'Guest Demo Browser',
        source: 'simulated',
        detail: `Salted SHA-256 commitment sealed locally (${nextRecord.commitmentHash.slice(0, 12)}…).`,
      });
      return { recordId: localRecord.id, status: 'local_demo' };
    }
  };

  const reloadServerRecords = useCallback(async () => {
    const requestUid = activeUidRef.current;
    if (!requestUid) return;
    try {
      const res = await authFetch('/api/records');
      if (activeUidRef.current !== requestUid) return;
      if (!res.ok) return;
      const data = (await res.json()) as {
        records?: Array<Partial<WitnessRecord> & { chainIndex?: number | null }>;
        nextRecordCode?: string;
        unreadableCount?: number;
      };
      if (activeUidRef.current !== requestUid) return;
      if (typeof data.nextRecordCode === 'string') {
        setServerNextRecordCode(data.nextRecordCode);
      }
      if (typeof data.unreadableCount === 'number' && data.unreadableCount > 0) {
        setAuthNotice(
          `Warning: ${data.unreadableCount} stored ${data.unreadableCount === 1 ? 'record' : 'records'} could not be decrypted with the current server key and ${data.unreadableCount === 1 ? 'was' : 'were'} omitted. Check server encryption keys before generating QR proofs.`
        );
      }
      const rows = Array.isArray(data.records) ? data.records : [];
      const loaded = rows
        .slice()
        .reverse()
        .map((r, i) => ({
          id: sanitizePlainText(r.id, 32) || `AMN-${String(i + 1).padStart(4, '0')}`,
          index: typeof r.chainIndex === 'number' ? r.chainIndex : i,
          category: (sanitizePlainText(r.category, 80) || 'Sample Household Record') as RecordCategory,
          title: sanitizePlainText(r.title, 160) || 'Sample record',
          district: sanitizePlainText(r.district, 120),
          custodianInitials: sanitizePlainText(r.custodianInitials, 16),
          summary: sanitizePlainText(r.summary, 4000),
          fileName: r.fileName ? sanitizePlainText(r.fileName, 120) : undefined,
          fileSize: typeof r.fileSize === 'number' ? r.fileSize : undefined,
          fileDigest: typeof r.fileDigest === 'string' ? r.fileDigest : undefined,
          salt: typeof r.salt === 'string' ? r.salt : '',
          commitmentHash: typeof r.commitmentHash === 'string' ? r.commitmentHash : '',
          sealedCommitmentHash:
            typeof r.sealedCommitmentHash === 'string' ? r.sealedCommitmentHash : '',
          previousBlockHash: typeof r.previousBlockHash === 'string' ? r.previousBlockHash : '',
          blockHash: typeof r.blockHash === 'string' ? r.blockHash : '',
          sealedBlockHash: typeof r.sealedBlockHash === 'string' ? r.sealedBlockHash : '',
          sealedAt: typeof r.sealedAt === 'number' ? r.sealedAt : Date.now(),
          serverReceivedAt: typeof r.serverReceivedAt === 'string' ? r.serverReceivedAt : null,
          timestampAuthority: 'client_reported' as const,
          guardianThreshold: typeof r.guardianThreshold === 'number' ? r.guardianThreshold : 2,
          guardianTotal: typeof r.guardianTotal === 'number' ? r.guardianTotal : 3,
          chainIntegrityStatus:
            r.chainIntegrityStatus === 'verified'
              ? ('verified' as const)
              : ('legacy_unverified' as const),
          tampered: false,
        }));
      const origMap: Record<string, string> = {};
      loaded.forEach((r) => {
        origMap[r.id] = r.summary;
      });
      recordsOwnerRef.current = requestUid;
      setOriginals(origMap);
      setRecords(loaded);
    } catch {
      // Keep current view if refetch fails transiently
    }
  }, []);

  const handleDeleteRecord = async (recordId: string) => {
    if (user) {
      try {
        const res = await authFetch(`/api/records/${encodeURIComponent(recordId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          setAuthNotice(
            errBody.error ??
              'Could not delete this record from the cloud chain. Reloaded authoritative server state.'
          );
          await reloadServerRecords();
          return;
        }
        setOriginals((prev) => {
          const next = { ...prev };
          delete next[recordId];
          return next;
        });
        setRecords((prev) => prev.filter((r) => r.id !== recordId));
        await Promise.all([fetchServerTimeline(), fetchServerAttestations()]);
      } catch {
        setAuthNotice('Network error while deleting cloud record. Server state unchanged.');
        await reloadServerRecords();
      }
      return;
    }

    // Guest Demo local mode (browser-only)
    const remaining = records.filter((r) => r.id !== recordId);
    const relinked = await relinkChain(remaining);
    setOriginals((prev) => {
      const next = { ...prev };
      delete next[recordId];
      return next;
    });
    setRecords(relinked);
  };

  const handleTamperRecord = async (recordId: string, editedSummary: string) => {
    const target = records.find((r) => r.id === recordId);
    if (!target) return;
    const newCommitment = await computeCommitment(
      target.category,
      target.title,
      target.district,
      editedSummary,
      target.salt,
      target.fileDigest ?? (target.fileName ? `${target.fileName}:${target.fileSize ?? 0}` : undefined)
    );
    setRecords((prev) =>
      prev.map((r) =>
        r.id === recordId
          ? {
              ...r,
              summary: editedSummary,
              commitmentHash: newCommitment,
              tampered: true,
            }
          : r
      )
    );
    appendLocalTimeline({
      recordCode: recordId,
      eventType: 'verification_failed',
      status: 'failed',
      actorRole: 'Integrity Check',
      source: 'simulated',
      detail: 'Simulated tamper test altered summary — live hash no longer matches sealed commitment.',
    });
  };

  const handleRestoreRecord = async (recordId: string) => {
    const target = records.find((r) => r.id === recordId);
    const originalSummary = originals[recordId];
    if (!target || originalSummary === undefined) return;
    setRecords((prev) =>
      prev.map((r) =>
        r.id === recordId
          ? {
              ...r,
              summary: originalSummary,
              commitmentHash: r.sealedCommitmentHash,
              tampered: false,
            }
          : r
      )
    );
    appendLocalTimeline({
      recordCode: recordId,
      eventType: 'record_verified',
      status: 'verified',
      actorRole: 'Integrity Check',
      source: 'simulated',
      detail: 'Original record text restored — commitment matches sealed hash again.',
    });
  };

  const handleResetLedger = async () => {
    if (user) return;
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LOCAL_TIMELINE_KEY);
    localStorage.removeItem(LOCAL_ATTESTATIONS_KEY);
    const genesis = await buildGenesisLedger();
    const origMap: Record<string, string> = {};
    genesis.forEach((r) => {
      origMap[r.id] = r.summary;
    });
    setOriginals(origMap);
    setRecords(genesis);
    setTimelineEvents(buildSeedTimelineEvents(genesis));
    setAttestations([]);
  };

  /* ---- Feature 3: Multi-Guardian Attestation handlers ---- */
  const handleCreateAttestation = async (input: {
    recordCode: string;
    commitmentHash: string;
    guardianLabel: string;
    guardianRole: GuardianRole;
    guardianContactHint?: string;
    expiresInDays: number;
  }): Promise<boolean> => {
    setAttestationError(null);
    if (user) {
      setAttestationBusy(true);
      try {
        const res = await authFetch('/api/attestations', {
          method: 'POST',
          body: JSON.stringify({ ...input, source: 'verified' }),
        });
        const body = (await res.json()) as {
          attestation?: GuardianAttestationItem;
          error?: string;
        };
        if (!res.ok) {
          setAttestationError(body.error ?? 'Could not create guardian invitation.');
          return false;
        }
        if (body.attestation) {
          setAttestations((prev) => [body.attestation!, ...prev]);
        }
        return true;
      } catch {
        setAttestationError('Network error while creating guardian invitation.');
        return false;
      } finally {
        setAttestationBusy(false);
      }
    }

    // Guest Demo local mode (zero server writes)
    const dup = attestations.some(
      (a) =>
        a.recordCode === input.recordCode &&
        a.guardianLabel.toLowerCase() === input.guardianLabel.toLowerCase() &&
        a.guardianRole === input.guardianRole
    );
    if (dup) {
      setAttestationError('This participant and role are already assigned to this record.');
      return false;
    }
    const localItem: GuardianAttestationItem = {
      id: `local-att-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
      inviteToken: `demo${Date.now().toString(16)}`,
      recordCode: input.recordCode,
      commitmentHash: input.commitmentHash,
      guardianLabel: input.guardianLabel,
      guardianRole: input.guardianRole,
      guardianContactHint: input.guardianContactHint ?? null,
      status: 'pending',
      source: 'simulated',
      note: null,
      expiresAt: new Date(Date.now() + input.expiresInDays * 86400_000).toISOString(),
      acknowledgedAt: null,
      createdAt: new Date().toISOString(),
    };
    setAttestations((prev) => {
      const next = [localItem, ...prev];
      try {
        localStorage.setItem(LOCAL_ATTESTATIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    return true;
  };

  const handleAcknowledgeAttestation = async (id: string | number, note?: string) => {
    setAttestationError(null);
    if (user && typeof id === 'number') {
      setAttestationBusy(true);
      try {
        const res = await authFetch(`/api/attestations/${id}/acknowledge`, {
          method: 'POST',
          body: JSON.stringify({ note }),
        });
        const body = (await res.json()) as {
          attestation?: GuardianAttestationItem;
          error?: string;
        };
        if (!res.ok) {
          setAttestationError(body.error ?? 'Could not record acknowledgement.');
          return;
        }
        if (body.attestation) {
          setAttestations((prev) =>
            prev.map((a) => (a.id === id ? body.attestation! : a))
          );
          await fetchServerTimeline();
        }
      } catch {
        setAttestationError('Network error while recording acknowledgement.');
      } finally {
        setAttestationBusy(false);
      }
      return;
    }

    const now = new Date().toISOString();
    const target = attestations.find((a) => a.id === id);
    if (!target || target.status !== 'pending') return;
    setAttestations((prev) => {
      const next = prev.map((a) =>
        a.id === id
          ? { ...a, status: 'acknowledged' as const, acknowledgedAt: now, note: note?.trim() || null }
          : a
      );
      try {
        localStorage.setItem(LOCAL_ATTESTATIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    appendLocalTimeline({
      recordCode: target.recordCode,
      eventType: 'guardian_acknowledgement_received',
      status: 'verified',
      actorRole: `${target.guardianRole} (${target.guardianLabel})`,
      source: 'simulated',
      detail: `${target.guardianLabel} (${target.guardianRole}) acknowledged commitment ${target.commitmentHash.slice(0, 10)}….`,
    });
  };

  const handleRevokeAttestation = async (id: string | number) => {
    setAttestationError(null);
    if (user && typeof id === 'number') {
      setAttestationBusy(true);
      try {
        const res = await authFetch(`/api/attestations/${id}/revoke`, { method: 'POST' });
        if (res.ok) {
          setAttestations((prev) =>
            prev.map((a) => (a.id === id ? { ...a, status: 'revoked' as const } : a))
          );
        }
      } finally {
        setAttestationBusy(false);
      }
      return;
    }
    setAttestations((prev) => {
      const next = prev.map((a) => (a.id === id ? { ...a, status: 'revoked' as const } : a));
      try {
        localStorage.setItem(LOCAL_ATTESTATIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  /* ---- Feature 4: Offline Proof Vault handlers ---- */
  const handlePrepareOfflineRecord = async (input: {
    category: RecordCategory;
    title: string;
    district: string;
    custodianInitials: string;
    summary: string;
  }) => {
    setSyncMessage(null);
    const nextCode = buildNextRecordCode(
      [...records.map((r) => r.id), ...offlineItems.map((o) => o.record.id)],
      user ? serverNextRecordCode : null
    );
    const tip = findChainTip(records, offlineItems, Boolean(user));
    const previousBlockHash = tip?.sealedBlockHash ?? GENESIS_PREV_HASH;
    const nextIndex = tip ? tip.index + 1 : 0;
    const rec = await createWitnessRecord({
      index: nextIndex,
      id: nextCode,
      category: input.category,
      title: input.title,
      district: input.district,
      custodianInitials: input.custodianInitials,
      summary: input.summary,
      previousBlockHash,
    });
    const entry = createOfflineVaultEntry(
      { ...rec, chainIntegrityStatus: 'local_demo' },
      Boolean(user),
      user?.uid
    );
    await putOfflineVaultItem(entry);
    const refreshed = await listOfflineVaultItems();
    setOfflineItems(refreshed);
    setSyncMessage(
      user
        ? `Prepared ${rec.id} locally in IndexedDB (${rec.commitmentHash.slice(0, 12)}…). Ready to sync when online.`
        : `Prepared ${rec.id} locally in IndexedDB (Guest Demo Mode — stays on this device).`
    );
  };

  const handleSyncOfflineVault = useCallback(async () => {
    if (!user || !isOnline || simulateOffline) return;
    const pending = pendingInChainOrder(offlineItems);
    if (pending.length === 0) return;

    setSyncingOffline(true);
    setSyncMessage(null);
    try {
      let uploaded = 0;
      let reassignedCount = 0;
      let skipped = 0;
      let conflicts = 0;
      // The server accepts at most 25 per request; 10 also stays under the body size limit.
      for (let start = 0; start < pending.length; start += 10) {
        const batch = pending.slice(start, start + 10);
        const res = await authFetch('/api/sync/records', {
          method: 'POST',
          body: JSON.stringify({
            records: batch.map((p) => ({
              id: p.record.id,
              category: p.record.category,
              title: p.record.title,
              district: p.record.district,
              custodianInitials: p.record.custodianInitials,
              summary: p.record.summary,
              fileSize: p.record.fileSize,
              fileDigest: p.record.fileDigest,
              salt: p.record.salt,
              commitmentHash: p.record.commitmentHash,
              sealedCommitmentHash: p.record.sealedCommitmentHash,
              previousBlockHash: p.record.previousBlockHash,
              blockHash: p.record.blockHash,
              sealedBlockHash: p.record.sealedBlockHash,
              guardianThreshold: p.record.guardianThreshold,
              guardianTotal: p.record.guardianTotal,
              sealedAt: p.record.sealedAt,
            })),
          }),
        });
        if (!res.ok) {
          setSyncMessage('Sync interrupted — your pending records remain safe in local IndexedDB.');
          return;
        }
        const data = (await res.json()) as SyncBatchServerResponse;
        if (typeof data.nextRecordCode === 'string') {
          setServerNextRecordCode(data.nextRecordCode);
        }
        for (const item of reconcileOfflineSyncBatch(batch, data)) {
          await putOfflineVaultItem({ ...item, ownerUid: user.uid });
        }
        uploaded += data.synced.length;
        reassignedCount += data.reassigned?.length ?? 0;
        skipped += data.skipped.length;
        conflicts += data.conflicts.length;
      }
      setOfflineItems(await listOfflineVaultItems());
      await reloadServerRecords();
      await fetchServerTimeline();

      const reassignedNote =
        reassignedCount > 0
          ? ` (${reassignedCount} renumbered to next available ID${reassignedCount === 1 ? '' : 's'})`
          : '';
      setSyncMessage(
        `Sync complete: ${uploaded} uploaded${reassignedNote}, ${skipped} already synced, ${conflicts} conflict${conflicts === 1 ? '' : 's'}.`
      );
    } catch {
      setSyncMessage('Upload interrupted — no records were lost. Retry when connection stabilizes.');
    } finally {
      setSyncingOffline(false);
    }
  }, [user, isOnline, simulateOffline, offlineItems, reloadServerRecords, fetchServerTimeline]);

  const handleResolveOfflineConflict = async (clientId: string) => {
    const target = offlineItems.find((i) => i.clientId === clientId);
    if (!target) return;
    const nextCode = buildNextRecordCode(
      [...records.map((r) => r.id), ...offlineItems.map((o) => o.record.id)],
      user ? serverNextRecordCode : null
    );
    const latestTip = findChainTip(
      records,
      offlineItems.filter((o) => o.clientId !== clientId),
      Boolean(user)
    );
    const recomputed = await createWitnessRecord({
      index: latestTip ? latestTip.index + 1 : 0,
      id: nextCode,
      category: target.record.category,
      title: target.record.title,
      district: target.record.district,
      custodianInitials: target.record.custodianInitials,
      summary: target.record.summary,
      previousBlockHash: latestTip ? latestTip.sealedBlockHash : GENESIS_PREV_HASH,
      fileSize: target.record.fileSize,
      fileDigest: target.record.fileDigest,
    });
    const updated: OfflineVaultItem = {
      ...target,
      record: { ...recomputed, chainIntegrityStatus: 'local_demo' },
      syncStatus: user ? 'pending_sync' : 'offline_only',
      conflictReason: undefined,
    };
    await putOfflineVaultItem(updated);
    setOfflineItems(await listOfflineVaultItems());
    setSyncMessage(`Reassigned and re-chained record as ${nextCode}. Click Sync pending to retry.`);
  };

  const handleDeleteOfflineItem = async (clientId: string) => {
    await deleteOfflineVaultItem(clientId);
    setOfflineItems(await listOfflineVaultItems());
  };

  const handleClearAllOffline = async () => {
    for (const item of offlineItems) await deleteOfflineVaultItem(item.clientId);
    setOfflineItems(await listOfflineVaultItems());
    setSyncMessage('All locally stored offline vault records were cleared from this device.');
  };

  const handleClearPrefill = useCallback(() => {
    setPrefill(null);
  }, []);

  const handleInspectProof = (recordId: string) => {
    setVerifierTab('ledger');
    setVerifierRecordId(recordId);
    setVerifierOpen(true);
  };

  const handleOpenExternalChecker = () => {
    setVerifierTab('external');
    setVerifierRecordId(records[0]?.id ?? null);
    setVerifierOpen(true);
  };

  const handleOpenPublicPreviewFromQr = (urlStr: string) => {
    try {
      const parsed = new URL(urlStr);
      const token = parsed.searchParams.get('verify');
      const local = parsed.searchParams.get('verify_local');
      setPublicVerifyToken(token);
      setPublicVerifyLocal(local);
      setDedicatedVerifyMode(false);
      setActiveView('verify');
      setTimeout(() => {
        document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    } catch {
      setActiveView('verify');
    }
  };

  const verifiedRecordsCount = checks.filter((c) => c.commitmentValid && c.linkValid).length;
  const pendingOfflineCount = offlineItems.filter((i) => i.syncStatus === 'pending_sync').length;
  const activeAttestationsCount = attestations.filter((a) => a.status !== 'revoked').length;
  const qrModalRecord = qrModalRecordId
    ? records.find((r) => r.id === qrModalRecordId) ?? null
    : null;

  const activeNavMeta =
    PORTAL_NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeView) ??
    PORTAL_NAV_GROUPS[0].items[0];

  const handleCopyMerkleRoot = async () => {
    if (!merkleRoot || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(merkleRoot);
      setCopiedRoot(true);
      setTimeout(() => setCopiedRoot(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleQuickVerifySubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = quickLookup.trim();
    if (!cleaned) {
      handleOpenExternalChecker();
      return;
    }
    const matchingRecord = records.find((r) => r.id.toLowerCase() === cleaned.toLowerCase());
    if (matchingRecord) {
      handleInspectProof(matchingRecord.id);
      return;
    }
    setPublicVerifyToken(cleaned);
    setPublicVerifyLocal(null);
    setActiveView('verify');
    document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const getBadgeCount = (id: WorkspaceView): number | null => {
    if (id === 'records') return records.length;
    if (id === 'timeline') return timelineEvents.length;
    if (id === 'offline') return pendingOfflineCount > 0 ? pendingOfflineCount : offlineItems.length;
    if (id === 'attestations') return activeAttestationsCount;
    return null;
  };

  return (
    <div id="top" className="flex min-h-screen flex-col bg-[#f8fafc] text-[#0f172a]">
      <Header
        activeView={activeView}
        lang={lang}
        onChangeLang={handleChangeLang}
        onNavigateView={handleNavigateView}
        onOpenSecurityInfo={() => handleOpenLegal('legal')}
        wallet={wallet}
        walletBusy={walletBusy}
        onConnectWallet={() => void handleConnectWallet()}
        onSwitchNetwork={() => void handleSwitchNetwork()}
      />

      {pendingAttestInvite && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guardian-invite-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/50 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md border border-[#0f172a]/20 bg-[#f8fafc] p-6 text-[#0f172a] shadow-2xl">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              Independent Guardian Verification
            </p>
            <h2
              id="guardian-invite-modal-title"
              className="mt-2 font-serif text-2xl font-normal text-[#0f172a]"
            >
              Confirm guardian acknowledgement
            </h2>

            {!user ? (
              <div className="mt-4 space-y-4">
                <p className="text-[13.5px] leading-relaxed text-[#475569]">
                  To prevent record owners from self-approving their own invitations, sign in with
                  a verified email account different from the record owner before acknowledging.
                </p>
                {inviteAckError && (
                  <p role="alert" className="font-mono text-[11px] text-[#b45309]">
                    {inviteAckError}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSignIn()}
                    className="bg-[#1d4ed8] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0f172a] cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissAttestInvite}
                    className="border border-[#0f172a]/25 px-4 py-2 text-[13px] text-[#475569] hover:text-[#0f172a] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <p className="text-[13px] leading-relaxed text-[#475569]">
                  Signed in as{' '}
                  <strong className="font-medium text-[#0f172a]">
                    {user.email ?? user.uid}
                  </strong>
                  . This account must be verified and different from the record owner.
                </p>
                {!user.emailVerified && (
                  <p role="alert" className="border border-[#b45309]/40 bg-[#b45309]/10 px-3 py-2 font-mono text-[11px] text-[#b45309]">
                    This account&apos;s email address is not verified. Verify your email or switch
                    to a verified Google account to continue.
                  </p>
                )}
                <div>
                  <label
                    htmlFor="guardian-invite-note"
                    className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]"
                  >
                    Acknowledgement note (optional)
                  </label>
                  <input
                    id="guardian-invite-note"
                    type="text"
                    maxLength={240}
                    value={inviteAckNote}
                    onChange={(e) => setInviteAckNote(e.target.value)}
                    placeholder="e.g. Reviewed and confirmed independently."
                    className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#ffffff] px-3 text-[13px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                  />
                </div>
                {inviteAckError && (
                  <p role="alert" className="font-mono text-[11px] text-[#b45309]">
                    {inviteAckError}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={inviteAckBusy || !user.emailVerified}
                    onClick={() => void handleConfirmAttestInvite()}
                    className="bg-[#1d4ed8] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0f172a] disabled:opacity-50 cursor-pointer"
                  >
                    {inviteAckBusy ? 'Submitting…' : 'Acknowledge as Guardian'}
                  </button>
                  <button
                    type="button"
                    disabled={inviteAckBusy}
                    onClick={() => void handleSignIn(undefined, true)}
                    className="border border-[#0f172a]/25 px-3 py-2 text-[12.5px] text-[#475569] hover:text-[#0f172a] cursor-pointer"
                  >
                    Switch account
                  </button>
                  <button
                    type="button"
                    disabled={inviteAckBusy}
                    onClick={handleDismissAttestInvite}
                    className="px-2 py-2 font-mono text-[11px] text-[#64748b] hover:text-[#0f172a] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {inviteAckStatus && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md border border-[#334155]/55 bg-[#f8fafc] px-4 py-3 text-[13px] text-[#0f172a] shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <p>{inviteAckStatus}</p>
            <button
              type="button"
              onClick={() => setInviteAckStatus(null)}
              className="font-mono text-[11px] text-[#1d4ed8] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {walletNotice && (
        <div
          role="alert"
          className="fixed bottom-5 left-5 z-50 max-w-md border border-[#b45309]/55 bg-[#f8fafc] px-4 py-3 text-[13px] text-[#0f172a] shadow-xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#b45309]">
                Wallet Connection
              </p>
              <p className="leading-relaxed text-[#334155]">{walletNotice}</p>
              {isInsideIframe() && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-mono text-[11px] text-[#1d4ed8] underline underline-offset-2"
                >
                  Open in new tab
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setWalletNotice(null)}
              className="font-mono text-[11px] text-[#1d4ed8] cursor-pointer shrink-0"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {dedicatedVerifyMode ? (
        <main className="flex-1">
          <Suspense fallback={<PanelFallback label="public verifier" />}>
            <PublicVerifyPage
              initialToken={publicVerifyToken}
              initialLocalPayload={publicVerifyLocal}
              lang={lang}
              onExitToWorkspace={() => {
                setDedicatedVerifyMode(false);
                if (typeof window !== 'undefined') {
                  window.history.replaceState({}, '', window.location.pathname);
                }
              }}
            />
          </Suspense>
        </main>
      ) : (
        <main className="flex-1">
          {/* Authoritative Civic Portal Hero */}
          <section className="border-b border-[#334155]/20 bg-[#f8fafc] py-12 lg:py-16">
            <div className="mx-auto max-w-[1360px] px-6 lg:px-10">
              <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
                {/* Left: Institutional Statement */}
                <div className="flex flex-col justify-between lg:col-span-7">
                  <div>
                    <p className="font-mono text-[11.5px] uppercase tracking-[0.14em] text-[#1d4ed8]">
                      {t.heroEyebrow}
                    </p>
                    <h1 className="mt-3 max-w-2xl font-serif text-[clamp(2.15rem,3.6vw,3.25rem)] font-normal leading-[1.08] tracking-[-0.025em] text-[#0f172a]">
                      {t.heroTitle}
                    </h1>
                    <p className="mt-4 max-w-xl text-[15.5px] leading-[1.65] text-[#334155]">
                      {t.heroSubtitle}
                    </p>

                    <div className="mt-7 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleStartGuestDemo}
                        className="inline-flex items-center gap-2 bg-[#1d4ed8] px-5 py-2.5 text-[14px] font-medium text-white transition-colors hover:bg-[#1e3a8a] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="h-4 w-4" aria-hidden="true" />
                        {t.heroOpenRegistry}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setForgeOpen((prev) => !prev);
                          setTimeout(() => {
                            document
                              .getElementById('forge-demo')
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }, 50);
                        }}
                        className="inline-flex items-center gap-2 border border-[#b45309] bg-[#b45309]/15 px-5 py-2.5 text-[14px] font-medium text-[#0f172a] transition-colors hover:bg-[#b45309] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        <ShieldAlert className="h-4 w-4 text-[#92400e]" aria-hidden="true" />
                        {t.heroForgeBtn}
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenExternalChecker}
                        className="inline-flex items-center gap-2 border border-[#334155]/35 px-5 py-2.5 text-[14px] font-medium text-[#334155] transition-colors hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer whitespace-nowrap"
                      >
                        <QrCode className="h-4 w-4" aria-hidden="true" />
                        {t.heroVerifyProof}
                      </button>
                    </div>
                  </div>

                  {/* Architecture Spec Strip */}
                  <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-[#334155]/20 pt-5 text-[12.5px] sm:grid-cols-4">
                    <div>
                      <dt className="text-[#1d4ed8]">Commitment</dt>
                      <dd className="mt-0.5 font-mono text-[#0f172a]">Salted SHA-256</dd>
                    </div>
                    <div>
                      <dt className="text-[#1d4ed8]">Merkle Spec</dt>
                      <dd className="mt-0.5 font-mono text-[#0f172a]">v2 (0x00 / 0x01)</dd>
                    </div>
                    <div>
                      <dt className="text-[#1d4ed8]">Vault Cipher</dt>
                      <dd className="mt-0.5 font-mono text-[#0f172a]">AES-256-GCM</dd>
                    </div>
                    <div>
                      <dt className="text-[#1d4ed8]">Offline Store</dt>
                      <dd className="mt-0.5 font-mono text-[#0f172a]">IndexedDB</dd>
                    </div>
                  </dl>
                </div>

                {/* Right: Live Registry Integrity & Instant Proof Lookup Panel */}
                <div className="flex flex-col justify-between border border-[#334155]/25 bg-[#ffffff] p-6 lg:col-span-5">
                  <div>
                    <div className="flex items-center justify-between border-b border-[#334155]/20 pb-3.5">
                      <h2 className="font-sans text-[13px] font-semibold tracking-[0.04em] text-[#0f172a]">
                        {t.livePanelTitle}
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${
                          allValid ? 'text-[#1d4ed8]' : 'text-[#92400e]'
                        }`}
                      >
                        {allValid ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {allValid ? t.chainValid : t.chainBroken}
                      </span>
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-4">
                      <div className="border-b border-[#334155]/15 pb-3">
                        <p className="text-[11.5px] text-[#1d4ed8]">{t.sealedRecordsLabel}</p>
                        <p className="mt-1 font-mono text-[24px] leading-none text-[#0f172a] tabular-nums">
                          {records.length}
                        </p>
                      </div>
                      <div className="border-b border-[#334155]/15 pb-3">
                        <p className="text-[11.5px] text-[#1d4ed8]">{t.verifiedEntriesLabel}</p>
                        <p className="mt-1 font-mono text-[24px] leading-none text-[#334155] tabular-nums">
                          {verifiedRecordsCount}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="flex items-center justify-between text-[11.5px] text-[#1d4ed8]">
                        <span>{t.latestRootLabel}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyMerkleRoot()}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
                        >
                          {copiedRoot ? (
                            <>
                              <Check className="h-3 w-3" aria-hidden="true" />
                              {t.copiedLabel}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              {t.copyLabel}
                            </>
                          )}
                        </button>
                      </div>
                      <p className="mt-1.5 truncate border border-[#334155]/20 bg-[#f8fafc] px-3 py-2 font-mono text-[12px] text-[#334155] tabular-nums">
                        {merkleRoot || 'Computing root…'}
                      </p>
                    </div>
                  </div>

                  {/* Instant Proof Lookup Form */}
                  <form
                    onSubmit={handleQuickVerifySubmit}
                    className="mt-6 border-t border-[#334155]/20 pt-5"
                  >
                    <label
                      htmlFor="hero-proof-lookup"
                      className="block text-[12.5px] font-medium text-[#0f172a]"
                    >
                      {t.lookupLabel}
                    </label>
                    <p className="mt-0.5 text-[12px] text-[#334155]">{t.lookupHint}</p>
                    <div className="mt-3 flex gap-2">
                      <div className="relative flex-1">
                        <Search
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#1d4ed8]"
                          aria-hidden="true"
                        />
                        <input
                          id="hero-proof-lookup"
                          type="text"
                          value={quickLookup}
                          onChange={(e) => setQuickLookup(e.target.value)}
                          placeholder="AMN-0001 or token…"
                          className="h-10 w-full border border-[#334155]/30 bg-[#f8fafc] pl-9 pr-3 font-mono text-[12.5px] text-[#0f172a] placeholder:text-[#1d4ed8]/55 focus:border-[#0f172a] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        className="h-10 shrink-0 bg-[#1d4ed8] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#1e3a8a] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        {t.lookupCheck}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </section>

          {/* Interactive "Try to forge it" Tamper Simulator */}
          {forgeOpen && (
            <Suspense fallback={<PanelFallback label="tamper demo" />}>
              <ForgeDemoPanel t={t} onClose={() => setForgeOpen(false)} />
            </Suspense>
          )}

          {/* 3-Step Fictional Weaver Story Strip */}
          <section className="border-b border-[#334155]/20 bg-[#ffffff] py-8">
            <div className="mx-auto max-w-[1360px] px-6 lg:px-10">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-5">
                <h2 className="font-serif text-[21px] font-normal text-[#0f172a]">
                  {t.storyHeading}
                </h2>
                <span className="border border-[#334155]/35 px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#1d4ed8]">
                  {t.storyBadge}
                </span>
              </div>
              <div className="grid grid-cols-1 divide-y divide-[#1d4ed8]/15 md:grid-cols-3 md:divide-x md:divide-y-0">
                {t.storySteps.map((step) => (
                  <div
                    key={step.num}
                    className="py-4 md:px-6 md:py-2 md:first:pl-0 md:last:pr-0"
                  >
                    <p className="font-mono text-[11px] font-semibold text-[#1d4ed8] tabular-nums">
                      STEP {step.num}
                    </p>
                    <h3 className="mt-1 font-serif text-[18px] font-normal text-[#0f172a]">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-[13.5px] leading-[1.55] text-[#334155]">
                      {step.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Civic Registry Service Directory */}
          <section className="border-b border-[#0f172a]/12 bg-[#f8fafc]">
            <div className="mx-auto max-w-[1360px] px-6 lg:px-10">
              <div className="grid grid-cols-1 divide-y divide-[#0f172a]/12 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
                {REGISTRY_SERVICES.map((svc) => (
                  <button
                    key={svc.view}
                    type="button"
                    onClick={() => handleNavigateView(svc.view)}
                    className="group flex h-full flex-col justify-between px-0 py-6 text-left transition-colors hover:bg-[#ffffff]/60 sm:px-5 lg:py-7 lg:first:pl-0 lg:last:pr-0 cursor-pointer"
                  >
                    <div>
                      <p className="font-mono text-[11px] text-[#1d4ed8] tabular-nums">{svc.num}</p>
                      <h2 className="mt-1.5 font-serif text-[19px] font-normal text-[#0f172a]">
                        {svc.title}
                      </h2>
                      <p className="mt-2 text-[13px] leading-[1.55] text-[#475569]">
                        {svc.detail}
                      </p>
                    </div>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#1d4ed8] group-hover:text-[#0f172a]">
                      {svc.action}
                      <ArrowRight
                        className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Institutional Sidebar + Active Module Portal */}
          <div id="workspace" className="scroll-mt-24 bg-[#f8fafc]">
            <div className="mx-auto flex max-w-[1360px] flex-col lg:flex-row">
              {/* Desktop Grouped Sidebar Navigation */}
              <aside
                aria-label="Registry modules"
                className="hidden w-64 shrink-0 border-r border-[#0f172a]/12 bg-[#ffffff] px-4 py-8 lg:block"
              >
                <div className="sticky top-28 space-y-7">
                  {PORTAL_NAV_GROUPS.map((group) => (
                    <div key={group.heading}>
                      <p className="px-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#64748b]">
                        {group.heading}
                      </p>
                      <nav className="mt-2 space-y-0.5">
                        {group.items.map((item) => {
                          const selected = activeView === item.id;
                          const count = getBadgeCount(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setActiveView(item.id)}
                              className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[13.5px] transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#f1f5f9] font-medium text-[#0f172a]'
                                  : 'text-[#475569] hover:bg-[#ffffff] hover:text-[#0f172a]'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 truncate">
                                <span className={selected ? 'text-[#1d4ed8]' : 'text-[#64748b]'}>
                                  <SidebarIcon id={item.id} />
                                </span>
                                <span className="truncate">{item.label}</span>
                              </span>
                              {count !== null && (
                                <span className="font-mono text-[11px] text-[#64748b] tabular-nums">
                                  {count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </nav>
                    </div>
                  ))}

                  {/* Session Summary */}
                  <div className="border-t border-[#0f172a]/12 px-3 pt-5 text-[12px]">
                    <p className="text-[#64748b]">Active session</p>
                    <p className="mt-1 truncate font-medium text-[#0f172a]">
                      {user?.email ? user.email : 'Guest Demo Mode'}
                    </p>
                    <p className="mt-0.5 text-[#475569]">
                      {user ? 'Cloud-synced workspace' : 'Stored locally in browser'}
                    </p>
                  </div>
                </div>
              </aside>

              {/* Mobile / Tablet Horizontal Module Switcher */}
              <div className="border-b border-[#0f172a]/12 bg-[#ffffff] lg:hidden">
                <div className="flex items-center gap-1 overflow-x-auto px-6 py-2.5">
                  {PORTAL_NAV_GROUPS.flatMap((g) => g.items).map((item) => {
                    const selected = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveView(item.id)}
                        className={`px-3 py-1.5 text-[13px] whitespace-nowrap shrink-0 cursor-pointer ${
                          selected
                            ? 'bg-[#f1f5f9] font-medium text-[#1d4ed8]'
                            : 'text-[#475569] hover:text-[#0f172a]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Content Viewport */}
              <div className="min-w-0 flex-1">
                {/* Breadcrumb & Module Title Header */}
                <div className="border-b border-[#0f172a]/12 bg-[#ffffff] px-6 py-5 lg:px-10">
                  <p className="text-[12px] text-[#64748b]">
                    Amaanat Registry <span aria-hidden="true">/</span>{' '}
                    <span className="text-[#475569]">{activeNavMeta.label}</span>
                  </p>
                  <h2 className="mt-1 font-serif text-[26px] font-normal tracking-[-0.015em] text-[#0f172a]">
                    {activeNavMeta.label}
                  </h2>
                  <p className="mt-1 max-w-2xl text-[13.5px] text-[#475569]">
                    {activeNavMeta.description}
                  </p>
                </div>

                {/* Active Working Module */}
                <div>
                  {activeView === 'records' && (
                    <Suspense fallback={<PanelFallback label="records vault" />}>
                      <SealVault
                        records={records}
                        checks={checks}
                        merkleRoot={merkleRoot}
                        allValid={allValid}
                        prefill={prefill}
                        userEmail={user?.email ?? null}
                        guestMode={guestMode}
                        lang={lang}
                        authNotice={authNotice}
                        wallet={wallet}
                        onConnectWallet={() => void handleConnectWallet()}
                        onStartGuestDemo={handleStartGuestDemo}
                        onSignIn={handleSignIn}
                        onSignOut={handleSignOut}
                        onDeleteAllData={handleDeleteAllData}
                        onOpenLegal={handleOpenLegal}
                        onOpenDeploy={() => setDeployOpen(true)}
                        deploymentVersion={deploymentVersion}
                        onClearPrefill={handleClearPrefill}
                        onSealRecord={handleSealRecord}
                        onDeleteRecord={handleDeleteRecord}
                        onTamperRecord={handleTamperRecord}
                        onRestoreRecord={handleRestoreRecord}
                        onResetLedger={handleResetLedger}
                        onInspectProof={handleInspectProof}
                        onGenerateQr={(recordId) => setQrModalRecordId(recordId)}
                      />
                    </Suspense>
                  )}

                  {activeView === 'verify' && (
                    <Suspense fallback={<PanelFallback label="proof checker" />}>
                      <PublicVerifyPage
                        initialToken={publicVerifyToken}
                        initialLocalPayload={publicVerifyLocal}
                        lang={lang}
                      />
                    </Suspense>
                  )}

                  {activeView === 'timeline' && (
                    <Suspense fallback={<PanelFallback label="audit timeline" />}>
                      <TrustTimeline
                        records={records}
                        events={timelineEvents}
                        isSignedIn={Boolean(user)}
                        loading={timelineLoading}
                        onRefresh={() => void fetchServerTimeline()}
                      />
                    </Suspense>
                  )}

                  {activeView === 'offline' && (
                    <Suspense fallback={<PanelFallback label="offline vault" />}>
                      <OfflineVaultPanel
                        items={offlineItems}
                        isOnline={isOnline}
                        simulateOffline={simulateOffline}
                        isSignedIn={Boolean(user)}
                        syncing={syncingOffline}
                        syncMessage={syncMessage}
                        onToggleSimulateOffline={setSimulateOffline}
                        onPrepareOfflineRecord={handlePrepareOfflineRecord}
                        onSyncPending={handleSyncOfflineVault}
                        onResolveConflictReassign={handleResolveOfflineConflict}
                        onDeleteOfflineItem={handleDeleteOfflineItem}
                        onClearAllLocal={handleClearAllOffline}
                      />
                    </Suspense>
                  )}

                  {activeView === 'attestations' && (
                    <Suspense fallback={<PanelFallback label="guardians and recovery" />}>
                      <GuardianAttestations
                        records={records}
                        attestations={attestations}
                        isSignedIn={Boolean(user)}
                        busy={attestationBusy}
                        error={attestationError}
                        onCreateAttestation={handleCreateAttestation}
                        onAcknowledge={handleAcknowledgeAttestation}
                        onRevoke={handleRevokeAttestation}
                      />
                      <GuardianRecovery />
                    </Suspense>
                  )}

                  {activeView === 'relief' && (
                    <Suspense fallback={<PanelFallback label="relief escrow" />}>
                      <ReliefEscrow
                        wallet={wallet}
                        deploymentVersion={deploymentVersion}
                        onConnectWallet={() => void handleConnectWallet()}
                        onOpenDeploy={() => setDeployOpen(true)}
                      />
                    </Suspense>
                  )}

                  {activeView === 'settings' && (
                    <Suspense fallback={<PanelFallback label="settings and security" />}>
                      <SettingsPanel
                        userEmail={user?.email ?? null}
                        wallet={wallet}
                        offlineCount={offlineItems.length}
                        deploymentVersion={deploymentVersion}
                        onSignIn={() => void handleSignIn()}
                        onSignOut={() => void handleSignOut()}
                        onDeleteAllData={handleDeleteAllData}
                        onClearOfflineVault={handleClearAllOffline}
                        onOpenDeploy={() => setDeployOpen(true)}
                        onDeploymentUpdated={() => setDeploymentVersion((v) => v + 1)}
                        onOpenLegal={handleOpenLegal}
                      />
                      <SecurityMonitor userEmail={user?.email ?? null} />
                    </Suspense>
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      <Footer
        deploymentVersion={deploymentVersion}
        onNavigateView={handleNavigateView}
        onOpenVerifier={() => {
          setVerifierRecordId(records[0]?.id ?? null);
          setVerifierOpen(true);
        }}
        onOpenLegal={handleOpenLegal}
        onOpenDeploy={() => setDeployOpen(true)}
      />

      {verifierOpen && (
        <Suspense fallback={null}>
          <ProofVerifier
            open={verifierOpen}
            records={records}
            initialRecordId={verifierRecordId}
            initialTab={verifierTab}
            onClose={() => setVerifierOpen(false)}
          />
        </Suspense>
      )}

      {Boolean(qrModalRecord) && (
        <Suspense fallback={null}>
          <QrProofModal
            open={Boolean(qrModalRecord)}
            record={qrModalRecord}
            allRecords={records}
            isSignedIn={Boolean(user)}
            onProofGenerated={(recordCode, tokenPreview, mode) => {
              if (user) {
                void fetchServerTimeline();
              } else {
                appendLocalTimeline({
                  recordCode,
                  eventType: 'proof_generated',
                  status: 'recorded',
                  actorRole: 'Guest Demo Browser',
                  source: mode === 'server' ? 'verified' : 'simulated',
                  detail: `Public QR proof generated (${tokenPreview}; zero raw record text included).`,
                });
              }
            }}
            onOpenPublicPreview={handleOpenPublicPreviewFromQr}
            onClose={() => setQrModalRecordId(null)}
          />
        </Suspense>
      )}

      {legalOpen && (
        <Suspense fallback={null}>
          <LegalPagesModal
            open={legalOpen}
            activeTab={legalTab}
            onTabChange={setLegalTab}
            onClose={() => setLegalOpen(false)}
          />
        </Suspense>
      )}

      {deployOpen && (
        <Suspense fallback={null}>
          <DeployPanelModal
            open={deployOpen}
            wallet={wallet}
            onConnectWallet={handleConnectWallet}
            onDeploymentUpdated={() => setDeploymentVersion((v) => v + 1)}
            onClose={() => setDeployOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

