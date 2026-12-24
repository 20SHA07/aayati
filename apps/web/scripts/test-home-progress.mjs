import assert from 'node:assert/strict';
import test from 'node:test';
import { juzProgress, weekOf } from '../app/home-progress.ts';

test('the week strip runs Sunday to Saturday, across a month end', () => {
  const week = weekOf(new Date(2026, 11, 31, 23, 50), ['2026-12-27', '2026-12-31', '2026-12-20']);
  assert.deepEqual(week.map((day) => day.key), ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(week.map((day) => day.active), [true, false, false, false, true, false, false]);
  assert.deepEqual(week.map((day) => day.future), [false, false, false, false, false, true, true]);
  assert.equal(week.findIndex((day) => day.today), 4);
});

test('verses fill the juz they belong to, once each', () => {
  const juz = juzProgress(['1:1', '1:1', '2:141', '2:142', '93:1', '114:6']);
  assert.equal(juz.length, 30);
  assert.equal(juz[0], 2 / 148); // Al-Fatihah and Al-Baqarah 1 to 141
  assert.equal(juz[1], 1 / 111);
  assert.equal(juz[29], 2 / 564);
  assert.equal(juz.filter((share) => share > 0).length, 3);
  assert.deepEqual(juzProgress([]), new Array(30).fill(0));
});
