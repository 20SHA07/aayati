import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root=path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'));
const raw=path.join(root,'raw');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={scope:'Static declarations and exported names only; not observed execution or method bodies.',sources:[],dex:[],native:[]};
for(const f of ['apkm-base.apk','arm64.apk']){const b=fs.readFileSync(path.join(root,'../raw',f));report.sources.push({file:f,sha256:sha(b)});}
for(const file of fs.readdirSync(raw)){
 const b=fs.readFileSync(path.join(raw,file));
 if(file.endsWith('.dex')){
  const u=o=>b.readUInt32LE(o), n=u(56), off=u(60), strings=[];
  for(let i=0;i<n;i++){let p=u(off+4*i);while(b[p++]&128){}let e=p;while(b[e]&&e<b.length)e++;strings.push(b.toString('utf8',p,e));}
  const types=Array.from({length:u(64)},(_,i)=>strings[u(u(68)+4*i)]);
  const ours=t=>/com\/mmmoussa|tarteel/i.test(t);
  const appTypes=types.filter(ours);
  const methods=[];
  for(let i=0;i<u(88);i++){const p=u(92)+8*i, cls=types[b.readUInt16LE(p)],name=strings[u(p+4)];if(ours(cls))methods.push(cls+'::'+name);}
  report.dex.push({file,sha256:sha(b),stringCount:n,appTypes,appMethods:methods,focusedStrings:strings.filter(s=>/^(?:L.*(?:[Aa]udio|[Mm]icrophone|[Rr]ecord|[Ww]eb[Ss]ocket|[Ss]herpa|[Oo]nnx|[Vv]osk|[Tt]ensorflow)|(?:sampleRate|sample_rate|pcmFormat|audioSource|CHANNEL_IN_MONO|AudioRecord|RecordingModule|TarteelModule|NitroTarteel))/.test(s)).slice(0,350)});
 }else if(file.endsWith('.so')&&/NitroTarteel|appmodules|native-filters|react-native-audio-api|RNNitroSQLite/.test(file)){
  const u=o=>b.readUInt32LE(o), q=o=>Number(b.readBigUInt64LE(o));
  const shoff=q(40), ents=b.readUInt16LE(58), count=b.readUInt16LE(60), sections=[];
  for(let i=0;i<count;i++){const p=shoff+i*ents;sections.push({type:u(p+4),off:q(p+24),size:q(p+32),link:u(p+40),entry:q(p+56)});}
  const exports=[];
  for(const sec of sections.filter(s=>s.type===11)){const str=sections[sec.link];for(let p=sec.off;p<sec.off+sec.size;p+=sec.entry||24){if(!b.readUInt16LE(p+6))continue;const st=str.off+u(p);let end=st;while(b[end]&&end<b.length)end++;const name=b.toString('utf8',st,end);if(/Tarteel|[Aa]udio|[Rr]ecord|[Ss]ession|[Mm]istake|[Gg]oal|[Ww]eb[Ss]ocket|[Tt]ranscript|[Rr]ecogn|[Ss]ample|[Pp]cm/.test(name))exports.push(name);}}
  const printable=b.toString('latin1').match(/[\x20-\x7e]{5,}/g)||[];
  report.native.push({file,sha256:sha(b),exports:exports.slice(0,500),focusedStrings:[...new Set(printable.filter(s=>s.length<240&&/^(?:[A-Za-z].*(?:sampleRate|sample_rate|AudioRecord|AudioStream|WebSocket|recogni|transcript|microphone|Mistake|Session|Goal)|(?:start|stop|pause|resume|set|get|on).*(?:Record|Audio|Recogn|Transcrip|Session|Mistake|Goal))/.test(s)))].slice(0,250)});
 }
}
fs.writeFileSync(path.join(root,'evidence.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({dexFiles:report.dex.length,nativeFiles:report.native.length,evidence:'evidence.json'}));
