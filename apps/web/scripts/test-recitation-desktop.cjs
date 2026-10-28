/* eslint-disable @typescript-eslint/no-require-imports -- Classic worker VM boundary tests. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../public/offline-recitation/recognizer-worker.js'), 'utf8');

function fixture(fetchHealth = async () => new Response(JSON.stringify({ready:true,sampleRate:16000,packVersion:'native-test'}))) {
  const messages = [], requests = [];
  const sandbox = {URL, Float32Array, AbortController, performance, console, setTimeout, clearTimeout,
    location:{href:'http://localhost:3000/offline-recitation/recognizer-worker.js'},
    postMessage: value => messages.push(value), close() {}, fetch: fetchHealth,
    XMLHttpRequest: class {
      open(method,url,async) { assert.equal(method,'POST');assert.equal(async,false);assert.equal(url,'http://127.0.0.1:8765/recognize'); }
      setRequestHeader(name,value) { assert.equal(name,'Content-Type');assert.equal(value,'application/octet-stream'); }
      send(pcm) { requests.push(pcm.slice());this.status=200;this.responseText=JSON.stringify({text:'الحمد لله'}); }
    },
  };
  sandbox.self=sandbox;
  const context=vm.createContext(sandbox);vm.runInContext(source,context);
  return {messages,requests,send:data=>context.onmessage({data})};
}

test('desktop worker rejects remote URLs before sending any audio or health request',async()=>{
  let calls=0;const f=fixture(async()=>{calls++;throw Error('unexpected');});
  for(const serverUrl of ['https://example.com/','http://127.0.0.1:8765/remote','http://user@localhost:8765/']) await f.send({type:'load',serverUrl});
  assert.equal(calls,0);assert.equal(f.messages.filter(m=>m.type==='error').length,3);
});

test('desktop worker uses local health and PCM only, retaining session and stop semantics',async()=>{
  const f=fixture();await f.send({type:'load',serverUrl:'http://127.0.0.1:8765/'});
  assert.equal(f.messages.find(m=>m.type==='ready').saved,false);
  await f.send({type:'start',sessionId:'current'});
  const samples=Float32Array.from({length:16000},(_,i)=>0.1*Math.sin(i*0.1));
  await f.send({type:'audio',sessionId:'old',sequence:1,sampleRate:16000,samples});assert.equal(f.requests.length,0);
  await f.send({type:'audio',sessionId:'current',sequence:2,sampleRate:16000,samples});
  await f.send({type:'stop',sessionId:'current'});
  assert.ok(f.requests.length>0);assert.ok(f.requests.every(pcm=>pcm.length<=480000&&pcm.every(Number.isFinite)));
  assert.ok(f.messages.some(m=>m.type==='result'&&m.isFinal&&m.sessionId==='current'));
  assert.ok(f.messages.some(m=>m.type==='stopped'&&m.sessionId==='current'));
  await f.send({type:'dispose'});
});

test('dispose while health is pending cannot announce a ready engine',async()=>{
  let resolve;const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const load=f.send({type:'load',serverUrl:'http://127.0.0.1:8765/'});
  await f.send({type:'dispose'});resolve(new Response(JSON.stringify({ready:true,sampleRate:16000,packVersion:'stale'})));await load;
  assert.equal(f.messages.some(m=>m.type==='ready'),false);
});

test('incompatible native engine produces an actionable error',async()=>{
  const f=fixture(async()=>new Response(JSON.stringify({ready:true,sampleRate:8000,packVersion:'wrong'})));
  await f.send({type:'load',serverUrl:'http://127.0.0.1:8765/'});
  assert.match(f.messages.find(m=>m.type==='error').message,/Start the desktop engine/);
});
