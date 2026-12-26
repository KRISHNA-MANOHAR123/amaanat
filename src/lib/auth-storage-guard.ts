/**
 * Client-side privacy guards preventing signed-in private records from ever
 * leaking into browser `localStorage` across sign-out, token revocation, or
 * async init/evaluation effect races.
 */

export const STORAGE_KEY = 'amaanat_witness_ledger_v1';
export const LOCAL_TIMELINE_KEY = 'amaanat_guest_timeline_v1';
export const LOCAL_ATTESTATIONS_KEY = 'amaanat_guest_attestations_v1';

export const GUEST_STORAGE_KEYS = [
  STORAGE_KEY,
  LOCAL_TIMELINE_KEY,
  LOCAL_ATTESTATIONS_KEY,
] as const;

export interface MinimalStorage {
  removeItem: (key: string) => void;
}

export function clearGuestLocalStorage(storage?: MinimalStorage | null): void {
  if (!storage) return;
  for (const key of GUEST_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage access errors in restricted browsing modes
    }
  }
}

export function shouldPersistGuestRecords(opts: {
  cancelled: boolean;
  hasSignedInUser: boolean;
  recordsOwner: 'guest' | string;
}): boolean {
  return !opts.cancelled && !opts.hasSignedInUser && opts.recordsOwner === 'guest';
}

export function shouldApplyGuestInit(opts: {
  active: boolean;
  activeUid: string | null;
}): boolean {
  return opts.active && opts.activeUid === null;
}

export async function executeSignOutSafely(opts: {
  clearSessionCookie: () => Promise<void>;
  logOut: () => Promise<void>;
  storage?: MinimalStorage | null;
  onClearPrivateState: () => void;
  onLoadGuestGenesis: () => Promise<void>;
}): Promise<void> {
  // Wipe in-memory private state and localStorage immediately before async network calls
  opts.onClearPrivateState();
  clearGuestLocalStorage(opts.storage);

  try {
    try {
      await opts.clearSessionCookie();
    } catch {
      // Proceed to Firebase sign-out and local cleanup even if offline
    }
    try {
      await opts.logOut();
    } catch {
      // Proceed to local cleanup even if Firebase sign-out throws
    }
  } finally {
    opts.onClearPrivateState();
    clearGuestLocalStorage(opts.storage);
    await opts.onLoadGuestGenesis();
  }
}

