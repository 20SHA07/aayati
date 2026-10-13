// Run: node --experimental-strip-types --test scripts/test-bug-reports.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { bugReportSummary, clearBugReports, deleteBugReport, getBugReport, listBugReports, saveBugReport } from '../app/bug-reports.ts';

function fakeIndexedDB() {
  const data = new Map();
  const ready = (produce) => {
    const request = {};
    queueMicrotask(() => {
      try { request.result = produce(); request.onsuccess?.(); }
      catch (error) { request.error = error; request.onerror?.(); }
    });
    return request;
  };
  const db = {
    transaction: () => ({
      objectStore: () => ({
        put: (value) => { data.set(value.id, value); },
        delete: (key) => { data.delete(key); },
        clear: () => { data.clear(); },
        getAll: () => ready(() => [...data.values()]),
      }),
    }),
  };
  return { data, open: () => ready(() => db) };
}

const report = (id, startedAt, json = '{"events":[]}') => ({
  id, startedAt, endedAt: startedAt, reason: 'stopped', seconds: 12, events: 4,
  json, wav: null, summary: 'stopped',
});

test.beforeEach(() => { globalThis.indexedDB = fakeIndexedDB(); });
test.afterEach(() => { delete globalThis.indexedDB; });

test('save and list return newest first without json or wav payloads', async () => {
  await saveBugReport(report('a', '2026-09-27T10:00:00.000Z'));
  await saveBugReport(report('b', '2026-09-27T12:00:00.000Z'));
  await saveBugReport(report('c', '2026-09-27T11:00:00.000Z'));
  const list = await listBugReports();
  assert.deepEqual(list.map((item) => item.id), ['b', 'c', 'a']);
  assert.ok(!('json' in list[0]) && !('wav' in list[0]), 'metadata omits the payloads');
  assert.equal(list[0].reason, 'stopped');
});

test('saved reports are pruned to the newest ten', async () => {
  for (let index = 0; index < 12; index++) {
    await saveBugReport(report(`r${index}`, `2026-09-27T${String(index).padStart(2, '0')}:00:00.000Z`));
  }
  const list = await listBugReports();
  assert.equal(list.length, 10);
  assert.equal(list[0].id, 'r11');
  assert.equal(list[9].id, 'r2');
  assert.ok(await getBugReport('r0') === null, 'the oldest reports are deleted');
});

test('delete and clear remove reports', async () => {
  await saveBugReport(report('a', '2026-09-27T10:00:00.000Z'));
  await saveBugReport(report('b', '2026-09-27T11:00:00.000Z'));
  await deleteBugReport('a');
  assert.deepEqual((await listBugReports()).map((item) => item.id), ['b']);
  await clearBugReports();
  assert.deepEqual(await listBugReports(), []);
});

test('summary names the reason, last final text and error count', async () => {
  const json = JSON.stringify({ events: [
    { kind: 'result', text: 'first', isFinal: true },
    { kind: 'result', text: 'الرحمن الرحيم', isFinal: true },
    { kind: 'result', text: 'partial', isFinal: false },
    { kind: 'console-error', message: 'boom' },
    { kind: 'fail', message: 'engine stopped' },
  ] });
  assert.equal(bugReportSummary(json, 'fail: engine stopped'), 'fail: engine stopped · last: الرحمن الرحيم · 2 errors');
  assert.equal(bugReportSummary('{"events":[]}', 'stopped'), 'stopped');
  assert.equal(bugReportSummary('not json', 'cancel'), 'cancel');
});

test('a failing IndexedDB resolves to empty results and never throws', async () => {
  globalThis.indexedDB = {
    open: () => { const request = {}; queueMicrotask(() => { request.error = new Error('blocked'); request.onerror?.(); }); return request; },
  };
  assert.equal(await saveBugReport(report('a', 'x')), false);
  assert.deepEqual(await listBugReports(), []);
  assert.equal(await getBugReport('a'), null);
  assert.equal(await deleteBugReport('a'), false);
  await clearBugReports();
});
