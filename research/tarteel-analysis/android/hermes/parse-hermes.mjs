// Static reader only. Format: facebook/hermes 639e5d6afb16ce5018afe5005427a4a85f9bf28b (HBC 98).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const dir=path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/,'$1');
const b=fs.readFileSync(path.join(dir,'../raw/index.android.bundle'));
const u=(p)=>b.readUInt32LE(p), align=p=>(p+3)&~3;
const names='fileLength globalCodeIndex functionCount stringKindCount identifierCount stringCount overflowStringCount stringStorageSize bigIntCount bigIntStorageSize regExpCount regExpStorageSize literalValueBufferSize objKeyBufferSize objShapeTableCount numStringSwitchImms segmentID cjsModuleCount functionSourceCount debugInfoOffset'.split(' ');
const h={magic:b.subarray(0,8).toString('hex'),version:u(8),sourceHash:b.subarray(12,32).toString('hex')};
names.forEach((n,i)=>h[n]=u(32+i*4));
if(h.version!==98 || h.fileLength>b.length) throw Error('Bad header');
h.bundleSha256=crypto.createHash('sha256').update(b).digest('hex');
h.footerSha1Matches=crypto.createHash('sha1').update(b.subarray(0,h.fileLength-20)).digest('hex')===b.subarray(h.fileLength-20,h.fileLength).toString('hex');
let p=128+h.functionCount*12;
h.stringKindsOffset=p; p=align(p+h.stringKindCount*4);
h.identifierHashesOffset=p; p=align(p+h.identifierCount*4);
h.stringTableOffset=p; p=align(p+h.stringCount*4);
h.overflowTableOffset=p;p=align(p+h.overflowStringCount*8);
h.stringStorageOffset=p;
let strings=[];
for(let id=0;id<h.stringCount;id++){
 const tableOffset=h.stringTableOffset+id*4, x=u(tableOffset), utf16=Boolean(x&1); let off=(x>>>1)&0x7fffff,len=x>>>24;
 if(len===255){let q=h.overflowTableOffset+off*8;off=u(q);len=u(q+4);}
 const offset=p+off,byteLength=len*(utf16?2:1);
 if(off+byteLength>h.stringStorageSize)throw Error('Bad string '+id);
 const value=b.subarray(offset,offset+byteLength).toString(utf16?'utf16le':'utf8');
 strings.push({id,offset,byteLength,tableOffset,value});
}
const def=fs.readFileSync(path.join(dir,'BytecodeList.def'),'utf8');
let ops=[],stringArgs=new Map(),functionArgs=new Map();
for(const line of def.split(/\r?\n/)){
 let m=line.match(/^DEFINE_OPCODE_\d\((\w+)(?:,\s*(.*?))?\)/);
 if(m)ops.push({name:m[1],args:m[2]?m[2].split(/,\s*/):[]});
 m=line.match(/^DEFINE_JUMP_([123])\((\w+)\)/);
 if(m){const rest=Array(Number(m[1])-1).fill('Reg8');ops.push({name:m[2],args:['Addr8',...rest]},{name:m[2]+'Long',args:['Addr32',...rest]});}
 m=line.match(/^OPERAND_(STRING|FUNCTION)_ID\((\w+), (\d+)\)/);
 if(m){const map=m[1]==='STRING'?stringArgs:functionArgs;map.set(m[2],[...(map.get(m[2])??[]),Number(m[3])-1]);}
}
const sizes={Reg8:1,Reg32:4,UInt8:1,UInt16:2,UInt32:4,Addr8:1,Addr32:4,Imm32:4,Double:8};
const funcs=[], failures=[];
for(let id=0;id<h.functionCount;id++){
 const hp=128+12*id,a=u(hp),c=u(hp+4),flags=b[hp+11];let f={id,headerOffset:hp,offset:a&0x1ffffff,size:c&0x3fff,nameId:(c>>>14)&255,flags};
 if(flags&32){const q=((f.nameId<<24)|f.offset)>>>0;f.largeHeaderOffset=q;f.offset=u(q);f.size=u(q+12);f.nameId=u(q+16);}
 f.name=strings[f.nameId]?.value;f.stringRefs=[];f.functionRefs=[];let pos=f.offset;
 try{
  if(pos+f.size>b.length)throw Error('Function exceeds file');
  while(pos<f.offset+f.size){const at=pos,op=ops[b[pos++]];if(!op)throw Error('Unknown opcode '+b[at]);let vals=[];
   for(const typ of op.args){const n=sizes[typ];if(!n)throw Error('Unknown type '+typ);let value=n===8?b.readDoubleLE(pos):n===4?u(pos):n===2?b.readUInt16LE(pos):b[pos];vals.push(value);pos+=n;}
   if(pos>f.offset+f.size)throw Error('Instruction crosses function');
   for(const i of stringArgs.get(op.name)??[]){if(vals[i]>=strings.length)throw Error('String ID out of range');f.stringRefs.push({instructionOffset:at,op:op.name,stringId:vals[i]});}
   for(const i of functionArgs.get(op.name)??[])f.functionRefs.push({instructionOffset:at,op:op.name,functionId:vals[i]});
  }
 }catch(e){failures.push({id,at:pos,error:String(e)});}
 funcs.push(f);
}
const redact=s=>s.replace(/https?:\/\/[^\s<>"']+/g,url=>{try{let z=new URL(url);return `${z.protocol}//${z.hostname}${z.pathname}`;}catch{return '[malformed URL omitted]';}}).replace(/\b(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g,'[token omitted]');
// Deliberately keep only feature evidence; do not export general literals or credentials.
const groups={recognition:/transcri|recogniz|speech|recitation|audio.?stream|sample.?rate|silence|vad|websocket|microphone/i,mistakes:/mistake|incorrect|missed.?word|skipped.?word|word.?error|diacritic|tajweed/i,sessions:/session|recording|bookmark/i,memorization:/memoriz|hifz|hifdh|hidden.?word|reveal.?word/i,review:/fsrs|spaced|review|retention|stability|difficulty|retrain/i,goals:/goal|target.?date|daily.?target|reminder|challenge/i,progress:/streak|progress|heatmap|statistic|achievement/i,storage:/mmkv|asyncstorage|sqlite|persist|database|migration|securestore|keychain/i,network:/https?:\/\/|wss?:\/\/|graphql|endpoint|authorization|api.?url/i};
const output={};
const refIndex=new Map();
// This revision shares version 98 but opcode numbering differs from the app's
// compiler. Reject ALL instruction references, including superficially valid
// decodes. Only structurally validated header/string-table evidence is retained.
for(const [group,re]of Object.entries(groups)){
 output[group]=strings.filter(s=>re.test(s.value)&&s.value.length<350).map(s=>({...s,value:redact(s.value),references:refIndex.get(s.id)??[]}));
}
fs.writeFileSync(path.join(dir,'header.json'),JSON.stringify({...h,opcodeDefinitions:ops.length,parsedFunctionHeaders:funcs.length,instructionDecodeStatus:'incompatible opcode definitions; ALL instruction results and references discarded',decodeFailures:failures.length,failures:failures.slice(0,50)},null,2));
fs.writeFileSync(path.join(dir,'feature-evidence.json'),JSON.stringify(output,null,2));
fs.writeFileSync(path.join(dir,'functions.json'),JSON.stringify(funcs.filter(f=>Object.values(groups).some(re=>re.test(f.name??''))).map(f=>({id:f.id,headerOffset:f.headerOffset,offset:f.offset,size:f.size,nameId:f.nameId,name:redact(f.name??''),largeHeaderOffset:f.largeHeaderOffset})),null,2));
console.log(JSON.stringify({...h,opcodeDefinitions:ops.length,functions:funcs.length,failures:failures.slice(0,5),groups:Object.fromEntries(Object.entries(output).map(([k,v])=>[k,v.length]))},null,2));
