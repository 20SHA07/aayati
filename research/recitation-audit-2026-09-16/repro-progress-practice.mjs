// Audit-only reproduction. No production source or browser storage is changed.
// Run from repository root: node --experimental-strip-types research/recitation-audit-2026-09-16/repro-progress-practice.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { RecitationSessionStore, RECITATION_STORAGE_PREFIX } from '../../app/app/recitation-sessions.ts';

const reviewSource = stripTypeScriptTypes(readFileSync(new URL('../../app/app/review-management.ts', import.meta.url), 'utf8'))
  .replace("'./recitation-sessions'", JSON.stringify(new URL('../../app/app/recitation-sessions.ts', import.meta.url).href));
const { changeReview } = await import(`data:text/javascript;base64,${Buffer.from(reviewSource).toString('base64')}`);
const iso = (seconds) => new Date(Date.UTC(2026, 8, 16, 12, 0, seconds)).toISOString();
function session(id, words = [], seconds = 1) {
  return { version: 1, id, kind: 'recitation', status: 'paused', startedAt: iso(0), updatedAt: iso(seconds), endedAt: iso(seconds),
    durationSeconds: seconds, memorization: true, startWordKey: '1:1:1', resumeWordKey: '1:1:2', confirmedWordKeys: words,
    segments: [{ id: `${id}-segment`, startedAt: iso(0), endedAt: iso(seconds), durationSeconds: seconds, confirmedWordKeys: words }],
    reviewWords: [{ key: '1:1:2', reason: 'uncertain', flaggedAt: iso(1) }] };
}
class Storage {
  data = new Map(); failWrite = false;
  get length() { return this.data.size; }
  key(index) { return [...this.data.keys()][index] ?? null; }
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { if (this.failWrite) throw new Error('QuotaExceededError'); this.data.set(key, value); }
  removeItem(key) { this.data.delete(key); }
}

{
  const storage = new Storage();
  const store = new RecitationSessionStore(storage, 'tab');
  assert.equal(store.saveSession(session('one')), true);
  storage.failWrite = true;
  assert.equal(store.saveSession(session('one', ['1:1:1'], 5)), false);
  assert.match(store.getSnapshot().storageError, /memory/);
  storage.failWrite = false;
  assert.equal(store.saveSession(session('two', [], 6)), true);
  assert.equal(store.getSnapshot().storageError, null);
  assert.equal(store.getSnapshot().sessions.find((item) => item.id === 'one').confirmedWordKeys.length, 1);
  const reloaded = new RecitationSessionStore(storage, 'other'); reloaded.initialize();
  assert.equal(reloaded.getSnapshot().sessions.find((item) => item.id === 'one').confirmedWordKeys.length, 0);
  console.log('REPRODUCED: saving unrelated session clears warning although one confirmed word remains unsaved and is lost on reload.');
}

{
  const storage = new Storage();
  const store = new RecitationSessionStore(storage, 'tab');
  assert.equal(store.saveSession(session('one')), true);
  storage.failWrite = true;
  const journalCheckpoint = session('one', ['1:1:1'], 5);
  assert.equal(store.saveSession(journalCheckpoint), false);
  const dismissed = changeReview(store.getSnapshot().sessions[0], '1:1:2', 'dismiss', new Date(iso(6))).session;
  assert.equal(store.saveSession(dismissed), false);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].dismissedAt, iso(6));
  storage.failWrite = false;
  assert.equal(store.saveSession(journalCheckpoint), true);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].dismissedAt, undefined);
  assert.equal(JSON.parse(storage.getItem(`${RECITATION_STORAGE_PREFIX}one`)).session.reviewWords[0].dismissedAt, undefined);
  console.log('REPRODUCED: retrying an older journal checkpoint after quota recovery overwrites a newer unsaved dismissal and reports success.');
}

{
  const storage = new Storage();
  const now = () => Date.parse(iso(2));
  const a = new RecitationSessionStore(storage, 'copied-tab-owner', now);
  const active = { ...session('active'), status: 'active', endedAt: null };
  assert.equal(a.saveSession(active), true);
  const b = new RecitationSessionStore(storage, 'copied-tab-owner', now); b.initialize();
  assert.equal(b.getSnapshot().sessions[0].status, 'interrupted');
  assert.equal(b.saveSession({ ...active, updatedAt: iso(2) }), true);
  console.log('REPRODUCED conditional risk: two documents sharing a copied tab owner bypass the active foreign-session lock.');
}
