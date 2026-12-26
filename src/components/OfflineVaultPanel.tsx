import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  HardDrive,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { RecordCategory } from '../lib/crypto';
import type { OfflineVaultItem } from '../lib/platform-types';
import { ALLOWED_CATEGORIES, validateNewRecordFields } from '../lib/validation';

interface OfflineVaultPanelProps {
  items: OfflineVaultItem[];
  isOnline: boolean;
  simulateOffline: boolean;
  isSignedIn: boolean;
  syncing: boolean;
  syncMessage: string | null;
  onToggleSimulateOffline: (next: boolean) => void;
  onPrepareOfflineRecord: (input: {
    category: RecordCategory;
    title: string;
    district: string;
    custodianInitials: string;
    summary: string;
  }) => Promise<void>;
  onSyncPending: () => Promise<void>;
  onResolveConflictReassign: (clientId: string) => Promise<void>;
  onDeleteOfflineItem: (clientId: string) => Promise<void>;
  onClearAllLocal: () => Promise<void>;
}

export function OfflineVaultPanel({
  items,
  isOnline,
  simulateOffline,
  isSignedIn,
  syncing,
  syncMessage,
  onToggleSimulateOffline,
  onPrepareOfflineRecord,
  onSyncPending,
  onResolveConflictReassign,
  onDeleteOfflineItem,
  onClearAllLocal,
}: OfflineVaultPanelProps) {
  const effectiveOnline = isOnline && !simulateOffline;
  const [category, setCategory] = useState<RecordCategory>('Sample Household Record');
  const [title, setTitle] = useState('');
  const [district, setDistrict] = useState('');
  const [initials, setInitials] = useState('FM');
  const [summary, setSummary] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preparing, setPreparing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const pendingCount = items.filter((i) => i.syncStatus === 'pending_sync').length;
  const conflictCount = items.filter((i) => i.syncStatus === 'conflict').length;
  const syncedCount = items.filter((i) => i.syncStatus === 'synchronised').length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateNewRecordFields({
      category,
      title,
      district,
      custodianInitials: initials,
      summary,
    });
    if (!check.ok || !check.data) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setPreparing(true);
    try {
      await onPrepareOfflineRecord({
        category: check.data.category,
        title: check.data.title,
        district: check.data.district,
        custodianInitials: check.data.custodianInitials,
        summary: check.data.summary,
      });
      setTitle('');
      setDistrict('');
      setSummary('');
    } finally {
      setPreparing(false);
    }
  };

  return (
    <section
      id="offline-vault"
      className="border-t border-[#0f172a]/12 bg-[#f8fafc] py-20 text-[#0f172a] lg:py-28"
    >
      <div className="mx-auto max-w-[1400px] px-6 lg:px-12">
        <div className="grid grid-cols-1 items-end gap-8 border-b border-[#0f172a]/12 pb-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              Offline Proof Vault · IndexedDB Local-First Workflow
            </p>
            <h2 className="mt-3 font-serif text-[clamp(36px,4.8vw,64px)] font-normal leading-[0.98] tracking-[-0.03em]">
              Seal commitments <em className="text-[#1d4ed8]">without</em> a signal.
            </h2>
            <p className="mt-3 max-w-2xl text-[14.5px] leading-relaxed text-[#475569]">
              Prepare records and compute salted SHA-256 commitments locally inside IndexedDB when
              connectivity drops. Queue idempotent syncs when signed in, detect version conflicts,
              and clear local device storage safely.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:col-span-5 lg:justify-end">
            <div className="inline-flex items-center gap-2 border border-[#0f172a]/18 bg-[#ffffff] px-3 py-2 font-mono text-[11px]">
              {effectiveOnline ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-[#1d4ed8]" aria-hidden="true" />
                  <span className="text-[#1d4ed8]">Connectivity: Online</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-[#b45309]" aria-hidden="true" />
                  <span className="text-[#b45309]">
                    Connectivity: {simulateOffline ? 'Simulated Offline' : 'Offline'}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => onToggleSimulateOffline(!simulateOffline)}
              className="h-9 border border-[#0f172a]/22 px-3 font-mono text-[11px] text-[#475569] hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
            >
              {simulateOffline ? 'Exit offline test' : 'Test offline mode'}
            </button>

            <button
              type="button"
              disabled={!effectiveOnline || !isSignedIn || syncing || pendingCount === 0}
              onClick={() => void onSyncPending()}
              className="inline-flex h-9 items-center gap-1.5 bg-[#1d4ed8] px-3.5 text-[12px] font-medium text-white hover:bg-[#0f172a] disabled:opacity-45 cursor-pointer"
            >
              <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
              {syncing ? 'Syncing…' : `Sync pending (${pendingCount})`}
            </button>
          </div>
        </div>

        {/* Honesty Banner */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border border-[#0f172a]/14 bg-[#ffffff] px-4 py-3 text-[12.5px] text-[#475569]">
          <p>
            <strong className="font-medium text-[#0f172a]">Offline anchoring rule:</strong> Records
            prepared offline are hashed locally and stored on this device only. They are{' '}
            <span className="text-[#b45309]">not anchored on-chain</span> while offline. No server
            encryption keys are ever stored in browser storage.
          </p>
          <div className="flex items-center gap-4 font-mono text-[11px] tabular-nums">
            <span className="text-[#b45309]">{pendingCount} pending</span>
            <span className="text-[#1d4ed8]">{syncedCount} synced</span>
            {conflictCount > 0 && <span className="text-[#b45309]">{conflictCount} conflict</span>}
          </div>
        </div>

        {syncMessage && (
          <p role="status" className="mt-4 font-mono text-[11.5px] text-[#1d4ed8]">
            {syncMessage}
          </p>
        )}

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left: Offline Preparation Form */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4 border border-[#0f172a]/14 bg-[#ffffff] p-6 lg:col-span-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-2xl font-normal text-[#0f172a]">
                Prepare local commitment
              </h3>
              <HardDrive className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
            </div>
            <p className="text-[12.5px] text-[#64748b]">
              {isSignedIn
                ? 'Hashes immediately in-browser and queues for idempotent cloud sync.'
                : 'Guest Demo Mode: stays 100% on this device in IndexedDB with zero server writes.'}
            </p>

            <div>
              <label htmlFor="off-cat" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                Category
              </label>
              <select
                id="off-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as RecordCategory)}
                className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#f8fafc] px-3 text-[13px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
              >
                {ALLOWED_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="off-title" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                Record Title
              </label>
              <input
                id="off-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Science Lab Equipment Count — Term 2"
                className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#f8fafc] px-3 text-[13.5px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
              />
              {errors.title && <p className="mt-1 font-mono text-[11px] text-[#b45309]">{errors.title}</p>}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label htmlFor="off-district" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Location / District
                </label>
                <input
                  id="off-district"
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  placeholder="e.g. Demo District B"
                  className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#f8fafc] px-3 text-[13px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                />
                {errors.district && <p className="mt-1 font-mono text-[11px] text-[#b45309]">{errors.district}</p>}
              </div>
              <div>
                <label htmlFor="off-init" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Initials
                </label>
                <input
                  id="off-init"
                  type="text"
                  maxLength={4}
                  value={initials}
                  onChange={(e) => setInitials(e.target.value.toUpperCase())}
                  className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#f8fafc] px-3 font-mono text-[13px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="off-summary" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                Record Details
              </label>
              <textarea
                id="off-summary"
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Describe the record to hash locally with a fresh 128-bit salt…"
                className="mt-1.5 w-full border border-[#0f172a]/20 bg-[#f8fafc] p-3 text-[13px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
              />
              {errors.summary && <p className="mt-1 font-mono text-[11px] text-[#b45309]">{errors.summary}</p>}
            </div>

            <button
              type="submit"
              disabled={preparing}
              className="inline-flex h-10 w-full items-center justify-center gap-2 bg-[#1d4ed8] px-4 text-[13px] font-medium text-white hover:bg-[#0f172a] disabled:opacity-50 cursor-pointer"
            >
              <CloudOff className="h-4 w-4" aria-hidden="true" />
              {preparing ? 'Hashing locally…' : 'Hash & Save to Offline Vault'}
            </button>
          </form>

          {/* Right: Device Vault Queue */}
          <div className="flex flex-col justify-between lg:col-span-7">
            {items.length === 0 ? (
              <div className="flex min-h-[300px] flex-col items-center justify-center border border-[#0f172a]/12 bg-[#ffffff]/50 p-8 text-center">
                <HardDrive className="h-6 w-6 text-[#64748b]" aria-hidden="true" />
                <p className="mt-3 font-serif text-xl text-[#0f172a]">
                  Offline device vault is empty
                </p>
                <p className="mt-1 max-w-md text-[13px] text-[#64748b]">
                  Toggle &ldquo;Test offline mode&rdquo; or prepare a local record on the left to
                  generate a salted SHA-256 commitment without needing server connectivity.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#0f172a]/12 border border-[#0f172a]/14 bg-[#ffffff]">
                {items.map((item) => {
                  const isSynced = item.syncStatus === 'synchronised';
                  const isConflict = item.syncStatus === 'conflict';
                  const isPending = item.syncStatus === 'pending_sync';

                  return (
                    <div key={item.clientId} className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11.5px] text-[#1d4ed8] tabular-nums">
                              {item.record.id}
                            </span>
                            <p className="text-[15px] font-medium text-[#0f172a]">
                              {item.record.title}
                            </p>
                          </div>
                          <p className="mt-1 text-[13px] text-[#475569]">{item.record.summary}</p>
                          <p className="mt-2 font-mono text-[11px] text-[#64748b] tabular-nums">
                            SHA-256: <span className="text-[#0f172a]">{item.record.commitmentHash.slice(0, 22)}…</span> ·
                            Prepared {new Date(item.preparedAt).toLocaleString('en-IN')} ·{' '}
                            <span className="text-[#b45309]">Not anchored on-chain</span>
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-2">
                          <span className="font-mono text-[11px] uppercase tracking-[0.08em]">
                            {isSynced && (
                              <span className="inline-flex items-center gap-1 text-[#1d4ed8]">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Synchronised
                              </span>
                            )}
                            {isPending && (
                              <span className="inline-flex items-center gap-1 text-[#b45309]">
                                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                Pending sync
                              </span>
                            )}
                            {item.syncStatus === 'offline_only' && (
                              <span className="inline-flex items-center gap-1 text-[#475569]">
                                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                                Offline (local only)
                              </span>
                            )}
                            {isConflict && (
                              <span className="inline-flex items-center gap-1 text-[#b45309]">
                                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                Version conflict
                              </span>
                            )}
                          </span>

                          <div className="flex items-center gap-2">
                            {isConflict && (
                              <button
                                type="button"
                                onClick={() => void onResolveConflictReassign(item.clientId)}
                                className="border border-[#1d4ed8]/55 px-2.5 py-1 font-mono text-[10.5px] text-[#1d4ed8] hover:bg-[#1d4ed8] hover:text-white cursor-pointer"
                              >
                                Assign next ID & retry
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void onDeleteOfflineItem(item.clientId)}
                              aria-label={`Remove ${item.record.id} from local vault`}
                              className="inline-flex h-7 w-7 items-center justify-center border border-[#0f172a]/15 text-[#64748b] hover:border-[#b45309] hover:text-[#b45309] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {isConflict && item.conflictReason && (
                        <p className="mt-2.5 border-t border-[#b45309]/25 pt-2 font-mono text-[11px] text-[#b45309]">
                          Conflict: {item.conflictReason}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Safe Clear Local Data Control */}
            {items.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#0f172a]/12 pt-4">
                <p className="font-mono text-[11px] text-[#64748b]">
                  Stored locally in browser IndexedDB ({items.length} record{items.length === 1 ? '' : 's'}).
                </p>
                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#b45309] hover:underline cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear locally stored vault
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-[#b45309]">Erase all local offline records?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClear(false);
                        void onClearAllLocal();
                      }}
                      className="bg-[#b45309] px-2.5 py-1 font-mono text-[11px] font-medium text-white cursor-pointer"
                    >
                      Confirm clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="border border-[#0f172a]/25 px-2.5 py-1 font-mono text-[11px] text-[#475569] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

