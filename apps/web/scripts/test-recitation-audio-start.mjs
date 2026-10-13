import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareRecitationAudio } from '../app/recitation-audio-start.js';

test('Safari audio resumes in the tap before asynchronous page/reference work', async () => {
  let inGesture = true;
  const calls = [];
  const context = {
    state: 'running',
    resume() { assert.equal(inGesture, true); calls.push('resume'); return Promise.resolve(); },
    audioWorklet: { async addModule(path) { calls.push(path); } },
  };
  const prepared = prepareRecitationAudio(context);
  inGesture = false;
  assert.deepEqual(calls, ['resume']);
  await Promise.resolve(); // Represents the reader's awaited reference fetch.
  assert.equal(await prepared.ready, context);
  assert.deepEqual(calls, ['resume', '/audio/recitation-capture.js']);
});

test('cancelling preflight prevents later worklet setup on a closed context', async () => {
  let resolveResume;
  const context = { state: 'suspended', resume: () => new Promise(r => { resolveResume = r; }), audioWorklet: { addModule() { assert.fail('Cancelled audio must not load'); } } };
  const prepared = prepareRecitationAudio(context);
  context.state = 'closed'; resolveResume();
  await assert.rejects(prepared.ready, /cancelled/);
});

test('worklet setup failure reaches start instead of opening an unconnected microphone', async () => {
  const context = { state: 'running', resume: async () => {}, audioWorklet: { addModule: async () => { throw new Error('offline module missing'); } } };
  const prepared = prepareRecitationAudio(context);
  await assert.rejects(prepared.ready, /offline module missing/);
});
