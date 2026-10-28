// Add processed-audio position to forwarded messages, without changing scheduling.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const here = path.dirname(fileURLToPath(import.meta.url));
const original = path.join(here, 'frozen/replay-recitation-realtime.cjs');
const output = path.join(here, 'frozen/replay-recitation-instrumented.cjs');
let source = fs.readFileSync(original, 'utf8');
const anchor = '  const harness = createHarness({ drainPartials: false, onMessage: message => parentPort.postMessage(message) });';
const send = '      await harness.send(data, data.audioSeconds || 0);';
if (!source.includes(anchor) || !source.includes(send)) throw new Error('Unrecognized replay layout');
source = source.replace(anchor, '  let audioPosition = 0;\n  const harness = createHarness({ drainPartials: false, onMessage: message => parentPort.postMessage({ ...message, audioSeconds: audioPosition }) });')
  .replace(send, '      if (data.type === "audio") audioPosition = data.audioSeconds;\n' + send);
fs.writeFileSync(output, source, { flag: 'wx' });
const provenance = JSON.parse(fs.readFileSync(path.join(here, 'frozen/provenance.json'), 'utf8'));
provenance.files.push({ path: 'research/recitation-quality/2026-10-27/frozen/replay-recitation-instrumented.cjs', sha256: createHash('sha256').update(source).digest('hex'), bytes: Buffer.byteLength(source) });
provenance.instrumentation = 'Only forwarded-message audioSeconds metadata added. Audio delivery, worker scheduling and recognition remain unchanged.';
fs.writeFileSync(path.join(here, 'frozen/instrumented-provenance.json'), JSON.stringify(provenance, null, 2) + '\n', { flag: 'wx' });
