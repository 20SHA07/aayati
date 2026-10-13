/** Opt-in recitation audio, stored per session in IndexedDB. Recordings are
 * written only when the "Save recitation audio" preference is on, played back
 * from the session detail page, and removed with their session. Nothing here
 * leaves the device. */

export type RecordingFlag = { wordKey: string; atSeconds: number };
export type SessionRecording = {
  /** `${sessionId}:${segmentId}` — one recording per microphone activation. */
  id: string;
  sessionId: string;
  segmentId: string;
  startedAt: string;
  seconds: number;
  wav: Uint8Array;
  flags: RecordingFlag[];
};

const DB_NAME = 'hifz-recordings';
const STORE = 'recordings';
const VERSION = 1;

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const request = indexedDB.open(DB_NAME, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('sessionId', 'sessionId');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return open().then((db) => db ? new Promise<T | null>((resolve) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => { db.close(); resolve(request.result); };
    request.onerror = () => { db.close(); resolve(null); };
  }) : null);
}

export function saveRecording(recording: SessionRecording): Promise<boolean> {
  return run('readwrite', (store) => store.put(recording)).then((result) => result !== null);
}

export function listSessionRecordings(sessionId: string): Promise<SessionRecording[]> {
  return open().then((db) => db ? new Promise<SessionRecording[]>((resolve) => {
    const request = db.transaction(STORE).objectStore(STORE).index('sessionId').getAll(sessionId);
    request.onsuccess = () => { db.close(); resolve((request.result as SessionRecording[]).filter((item) => item.wav?.length)); };
    request.onerror = () => { db.close(); resolve([]); };
  }) : Promise.resolve([]));
}

export function deleteSessionRecordings(sessionId: string): Promise<void> {
  return listSessionRecordings(sessionId).then(async (recordings) => {
    for (const recording of recordings) await run('readwrite', (store) => store.delete(recording.id));
  });
}
