/** Developer-mode bug capture. Finished recitation diagnostic recordings are
 * kept in IndexedDB on this device (newest 10) so a bug report can be
 * downloaded after the session — nothing is uploaded. Every failure is
 * swallowed: bug capture must never break the app. */

export type BugReport = {
  id: string;
  startedAt: string;
  endedAt: string;
  reason: string;
  seconds: number;
  events: number;
  json: string;
  wav: Uint8Array | null;
  summary: string;
};

export type BugReportMeta = Omit<BugReport, 'json' | 'wav'>;

const DB_NAME = 'hifz-bug-reports';
const STORE = 'reports';
const KEEP = 10;

type Store = { put(value: unknown): void; getAll(): Promise<BugReport[]>; delete(key: string): void; clear(): void };

function openStore(): Promise<Store> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available')); return; }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE, { keyPath: 'id' }); };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
    request.onsuccess = () => {
      const db = request.result;
      resolve({
        put(value: unknown) {
          const transaction = db.transaction(STORE, 'readwrite');
          transaction.objectStore(STORE).put(value);
        },
        async getAll() {
          return new Promise<BugReport[]>((done, fail) => {
            const getAll = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
            getAll.onsuccess = () => done((getAll.result ?? []) as BugReport[]);
            getAll.onerror = () => fail(getAll.error ?? new Error('IndexedDB read failed'));
          });
        },
        delete(key: string) {
          const transaction = db.transaction(STORE, 'readwrite');
          transaction.objectStore(STORE).delete(key);
        },
        clear() {
          const transaction = db.transaction(STORE, 'readwrite');
          transaction.objectStore(STORE).clear();
        },
      });
    };
  });
}

export function bugReportSummary(json: string, reason: string): string {
  try {
    const events = JSON.parse(json)?.events;
    if (!Array.isArray(events)) return reason;
    const finals = events.filter((event) => event?.kind === 'result' && event?.isFinal === true && typeof event?.text === 'string');
    const lastFinal = finals.length ? String(finals[finals.length - 1].text).slice(0, 60) : '';
    const errors = events.filter((event) => event?.kind === 'fail' || event?.kind === 'console-error').length;
    const parts = [reason];
    if (lastFinal) parts.push(`last: ${lastFinal}`);
    if (errors) parts.push(`${errors} error${errors === 1 ? '' : 's'}`);
    return parts.join(' · ');
  } catch { return reason; }
}

export async function saveBugReport(report: BugReport): Promise<boolean> {
  try {
    const store = await openStore();
    store.put(report);
    const all = await store.getAll();
    const sorted = all.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    for (const old of sorted.slice(KEEP)) store.delete(old.id);
    return true;
  } catch { return false; }
}

export async function listBugReports(): Promise<BugReportMeta[]> {
  try {
    const store = await openStore();
    const all = await store.getAll();
    return all
      .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
      .map((report) => {
        const meta = { ...report } as Partial<BugReport>;
        delete meta.json;
        delete meta.wav;
        return meta as BugReportMeta;
      });
  } catch { return []; }
}

export async function getBugReport(id: string): Promise<BugReport | null> {
  try {
    const store = await openStore();
    return (await store.getAll()).find((report) => report.id === id) ?? null;
  } catch { return null; }
}

export async function deleteBugReport(id: string): Promise<boolean> {
  try {
    (await openStore()).delete(id);
    return true;
  } catch { return false; }
}

export async function clearBugReports(): Promise<void> {
  try { (await openStore()).clear(); } catch { /* Bug capture must never break the app. */ }
}

export function downloadBugReport(report: BugReport, testerNote?: string): void {
  try {
    if (typeof document === 'undefined') return;
    const stamp = report.startedAt.replace(/[:.]/g, '-');
    const base = `hifz-bug-report-${stamp}`;
    let json = report.json;
    if (testerNote) {
      try {
        const parsed = JSON.parse(report.json);
        // Same shape the live recorder emits for voice.diagnostics.note().
        const event = { t: parsed.meta?.recordedMs ?? 0, kind: 'tester-note', text: testerNote };
        if (Array.isArray(parsed.events)) parsed.events.push(event);
        else parsed.meta = { ...parsed.meta, testerNote };
        json = JSON.stringify(parsed);
      } catch { /* Keep the original JSON if it cannot be annotated. */ }
    }
    const files: [string, Blob][] = [[`${base}.json`, new Blob([json], { type: 'application/json' })]];
    if (report.wav) files.push([`${base}.wav`, new Blob([report.wav.buffer as ArrayBuffer], { type: 'audio/wav' })]);
    for (const [name, blob] of files) {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = name; anchor.click();
      URL.revokeObjectURL(url);
    }
  } catch { /* Bug capture must never break the app. */ }
}
