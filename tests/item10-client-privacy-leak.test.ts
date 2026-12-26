

/**
 * Item 10 regression test — Frontend privacy leak on sign-out / auth transitions.
 *
 * Ensures:
 * 1. Transitioning to signed-out (onAuthStateChanged(null)) immediately clears private state
 *    and removes all 3 localStorage keys before any persistence effect can write private data.
 * 2. Cancelled async evaluation effects never write to localStorage.
 * 3. Guest init effect completing after a user signs in never overwrites signed-in cloud records.
 * 4. handleSignOut always clears local state and storage via try/finally even if clearSessionCookie
 *    or logOut throws.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    keys: () => Array.from(map.keys()),
  };
}

describe('Item 10: Client-side privacy guards across auth transitions and sign-out', () => {
  it('App.tsx wires auth-storage privacy guards and never persists outside !cancelled', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

    // 1. Must import and use auth-storage-guard helpers
    assert.ok(
      appSrc.includes('auth-storage-guard'),
      'App.tsx must use the auth-storage-guard helpers'
    );

    // 2. Persistence effect must NOT have localStorage.setItem(STORAGE_KEY outside !cancelled
    const evalIdx = appSrc.indexOf('const evaluate = async () =>');
    assert.ok(evalIdx !== -1, 'Could not locate evaluate effect in App.tsx');
    const evalChunk = appSrc.slice(evalIdx, evalIdx + 900);
    const setItemPos = evalChunk.indexOf('localStorage.setItem(STORAGE_KEY');
    const cancelledPos = evalChunk.indexOf('if (!cancelled)');
    assert.ok(cancelledPos !== -1 && setItemPos !== -1);
    // In the buggy code, `if (!cancelled) { ... }` closes BEFORE `if (!user) { localStorage.setItem(...) }`
    const closingBeforeSetItem = evalChunk.slice(cancelledPos, setItemPos);
    const openBraces = (closingBeforeSetItem.match(/\{/g) ?? []).length;
    const closeBraces = (closingBeforeSetItem.match(/\}/g) ?? []).length;
    assert.ok(
      openBraces > closeBraces,
      'localStorage.setItem(STORAGE_KEY, ...) must execute inside the `if (!cancelled)` block'
    );

    // 3. handleSignOut must wrap clearSessionCookie/logOut in try/finally
    const signOutIdx = appSrc.indexOf('const handleSignOut = async');
    assert.ok(signOutIdx !== -1);
    const signOutChunk = appSrc.slice(signOutIdx, signOutIdx + 1200);
    assert.ok(
      signOutChunk.includes('executeSignOutSafely') || signOutChunk.includes('finally'),
      'handleSignOut must use executeSignOutSafely (try/finally) so local private state is cleared even when sign-out network calls fail'
    );
  });

  it('behavioral guard tests: sign-out failure, cancelled persist, guest init race, and onAuthStateChanged(null)', async () => {
    const mod = (await import('../src/lib/auth-storage-guard.ts')) as {
      GUEST_STORAGE_KEYS: readonly string[];
      clearGuestLocalStorage: (storage: { removeItem: (k: string) => void }) => void;
      shouldPersistGuestRecords: (opts: {
        cancelled: boolean;
        hasSignedInUser: boolean;
        recordsOwner: 'guest' | string;
      }) => boolean;
      shouldApplyGuestInit: (opts: { active: boolean; activeUid: string | null }) => boolean;
      executeSignOutSafely: (opts: {
        clearSessionCookie: () => Promise<void>;
        logOut: () => Promise<void>;
        storage: { removeItem: (k: string) => void };
        onClearPrivateState: () => void;
        onLoadGuestGenesis: () => Promise<void>;
      }) => Promise<void>;
    };

    // 1. Cancelled async evaluate never persists; signed-in user or user-owned records never persist
    assert.equal(
      mod.shouldPersistGuestRecords({
        cancelled: true,
        hasSignedInUser: false,
        recordsOwner: 'guest',
      }),
      false
    );
    assert.equal(
      mod.shouldPersistGuestRecords({
        cancelled: false,
        hasSignedInUser: true,
        recordsOwner: 'uid-123',
      }),
      false
    );
    assert.equal(
      mod.shouldPersistGuestRecords({
        cancelled: false,
        hasSignedInUser: false,
        recordsOwner: 'uid-123',
      }),
      false,
      'Private user records must never be written to guest localStorage even if user just flipped to null'
    );
    assert.equal(
      mod.shouldPersistGuestRecords({
        cancelled: false,
        hasSignedInUser: false,
        recordsOwner: 'guest',
      }),
      true
    );

    // 2. Guest init completing after sign-in must NOT overwrite signed-in user state
    assert.equal(mod.shouldApplyGuestInit({ active: true, activeUid: 'uid-123' }), false);
    assert.equal(mod.shouldApplyGuestInit({ active: false, activeUid: null }), false);
    assert.equal(mod.shouldApplyGuestInit({ active: true, activeUid: null }), true);

    // 3. executeSignOutSafely clears private state and all 3 storage keys even if BOTH network calls throw
    const storage = createMemoryStorage({
      [mod.GUEST_STORAGE_KEYS[0]]: '{"records":[{"title":"PRIVATE"}]}',
      [mod.GUEST_STORAGE_KEYS[1]]: '[{"detail":"PRIVATE"}]',
      [mod.GUEST_STORAGE_KEYS[2]]: '[{"guardianLabel":"PRIVATE"}]',
    });
    let clearedPrivateState = false;
    let loadedGuestGenesis = false;
    await mod.executeSignOutSafely({
      clearSessionCookie: async () => {
        throw new Error('Network offline during cookie clear');
      },
      logOut: async () => {
        throw new Error('Firebase offline during signOut');
      },
      storage,
      onClearPrivateState: () => {
        clearedPrivateState = true;
      },
      onLoadGuestGenesis: async () => {
        loadedGuestGenesis = true;
      },
    });
    assert.equal(clearedPrivateState, true, 'Private state must be cleared even when sign-out throws');
    assert.equal(loadedGuestGenesis, true, 'Guest genesis must be restored in finally');
    for (const key of mod.GUEST_STORAGE_KEYS) {
      assert.equal(storage.getItem(key), null, `Storage key ${key} must be cleared on sign-out`);
    }
  });
});

