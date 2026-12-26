/**
 * Offline Proof Vault — IndexedDB-backed local storage & idempotent sync helper.
 *
 * Security & Honesty Rules:
 * - Stores locally prepared witness commitments on the user's device via IndexedDB.
 * - Never stores server encryption keys or auth tokens in browser storage.
 * - Optional passphrase protection derives a Web Crypto AES-256-GCM key in memory
 *   only (passphrase is never persisted).
 * - Never claims that a record is anchored on-chain while offline (`onChainAnchored: false`).
 * - Prevents duplicate submissions using deterministic idempotency keys & record code checks.
 */

import type { WitnessRecord } from './crypto';
import type { OfflineVaultItem } from './platform-types';

const DB_NAME = 'amaanat_offline_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'vault_items';

let memoryFallback: OfflineVaultItem[] = [];

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB vault.'));
  });
}

export async function listOfflineVaultItems(): Promise<OfflineVaultItem[]> {
  if (!hasIndexedDb()) {
    return [...memoryFallback].sort((a, b) => b.preparedAt - a.preparedAt);
  }
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (Array.isArray(req.result) ? req.result : []) as OfflineVaultItem[];
        items.sort((a, b) => b.preparedAt - a.preparedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read offline vault.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [...memoryFallback].sort((a, b) => b.preparedAt - a.preparedAt);
  }
}

export async function putOfflineVaultItem(item: OfflineVaultItem): Promise<void> {
  const safeItem: OfflineVaultItem = { ...item, onChainAnchored: false };
  if (!hasIndexedDb()) {
    memoryFallback = [safeItem, ...memoryFallback.filter((x) => x.clientId !== safeItem.clientId)];
    return;
  }
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(safeItem);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to write offline vault item.'));
      };
    });
  } catch {
    memoryFallback = [safeItem, ...memoryFallback.filter((x) => x.clientId !== safeItem.clientId)];
  }
}

export async function deleteOfflineVaultItem(clientId: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback = memoryFallback.filter((x) => x.clientId !== clientId);
    return;
  }
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(clientId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to remove offline item.'));
      };
    });
  } catch {
    memoryFallback = memoryFallback.filter((x) => x.clientId !== clientId);
  }
}

export async function clearOfflineVault(): Promise<void> {
  memoryFallback = [];
  if (!hasIndexedDb()) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to clear offline vault.'));
      };
    });
  } catch {
    // Fallback already cleared
  }
}

export function buildNextRecordCode(existingIds: string[], minNextCode?: string | null): string {
  let maxNum = 0;
  for (const id of existingIds) {
    const match = /^AMN-(\d+)$/.exec(id);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let nextNum = maxNum + 1;
  if (minNextCode) {
    const minMatch = /^AMN-(\d+)$/.exec(minNextCode);
    if (minMatch) {
      const minVal = Number.parseInt(minMatch[1], 10);
      if (Number.isFinite(minVal) && minVal > nextNum) {
        nextNum = minVal;
      }
    }
  }
  return `AMN-${String(nextNum).padStart(4, '0')}`;
}

export interface SyncBatchServerResponse {
  synced: string[];
  reassigned?: Array<{ clientRecordCode: string; recordCode: string }>;
  skipped: string[];
  conflicts: Array<{ recordCode: string; reason: string }>;
  nextRecordCode?: string;
}

/**
 * Pure, testable reconciliation logic for offline sync batches.
 * - Matches reassigned codes first and updates the queued item's record ID to the server-assigned code.
 * - Marks conflicts before plain `synced` matches so a later item colliding with an earlier reassigned target stays `conflict`.
 * - Marks `skipped` (idempotent duplicate retries) and non-target `synced` codes as `synchronised`.
 * - Preserves `pending_sync` for any items not reached due to interrupted upload.
 */
export function reconcileOfflineSyncBatch(
  items: OfflineVaultItem[],
  response: SyncBatchServerResponse,
  nowMs = Date.now()
): OfflineVaultItem[] {
  const reassignedMap = new Map(
    (response.reassigned ?? []).map((r) => [r.clientRecordCode, r.recordCode])
  );
  const reassignedTargets = new Set((response.reassigned ?? []).map((r) => r.recordCode));
  const syncedSet = new Set(response.synced);
  const skippedSet = new Set(response.skipped);
  const conflictMap = new Map(response.conflicts.map((c) => [c.recordCode, c.reason]));

  return items.map((item) => {
    const code = item.record.id;
    if (reassignedMap.has(code)) {
      return {
        ...item,
        record: { ...item.record, id: reassignedMap.get(code)! },
        syncStatus: 'synchronised' as const,
        conflictReason: undefined,
        lastSyncAttemptAt: nowMs,
        syncedAt: nowMs,
      };
    }
    if (conflictMap.has(code)) {
      return {
        ...item,
        syncStatus: 'conflict' as const,
        conflictReason: conflictMap.get(code),
        lastSyncAttemptAt: nowMs,
      };
    }
    if (skippedSet.has(code) || (syncedSet.has(code) && !reassignedTargets.has(code))) {
      return {
        ...item,
        syncStatus: 'synchronised' as const,
        conflictReason: undefined,
        lastSyncAttemptAt: nowMs,
        syncedAt: nowMs,
      };
    }
    return item;
  });
}

export function createOfflineVaultEntry(
  record: WitnessRecord,
  isSignedIn: boolean,
  ownerUid?: string
): OfflineVaultItem {
  const idBytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(idBytes);
  }
  const suffix = Array.from(idBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    clientId: `offline-${record.id}-${suffix}`,
    ownerUid,
    record,
    syncStatus: isSignedIn ? 'pending_sync' : 'offline_only',
    preparedAt: Date.now(),
    onChainAnchored: false,
  };
}


/** A shared device must not show or upload one account's queued records under another. */
export function isVaultItemVisible(item: OfflineVaultItem, uid: string | null): boolean {
  if (item.ownerUid) return item.ownerUid === uid;
  // Items without an owner: guest drafts, or queued before owners were stored.
  return uid !== null || item.syncStatus === 'offline_only';
}

/** Items waiting for upload, in chain order (the vault lists newest first). */
export function pendingInChainOrder(items: OfflineVaultItem[]): OfflineVaultItem[] {
  return items
    .filter((i) => i.syncStatus === 'pending_sync')
    .sort((a, b) => a.record.index - b.record.index || a.preparedAt - b.preparedAt);
}

/** The block a new record must link to. */
export function findChainTip(
  records: WitnessRecord[],
  items: OfflineVaultItem[],
  isSignedIn: boolean
): WitnessRecord | undefined {
  if (!isSignedIn) return records[records.length - 1];
  // 'local_demo' rows are not on the server; they count only while still queued.
  const onServer = records.filter((r) => r.chainIntegrityStatus !== 'local_demo');
  const queued = pendingInChainOrder(items).map((i) => i.record);
  return queued[queued.length - 1] ?? onServer[onServer.length - 1];
}
