'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { RecitationSessionStore, type SessionStoreSnapshot } from './recitation-sessions';

const serverSnapshot: SessionStoreSnapshot = { sessions: [], ready: false, storageError: null, unsavedSessionIds: [] };
let store: RecitationSessionStore | null = null;
function getStore() {
  if (!store) store = new RecitationSessionStore(null);
  return store;
}
function initializeStore(current: RecitationSessionStore) {
  if (!current.getSnapshot().ready) {
    let storage: Storage | null = null;
    // A sessionStorage token can be copied into another tab. Writer identity
    // belongs to this document; a crashed writer recovers through lease expiry.
    const owner = `document-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    if (typeof window !== 'undefined') {
      try { storage = window.localStorage; } catch { /* The store reports unavailable device storage. */ }
    }
    current.configure(storage, owner);
    current.initialize();
  }
}

export function useRecitationSessions() {
  const current = getStore();
  const snapshot = useSyncExternalStore(current.subscribe, current.getSnapshot, () => serverSnapshot);
  useEffect(() => {
    initializeStore(current);
    const onStorage = (event: StorageEvent) => current.synchronize(event.key);
    const leaseTimer = window.setInterval(current.refreshLeases, 5000);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('storage', onStorage); window.clearInterval(leaseTimer); };
  }, [current]);
  return { ...snapshot, saveSession: current.saveSession, removeSession: current.removeSession, restoreSession: current.restoreSession, getSession: current.getSession, retryUnsavedSessions: current.retryUnsavedSessions };
}
