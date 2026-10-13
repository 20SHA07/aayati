import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = stripTypeScriptTypes(readFileSync(new URL('../app/mistake-heat.ts', import.meta.url), 'utf8'));
const { mistakeHeat } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const iso = (day) => new Date(2026, 8, day, 12).toISOString();
const flag = (key, extra = {}) => ({ key, reason: 'skipped', flaggedAt: iso(10), ...extra });
const session = (id, reviewWords, extra = {}) => ({ version: 1, id, kind: 'recitation', status: 'paused', startedAt: iso(10), updatedAt: iso(10), endedAt: iso(10), durationSeconds: 0, memorization: true, startWordKey: '1:1:1', resumeWordKey: '1:1:1', confirmedWordKeys: [], segments: [], reviewWords, ...extra });

test('a single unresolved flag produces heat level 1', () => {
  const heat = mistakeHeat([session('a', [flag('2:5:3')])]);
  assert.equal(heat.get('2:5:3'), 1);
  assert.equal(heat.size, 1);
});

test('flags across two sessions produce level 2, across three level 3', () => {
  const two = mistakeHeat([session('a', [flag('2:5:3')]), session('b', [flag('2:5:3')])]);
  assert.equal(two.get('2:5:3'), 2);
  const three = mistakeHeat([session('a', [flag('2:5:3')]), session('b', [flag('2:5:3')]), session('c', [flag('2:5:3')])]);
  assert.equal(three.get('2:5:3'), 3);
});

test('two resolved-only flags total 1 and produce level 1', () => {
  const heat = mistakeHeat([session('a', [flag('2:5:3', { resolvedAt: iso(11) })]), session('b', [flag('2:5:3', { resolvedAt: iso(12) })])]);
  assert.equal(heat.get('2:5:3'), 1);
});

test('one resolved flag alone is below level 1 and omitted', () => {
  const heat = mistakeHeat([session('a', [flag('2:5:3', { resolvedAt: iso(11) })])]);
  assert.equal(heat.has('2:5:3'), false);
});

test('dismissed flags are ignored entirely', () => {
  const heat = mistakeHeat([
    session('a', [flag('2:5:3'), flag('2:5:4', { dismissedAt: iso(11) })]),
    session('b', [flag('2:5:4', { dismissedAt: iso(12) })]),
  ]);
  assert.equal(heat.get('2:5:3'), 1);
  assert.equal(heat.has('2:5:4'), false);
});

test('sample-kind sessions are ignored', () => {
  const heat = mistakeHeat([session('s', [flag('2:5:3'), flag('2:5:3'), flag('2:5:3')], { kind: 'sample' })]);
  assert.equal(heat.size, 0);
});
