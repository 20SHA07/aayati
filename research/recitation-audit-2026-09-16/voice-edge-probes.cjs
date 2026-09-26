/* Audit-only probes: no production code changes. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const app = path.resolve(__dirname, '../../app');
const source = fs.readFileSync(path.join(app, 'public/offline-recitation/recognizer-worker.js'), 'utf8');
const base = 'https://audit.test/offline-recitation/';

async function main() {
  const messages = [], decodes = [];
  let fetches = 0, deletions = 0;
  const sandbox = { URL, Response, AbortController, DOMException, Uint8Array, Float32Array, crypto: webcrypto,
    console, performance, setTimeout, clearTimeout, location: { href: base + 'recognizer-worker.js' },
    postMessage: message => messages.push(message), fetch: async () => { fetches++; return new Response(new Uint8Array([1,2,3])); },
    fakeRecognizer: { createStream: () => ({ handle: 1, acceptWaveform(_rate, pcm) { this.pcm = Float32Array.from(pcm); }, free() {} }),
      decode(stream) { decodes.push(stream.pcm.length); }, getResult: () => ({ text: 'fake transcript' }) },
  };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(source + '\nrecognizer = fakeRecognizer;', context);
  sandbox.asset = { path: 'models/tokens.txt', size: 3, sha256: '' };
  sandbox.cache = { match: async () => new Response(new Uint8Array([1,2,3,4])), delete: async () => { deletions++; }, put: async () => {} };
  sandbox.signal = new AbortController().signal;
  const errors = [];
  for (let i=0; i<2; i++) {
    try { await vm.runInContext('readAsset(asset, cache, () => {}, signal)', context); }
    catch (error) { errors.push(error.message); }
  }
  const oversizedCache = { errors, deletions, networkFetches: fetches };
  await context.onmessage({ data: { type: 'start', sessionId: 'noise' } });
  let seed = 7123;
  const noise = Float32Array.from({ length: 16000*5 }, () => { seed = (1664525*seed+1013904223)>>>0; return (seed/4294967296*2-1)*.005; });
  await context.onmessage({ data: { type: 'audio', sessionId:'noise', sampleRate:16000, sequence:1, samples:noise } });
  await context.onmessage({ data: { type: 'stop', sessionId:'noise' } });
  const energyGate = { description:'Five seconds of deterministic white noise, no speech, peak .005. Fake recognizer proves gate entry only.', decodeLengths:decodes, results:messages.filter(m=>m.type==='result') };
  const { PcmResampler } = await import(pathToFileURL(path.join(app, 'public/audio/pcm-resampler.js')).href);
  const alias = [];
  for(const frequency of [1000,10000,14000]) {
    const resampler=new PcmResampler(48000), output=[];
    resampler.push(Float32Array.from({length:48000},(_,i)=>Math.sin(2*Math.PI*frequency*i/48000)),chunk=>output.push(...chunk));
    resampler.flush(chunk=>output.push(...chunk));
    const rms=Math.sqrt(output.reduce((sum,x)=>sum+x*x,0)/output.length);
    alias.push({ inputFrequencyHz:frequency, outputFrequencyHz:frequency>8000?16000-frequency:frequency, rms, relativeDb:20*Math.log10(rms/Math.SQRT1_2) });
  }
  function wav(name,samples) {
    const bytes=Buffer.alloc(44+samples.length*2);
    bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(samples.length*2,40);
    samples.forEach((value,i)=>bytes.writeInt16LE(Math.round(Math.max(-1,Math.min(1,value))*32767),44+i*2));
    fs.writeFileSync(path.join(__dirname,name),bytes);
  }
  wav('white-noise.wav',noise);
  wav('hum.wav',Float32Array.from({length:16000*5},(_,i)=>.005*Math.sin(2*Math.PI*180*i/16000)));
  fs.writeFileSync(path.join(__dirname,'noise-fixtures.json'),JSON.stringify({fixtures:[{id:'white-noise',path:'white-noise.wav',chapterId:1,verseIds:[1],reciter:'Synthetic noise; no spoken words; ignore canonical score'},{id:'hum',path:'hum.wav',chapterId:1,verseIds:[1],reciter:'Synthetic tone; no spoken words; ignore canonical score'}]},null,2));
  const cacheEntries = new Map();
  const storage = { open: async name => {
    if (!cacheEntries.has(name)) cacheEntries.set(name,new Map());
    const values=cacheEntries.get(name);
    return { match: async url => values.has(url) ? new Response(values.get(url)) : undefined,
      put: async (url,response) => values.set(url,await response.text()) };
  }};
  const oldManifest={packVersion:'old-complete',files:[{path:'old.bin',size:3,sha256:''}]};
  const newManifest={packVersion:'new-incomplete',files:[{path:'new.bin',size:3,sha256:''}]};
  const bootstrap=await storage.open('hifz-offline-recitation-bootstrap');
  await bootstrap.put(base+'model-manifest.json',new Response(JSON.stringify(oldManifest)));
  await (await storage.open('hifz-offline-recitation-old-complete')).put(base+'old.bin',new Response('old'));
  let online=true;
  const upgradeMessages=[];
  const upgradeSandbox={...sandbox,caches:storage,postMessage:message=>upgradeMessages.push(message),
    fetch:async url=>{if(online&&url===base+'model-manifest.json')return new Response(JSON.stringify(newManifest));throw new Error('network unavailable');}};
  upgradeSandbox.self=upgradeSandbox;
  const upgradeContext=vm.createContext(upgradeSandbox);vm.runInContext(source,upgradeContext);
  await upgradeContext.onmessage({data:{type:'load'}});online=false;
  await upgradeContext.onmessage({data:{type:'load'}});
  const interruptedUpgrade={ bootstrapPackVersion:(await (await bootstrap.match(base+'model-manifest.json')).json()).packVersion,
    oldAssetStillCached:Boolean(await (await storage.open('hifz-offline-recitation-old-complete')).match(base+'old.bin')),
    errors:upgradeMessages.filter(message=>message.type==='error').map(message=>message.message) };
  const report={ oversizedCache, interruptedUpgrade, energyGate, resampler:alias };
  fs.writeFileSync(path.join(__dirname,'voice-edge-probes.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
